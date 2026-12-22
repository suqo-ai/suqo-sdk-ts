# BYOP (bring your own payment)

> **Runnable example:** [`examples/byop.ts`](../../examples/byop.ts) — list methods, turn one on or off, set a fee, and save eSewa credentials (with the optional `intentMerchantSecret`).

`suqo.byop` lets an account collect payments on its **own** gateway accounts (eSewa, Khalti, NPS, connectIPS, Fonepay) instead of Suqo's. Suqo switches an account to BYOP — the API can't. Until then `updatePaymentMethod()`, `replaceCredentials()` and `updateProcessingFee()` throw `PermissionDeniedError` ("Your own payment account isn't enabled."); `listPaymentMethods()` still works.

## List payment methods

```ts
const methods = await suqo.byop.listPaymentMethods(); // every method, hidden ones included; not paginated
const esewa = methods.find((m) => m.paymentType === 'esewa')!;
```

Each `PaymentMethod` carries `paymentTypeId` (the id the calls below take), `isActive` (on or off at checkout), `fee` (a decimal string, or `null` for Khalti/NPS/cash), `isConfigured` and `isVerified`. Reordering stays on the dashboard.

## Replace credentials

```ts
await suqo.byop.replaceCredentials(esewa.paymentTypeId, {
  paymentType: 'esewa', // the method's paymentType — lets TypeScript check the fields; not sent
  productCode: 'EPAYTEST',
  merchantSecret: process.env.ESEWA_SECRET!,
});
```

- **Send the full set every time** — it replaces what is stored. Write keys in camelCase (`merchantSecret`); the SDK sends them snake_case (`merchant_secret`), and a snake_case key throws `SuqoConfigError`.
- **Every field below is required for its gateway, and none can be empty** — except eSewa's optional `intentMerchantSecret`. TypeScript flags a missing or misspelled field at compile time; at runtime the API checks the set and a refused one is a `ValidationError`. A gateway not listed here is sent as is at runtime; TypeScript needs a cast (`as unknown as ByopCredentials`) until the SDK adds it.
- Fields per gateway:

  | Gateway (`paymentType`)       | Fields                                                                                              |
  | ----------------------------- | --------------------------------------------------------------------------------------------------- |
  | `esewa`                       | `productCode`, `merchantSecret`; optional `intentMerchantSecret` (your Intent access key — turns on eSewa mobile payments; left out, mobile buyers get the web form) |
  | `khalti`                      | `merchantSecret`                                                                                    |
  | `nps`                         | `merchantId`, `merchantName`, `apiUsername`, `apiPassword`, `merchantSecret`, `isWebhooksUrlSet: true` |
  | `connectips`                  | `merchantId`, `appId`, `appName`, `appPassword`, `pfx` (base64), `pfxPassword`, `isResponseUrlConfirmation: true` |
  | `fonepay-checkout`            | `username`, `password`, `privateKey` (base64), `terminalId`                                        |

  Text and secret values are capped at 500 characters; files are base64 strings under 2.5 MB; checkbox fields confirm you've set that up on your gateway account and must be `true`.
- Credentials are **never returned**. The API checks them in the background — call `listPaymentMethods()` later and read `isVerified` (`true` accepted, `false` refused, `null` not checked yet).
- Replacing saved credentials emails your company address.
- A `ValidationError` keyed on a field never echoes the value you sent. Its `fieldErrors` keys are the snake_case wire names: send `merchantSecret`, read `err.fieldErrors.merchant_secret`. One with only a message (raw body `code: "byop_payment_pending"`) means a payment on this gateway is still processing — try again once it finishes.

## Turn a payment method on or off

```ts
const updated = await suqo.byop.updatePaymentMethod(esewa.paymentTypeId, { isActive: true });  // on at checkout
await suqo.byop.updatePaymentMethod(esewa.paymentTypeId, { isActive: false });                  // off
```

It returns the method's updated `PaymentMethod`, the same row `listPaymentMethods()` gives. The method keeps its `order`. `isActive` is required; leaving it out throws `SuqoConfigError` before any request. The API refuses with a `ValidationError` on `is_active` when:

- you turn on a method whose credentials aren't saved yet (`isConfigured: false`): "Configure eSewa before turning it on." Save them with `replaceCredentials()` first;
- the method can't be used with your own payment account;
- turning it off would leave no method on once you have a verified one: "At least one payment method must stay active."

An unknown `paymentTypeId` is a `NotFoundError`.

## Set the processing fee

```ts
await suqo.byop.updateProcessingFee(esewa.paymentTypeId, { processingFee: '1.75' }); // percent, 0–100, two decimals
await suqo.byop.updateProcessingFee(esewa.paymentTypeId, { processingFee: null });   // clear it (counts as 0)
```

The fee is a string, never a number, so there's no float rounding. It comes back as stored, with two decimals (`'1.5'` → `'1.50'`); over 100 is a `ValidationError` on `processing_fee`. Khalti and NPS report their own fee on each payment, so setting one for them is a `ValidationError`.

## See what you owe

SUQO's fee on each BYOP payment, and whether you pay SUQO or a parent, is in [`feeDues.list()`](fee-dues.md).

## Retries and rate limits

`updatePaymentMethod`, `replaceCredentials` and `updateProcessingFee` are writes, so the SDK never retries them. All three share one rate limit (10 a minute per account by default): past the limit they throw `RateLimitError` — wait `err.retryAfter` milliseconds and retry yourself. See [rate-limiting.md](rate-limiting.md).
