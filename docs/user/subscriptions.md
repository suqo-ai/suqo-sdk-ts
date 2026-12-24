# Subscriptions

> **Collecting payment?** Use [checkout sessions](checkout-sessions.md) — the recommended way, with up to ten items in one checkout. `subscriptions.create()` below is **legacy**: still supported, and existing integrations keep working, but new ones should use checkout sessions.

## Creating one (legacy)

```ts
const response = await suqo.subscriptions.create({
  pbpId: billingPeriod.pbpId, // from products.list() — see docs/user/products.md
  returnUrl: 'https://your-app.example/return',
  customer: {
    phone: '9800000000',
    fullName: 'Jane Doe',
    email: 'jane@example.com',
    address: 'Kathmandu',
  },
});

response.checkoutUrl; // redirect the buyer here to pay
```

**`checkoutUrl` is not proof of payment.** A newly created subscription comes back in `pending_checkout` status — redirecting the buyer there starts checkout, it doesn't confirm it succeeded. Learn the real outcome from the `checkout.succeeded`/`checkout.failed` webhooks (see [`docs/user/webhooks.md`](webhooks.md)), not from this response.

### One live subscription per product

`customer.email` identifies the buyer. A buyer may hold only **one live recurring subscription per product**: creating a second one — on any billing period of that same product — throws `ValidationError` (`"You already have a subscription to this product."`). See [`docs/user/errors.md`](errors.md).

