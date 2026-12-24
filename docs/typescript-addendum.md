# SUQO SDK — TypeScript (server-side) Addendum

Concrete build decisions for the **lead** implementation. This layers on
[`SDK-SPEC.md`](../specs/SDK-SPEC.md) (behaviour contract) and
[`openapi.yaml`](../specs/openapi.yaml) (wire contract). Where the general spec says
"the SDK MUST…", this file says *how*, in TypeScript.

Package name: `@suqo/sdk`. **Server-side only** — Node, not browsers.

---

## 1. Runtime & language targets

| Concern            | Decision                                                                 |
| ------------------ | ------------------------------------------------------------------------ |
| Node version floor | **Node 18+** (built-in global `fetch`, `crypto.timingSafeEqual`, Web Crypto). Drop-in for 20/22. |
| Module format      | Dual **ESM + CJS** via a build step; `"type": "module"` source, both outputs in `exports`. |
| Language           | **TypeScript 5.x**, `strict: true`. Ship `.d.ts`.                        |
| Target             | `ES2022`.                                                                |

Node 18 is the floor specifically so the HTTP client and HMAC can use built-ins
with zero runtime dependencies.

---

## 2. HTTP client

- **Built-in `fetch`** (undici under the hood in Node 18+). **No axios, no
  node-fetch** — zero HTTP dependencies.
- Keep-alive is on by default in undici; expose an optional custom
  `dispatcher`/agent for callers who tune pooling.
- **Timeout** via `AbortController` + `AbortSignal.timeout(ms)`; default 30_000 ms,
  overridable per-client and per-call.

---

## 3. Dependencies

- **Runtime: none.** HTTP = `fetch`; HMAC = `node:crypto`.
- **Dev only:** `typescript`, `tsup` (dual-format build), `vitest` (tests),
  `msw` or `nock` (mock server for contract tests), `@biomejs/biome` or
  `eslint` + `prettier` (lint/format), `openapi-typescript` (generate model types
  from `openapi.yaml`).

Keeping runtime deps at zero is a deliberate supply-chain and version-stability
choice.

---

## 4. Model generation

- Run `openapi-typescript openapi.yaml -o src/generated/schema.ts` to derive
  request/response **types** from the contract. Generated file is checked in and
  regenerated in CI; a diff means the hand-written surface is out of sync with the
  spec → fail CI.
- Hand-write the **ergonomic layer** (resource classes, client, errors, retry,
  pagination iterator, webhook verify). Only the *types* are generated; behaviour
  is authored.

---

## 5. Client construction & environment inference

```ts
import { SuqoClient } from "@suqo/sdk";

// Environment inferred purely from the key prefix — nothing else needed.
const suqo = new SuqoClient({ apiKey: process.env.SUQO_API_KEY! });

// su_test_key_… -> https://test-be.suqo.ai   (sandbox)
// su_key_…      -> https://be.suqo.ai         (live)
```

Constructor options:

```ts
interface SuqoClientOptions {
  apiKey: string;
  /** Optional explicit override. If set AND it disagrees with the key prefix,
   *  the constructor throws SuqoConfigError. Normally omit this. */
  baseUrl?: string;
  /** Per-client default; per-call override also allowed. Default 30_000. */
  timeout?: number;
  /** Read-retry tuning. Writes are never retried (see spec §8, §12). */
  maxRetries?: number;      // default 2 (reads only)
  /** Advanced: custom undici dispatcher for pool tuning. */
  dispatcher?: unknown;
}
```

Inference logic (authoritative order — test prefix first):

```ts
function resolveBaseUrl(apiKey: string, override?: string): string {
  const LIVE = "https://be.suqo.ai";
  const SANDBOX = "https://test-be.suqo.ai";

  let inferred: string;
  if (apiKey.startsWith("su_test_key_")) inferred = SANDBOX;
  else if (apiKey.startsWith("su_key_")) inferred = LIVE;
  else
    throw new SuqoConfigError(
      `Malformed SUQO API key: expected prefix "su_key_" (live) or ` +
        `"su_test_key_" (sandbox).`,
    );

  if (override && override !== inferred)
    throw new SuqoConfigError(
      `Environment mismatch: key implies ${inferred} but baseUrl was ` +
        `set to ${override}. Remove baseUrl or use a matching key.`,
    );

  return override ?? inferred;
}
```

`SuqoConfigError` is thrown **before any request** — the malformed-key and
mismatch cases are integration mistakes, surfaced like a syntax/config error, not
an HTTP failure.

