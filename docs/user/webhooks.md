# Webhooks

> **Runnable example:** [`examples/verify-webhook.ts`](../../examples/verify-webhook.ts) — signature verification, and `testDelivery()` with its `deliveryId` when `SUQO_WEBHOOK_ID` is set.

`suqo.webhooks` does two jobs:

- **`verify()`** confirms an inbound delivery genuinely came from SUQO and hasn't been tampered with or replayed. It makes **no network call** and stores no secret — you pass your own webhook signing secret into every call, and it's never logged or cached by the SDK.
- **The management methods** — `list`, `create`, `retrieve`, `replace`, `update`, `delete`, `retrieveSecret`, `testDelivery` — call the API to control which endpoint receives which event. See [Managing webhook registrations](#managing-webhook-registrations).

## Mounting the route

The one thing this consistently trips people up on: **verification needs the raw, unparsed request body.** If a JSON body-parser middleware (like Express's commonly-used `express.json()`) already ran on this route, the signature will never match — parsing and re-serializing JSON can silently change whitespace or key order even when the actual content didn't change.

```ts
// Express: mount express.raw() on this route specifically, so req.body is a Buffer.
app.post('/hooks/suqo', express.raw({ type: 'application/json' }), (req, res) => {
  const ok = suqo.webhooks.verify({
    rawBody: req.body,
    signature: req.header('X-SUQO-Signature')!,
    timestamp: req.header('X-SUQO-Timestamp')!,
    secret: process.env.SUQO_WEBHOOK_SECRET!,
  });

  if (!ok) return res.sendStatus(400); // not genuinely from SUQO, or tampered/replayed
  res.sendStatus(200);                  // ack fast; do the real work async
});
```

`verify()` never throws — every failure mode (malformed signature, expired timestamp, an actual mismatch, or a missing header) returns `false`. You never need a `try`/`catch` just to check a delivery.

## Replay protection

A delivery older than `toleranceSec` (default `300`, ~5 minutes) is rejected regardless of whether the signature is otherwise valid:

```ts
suqo.webhooks.verify({ rawBody, signature, timestamp, secret, toleranceSec: 600 });
```

## Event payloads

Once `verify()` returns `true`, parse the body yourself and narrow on `event`:

```ts
const event = JSON.parse(req.body.toString()) as WebhookEvent;

switch (event.event) {
  case 'checkout.succeeded':
    // event.session_id — the publicId checkoutSessions.create() returned; match the order on it
    // event.amount — the session total, a decimal string, e.g. "500.00" — never coerced to a number
    break;
  case 'checkout.failed':
    // one attempt failed; the buyer can still retry, so don't treat the session as lost
    break;
  case 'subscription.status_changed':
    // event.previous_status / event.current_status — snake_case, not previousStatus/currentStatus (see below)
    break;
}
```

The event shapes:

| Event | Fields |
|---|---|
| `checkout.succeeded` | `session_id`, `amount` (decimal string), `status: "succeeded"`, `line_items` |
| `checkout.failed` | `session_id`, `amount` (decimal string), `status: "failed"`, `line_items` |
| `subscription.status_changed` | `subscription_id`, `previous_status`, `current_status`, `changed_at` |
| `subscription.renewal_reminder` | `subscription_id`, `reminder_type` (`before_early`, `before_two_days`, `expiry`, `after_three_days`, `after_seven_days`), `scheduled_at` (`YYYY-MM-DD`). Sent once per reminder SUQO sends the buyer, whether or not its own SMS or email gets through, so you can run your own reminder flow. At-least-once: dedupe on `subscription_id` + `reminder_type`. |
| `api_key.created` / `api_key.expired` / `api_key.expiring_soon` | `api_key_id`, `name`, `masked_key`, `expires_at` (`null` if the key never expires), `created_at` |
| `api_key.deleted` | The same, plus `deleted_at` |
| `kyc.status_changed` | `account_id`, `previous_status`, `current_status`, `rejection_reason` (`null` unless rejected), `changed_at`, `delivery_id`. See [sub-sellers](sub-sellers.md#kyc). |
| `subscription.plan_changed` | `subscription_id`, `previous_plan`, `new_plan` (each `pbp_id`, `name` (the product's), `type` (`simple`/`tiered`), `plan_name` (tiered products only), `price`, `interval_type`, `interval_count`), `source` (`prorate_immediately` or `next_billing_date`), `effective_date` (when it actually switched; a paid upgrade's payment time), `credit_added`, `credit_balance` (decimal strings), `new_expiry_date`. Sent on every switch. At-least-once: key on `subscription_id` + `effective_date`. See [subscriptions](subscriptions.md#changing-the-plan). |
| `subscription.scheduled_change_cancelled` | `subscription_id`, `reason` (`seller_cancelled`, `invalid_target`, `subscription_ended`, `replaced_by_immediate_change`), `pbp_id` or `custom`, `effective_date` (when it would have applied). |
| `invoice.issued` / `invoice.paid` | `invoice_id` (`SQ-FI-…`), `issuer` (`suqo` or the parent's `usr_…`), `account_id` (who owes it), `period` (`YYYY-MM`), `mode`, `amount`, `paid_amount` (decimal strings), `status` (`open`/`paid`), `paid_at`. Sent to the account that owes it, and for a sub-seller's invoice on your link to you, the parent, too. SUQO's invoice for fees you collect from a sub-seller names you in `account_id` and goes to you only. See [sub-sellers](sub-sellers.md#your-mdr-and-fee-invoices). |
| `invoice.reminder` | `account_id`, `period` (`YYYY-MM`), `days_from_month_end`, `overdue`, `amount_due` (decimal string), `invoice_ids`. Sent on the 1st, 4th and 8th of the month (`days_from_month_end` is 1, 4 or 8) while SUQO's invoices are unpaid; `overdue` is `false` only on the 1st, when the month's new invoice is among them. Sent to the account that owes the fees only, and only for SUQO's live-mode invoices (never on the sandbox). |

The `subscription.plan_changed`, `subscription.scheduled_change_cancelled` and `invoice.*` types are built from the API's documentation and source; no live delivery has been captured yet.

### Checkout events — changed in 2.0.0

`checkout.succeeded` and `checkout.failed` now cover the **whole checkout session**, whatever the item count, keyed by `session_id` (the `publicId` from [`checkoutSessions.create()`](checkout-sessions.md)) — not once per subscription keyed by `subscription_id`. Payments taken through the legacy [`subscriptions.create()`](subscriptions.md) report through the same payload.

```json
{
  "event": "checkout.succeeded",
  "session_id": "cks_3n9k2xQ7m",
  "amount": "5000.00",
  "status": "succeeded",
  "line_items": [
    {
      "name": "Capture Pro",
      "amount": "1000.00",
      "pbp_id": "pbp_dd4876956363ad3",
      "currency": "NPR",
      "vat_type": null,
      "vat_percentage": null,
      "discount_amount": null,
      "interval_type": "month",
      "interval_count": 1,
      "image_urls": [],
      "subscription_id": "e403e090-6bfb-4739-a6d7-0d4bd2ac69f5"
    }
  ]
}
```

- **`amount`** is the session total; each line item's `amount` is that item's price. All amounts are decimal strings.
- **`line_items`** has one entry per item charged, each with `name`, `amount`, `pbp_id`, `currency`, `vat_type`, `vat_percentage`, `discount_amount`, `interval_type` and `interval_count`. A catalogue item also has `image_urls`. A partner-priced item has `pbp_id: null` and a `plan_name`.
- **`subscription_id`:** every line item carries its own — catalogue or partner-priced, new purchase or renewal, one per item in a multi-item checkout. Grant access by it. On `checkout.failed` it points to a subscription nobody has paid for; a retry by the same buyer usually reuses it, so it can still become active. Payments made before the API added the field don't have it.
- **`checkout.failed` is not final for the session.** It reports one failed payment attempt. The buyer can pay again until the session expires, also on another gateway, so one `session_id` can get several `checkout.failed` events and then `checkout.succeeded`. Don't release stock or cancel the order on it before the session's `expiresAt`. It's never sent after `checkout.succeeded`, which arrives once per session. The specific cause isn't in the payload.

These shapes match delivery samples captured by the backend team on 2026-11-19. `subscription.renewal_reminder` has no captured sample yet; its type follows the API's source, as Swagger documents no payload for it.

**`delivery_id`.** Every delivery now carries a `delivery_id`, the same value as the `X-SUQO-Delivery-Id` header and the same on every retry of one event, so dedupe on it. It is typed on every event: required on `kyc.status_changed` and `subscription.renewal_reminder`, optional on the rest, since deliveries sent before 2026-12-07 lack it.

**These stay snake_case on purpose** — unlike every other model in this SDK. `verify()` only checks the signature; it never parses or transforms the body. Whatever `JSON.parse(rawBody)` gives you is exactly what's on the wire, snake_case included. Typing these as camelCase would describe a shape that doesn't actually exist at runtime.

This list isn't exhaustive of everything SUQO might ever send — always check `event.event` before trusting the rest of the shape, the same way you'd handle any external tagged union.

## Managing webhook registrations

An account holds **one webhook per event**, each pointing at one `https` endpoint. These methods call the API with your key; unlike most of the API, they work before KYC verification.

```ts
const webhook = await suqo.webhooks.create({
  event: 'checkout.succeeded',
  endpointUrl: 'https://your-app.example/hooks/suqo',
});

await suqo.webhooks.list();                                  // Webhook[] — every registration, not paginated
await suqo.webhooks.retrieve(webhook.id);                    // one, by its "whk_…" id
await suqo.webhooks.update(webhook.id, { isActive: false }); // PATCH — only what you send changes
await suqo.webhooks.replace(webhook.id, {                    // PUT — event and endpointUrl both required
  event: 'checkout.failed',
  endpointUrl: 'https://your-app.example/hooks/suqo',
});
await suqo.webhooks.delete(webhook.id);                      // past delivery records are kept

const { signingSecret } = await suqo.webhooks.retrieveSecret(); // pass as `secret` to verify()
const { deliveryId } = await suqo.webhooks.testDelivery(webhook.id); // queues a signed test delivery
```

| Method | HTTP | Notes |
|---|---|---|
| `list()` | `GET` | Every registration, as a plain array |
| `create(params)` | `POST` | A second webhook for the same event, or an endpoint that isn't `https` or resolves to a non-public address, is a `ValidationError` |
| `retrieve(id)` | `GET` | |
| `replace(id, params)` | `PUT` | Full overwrite — `event` and `endpointUrl` are required |
| `update(id, params)` | `PATCH` | Partial — `{ isActive: false }` pauses deliveries without deleting the webhook |
| `delete(id)` | `DELETE` | Resolves to `undefined` |
| `retrieveSecret()` | `GET` | Creates the secret on the first call; it can't be rotated through the API. Treat it like a password — never log it |
| `testDelivery(id)` | `POST` | Resolves once queued with `{ deliveryId }` — the `X-SUQO-Delivery-Id` header (and `delivery_id` body field) the test arrives with, so you can match it at your endpoint. The delivery itself arrives asynchronously |

`replace` and `update` follow the same rule as the rest of the SDK: `update` is always a partial change (as on [`customers.update()`](customers.md)), and `replace` is the full overwrite. Every method that takes an id throws `SuqoConfigError` for an empty, `"."` or `".."` id, before any request. None of the writes are retried automatically.

```ts
interface Webhook {
  id: string;          // "whk_…"
  event: string;       // one of the event names above
  endpointUrl: string;
  isActive: boolean;
  createdAt: string;
}
```

## Test deliveries look different

If you trigger a "send test event" from the SUQO dashboard or `webhooks.testDelivery()`, its signature verifies the same way, but the body shape isn't the same as a real delivery — test payloads nest their fields under a `data` key instead of matching the shapes above. Use test deliveries to confirm `verify()` and your route wiring work end to end, not to exercise your actual payload-parsing logic — write that against the real shapes documented above.
