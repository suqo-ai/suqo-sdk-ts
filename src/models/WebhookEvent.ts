import type { SubscriptionStatus } from "./Subscription.js";
import type { GatewayMode, IntervalType, KycStatus, Loose, ProductType, VatType } from "./wireEnums.js";

/**
 * The confirmed webhook event payload shapes, re-checked on 2026-11-19 against delivery samples
 * captured and shared by the backend team for every event (checkout, renewal, status change and
 * all four `api_key.*` events). `kyc.status_changed` was checked against a delivery captured on dev
 * on 2026-12-10. `subscription.renewal_reminder` is typed from be-suqo's source
 * (`emit_renewal_reminder`), as Swagger lists the event name but documents no payload for it.
 *
 * Deliberately **snake_case**, unlike every other model in this SDK — `webhooks.verify()`
 * (Ticket 5) only checks the signature and returns a `boolean`; it never parses the body itself
 * (SDK-SPEC.md §9). A caller runs `JSON.parse(rawBody)` on their own, and that call genuinely
 * produces snake_case keys, since nothing in this SDK converts them. Typing these as camelCase
 * would describe a shape that doesn't exist at runtime — the same class of bug already found and
 * fixed twice in the resource layer (Ticket 4), just avoided here from the start.
 *
 * @packageDocumentation
 */

/**
 * One line item on a `checkout.*` event. A catalogue item has a `pbp_id` and `image_urls`; a
 * partner-priced (inline) item has `pbp_id: null` and `plan_name`. Internal alias — the Naming Map
 * registers no public name for it.
 */
interface CheckoutEventLineItem {
  name: string;
  /** Decimal string. Never coerced to a number — SDK-SPEC.md §9. */
  amount: string;
  /** The billing period charged; `null` for a partner-priced item. */
  pbp_id: string | null;
  currency: string;
  vat_type: VatType | null;
  /** Decimal string, or `null` when no VAT applies. */
  vat_percentage: string | null;
  /** Decimal string, or `null` when there is no discount. */
  discount_amount: string | null;
  interval_type: IntervalType;
  interval_count: number;
  /** Catalogue items only. */
  image_urls?: string[];
  /** Partner-priced items only. */
  plan_name?: string | null;
  /**
   * The subscription this item pays for. Every item in a checkout session carries its own —
   * catalogue or partner-priced, Test or Live. Grant access by this, not a top-level field.
   * On `checkout.failed` it is a subscription nobody has paid for. A retry by the same buyer
   * usually reuses it, so it can still become active. Optional because payments made before the API added it lack it.
   */
  subscription_id?: string;
}

/**
 * Fields shared by both checkout events. **Changed in 2.0.0:** one event for the whole checkout
 * session, keyed by `session_id`, carrying `line_items` — not one per subscription keyed by a
 * top-level `subscription_id`. Payments taken through the legacy `subscriptions.create()` report
 * through this same payload.
 */
interface CheckoutWebhookEventBase {
  /** The `cks_…` returned as `publicId` when the session was opened — match deliveries back on this. */
  session_id: string;
  /** The session total. Decimal string. Never coerced to a number — SDK-SPEC.md §9. */
  amount: string;
  /** What the session charged, one entry per item. */
  line_items: CheckoutEventLineItem[];
  /**
   * The id this delivery was sent with, also in the `X-SUQO-Delivery-Id` header; the same on every
   * retry of one event, so dedupe on it. Optional: deliveries sent before the API added it
   * (2026-12-07) lack it. Not in Swagger's payload.
   */
  delivery_id?: string;
}

/** A successful checkout. `status` is always `"succeeded"` on this event — never anything else. */
export interface CheckoutSucceededEvent extends CheckoutWebhookEventBase {
  event: "checkout.succeeded";
  status: "succeeded";
}

/**
 * A payment attempt failed. **Not final for the session:** the buyer can pay again until it expires,
 * so one `session_id` can get several of these and then a `checkout.succeeded`. Never sent after
 * `checkout.succeeded`. `status` is always `"failed"`; the specific failure reason is deliberately
 * not in the payload.
 */
export interface CheckoutFailedEvent extends CheckoutWebhookEventBase {
  event: "checkout.failed";
  status: "failed";
}