The key is stored non-enumerably and redacted in `toJSON`/`util.inspect` so it
never lands in a log line.

---

## 6. Resource surface

```ts
suqo.products.list({ page?, pageSize? })                    // -> Page<Product>

suqo.checkoutSessions.create({ items, returnUrl, customerId? }) // -> CheckoutSessionResponse
suqo.checkoutSessions.retrieve(id)                          // -> CheckoutSession (open sessions only)

suqo.subscriptions.list({ page?, pageSize? })               // -> SubscriptionPage<Subscription> (+status counts)
suqo.subscriptions.retrieve(id)                             // -> Subscription
suqo.subscriptions.create({ pbpId, returnUrl, customer })   // -> CreateSubscriptionResponse (legacy)
suqo.subscriptions.cancel(id)                               // -> MessageResponse
suqo.subscriptions.resume(id)                               // -> MessageResponse
suqo.subscriptions.renew(subscriptionId)                    // -> SubscriptionRenewal (CheckoutSessionResponse | RenewalCoveredByCredit)
suqo.subscriptions.changePreview(id, { pbpId } | { name, amount, intervalType, intervalCount }, + prorationMode?) // -> PlanChangeQuote
suqo.subscriptions.change(id, { pbpId } | { name, amount, intervalType, intervalCount }, + prorationMode?)        // -> PlanChangeQuote
suqo.subscriptions.cancelScheduledChange(id)                // -> void (DELETE, 204)
suqo.subscriptions.updateBillingCycle({ subscriptionId, nextBillingCycle }) // -> MessageResponse

suqo.customers.list({ page?, pageSize? })                   // -> Page<Customer>
suqo.customers.retrieve(id)                                 // -> Customer
suqo.customers.create({ email, phone?, fullName?, address? }) // -> Customer
suqo.customers.update(id, { fullName?, email?, address? })  // -> Customer (PATCH)

suqo.webhooks.list()                                        // -> Webhook[]
suqo.webhooks.create(params)                                // -> Webhook
suqo.webhooks.retrieve(id)                                  // -> Webhook
suqo.webhooks.replace(id, params)                           // -> Webhook (PUT, full overwrite)
suqo.webhooks.update(id, params)                            // -> Webhook (PATCH, given fields only)
suqo.webhooks.delete(id)                                    // -> void
suqo.webhooks.retrieveSecret()                              // -> WebhookSecret
suqo.webhooks.testDelivery(id)                              // -> WebhookTestDelivery
suqo.webhooks.verify({ rawBody, signature, timestamp, secret, toleranceSec? }) // -> boolean, no network

suqo.payouts.create()                                       // -> Payout (no args)
suqo.payouts.list({ page?, pageSize? })                     // -> Page<Payout>
suqo.payouts.retrieve(payoutId)                             // -> Payout
suqo.bankAccounts.list()                                    // -> BankAccount[] (unpaginated)
suqo.bankAccounts.create(params)                            // -> BankAccount (unverified)
suqo.bankAccounts.retrieve(id)                              // -> BankAccount (id: "bnkac_…" string)
suqo.bankAccounts.sendOtp(id)                               // -> void (emails the code)
suqo.bankAccounts.update(id, { code, ...details })          // -> BankAccount (PATCH, verifies)
suqo.bankAccounts.delete(id)                                // -> void
suqo.byop.listPaymentMethods()                              // -> PaymentMethod[] (unpaginated)
suqo.byop.updatePaymentMethod(paymentMethodId, { isActive })     // -> PaymentMethod (PATCH, on/off at checkout)
suqo.byop.replaceCredentials(paymentMethodId, credentials)     // -> void (PATCH, replaces full set)
suqo.byop.updateProcessingFee(paymentMethodId, { processingFee })     // -> ByopFee (PATCH, null clears)
suqo.subSellers.list({ page?, pageSize? })                  // -> Page<SubSeller>
suqo.subSellers.register(params)                            // -> SubSellerRegistration (multipart; created | consent_requested)
suqo.subSellers.requestConsent(email)                       // -> SubSellerConsent
suqo.subSellers.verifyConsent(consentId, { code })          // -> SubSeller
suqo.subSellers.resubmitKyc(subSellerId, params)            // -> SubSeller (multipart PATCH)
suqo.subSellers.retrieveMdr(subSellerId)                    // -> SubSellerMdr
suqo.subSellers.updateMdr(subSellerId, { mdrType?, mdrValue? }) // -> SubSellerMdr (PATCH, both null clears)
suqo.feeInvoices.list({ page?, pageSize? })                 // -> Page<FeeInvoice>
suqo.feeInvoices.createCheckoutSession(number, { returnUrl }) // -> FeeInvoiceCheckoutSession (POST, sub-seller pays you)
suqo.feeDues.list({ page?, pageSize?, status?, dateFrom?, dateTo? }) // -> FeeDuePage (Page<FeeDue> & { totals })
suqo.withAccount(subSellerId)                               // -> SuqoClient sending Suqo-Account
suqo.withAccount(id).notificationSettings.retrieve()        // -> NotificationSettings
suqo.withAccount(id).notificationSettings.update(params)    // -> NotificationSettings (PATCH)

// Every paginated list() also has autoPaging(params?) — see §7.
```

