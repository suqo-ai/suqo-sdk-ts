# Sub-sellers

> **Runnable examples:** [`examples/sub-sellers.ts`](../../examples/sub-sellers.ts) (list, `withAccount()`, notification settings) and [`examples/register-sub-seller.ts`](../../examples/register-sub-seller.ts) (register, consent, KYC resubmission).

A sub-seller is a business your account acts for. You add it, by registering it or by getting its consent if it's already on SUQO. Then you act as it: a `withAccount()` client sends its id as the `Suqo-Account` header, so every call runs as that business.

Your own account must be KYC-verified to manage sub-sellers (`KycRequiredError` otherwise).

## Acting as a sub-seller

```ts
const shop = suqo.withAccount("usr_Ab12Cd34Ef56Gh78"); // a new client; `suqo` is unchanged
shop.account; // "usr_Ab12Cd34Ef56Gh78"

await shop.products.list();                  // that business's catalog
await shop.checkoutSessions.create({ ... }); // a session that pays that business
```

Every resource works through `shop` the same way it does on `suqo`. The only exception is `shop.subSellers`, described below.

- **Customers, webhooks, payouts and bank accounts stay separate for each parent.** The customers and webhooks you create while acting for a business are yours alone. Another parent of the same business doesn't see them, and neither does the business.
- **Billing calls need the sub-seller's KYC.** Until SUQO approves it (`kyc.status === "KYC_VERIFIED"`), they throw `KycRequiredError`.
- **The id must be one of your active sub-sellers.** Otherwise every call throws `PermissionDeniedError` ("No access to this account."). Unknown, not yours and deactivated ids all get this same answer.
- `withAccount("")`, or an id with whitespace, throws `SuqoConfigError`. You can also pass `account` to the constructor: `new SuqoClient({ apiKey, account })`.

## Managing your sub-sellers

`suqo.subSellers` manages _your own_ sub-sellers. The API refuses these calls with a `Suqo-Account` header, so on a `withAccount()` client they throw `SuqoConfigError` before any request is sent.