/**
 * A subscription's status changed. No `amount` field — this is a status transition, not a
 * payment. Named `subscription.status_changed` on the wire (underscore, past tense) — SDK-SPEC.md
 * §9's prose still says `subscription.status.change`; that's the doc that's stale, not this type
 * (docs/implementation-plan.md Ticket 0 item 2).
 */
export interface SubscriptionStatusChangedEvent {
  event: "subscription.status_changed";
  subscription_id: string;
  previous_status: SubscriptionStatus;
  current_status: SubscriptionStatus;
  /** ISO 8601 timestamp. */
  changed_at: string;
  /**
   * The id this delivery was sent with, also in the `X-SUQO-Delivery-Id` header; the same on every
   * retry of one event, so dedupe on it. Optional: deliveries sent before the API added it
   * (2026-12-07) lack it. Not in Swagger's payload.
   */
  delivery_id?: string;
}

/**
 * Which reminder slot a `subscription.renewal_reminder` was sent for. `before_early` and
 * `before_two_days` are the two slots ahead of the due date (the lead times are your configured
 * offsets, whatever the names say), `expiry` is the due date itself, and the `after_*` slots
 * follow it. Any other string decodes too, so a slot the API adds later needs no SDK release.
 */
export type RenewalReminderType =
  | "before_early"
  | "before_two_days"
  | "expiry"
  | "after_three_days"
  | "after_seven_days"
  | Loose;

/**
 * SUQO is sending one of its renewal reminders for a subscription, so you can run your own
 * reminder flow or log when each one went out. Sent once per reminder, whether or not SUQO's own
 * SMS or email to the buyer succeeds. At-least-once: dedupe on (`subscription_id`, `reminder_type`).
 */
export interface SubscriptionRenewalReminderEvent {
  event: "subscription.renewal_reminder";
  subscription_id: string;
  reminder_type: RenewalReminderType;
  /** `YYYY-MM-DD`, date-only: the calendar day the reminder was scheduled for. */
  scheduled_at: string;
  /**
   * The id this delivery was sent with, also in the `X-SUQO-Delivery-Id` header; the same on every
   * retry of one event, so dedupe on it. Optional: deliveries sent before the API added it
   * (2026-12-07) lack it. Not in Swagger's payload.
   */
  delivery_id?: string;
}

/** Fields shared by every API-key-related webhook event — separate base, no `subscription_id`. */
interface ApiKeyWebhookEventBase {
  /** Sent as a string on the wire (e.g. `"305"`), not a number — never coerce it. */
  api_key_id: string;
  name: string;
  /** Never the real key — always pre-masked by the backend (e.g. `"su_key_ca9...bf9e"`). */
  masked_key: string;
  /**
   * `YYYY-MM-DD`, date-only — no time component, unlike `created_at`/`deleted_at`. `null` for a key
   * created without an expiry.
   */
  expires_at: string | null;
  /** ISO 8601 timestamp. */
  created_at: string;
  /**
   * The id this delivery was sent with, also in the `X-SUQO-Delivery-Id` header; the same on every
   * retry of one event, so dedupe on it. Optional: deliveries sent before the API added it
   * (2026-12-07) lack it. Not in Swagger's payload.
   */
  delivery_id?: string;
}

/** A new API key was created. */
export interface ApiKeyCreatedEvent extends ApiKeyWebhookEventBase {
  event: "api_key.created";
}

/** An API key was deleted. */
export interface ApiKeyDeletedEvent extends ApiKeyWebhookEventBase {
  event: "api_key.deleted";
  /** ISO 8601 timestamp. */
  deleted_at: string;
}

/** An API key's `expires_at` date has passed. */
export interface ApiKeyExpiredEvent extends ApiKeyWebhookEventBase {
  event: "api_key.expired";
}

/** An API key is nearing its `expires_at` date — fires ahead of `api_key.expired`. */
export interface ApiKeyExpiringSoonEvent extends ApiKeyWebhookEventBase {
  event: "api_key.expiring_soon";
}

/**
 * The KYC of your own account, or of a sub-seller whose KYC you submitted (through `subSellers.register()` or
 * `subSellers.resubmitKyc()`), was submitted, approved or rejected. Other parents of that business don't get it.
 * Use `account_id` to tell which business it is (`SubSeller.id`, or your own account's id).
 */