- Every method that puts an id in the path rejects `""`, `"."` and `".."` with
  `SuqoConfigError` before any request; the webhook methods also reject
  `"secret"`, which would hit the signing-secret route. `bankAccounts` ids are
  integers: anything but a positive safe integer throws `SuqoConfigError`.
- Writes (`POST`, `PATCH`, `PUT`, `DELETE`) are never retried automatically;
  reads are (spec §8).
- Wire enums (`intervalType`, `vatType`, `Product.type`,
  `CheckoutSession.sessionType`, `reason`, `prorationMode`, `SubSellerMdr.mdrType`,
  `FeeInvoice.mode`/`status`, `FeeDue.status`, `Payout.status`) are typed as their known values **or** any
  string, so a value the API adds later still decodes. Their aliases stay
  internal (`src/models/wireEnums.ts`), not exported.
- A nullable or non-required wire field decodes to `null` when the API omits
  it, never `undefined`.
- `subscriptions.renew()` resolves a union: the checkout link (201), or
  `RenewalCoveredByCredit` (200, `code: "covered_by_credit"`) when renewal credit
  pays the whole renewal. Narrow with `"checkoutUrl" in result`.

- Method args are **camelCase**; the client maps to the API's snake_case
  (`pbpId` → `pbp_id`, `nextBillingCycle` → `next_billing_cycle`) at the
  serialization boundary. Callers never see snake_case.
- `create`'s `customer` field is `client` on the wire (`specs/openapi.yaml`
  `CreateSubscriptionRequest.client`) — renamed here because `client` already
  names the SDK object itself. Same rename applies reading a subscription back:
  its embedded record is typed `SubscriptionCustomer`, not `ClientRead`. Only
  the root key is renamed; nested fields keep their wire names as-is
  (SDK Naming Map v1.1, Customer boundary).
- Every `*Request` schema on the wire (`CreateSubscriptionRequest`,
  `UpdateBillingCycleRequest`) is a `*Params` type on the SDK surface
  (`CreateSubscriptionParams`, `UpdateBillingCycleParams`) — "Request" reads as
  an HTTP request object, which it isn't.
- The `Message` wire schema (`cancel`/`updateBillingCycle`'s `{ message: string
  }` response) is typed `MessageResponse` on the surface — `Message` would
  collide with `SuqoError.message`.
- Every path is built with the **trailing slash** baked in; query strings append
  after it.
- **Decimal fields stay `string`** in all types (`price`, `amount`,
  `total_subscribers`). Never `number`. Documented at each field.

---

## 7. Pagination

```ts
const page = await suqo.subscriptions.list({ pageSize: 50 });
page.results;              // Subscription[]
page.count;                // number
page.activeSubscriptions;  // extended count (subscriptions list only)

// Auto-iterate every page, following `next` until null:
for await (const sub of suqo.subscriptions.autoPaging({ pageSize: 100 })) {
  // sub: Subscription
}
```

`autoPaging` returns an `AsyncIterableIterator`; it stops when `next` is
`null`. (Internally it's powered by `pagination.ts`'s `listAll()` generator —
that name stays internal; `autoPaging` is what the resource method exposes,
per SDK Naming Map v1.1 §04.)

---

## 8. Errors

```ts
import {
  SuqoError, SuqoConfigError, AuthenticationError, KycRequiredError,
  PermissionDeniedError, ValidationError, NotFoundError, RateLimitError,
  ServerError, NetworkError,
} from "@suqo/sdk";

