import type { SubscriptionStatus } from "./Subscription.js";
import type { IntervalType, KycStatus, VatType } from "./wireEnums.js";

/**
 * The confirmed webhook event payload shapes, re-checked on 2026-11-19 against delivery samples
 * captured and shared by the backend team for every event (checkout, renewal, status change and
 * all four `api_key.*` events). `kyc.status_changed` was checked against a delivery captured on dev
 * on 2026-12-10.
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
   * On `checkout.failed` it is a placeholder subscription that never activates (usually reused
   * if the buyer retries). Optional because payments made before the API added it lack it.
   */
  subscription_id?: string;
}

/**
 * Fields shared by both checkout events. **Changed in 2.0.0:** one delivery per checkout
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
}

/** A successful checkout. `status` is always `"succeeded"` on this event — never anything else. */
export interface CheckoutSucceededEvent extends CheckoutWebhookEventBase {
  event: "checkout.succeeded";
  status: "succeeded";
}

/**
 * A failed checkout — final, after SUQO's own retries. `status` is always `"failed"`; the specific
 * failure reason is deliberately not in the payload.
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
 * The KYC of your own account, or of a sub-seller you act for, was submitted, approved or rejected.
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
  /** The id this delivery was sent with, also in the `X-SUQO-Delivery-Id` header. Not in Swagger's payload. */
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
  | ApiKeyCreatedEvent
  | ApiKeyDeletedEvent
  | ApiKeyExpiredEvent
  | ApiKeyExpiringSoonEvent
  | KycStatusChangedEvent;

/**
 * Every event name the SDK currently knows the shape of — derived from {@link WebhookEvent}, not
 * hand-duplicated, so it can never drift out of sync with the union above. Same standalone
 * flat-union-of-event-names pattern as other SDKs' `WebhookEventType`.
 */
export type WebhookEventType = WebhookEvent["event"];
// → "checkout.succeeded" | "checkout.failed" | "subscription.status_changed"
//   | "api_key.created" | "api_key.deleted" | "api_key.expired" | "api_key.expiring_soon"
//   | "kyc.status_changed"