export interface KycStatusChangedEvent {
  event: "kyc.status_changed";
  /** The business whose KYC changed: a sub-seller's `id` (`usr_…`), or your own account's id. */
  account_id: string;
  previous_status: KycStatus;
  current_status: KycStatus;
  /** Why the KYC was rejected, as plain text. Set only while `current_status` is `KYC_RE_VERIFICATION`; otherwise `null`. */
  rejection_reason: string | null;
  /** ISO 8601 timestamp. */
  changed_at: string;
  /**
   * The id this delivery was sent with, also in the `X-SUQO-Delivery-Id` header; the same on every
   * retry of one event. Not in Swagger's payload.
   */
  delivery_id: string;
}

/** One side of a plan switch on `subscription.plan_changed` (`PlanSwitchPlan`, snake_case as delivered). */
interface PlanChangedEventPlan {
  /** `null` for an inline price. */
  pbp_id: string | null;
  /** The product's name, or the name of an inline price. */
  name: string | null;
  /** The product's type. `null` for an inline price. Optional: events sent before the API added it lack it. */
  type?: ProductType | null;
  /** The plan's name, on a `tiered` product; `null` otherwise. Optional like `type`. */
  plan_name?: string | null;
  /** One period at today's checkout price, whole NPR, offer applied, VAT included. `null` if SUQO couldn't price it. */
  price: number | null;
  interval_type: IntervalType;
  interval_count: number;
}

/**
 * A subscription switched plan, immediately or at a booked `next_billing_date` change. Sent on every
 * switch. At-least-once: key on (`subscription_id`, `effective_date`), or dedupe on `delivery_id`.
 * Typed from be-suqo's Swagger (`PlanChangedWebhookPayload`) and `emit_plan_changed`, not yet from a
 * captured delivery.
 */
export interface SubscriptionPlanChangedEvent {
  event: "subscription.plan_changed";
  subscription_id: string;
  previous_plan: PlanChangedEventPlan;
  new_plan: PlanChangedEventPlan;
  /** The `proration_mode` the change was requested with. */
  source: "prorate_immediately" | "next_billing_date" | Loose;
  /** ISO 8601: when the plan actually switched. For a paid upgrade, the payment time. */
  effective_date: string;
  /** Renewal credit this switch added. Decimal string, two places. */
  credit_added: string;
  /** The buyer's total renewal credit after the switch. Decimal string, two places. */
  credit_balance: string;
  /** `YYYY-MM-DD`: the expiry after the switch, or `null`. */
  new_expiry_date: string | null;
  /**
   * The id this delivery was sent with, also in the `X-SUQO-Delivery-Id` header; the same on every
   * retry of one event, so dedupe on it. Not in Swagger's payload.
   */
  delivery_id: string;
}

/**
 * A plan change booked with `next_billing_date` was dropped before it applied. `reason`:
 * `seller_cancelled` (you called `subscriptions.cancelScheduledChange()`), `invalid_target` (the
 * target plan was no longer available), `subscription_ended` (cancelled, or set to cancel, first) or
 * `replaced_by_immediate_change`. Typed from be-suqo's Swagger (`ScheduledChangeCancelledWebhookPayload`).
 */
export interface SubscriptionScheduledChangeCancelledEvent {
  event: "subscription.scheduled_change_cancelled";
  subscription_id: string;
  reason: "seller_cancelled" | "invalid_target" | "subscription_ended" | "replaced_by_immediate_change" | Loose;
  /** The price it would have moved onto; `null` for an inline price (`custom`). */
  pbp_id: string | null;
  /** The inline price it would have moved onto; `null` when `pbp_id` is set. `amount` is a decimal string. */
  custom: { name: string; amount: string; interval_type: IntervalType; interval_count: number } | null;
  /** ISO 8601: when the change would have applied. */
  effective_date: string;
  /**
   * The id this delivery was sent with, also in the `X-SUQO-Delivery-Id` header; the same on every
   * retry of one event, so dedupe on it. Not in Swagger's payload.
   */
  delivery_id: string;
}