try {
  await suqo.checkoutSessions.create({ /* … */ });
} catch (e) {
  if (e instanceof ValidationError) {
    e.fieldErrors;   // Record<string, string[]>  (empty for a `detail` or bare-list 400)
    e.message;       // populated when the 400 was `{ detail: … }` or `["msg", …]`
  } else if (e instanceof KycRequiredError) {
    e.kycStatus;     // the KYC status string (403 whose body has `status_code`)
  } else if (e instanceof PermissionDeniedError) {
    // any other 403 (`detail` alone)
  } else if (e instanceof RateLimitError) {
    e.retryAfter;    // milliseconds, from Retry-After or the wait written in `detail` (max 60 s)
  }
}
```

All extend `SuqoError` (`status`, `rawBody`, `message`). The mapper decides by
the body, never the status alone: it accepts the field-keyed, `detail` and
bare-list 400 shapes and both 403 shapes, and always yields a typed class, so
`instanceof` checks are reliable regardless of wire shape (spec §7).
`PermissionDeniedError`, not `PermissionError`, because the latter is a Python
builtin and names must match across ports (Naming Map R2).

---

## 9. Webhook verification

```ts
import { SuqoClient } from "@suqo/sdk";

// Express: mount express.raw() on the webhook route so req.body is a Buffer.
app.post("/hooks/suqo", express.raw({ type: "application/json" }), (req, res) => {
  const ok = suqo.webhooks.verify({
    rawBody: req.body,                        // Buffer — raw bytes, NOT parsed
    signature: req.header("X-SUQO-Signature")!,
    timestamp: req.header("X-SUQO-Timestamp")!,
    secret: process.env.SUQO_WEBHOOK_SECRET!, // whsec_…
    toleranceSec: 300,                        // reject older than ~5 min
  });
  if (!ok) return res.sendStatus(400);
  res.sendStatus(200);                        // ack fast; process async
  // enqueue for async handling here
});
```

Implementation uses `crypto.createHmac("sha256", secret)`, feeds
`` `${timestamp}.` `` then the raw body buffer, compares with
`crypto.timingSafeEqual` after a length check. TSDoc calls out the JSON
body-parser trap explicitly.

`verify` makes **no** network call. `amount` in event payloads is typed `string`.

---

## 10. Package layout

```
@suqo/sdk
├── src/
│   ├── client.ts            # SuqoClient, construction, env inference
│   ├── http.ts              # fetch wrapper: auth header, trailing slash, timeout, retry
│   ├── errors.ts            # SuqoError hierarchy + response→error mapper
│   ├── pagination.ts        # page envelope + listAll async iterator
│   ├── resources/
│   │   ├── products.ts
│   │   ├── subscriptions.ts
│   │   └── customers.ts     # stub methods (spec §11)
│   ├── webhooks.ts          # verify()
│   ├── generated/schema.ts  # openapi-typescript output (checked in)
│   └── index.ts             # public exports
├── docs/
│   ├── rate-limiting.md      # Planned stub (spec §10)
│   └── idempotency.md        # Planned stub (spec §12)
├── test/                     # vitest: unit + contract-against-mock
├── openapi.yaml              # copy/symlink of the source contract
├── package.json              # exports: ESM+CJS, types; engines.node >=18
├── tsconfig.json             # strict, ES2022
├── CHANGELOG.md              # starts 1.0.0
└── README.md                 # server-side-only warning up top
```

---

## 11. Testing (TypeScript specifics)

- **vitest** for unit + contract suites.
- **Contract tests:** stand up a mock from `openapi.yaml` (msw/nock) and assert
  the SDK's outgoing requests (path incl. trailing slash, Bearer header,
  snake_case body) and its decoding of spec-shaped responses.
- **Must-cover units:**
  - prefix→env: `su_test_key_`→sandbox, `su_key_`→live, malformed→`SuqoConfigError`,
    override-conflict→`SuqoConfigError`.
  - trailing slash present on every built URL, including with query params.
  - error mapper: field-keyed 400 → `ValidationError.fieldErrors`; `detail` 400 →
    `ValidationError.message`; 401/403-kyc/404/5xx → correct classes.
  - decimal strings never become `number`.
  - `listAll` follows `next` and stops at `null`.
  - webhook verify: valid, tampered body, stale timestamp, and the
    parsed-then-reserialized-body failure.
  - writes are not auto-retried; reads are.
  - key never appears in `inspect`/`toJSON` output.

---

## 12. Publishing & versioning

- Published to **npm** as `@suqo/sdk`, public.
- **SemVer**, major tracks API `v1` (see spec §13). First release `1.0.0`.
- Tagged release → CI runs the matrix (Node 18/20/22), builds dual-format,
  regenerates types from `openapi.yaml` (diff must be clean), publishes with
  provenance.
- `CHANGELOG.md` entry required per release.
