// Adds the current package.json version to the version table in specs/versioning.md.
//
// Run by the `version-row` job in .github/workflows/release.yml on release-please's release PR
// branch, because release-please bumps package.json and CHANGELOG.md but not that table. The
// row's Change Type is built from the CHANGELOG.md entry's section names plus the SemVer bump
// (e.g. "Added, Fixed (minor)"). Edit it in the release PR if it needs more words.
//
// Idempotent: does nothing if the version already has a row, so re-running it after
// release-please rewrites its branch is safe.
//
// Usage: node scripts/add-version-row.mjs   (prints "added X.Y.Z" or "unchanged")
import { readFileSync, writeFileSync } from "node:fs";

const TABLE_FILE = "specs/versioning.md";
const version = JSON.parse(readFileSync("package.json", "utf8")).version;
const doc = readFileSync(TABLE_FILE, "utf8");
const eol = doc.includes("\r\n") ? "\r\n" : "\n";
const lines = doc.split(eol);

const cells = (line) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());
const isRow = (line) => line.trim().startsWith("|");
const rowVersion = (line) => (isRow(line) ? cells(line)[0].replace(/`/g, "") : null);

const header = lines.findIndex((l) => isRow(l) && cells(l)[0] === "SDK Version (SemVer)");
if (header === -1) throw new Error(`version table not found in ${TABLE_FILE}`);
let end = header;
while (end + 1 < lines.length && isRow(lines[end + 1])) end++;
const rows = lines.slice(header + 2, end + 1);

if (rows.some((r) => rowVersion(r) === version)) {
  console.log("unchanged");
  process.exit(0);
}

// The last real release row; the illustrative "X.0.0" / "Y.0.0" examples stay at the bottom.
const real = rows
  .map((r, i) => [r, header + 2 + i])
  .filter(([r]) => /^\d+\.\d+\.\d+$/.test(rowVersion(r)));
if (real.length === 0) throw new Error("no released versions in the table");
const [prevRow, prevIndex] = real[real.length - 1];
const [prevApi] = cells(prevRow).slice(1, 2);

const [pMaj, pMin] = rowVersion(prevRow).split(".").map(Number);
const [maj, min] = version.split(".").map(Number);
const bump = maj !== pMaj ? "major" : min !== pMin ? "minor" : "patch";

// Section names of this version's CHANGELOG.md entry, in order ("### Added" → "Added").
const changelog = readFileSync("CHANGELOG.md", "utf8").split(/\r?\n/);
const start = changelog.findIndex((l) => l.startsWith(`## [${version}]`));
const sections = [];
if (start !== -1) {
  for (const l of changelog.slice(start + 1)) {
    if (l.startsWith("## ")) break;
    const m = /^### (.+)$/.exec(l);
    // release-please titles the breaking-changes section "⚠ BREAKING CHANGES".
    if (m) sections.push(/BREAKING/i.test(m[1]) ? "**Breaking**" : m[1].trim());
  }
}
const changeType = `${sections.length ? sections.join(", ") : "See CHANGELOG.md"} (${bump})`;

// A major bump may or may not move to a new API version (SDK-only breaking changes stay on the
// same one), so flag the copied API version for a human to check in the release PR.
const api = bump === "major" ? `${prevApi} (check)` : prevApi;

// Pad each cell to the column widths of the separator row so the table stays aligned.
const widths = cells(lines[header + 1]).map((c) => c.length);
const row = [`\`${version}\``, api, changeType, "Shipped"]
  .map((c, i) => c.padEnd(widths[i] ?? 0))
  .join(" | ");
lines.splice(prevIndex + 1, 0, `| ${row} |`);
writeFileSync(TABLE_FILE, lines.join(eol));
console.log(`added ${version}`);
