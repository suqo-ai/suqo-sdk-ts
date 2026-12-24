# Examples

Runnable scripts against the real SUQO sandbox — not mocked. Each one is self-contained; copy
whichever one you need into your own project.

## Setup

1. Build the SDK once, from the repo root — the examples import `@suqo/sdk` the same way your own
   project would, which resolves to `dist/`:
   ```bash
   npm install
   npm run build
   ```
2. Use a sandbox key here (`su_test_key_...`, from your seller dashboard) — that's what these are
   built for. A live key (`su_key_...`) would work too (the SDK doesn't restrict either way), but
   there's no reason to point example code at real money.
3. Set `SUQO_API_KEY`, either inline per command, or once via a `.env` file in the repo root —
   every script loads it automatically (`dotenv`, already a dev dependency of this repo):
   ```
   SUQO_API_KEY=su_test_key_...
   ```
4. Run any script with [`tsx`](https://tsx.is) (already a dev dependency of this repo):
   ```bash
   npx tsx examples/quickstart.ts
   ```
   or, without a `.env` file, inline for one command:
   ```bash
   SUQO_API_KEY=su_test_key_... npx tsx examples/quickstart.ts
   ```

On Windows PowerShell, the inline form is `$env:SUQO_API_KEY = "su_test_key_..."` on its own line,
then run `npx tsx ...` separately — or just use a `.env` file, which works the same on every shell.

`.env` is already git-ignored at the repo root — nothing you put there gets committed.

## Be careful with the phone number and email you use

`subscriptions.ts` creates a real subscription, which sends real notifications:
**SMS** only with a live key (`su_key_...`); **email** in both sandbox and live, always.
`quickstart.ts` and `checkout-session.ts` open a checkout session without a customer, so they send
nothing to anyone.

- **Phone** — use the shared live test account **`9845976839`**, or increment from
  **`9000000000`** per run, so the same real number isn't repeatedly texted.
- **Email** — your own address to actually see it, or leave the placeholder if not.

Override via env vars (default `9000000000` / `jane@example.com`):

```bash
SUQO_TEST_PHONE=9000000000 SUQO_TEST_EMAIL=you@example.com npx tsx examples/subscriptions.ts
```

## Opt-in writes

Scripts are read-only unless you set the env var that opts into a write. These ones have real
effects, so read the script's header first:

| Env vars | Script | What happens |
| --- | --- | --- |
| `SUB_SELLER_REGISTER_EMAIL` + `SUB_SELLER_DOCUMENT` (file path) | `register-sub-seller.ts` | Creates a real sub-seller account and emails it an invitation; its KYC goes to review. Optional: `SUB_SELLER_PHONE`, `SUB_SELLER_LOGO`, `SUB_SELLER_BUSINESS_NAME`, `SUB_SELLER_CONTACT_NAME`, `SUB_SELLER_ADDRESS`, `SUB_SELLER_TAX_TYPE` (`pan`/`vat`), `SUB_SELLER_TAX_NUMBER`. An email already on SUQO becomes a consent request instead |
| `SUB_SELLER_CONSENT_EMAIL` | `register-sub-seller.ts` | Emails that business a one-time code |
| `SUB_SELLER_CONSENT_ID` + `SUB_SELLER_CODE` | `register-sub-seller.ts` | Adds the business once the code checks out |
| `SUQO_SUB_SELLER_ID` + `SUB_SELLER_KYC_DOCUMENT` | `register-sub-seller.ts` | Resubmits that sub-seller's KYC document (only after a rejection) |
| `SUQO_SUB_SELLER_ID` + `SUQO_BUYER_EMAIL` / `SUQO_BUYER_SMS` (`on`/`off`) | `sub-sellers.ts` | Turns buyer email/SMS on or off for your sales of that business |
| `BYOP_PAYMENT_METHOD_ID` + `BYOP_FEE` | `byop.ts` | Sets that method's processing fee (`clear` removes it) |
| `BYOP_PAYMENT_METHOD_ID` + `BYOP_ACTIVE` (`true`/`false`) | `byop.ts` | Turns that method on or off at checkout |
| `BYOP_ESEWA_METHOD_ID` + `ESEWA_PRODUCT_CODE` + `ESEWA_SECRET` (+ `ESEWA_INTENT_SECRET`) | `byop.ts` | **Replaces** your eSewa credentials and emails your company address |
| `SUQO_SUBSCRIPTION_ID` + `SUQO_TARGET_PBP_ID` + `SUQO_CHANGE_PLAN=apply` | `subscriptions.ts` | Moves that subscription onto that price: a downgrade applies at once, an upgrade opens a checkout for the buyer. Without `SUQO_CHANGE_PLAN=apply` it only previews, which changes nothing |
| `SUQO_SUBSCRIPTION_ID` + `SUQO_TARGET_PBP_ID` + `SUQO_CHANGE_PLAN=schedule` | `subscriptions.ts` | Books that plan change for the next billing date; nothing is charged now |
| `SUQO_SUBSCRIPTION_ID` + `SUQO_CHANGE_PLAN=unschedule` | `subscriptions.ts` | Cancels the plan change booked on that subscription |
| `SUQO_SUB_SELLER_ID` + `SUQO_MDR_TYPE` (`percent`/`fixed`) + `SUQO_MDR_VALUE`, or `SUQO_MDR_TYPE=clear` | `sub-sellers.ts` | Sets or clears your MDR on that business's BYOP payments |
| `SUQO_FEE_INVOICE_NUMBER` (+ `SUQO_RETURN_URL`) | `sub-sellers.ts` | Opens a checkout session for a sub-seller to pay that fee invoice of yours |
| `SUQO_WEBHOOK_ID` | `verify-webhook.ts` | Queues a signed test delivery to that webhook's endpoint |

Files you upload must have an extension that matches their content (`.pdf`, `.png`, `.jpg`,
`.webp`); the API checks the leading bytes.

## What's here

| Script                                       | Shows                                                                                     |
| -------------------------------------------- | ----------------------------------------------------------------------------------------- |
| [`quickstart.ts`](quickstart.ts)             | The full flow: list products → open a checkout session → verify its webhook. Start here.  |
| [`checkout-session.ts`](checkout-session.ts) | `checkoutSessions.create`/`retrieve`, and handling the rate limit.                        |
| [`list-products.ts`](list-products.ts)       | Browsing the catalog — works pre-KYC.                                                     |
| [`subscriptions.ts`](subscriptions.ts)       | `create` (legacy)/`cancel`/`updateBillingCycle`/`resume`/`renew` (including a renewal covered by credit); `changePreview`/`change` (now or booked for the next billing date) when `SUQO_SUBSCRIPTION_ID`/`SUQO_TARGET_PBP_ID` are set, and `cancelScheduledChange`. |
| [`byop.ts`](byop.ts)                         | `byop.listPaymentMethods`; `updatePaymentMethod` when `BYOP_PAYMENT_METHOD_ID`/`BYOP_ACTIVE` are set; `updateProcessingFee` when `BYOP_PAYMENT_METHOD_ID`/`BYOP_FEE` are set; `replaceCredentials` for eSewa (with the optional `intentMerchantSecret`) when `BYOP_ESEWA_METHOD_ID`/`ESEWA_PRODUCT_CODE`/`ESEWA_SECRET` are set. |
| [`list-fee-dues.ts`](list-fee-dues.ts)       | `feeDues.list` totals and `feeDues.autoPaging` — read-only.                                 |
| [`list-customers.ts`](list-customers.ts)     | `list`/`retrieve` — read-only (doesn't exercise `create`/`update`).                       |
| [`list-payouts.ts`](list-payouts.ts)         | `list`/`retrieve` — read-only.                                                            |
| [`sub-sellers.ts`](sub-sellers.ts)           | `subSellers.autoPaging`; `withAccount()` → `products.list`/`notificationSettings.retrieve` when `SUQO_SUB_SELLER_ID` is set; `notificationSettings.update` when `SUQO_BUYER_EMAIL`/`SUQO_BUYER_SMS` (`on`/`off`) are set too; `retrieveMdr`/`updateMdr` and `feeInvoices.autoPaging`; `feeInvoices.createCheckoutSession` when `SUQO_FEE_INVOICE_NUMBER` is set. |
| [`register-sub-seller.ts`](register-sub-seller.ts) | `subSellers.register` (multipart KYC upload), `requestConsent`/`verifyConsent` and `resubmitKyc` — each only when its env vars are set. Does nothing otherwise. |
| [`verify-webhook.ts`](verify-webhook.ts)     | Signature verification, including a tampered and a stale delivery. Makes no network call unless `SUQO_WEBHOOK_ID` is set, then queues a `webhooks.testDelivery` and prints its `deliveryId`. |

## What this doesn't cover

Real data will come back different every run, since it's pulled from _your_ sandbox account, not
a fixed demo dataset. Whichever data these print is genuinely yours.

For the full API surface (pagination, error handling, all constructor options), see
[`../docs/user/`](../docs/user/).

## Keeping examples complete

Every SDK method that calls an API route appears in at least one script here. A method that
writes runs only behind an env var, so a plain run stays read-only; list that env var in
[Opt-in writes](#opt-in-writes). A change that adds or changes a route adds or extends its
example in the same PR, and links the example from the resource's page in `docs/user/`.
