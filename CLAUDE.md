# Claude Instructions — `@suqo/sdk` (TypeScript)

## Every API route change ships complete

When a change adds or changes an SDK method that calls an `/api/v1` route (a new resource, a new
method, or a changed request/response shape), the same PR must include all of these:

1. **Source.** The resource method, its model and params types (exported from `src/index.ts`),
   and the wire mapping (snake_case ↔ camelCase).
2. **Tests.** Unit tests in `test/resources/`, contract handlers and tests in `test/contract/`,
   and a root-export type check in `test/index.test.ts`.
3. **Example.** Every new or changed method is called from a script in `examples/`. Extend the
   resource's existing script, or add a new one for a new resource.
   - A write runs only behind an env var, so a plain run stays read-only.
   - Each such env var is listed in `examples/README.md` under *Opt-in writes*, and the script is
     added to the *What's here* table.
   - The script's header comment shows the exact command to run each step.
4. **Docs.**
   - The resource's page in `docs/user/` covers the method and links its example. A new resource
     gets a new page.
   - The method list in `docs/typescript-addendum.md` is updated.
   - The README gets a docs-table row, plus a quick-start section for a new resource.
   - `docs/user/rate-limiting.md` is updated if the route is throttled.
5. **CHANGELOG.** An `[Unreleased]` entry with *Added* / *Changed* / *Deprecated* / *Docs* as
   they apply, and *Not yet exposed* for routes deliberately left out.

A route the SDK leaves out goes under *Not yet exposed* in the CHANGELOG, with the reason.

## Checks

Run `sh hooks/pre-push` before pushing. It runs typecheck, tests, lint, build and
`typecheck:examples`, and all of them must pass. Run `npm run build` before `typecheck:examples`,
because the examples import from `dist/`.

## Don't touch

- The `version` field in `package.json`. Releases set it.
- `.github/workflows/`.
- `specs/openapi.yaml` and `src/generated/`, unless the task is regenerating them.