/** Fields shared by `invoice.issued` and `invoice.paid`. */
interface InvoiceWebhookEventBase {
  /** The invoice number (`SQ-FI-…`), the `number` that `feeInvoices.list()` returns. */
  invoice_id: string;
  /** `"suqo"`, or the parent's `usr_…` id for a parent's invoice (platform fee plus its MDR). */
  issuer: string;
  /** The account that owes it (`usr_…`). */
  account_id: string;
  /** `YYYY-MM`: the month the fees were taken in. Unlike `FeeInvoice.period`, there is no day. */
  period: string;
  mode: GatewayMode;
  /** Decimal string. */
  amount: string;
  /** Decimal string. */
  paid_amount: string;
  status: "open" | "paid" | Loose;
  /** ISO 8601 in UTC (`FeeInvoice.paidAt` is in Nepal time, +05:45), or `null` while open. */
  paid_at: string | null;
  /**
   * The id this delivery was sent with, also in the `X-SUQO-Delivery-Id` header; the same on every
   * retry of one event, so dedupe on it. Not in Swagger's payload.
   */
  delivery_id: string;
}

/**
 * A monthly BYOP fee invoice was issued. Sent to the account that owes it, and for a sub-seller's
 * invoice on a parent's link also to that parent. SUQO's invoice for fees a parent collects is owed
 * by the parent and sent to it only. Swagger lists the event name but documents no
 * payload; this shape matches be-suqo's sample deliveries.
 */
export interface InvoiceIssuedEvent extends InvoiceWebhookEventBase {
  event: "invoice.issued";
}

/** A monthly BYOP fee invoice was paid. Routed like {@link InvoiceIssuedEvent}. */
export interface InvoicePaidEvent extends InvoiceWebhookEventBase {
  event: "invoice.paid";
}

/**
 * A reminder that BYOP fee invoices are unpaid, sent with SUQO's reminder email on the 1st, 4th and
 * 8th of the month (Asia/Kathmandu; a missed one can go out a few days later). Sent to the account
 * that owes them only, and not while it owes SUQO less than NPR 50.
 * Covers SUQO's live-mode invoices only, so it never fires for test-mode invoices on the sandbox.
 * This shape matches be-suqo's sample deliveries.
 */
export interface InvoiceReminderEvent {
  event: "invoice.reminder";
  account_id: string;
  /** `YYYY-MM`: the month just ended. `invoice_ids` can include older ones. */
  period: string;
  /** Days from the end of `period`: 1, 4 or 8. */
  days_from_month_end: number;
  /** `false` only on the day-1 reminder, when `invoice_ids` includes `period`'s own new invoice. */
  overdue: boolean;
  /** The unpaid total of `invoice_ids`. Decimal string. */
  amount_due: string;
  /** The open invoices' numbers (`SQ-FI-…`). */
  invoice_ids: string[];
  /**
   * The id this delivery was sent with, also in the `X-SUQO-Delivery-Id` header; the same on every
   * retry of one event, so dedupe on it. Not in Swagger's payload.
   */
  delivery_id: string;
}

/**
 * Any confirmed webhook event. Not exhaustive of everything SUQO might ever send — narrow on
 * `event` before trusting the rest of the shape, the same way you'd handle any tagged union from
 * an external source.
 */
export type WebhookEvent =
  | CheckoutSucceededEvent
  | CheckoutFailedEvent
  | SubscriptionStatusChangedEvent
  | SubscriptionRenewalReminderEvent
  | ApiKeyCreatedEvent
  | ApiKeyDeletedEvent
  | ApiKeyExpiredEvent
  | ApiKeyExpiringSoonEvent
  | KycStatusChangedEvent
  | SubscriptionPlanChangedEvent
  | SubscriptionScheduledChangeCancelledEvent
  | InvoiceIssuedEvent
  | InvoicePaidEvent
  | InvoiceReminderEvent;

/**
 * Every event name the SDK currently knows the shape of — derived from {@link WebhookEvent}, not
 * hand-duplicated, so it can never drift out of sync with the union above. Same standalone
 * flat-union-of-event-names pattern as other SDKs' `WebhookEventType`.
 */
export type WebhookEventType = WebhookEvent["event"];
// → "checkout.succeeded" | "checkout.failed" | "subscription.status_changed"
//   | "subscription.renewal_reminder"
//   | "api_key.created" | "api_key.deleted" | "api_key.expired" | "api_key.expiring_soon"
//   | "kyc.status_changed"
//   | "subscription.plan_changed" | "subscription.scheduled_change_cancelled"
//   | "invoice.issued" | "invoice.paid" | "invoice.reminder"