| Method                                  | HTTP                                     | Notes                                                                                                       |
| --------------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `list(params?)` / `autoPaging(params?)` | `GET /sub-sellers/`                      | Active ones, newest first. Paginated                                                                        |
| `register(params)`                      | `POST /sub-sellers/registration/`        | Creates the account and submits its KYC in one `multipart/form-data` call. See [Registering](#registering)  |
| `requestConsent(email)`                 | `POST /sub-sellers/registration/`        | For a business already on SUQO. See [Adding a business already on SUQO](#adding-a-business-already-on-suqo) |
| `verifyConsent(consentId, { code })`    | `POST /sub-sellers/consent/{id}/verify/` | Adds the business; resolves the `SubSeller`                                                                 |
| `resubmitKyc(subSellerId, params)`      | `PATCH /sub-sellers/{id}/kyc/`           | Only the fields you pass. See [KYC](#kyc)                                                                   |
| `retrieveMdr(subSellerId)`              | `GET /sub-sellers/{id}/mdr/`             | Your MDR on its BYOP payments. See [Your MDR and fee invoices](#your-mdr-and-fee-invoices)                  |
| `updateMdr(subSellerId, params)`        | `PATCH /sub-sellers/{id}/mdr/`           | Sets or clears your MDR; only the fields you pass                                                           |

A `SubSeller` is `{ id, email, legalBusinessName, kyc: { status, rejectionReason, resubmittedAt, verifiedAt }, createdAt }`. Pass its `id` to `withAccount()`.

## Registering

```ts
import { readFile } from "node:fs/promises";

const res = await suqo.subSellers.register({
  email: "shop@example.com",
  phone: "9812345678", // optional
  legalBusinessName: "Example Traders Pvt. Ltd.",
  contactPersonName: "Sita Sharma",
  businessAddress: "Kathmandu",
  taxDocumentType: "pan", // or "vat"; optional, but see "Tax document" below
  number: "123456789", // at least 9 characters; required when taxDocumentType is set
  registrationDocument: { filename: "pan.pdf", content: await readFile("pan.pdf") },
  businessLogo: { filename: "logo.png", content: await readFile("logo.png") }, // optional
});

if (res.result === "created") {
  res.subSeller.kyc.status; // "KYC_VERIFICATION_PENDING"
} else {
  // "consent_requested": the email is already on SUQO, so nothing was created and the KYC was ignored
  res.consentId; // finish with verifyConsent()
}
```

- **Files.** Pass a file as a `File`, whose `name` is used, or as `{ filename, content }` where `content` is a `Blob`, `ArrayBuffer` or `Uint8Array` (a Node `Buffer` works). The extension must match the content, because the API checks the file's leading bytes. `registrationDocument` can be a PDF, PNG, JPEG or WebP. Each file is capped at 20 MB. A `Blob` with no filename throws `SuqoConfigError`.
- **Tax document.** `taxDocumentType` and `number` are optional, and `number` is required once `taxDocumentType` is set. Without them the registration still succeeds, but the KYC starts at `KYC_INCOMPLETE` rather than `KYC_VERIFICATION_PENDING`, and the business can't be billed until you send both through `resubmitKyc()`.
- **What happens next.** The new account starts at `KYC_VERIFICATION_PENDING`, and the business is emailed an invitation to set a password.
- **Errors.** A rejected field throws `ValidationError`, and its `fieldErrors` keys are the snake_case wire names, for example `err.fieldErrors.legal_business_name`. If you already act for the business, the error is on `fieldErrors.email`.
- **Rate limit and retries.** Registration is rate-limited to 10 an hour per account by default, shared with `requestConsent()` and `resubmitKyc()`, and throws `RateLimitError` over the limit. It is never retried.

## Adding a business already on SUQO

```ts
const { consentId } = await suqo.subSellers.requestConsent("owner@business.example");
// The business receives a one-time code by email and gives it to you.
const subSeller = await suqo.subSellers.verifyConsent(consentId, { code: "123456" });
const shop = suqo.withAccount(subSeller.id);
```

- **The answer to `requestConsent()` never says whether a code went out.** You get the same answer either way.
- **If the email isn't on SUQO,** `requestConsent()` throws `ValidationError` for the missing KYC fields, because the API treats the call as a registration. Use `register()` instead.
- **Each consent allows 5 wrong tries and lasts 10 minutes.** Any failure (a wrong, expired or reused code, or an unknown `consentId`) throws the same `ValidationError`, on `fieldErrors.code`.
- **Rate limit.** `verifyConsent()` is limited per account: 20 an hour by default (be-suqo's `THROTTLE_RATE_SUB_SELLER_CONSENT`; Swagger doesn't publish the figure).

## KYC

`kyc.status` is one of:

- `KYC_VERIFICATION_PENDING`: under review.
- `KYC_VERIFIED`: approved.
- `KYC_RE_VERIFICATION`: rejected. `kyc.rejectionReason` says why, in plain text.
- `KYC_INCOMPLETE`: details are missing.

**On the sandbox** nobody reviews KYC, so a submitted KYC shows `KYC_VERIFIED` straight away, with `kyc.verifiedAt` still `null`. Nothing is stored: the `kyc.status_changed` event for the submission still carries `KYC_VERIFICATION_PENDING`, and on live the status stays `KYC_VERIFICATION_PENDING` until SUQO reviews it. Don't treat a sandbox `KYC_VERIFIED` as proof the KYC will pass on live.

To hear about a change instead of polling `list()`, register a webhook for `kyc.status_changed`. It fires each time the KYC of your account, or of a sub-seller whose KYC you submitted (through `register()` or `resubmitKyc()`), is submitted, approved or rejected. Other parents of the same business get nothing, and a KYC the business submits from its own dashboard reaches no parent. `account_id` says which business it is:

```ts
await suqo.webhooks.create({ event: "kyc.status_changed", endpointUrl: "https://example.com/suqo/webhooks" });

// In your handler, after webhooks.verify():
const event = JSON.parse(rawBody) as WebhookEvent;
if (event.event === "kyc.status_changed" && event.current_status === "KYC_RE_VERIFICATION") {
  // event.account_id is the sub-seller's id; event.rejection_reason says why
}
```

To resubmit after a rejection:

```ts
await suqo.subSellers.resubmitKyc(subSeller.id, {
  registrationDocument: { filename: "pan.pdf", content: await readFile("pan-clear.pdf") },
});
```

- **When it works.** Resubmitting only works while the status is `KYC_RE_VERIFICATION` or `KYC_INCOMPLETE`. Otherwise it throws `ValidationError`. On success the status moves back to `KYC_VERIFICATION_PENDING`, and from then on only your account gets that business's KYC notices and `kyc.status_changed` events.
- **At least one field.** An empty `params` throws `SuqoConfigError` before any request.
- **Not your sub-seller.** An id that isn't one of your active sub-sellers throws `NotFoundError`.

## Buyer notifications for a sub-seller

By default SUQO emails buyers about the sales you make for a sub-seller. You can turn those emails off, per sub-seller, through a `withAccount()` client:

```ts
const shop = suqo.withAccount(subSeller.id);
await shop.notificationSettings.retrieve();
// { buyerEmailNotificationsEnabled: true }
await shop.notificationSettings.update({ buyerEmailNotificationsEnabled: false });
```

- **Only your own sales.** The setting covers only the sales you make for that business. The business's own dashboard switches still cover its direct sales.
- **On by default.** Buyer emails stay on until you turn them off.
- **The SMS switch is deprecated.** The API no longer has it, so `buyerSmsNotificationsEnabled` reads `undefined`, and sending it to `update()` changes nothing and logs a warning once. It will be removed in the next major version.
- **Needs an account.** On a client without one, both methods throw `SuqoConfigError`.
- **Needs the sub-seller's KYC.** If the sub-seller isn't KYC-verified, both methods throw `KycRequiredError`.

## Your MDR and fee invoices

You can set an MDR (merchant discount rate) on a sub-seller's BYOP payments made through your account, on top of SUQO's platform fee. The sub-seller then pays you both, on one monthly invoice, and you pay SUQO the platform fee.

```ts
await suqo.subSellers.updateMdr(subSeller.id, { mdrType: "percent", mdrValue: "2.50" });
await suqo.subSellers.retrieveMdr(subSeller.id); // { mdrType: "percent", mdrValue: "2.50" }
await suqo.subSellers.updateMdr(subSeller.id, { mdrType: null, mdrValue: null }); // no MDR

for await (const invoice of suqo.feeInvoices.autoPaging()) {
  invoice.number;  // "SQ-FI-000123"
  invoice.issuer;  // your own usr_… id, or "suqo"
  invoice.payer;   // the sub-seller's usr_… id, or yours on SUQO's invoice to you
  invoice.status;  // "open" | "paid"
  invoice.payUrl;  // a link the sub-seller pays it with, or null
}
```

- **Percent or fixed.** `mdrType` is `percent` or `fixed` (NPR per payment), whatever type SUQO's platform fee is. To change the type, send `mdrValue` too: the saved value isn't converted.
- **Both or neither.** `updateMdr()` is a partial update (`PATCH`): it sends only the fields you pass, so you can change just `mdrValue` once a type is set. The saved MDR must have both set, or both `null`. Leaving only one set, or a percent over 100, is a `ValidationError` under `fieldErrors.non_field_errors`; a negative value is `fieldErrors.mdr_value`. Passing neither throws `SuqoConfigError`. `mdrValue` is a decimal string.
- **Later payments only.** A change applies to payments made after it; fees already recorded keep the MDR they were taken with.
- **Invoices.** `feeInvoices.list()` returns the invoices you issued and SUQO's own on your sub-seller links, newest period first. Yours cover the platform fee plus your MDR; SUQO's for those same payments is the platform fee, and you are its `payer`. Payments with no MDR stay between SUQO and the sub-seller. Amounts are decimal strings with three places; `period` is the first day of the month the fees were taken in. Follow them with the `invoice.issued` and `invoice.paid` [webhooks](webhooks.md#event-payloads).
- **Pay link.** `payUrl` lets the sub-seller pay without logging in, and works until the invoice is paid. Anyone holding it can open it, so send it only to that business. It's `null` when it wouldn't work: SUQO's own invoice, one that is paid, test-mode or under NPR 50, a deactivated sub-seller, or when you have no verified payment method of your own ([BYOP](byop.md)).
- **Your own account only.** Like the other `subSellers` methods, these and `feeInvoices` throw `SuqoConfigError` on a `withAccount()` client (the API refuses the `Suqo-Account` header), and need your own KYC verified (`KycRequiredError`). A sub-seller listing with its own key gets an empty list: only the parent can list these invoices today. It can see what it owes, per payment, with [`feeDues.list()`](fee-dues.md).

### Taking the payment in your own app

To have a sub-seller pay one of your invoices from your own app, open a checkout for it and redirect the sub-seller there:

```ts
const session = await suqo.feeInvoices.createCheckoutSession("SQ-FI-000123", {
  returnUrl: "https://erp.example.com/invoices/done",
});
session.checkoutUrl; // redirect the sub-seller here right away
session.expiresAt;   // 10 minutes after the session was opened
```

- **The number** is the invoice's `number`, also `invoice_id` on the `invoice.issued` webhook.
- **Paid in full, to you.** The money goes to your own payment accounts, and the sub-seller is already set as the customer.
- **Short-lived.** Calling again returns the same session while it is open and unpaid. To send a link instead, use `payUrl`.
- **`returnUrl` is not proof of payment.** Wait for the `invoice.paid` [webhook](webhooks.md#event-payloads). If the sub-seller opens the same session from its invoice email or dashboard before paying, your `returnUrl` is dropped.
- **Errors.** `NotFoundError` unless it's an open live-mode invoice you issued to an active sub-seller. `ValidationError` on `fieldErrors.return_url` for a bad URL; otherwise its `message` says why the invoice can't be paid now: it can't be paid online, its payment is being recorded, or a payment is in progress. For that last one, `err.rawBody` carries `retry_at`, when to try again.
- **Rate limit.** Shares `checkoutSessions.create()`'s [limit](rate-limiting.md). A write, so never retried automatically.
