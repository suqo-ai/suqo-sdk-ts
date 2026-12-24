# @suqo/sdk

Server-side TypeScript SDK for the SUQO subscription management platform. Lets platform sellers integrate customers, subscriptions, and payments into their own apps without building raw API calls by hand.

> **Server-side only.** This SDK uses your full-access API key and must never be bundled into browser code.

## Install

```bash
npm install @suqo/sdk
```

## Quickstart

```ts
import { SuqoClient } from "@suqo/sdk";

// The key's prefix tells the SDK which environment to talk to — nothing else to configure.
const suqo = new SuqoClient({ apiKey: process.env.SUQO_API_KEY! });

const page = await suqo.products.list();
console.log(page.results);
```

See [`authentication.md`](docs/user/authentication.md) for how the API key determines sandbox vs. live, and every topic below for the rest of the surface.

### Sub-sellers

Register a business you act for, then run any call as it with `withAccount()`. That sends its id as the `Suqo-Account` header:

```ts
import { readFile } from "node:fs/promises";

const res = await suqo.subSellers.register({
  email: "shop@example.com",
  legalBusinessName: "Example Traders Pvt. Ltd.",
  contactPersonName: "Sita Sharma",
  businessAddress: "Kathmandu",
  taxDocumentType: "pan",
  number: "123456789",
  registrationDocument: { filename: "pan.pdf", content: await readFile("pan.pdf") },
});

if (res.result === "created") {
  const shop = suqo.withAccount(res.subSeller.id);
  await shop.products.list(); // that business's catalog, once its KYC is approved
}
```

If the email is already on SUQO, `register()` asks the business for consent instead: finish with `subSellers.verifyConsent()`. See [`sub-sellers.md`](docs/user/sub-sellers.md).

Set your MDR on a sub-seller's BYOP payments, and follow the monthly fee invoices:

```ts
await suqo.subSellers.updateMdr(subSellerId, { mdrType: "percent", mdrValue: "2.50" });
const invoices = await suqo.feeInvoices.list();
// Have the sub-seller pay one of yours: redirect it to checkoutUrl
const { checkoutUrl } = await suqo.feeInvoices.createCheckoutSession("SQ-FI-000123", { returnUrl });
```

### Fee dues

See the fee on each of your BYOP payments, and what you still owe:

```ts
const { totals, results } = await suqo.feeDues.list();
totals.platform.dueNow; // "120.000", owed to SUQO now
results[0]?.parent;     // null: paid to SUQO. Otherwise the parent you pay
```

See [`fee-dues.md`](docs/user/fee-dues.md).

### Plan changes

Move a subscription to another price now, or book the switch for its next billing date:

```ts
await suqo.subscriptions.change(subscriptionId, { pbpId: "pbp_…", prorationMode: "next_billing_date" });
await suqo.subscriptions.cancelScheduledChange(subscriptionId); // changed your mind
```

See [`subscriptions.md`](docs/user/subscriptions.md#changing-the-plan).

## Docs

| Topic                     | Doc                                                                   |
| ------------------------- | ---------------------------------------------------------------------- |
| Examples                  | [`examples/`](examples/) — runnable scripts against your own sandbox |
| Authentication            | [`authentication.md`](docs/user/authentication.md)                   |
| Products                  | [`products.md`](docs/user/products.md)                               |
| Checkout sessions         | [`checkout-sessions.md`](docs/user/checkout-sessions.md)             |
| Subscriptions             | [`subscriptions.md`](docs/user/subscriptions.md)                     |
| Customers                 | [`customers.md`](docs/user/customers.md)                             |
| Payouts and bank accounts | [`payouts.md`](docs/user/payouts.md)                                 |
| Webhooks                  | [`webhooks.md`](docs/user/webhooks.md)                               |
| BYOP (own payment gateway) | [`byop.md`](docs/user/byop.md)                                      |
| Sub-sellers               | [`sub-sellers.md`](docs/user/sub-sellers.md)                         |
| Your MDR and fee invoices | [`sub-sellers.md`](docs/user/sub-sellers.md#your-mdr-and-fee-invoices) |
| Fee dues (what you owe)   | [`fee-dues.md`](docs/user/fee-dues.md)                               |
| Pagination                | [`pagination.md`](docs/user/pagination.md)                           |
| Errors                    | [`errors.md`](docs/user/errors.md)                                   |
| Rate limiting             | [`rate-limiting.md`](docs/user/rate-limiting.md)                     |
| Idempotency _(planned)_   | [`idempotency.md`](docs/user/idempotency.md)                         |

Every exported class and method also carries inline TSDoc — your editor will show it on hover without needing to open these files.

## What's included

- **Dual build** — ESM + CommonJS + `.d.ts` via [`tsup`](https://tsup.egoist.dev) (`dist/index.js`, `index.cjs`, `index.d.ts`).
- **Strict TypeScript** — `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`.
- **Tests** — [`vitest`](https://vitest.dev), including contract tests run against a mock server built from the same OpenAPI contract the SDK implements.
- **Lint/format** — ESLint (`no-explicit-any: error`) + Prettier.
- **Publish-ready** — `exports` map (import/require/types), `sideEffects: false`, `files: ["dist"]`, `engines.node >=18`, `prepublishOnly` gate.

## Scripts

```bash
npm install
npm run build      # → dist/ (esm + cjs + d.ts)
npm run typecheck  # tsc --noEmit
npm test           # vitest
npm run lint
npm run format
```

## License

MIT — see [`LICENSE`](LICENSE).