To restart an **inactive** subscription, [renew it](#renewing) — don't create a new one.

### The `customer` field

Optional nested `billing`/`shipping` objects. When `billing` is omitted, billing details are filled from the buyer's own profile server-side.

```ts
interface CustomerInput {
  phone: string;
  fullName: string;
  email: string;
  address: string;
  billing?: { businessName: string; email: string; address: string; panVat?: string };
  shipping?: { phone: string; fullName: string; email: string; address?: string };
}
```

## Listing

```ts
const page = await suqo.subscriptions.list();
page.results;              // Subscription[]
page.activeSubscriptions;  // plus 4 extra counts alongside the usual envelope
```

Paginated like every list endpoint — see [`docs/user/pagination.md`](pagination.md). `SubscriptionPage` adds `totalSubscriptions`/`activeSubscriptions`/`dueSubscriptions`/`inactiveSubscriptions` on top of the common `count`/`next`/`previous`/`results` shape.

Those four counts cover **recurring** subscriptions only. One-time purchases appear in `results` but not in the counts, which is why `totalSubscriptions` can be lower than `count`.

## Retrieving one

```ts
const subscription = await suqo.subscriptions.retrieve('30b0af58-c8bc-4f79-9917-51208b73a0ed');
```

Returns the same `Subscription` shape as `list()`'s results. An empty, `"."` or `".."` id throws `SuqoConfigError` before any request. The response shape is built from Swagger and hasn't yet been checked against a captured response.

Two fields relate to plan changes:

- `scheduledChange` — a change booked for the next billing date (see [below](#booking-a-change-for-the-next-billing-date)), or `null`: `pbpId` (or `custom` for a price you set), `effectiveDate`, `locked` and `createdAt`.
- `creditBalance` — renewal credit, a decimal string (`"0.00"` when none). A downgrade whose unused value is more than the new price keeps the rest here, and renewals spend it automatically. It survives cancel and resume, is lost when the subscription expires or is finally cancelled, and is never refunded.

## Cancelling

```ts
await suqo.subscriptions.cancel(subscriptionId);
```

This schedules cancellation for the **end of the current billing period** — it is not immediate. Status moves to `pending_cancellation`; the subscription stays active until the period actually ends. Cancelling one that's already cancelled or pending cancellation returns it unchanged, so calling it again is safe.

## Changing the billing date

```ts
await suqo.subscriptions.updateBillingCycle({
  subscriptionId: '30b0af58-c8bc-4f79-9917-51208b73a0ed',
  nextBillingCycle: '2026-03-01', // YYYY-MM-DD, today or a future date
});
```

This is a collection-level call — the subscription id travels in the request body, not the URL path, mirroring how the API itself models this action. While a plan change is booked for the next billing date it answers 422 (`ServerError`, `status` 422): [cancel the booked change](#booking-a-change-for-the-next-billing-date) first.

## Resuming

```ts
await suqo.subscriptions.resume(subscriptionId);
```

Undoes a scheduled cancellation and returns the subscription to `active`; an already-active one is returned unchanged. Once a subscription is `cancelled` there's nothing to resume — [renew](#renewing) it instead.

## Changing the plan

Move a paid, active subscription onto another price. Preview first: `changePreview()` changes nothing.

```ts
const quote = await suqo.subscriptions.changePreview(subscriptionId, { pbpId: "pbp_…" });
quote.type;      // "upgrade" | "downgrade" | "lateral"
quote.amountDue; // whole NPR, VAT inside; non-zero only on an upgrade (then at least 50)
quote.daysAdded; // a downgrade's extra days

const result = await suqo.subscriptions.change(subscriptionId, { pbpId: "pbp_…" });
if (result.checkoutUrl) {
  // An upgrade: send the buyer here. The plan switches once they pay; the link expires in 30 minutes.
}
```

The target is either one of your prices (`{ pbpId }`) or a price you set here (`{ name, amount, intervalType, intervalCount }`), never both. `intervalType` is `day`, `week`, `month` or `year`, and `amount` is a decimal string, at least 50. Moving onto your own price detaches the subscription from its product, and VAT is added to `amount` from your account's VAT settings.

Both calls return a `PlanChangeQuote`: `currentPlan` and `newPlan` (`pbpId`, `name` (the product's), `type` (`simple` or `tiered`), `planName` (tiered products only), `price` in whole NPR, `intervalType`, `intervalCount`; `pbpId`, `type` and `planName` are `null` for a price you set), `type`, `basis` (`last_payment`, or `current_price` when no payment was found), `currentDailyRate` and `newDailyRate` (decimal strings), `remainingDays`, `amountDue`, `daysAdded` (can be negative), `creditAdded` (renewal credit the change adds, a decimal string), `newExpiryDate` (`YYYY-MM-DD`), `effectiveDate` (midnight today when nothing is owed, `null` while a payment is due), `prorationMode`, `renewalAmount`, and `checkoutSessionId`/`checkoutUrl`. Those last two are set only by `change()` on an upgrade; they're `null` on a preview and whenever the change applied at once. `change()` also returns `reason`, `proration` and `planSwitch` for the checkout session it opened (all `null` when it opened none).

- A downgrade, or a switch that costs nothing (`lateral`, or an upgrade under half a rupee), applies at once. When the unused value is at least the new price, the buyer gets one new period and the rest goes to `creditBalance`.
- An upgrade is charged at least NPR 50; the surplus over the real difference is kept as renewal credit once the payment settles.
- If the subscription is cancelled, expires or changes plan before the upgrade is paid, the link stops accepting payment, or a payment already taken leaves the plan as it is.
- A plan that can't change (same price, expired or expiring within 30 minutes, unpaid, cancelled or set to cancel, target unavailable, a plan-change payment already pending (until its checkout is paid or expires, even after a failed attempt), or a change already booked) answers **422**. The SDK surfaces that as a `ServerError` whose `status` is `422`; the reason is in `message`.
- An invalid field (`amount` under 50, an inline field with `pbpId`, an out-of-range interval) also answers **422** since the API's December 2026 release, keyed on the field: read it from `err.rawBody` (for example `{ amount: ["…"] }`). It used to be a `ValidationError`.
- A `pbpId` that isn't one of your active prices throws `NotFoundError`.

### Booking a change for the next billing date

Pass `prorationMode: "next_billing_date"` to switch at the current expiry instead. Nothing is charged now; the current plan runs out, then the plan switches and that renewal is charged at the new price.

```ts
const quote = await suqo.subscriptions.change(subscriptionId, {
  pbpId: "pbp_…",
  prorationMode: "next_billing_date",
});
quote.effectiveDate;  // the current expiry
quote.renewalAmount;  // one period of the new plan, whole NPR (indicative)

const subscription = await suqo.subscriptions.retrieve(subscriptionId);
subscription.scheduledChange; // { pbpId, custom, effectiveDate, locked, createdAt }

await suqo.subscriptions.cancelScheduledChange(subscriptionId); // stays on the current plan
```

In this mode nothing is worked out now, so `basis`, the daily rates, `remainingDays` and `creditAdded` are `null`. Only one change can be booked at a time. `cancelScheduledChange()` withdraws it and expires any open renewal checkout; once a renewal was paid at the new price (`scheduledChange.locked`) it answers 422 (`ServerError`). No booked change throws `NotFoundError`. You get `subscription.plan_changed` when the plan switches and `subscription.scheduled_change_cancelled` when a booking is dropped — see [webhooks](webhooks.md#event-payloads).

## Renewing

```ts
const renewal = await suqo.subscriptions.renew(subscriptionId);
renewal.checkoutUrl; // send the buyer here to pay the next payment
```

Opens a checkout session for the next payment on one of your own subscriptions, reusing its existing customer and billing period (or partner-priced item) — this is how an inactive subscription is restarted. It returns the same `CheckoutSessionResponse` as [`checkoutSessions.create()`](checkout-sessions.md) (`publicId`, `expiresAt`, `checkoutUrl`, `reason`, …), and the outcome arrives on the same `checkout.*` webhooks, keyed by that `publicId`.

When the subscription's renewal credit pays the whole renewal, no session is opened. `renew()` then resolves a `RenewalCoveredByCredit` instead — there's nothing to pay, and the subscription renews by itself:

```ts
const renewal = await suqo.subscriptions.renew(subscriptionId);
if ("checkoutUrl" in renewal) {
  // send the buyer to renewal.checkoutUrl
} else {
  renewal.coveredByCredit.autoRenewsOn; // YYYY-MM-DD
  renewal.coveredByCredit.creditLeft;   // decimal string
}
```

A cancelled or archived subscription, or a paid one-time purchase, can't be renewed — that throws `ValidationError`. (The API route is the singular `/api/v1/subscription/renew/`; the SDK handles that for you.)

## One-time purchases

A billing period whose `intervalType` is `one_time` (see [`products.md`](products.md)) is a single purchase, not a cadence. A subscription opened on one has no next billing date, is left out of `list()`'s counts, and **can't be cancelled, resumed, rescheduled or renewed** — each of those throws `ValidationError`. Nothing on the `Subscription` itself says it's one-time: match its `product.pbpId` against `products.list()` to find out.

## Status values

`Subscription.status` is one of:

| Status | Meaning |
|---|---|
| `pending_checkout` | Newly created; the buyer hasn't paid yet |
| `active` | Currently active |
| `due` | `nextBillingCycle` passed with no payment yet |
| `cancelled` | Cancelled immediately (user-prompted) |
| `pending_cancellation` | Scheduled to cancel at the end of the current billing cycle — see [Cancelling](#cancelling) above |
| `inactive` | Auto-ended after a grace period without payment |

`isActive` on a `Subscription` is `true` iff `status === "active"`.

## Decimal fields

`Subscription.product.price` stays a string end to end — never coerced to `number`, same as `products.md`'s pricing fields. See [`docs/user/products.md`](products.md) for the same convention on the product side.

Every field on `Subscription.product` (`productId`, `name`, `planName`, `pbpId`, `label`, `price`, `currency`) can be `null`: the API may send null for any of them. `product` itself is `null` when the API sends no product.

## Retries

None of the write methods above (`create`, `cancel`, `updateBillingCycle`, `resume`, `renew`, `change`) are automatically retried on failure — see [`docs/user/errors.md`](errors.md#writes-arent-automatically-retried) and [`docs/user/idempotency.md`](idempotency.md) for why, and what changes once the backend supports idempotency keys.
