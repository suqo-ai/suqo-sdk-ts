# SUQO SDK — Versioning Policy

Status: Confirmed (2026-08-14) · Applies to every language SDK

This refines [`SDK-SPEC.md`](./SDK-SPEC.md) §13. It exists as its own file because the versioning
_policy_ is language-agnostic (every SDK follows it identically) but changes independently of the
wire contract — a policy clarification shouldn't require touching `openapi.yaml` or `SDK-SPEC.md`.

The two-trigger MAJOR rule below started as an inference (SDK-SPEC.md §13 only states the API-version
trigger; the lead's own versioning table required the second trigger to make its `3.0.0` row
consistent). The lead re-confirmed the table as-is on 2026-08-14, which confirms the rule it implies
— this file is no longer a draft awaiting sign-off. (Ticket 10 added the _Status_ column to the
table below — the rows themselves are unchanged, since they're the lead's own confirmed example.)

## Rule

Strict [SemVer](https://semver.org/): `MAJOR.MINOR.PATCH`.

- **MAJOR** — bump on _either_ of two triggers, whichever happens first:
  1. **The API's wire contract breaks** — whether that comes with a new path version
     (`/api/v1/` → `/api/v2/`) or inside the existing one. A wire-breaking change on the backend
     always forces a new SDK major, full stop. `2.0.0` is the first real case of the second kind:
     the API changed its checkout webhook payload and customer create body within `/api/v1/`. So
     an SDK major number no longer equals the API path version — read the compatibility table
     below for which API version a release supports.
  2. **The SDK introduces its own breaking change with no API change at all.** Rewriting a
     callback-based method to return Promises, renaming a public export, changing a method's
     return shape — these break callers even though the wire contract underneath didn't move.
     SDK-SPEC.md §13 doesn't call this out by name, but it's necessary for the rule to actually
     hold: a same-API SDK release can still be breaking, and must still be a major. The `3.0.0`
     row in the compatibility table below is the worked example.
- **MINOR** — additive, backward-compatible: a new resource (e.g. Customers going from stub to
  real, per §11's extension pattern), a new optional parameter, a new non-breaking field on a
  response type.
- **PATCH** — fixes only, no contract change of any kind.

## Deprecation

Anything removed is deprecated one minor ahead with a documented warning (docs + a runtime
deprecation notice where the language supports one), removed only at the next major (SDK-SPEC.md
§13). No feature is ever removed in a minor or patch release.

## SDK version ↔ API version compatibility table

Every real release adds a row here, marked `Shipped` once it's actually published. The table also
keeps the lead's original worked example illustrating both MAJOR triggers — the **Status** column
is what tells the two apart; don't mistake an `Example` row for release history.

| SDK Version (SemVer) | Supported API Version | Change Type                                                                                                                                   | Status                                           |
| -------------------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `1.0.0`              | `v1`                  | Initial release                                                                                                                               | Shipped                                          |
| `1.1.0`              | `v1`                  | Added customers create/update; **SDK-only breaking** type fixes as a minor (see Recorded exceptions)                                          | Shipped                                          |
| `2.0.0`              | `v1`                  | **API wire-breaking change within `/api/v1/`** (checkout webhook payload, customer create body); checkout sessions, renew, webhook management | Shipped                                          |
| `2.1.0`              | `v1`                  | Added `CheckoutLineItem.subscriptionId`; non-JSON error bodies kept in `rawBody` (additive)                                                   | Shipped                                          |
| `2.2.0`              | `v1`                  | Added `byop`, `payouts` and `bankAccounts` resources (additive)                                                                               | Shipped                                          |
| `2.2.1`              | `v1`                  | Fixed: BYOP model types exported from the package root (patch)                                                                                | Shipped                                          |
| `2.3.0`              | `v1`                  | Added `subSellers`, `withAccount()`, `notificationSettings`, `kyc.status_changed` event, `deliveryId`, eSewa Intent key (additive)             | Shipped                                          |
| `2.4.0`              | `v1`                  | Added (minor)                                                                                                                                 | Shipped                                          |
| `2.5.0`              | `v1`                  | Added, Fixed (minor)                                                                                                                          | Shipped                                          |
| `2.6.0`              | `v1`                  | Added, Fixed (minor)                                                                                                                          | Shipped                                          |
| `X.0.0`              | `v2`                  | Rewrote SDK to support new **v2 API breaking changes**                                                                                        | Example — illustrative only                      |
| `Y.0.0`              | `v2`                  | No API change; refactored SDK methods to use Promises (**SDK-only breaking change**)                                                          | Example — illustrative only                      |

The `X.0.0` example row is trigger (1) above (API-driven). The `Y.0.0` example row is the worked
example of trigger (2) — same API, SDK-only breaking change — which is why this file states that
trigger explicitly instead of just restating SDK-SPEC.md §13 verbatim. (The lead's original example
numbered these `2.0.0` and `3.0.0`; they were relabelled when a real `2.0.0` was cut against
`/api/v1/`, so an example can't be mistaken for that release.)

**When adding a row for a real release:** set **Status** to `Shipped` — that word is reserved for
a release that's actually happened. State the _Change Type_ in the same style as the rows above:
name whether the break came from the API version or from the SDK's own contract, not just
"breaking change." Future language SDKs maintain their own copy of this table (their release
cadence differs from the TS SDK's), but the _policy_ above is identical for all of them.

## Recorded exceptions

A release that breaks the MAJOR rule above must be listed here with its reason, so the exception
is visible rather than silent.

- **`1.1.0` — `Customer.id` `number` → `string`, `Customer.address` added as required,
  `Product.productImage` `string[]` → `ProductImage[]` (decided 2026-09-24).** All three are
  SDK-only breaking type changes (trigger 2) shipped as a minor. Reason: they correct types that
  never matched the wire — the API always returned an opaque prefixed string id, so the declared
  `number` made `customers.retrieve()` uncallable with a real id, and product images were always
  objects — and `1.0.0` had only been out since 2026-09-10. The `CHANGELOG.md` entry carries upgrade
  notes for the compile errors this can cause. This does not loosen the rule for future releases.
  Shipped 2026-09-24; its row in the table above replaced the lead's illustrative `1.1.0` row.

## Release process

Releases are cut by [release-please](https://github.com/googleapis/release-please)
(`.github/workflows/release.yml`, config in `release-please-config.json`):

1. Merge PRs to `main` with Conventional Commit titles (squash merge, so the PR title is the
   commit). `fix:` → patch, `feat:` → minor, `feat!:` or a `BREAKING CHANGE:` footer → major.
   `docs:`, `chore:`, `ci:`, `test:` and `refactor:` don't trigger a release on their own.
2. release-please keeps one open `chore: release X.Y.Z` PR up to date. It bumps `package.json`,
   `package-lock.json` and `VERSION` in `src/index.ts`, and writes the `CHANGELOG.md` entry.
   The same workflow then adds this table's row for the new version (as `Shipped`) to that PR
   (`scripts/add-version-row.mjs`). Before merging, edit the row's Change Type and the changelog
   entry if the commit titles need more context.
3. Merging the release PR creates the `vX.Y.Z` tag and GitHub Release, then the same workflow
   runs every check and stages the package on npm.
4. A maintainer approves the staged version with 2FA (`npm stage approve <stage-id>`). Nothing
   reaches users before this step.

Pushing a `vX.Y.Z` tag by hand still works as a fallback and runs the same checks and staging.
The tagged commit must set the version in `package.json`, `.release-please-manifest.json` and
`VERSION` in `src/index.ts`, and add the `CHANGELOG.md` entry and this table's row. The
publish job refuses a tag that doesn't match the manifest, because release-please would otherwise
propose the same version again.

- Every release ships a `CHANGELOG.md` entry (Keep a Changelog format) that names the triggering
  change and links to the row added here.
- Published docs carry a version selector (SDK-SPEC.md §13).
- `v1` line starts at `1.0.0` (SDK-SPEC.md §13).
