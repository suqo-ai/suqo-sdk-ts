import type { CustomerInput } from "./Customer.js";
import { SubscriptionStatus } from "./Subscription.js";
import type { CheckoutSessionReasonFields, CheckoutSessionResponse, PlanSwitchPlan } from "./CheckoutSession.js";
import type { PlanChangeBasis, PlanChangeType, ProrationMode } from "./wireEnums.js";

/**
 * Input/response shapes for the `subscriptions` write methods (`specs/openapi.yaml`
 * `CreateSubscriptionRequest`/`CreateSubscriptionResponse`/`UpdateBillingCycleRequest`). The two
 * input types are named `*Params`, not `*Request` — SDK Naming Map v1.1 §12: "Request" reads as
 * an HTTP request object, not an SDK input. `CreateSubscriptionResponse` is unaffected; the rename
 * only applies to inbound shapes.
 *
 * @packageDocumentation
 */

/**
 * What `subscriptions.create(params)` accepts (`openapi.yaml` `CreateSubscriptionRequest`,
 * renamed).
 */
export interface CreateSubscriptionParams {
  /** Plan billing period public id — from `products.list()`'s `plan[].billingPeriods[].pbpId`. */
  pbpId: string;
  /** Where the buyer returns after checkout. Not proof of payment — SDK-SPEC.md §5. */
  returnUrl: string;
  /** The buyer — renamed from the wire's `client` (SDK Naming Map v1.1 §11). */
  customer: CustomerInput;
}

/** What `subscriptions.create()` returns (`openapi.yaml` `CreateSubscriptionResponse` — name unchanged). */
export interface CreateSubscriptionResponse {
  subscriptionId: string;
  /** Echoed back from the request. */
  pbpId: string;
  /** Always this value immediately after creation. */
  status: typeof SubscriptionStatus.PendingCheckout;
  /** `<FRONTEND_URL>/pay/<subscriptionId>` — redirect the buyer here. Not proof of payment. */
  checkoutUrl: string;
  /** `null` until payment. */
  nextBillingCycle: string | null;
  createdAt: string;
}

/**
 * What `subscriptions.updateBillingCycle(params)` accepts (`openapi.yaml`
 * `UpdateBillingCycleRequest`, renamed). Collection-level action — the id travels in the body,
 * not the path, mirroring the wire (SDK Naming Map v1.1 §04).
 */
export interface UpdateBillingCycleParams {
  /** Must belong to the authenticated seller. */
  subscriptionId: string;
  /** `YYYY-MM-DD` — today or a future date. */
  nextBillingCycle: string;
}

/**
 * What `subscriptions.changePreview(id, params)` and `subscriptions.change(id, params)` accept
 * (`openapi.yaml` `PlanChangeRequest`, renamed). Two shapes, never mixed, like a checkout item:
 * `pbpId` alone moves onto one of your own prices; `name`/`amount`/`intervalType`/`intervalCount`
 * together move onto a price you set here, which detaches the subscription from its product (VAT
 * is added to `amount` from your account's VAT settings).
 */
export type PlanChangeParams = (
  | {
      /** One of your active prices — `products.list()`'s `plan[].billingPeriods[].pbpId`. */
      pbpId: string;
      name?: never;
      amount?: never;
      intervalType?: never;
      intervalCount?: never;
    }
  | {
      name: string;
      /** Decimal string (e.g. `"1500"`), never a `number`. Minimum 50. */
      amount: string;
      /** `day`, `week`, `month` or `year`. `one_time` is refused. */
      intervalType: "day" | "week" | "month" | "year";
      /** 1–1095 for `day`, 1–156 for `week`, 1–36 for `month`, 1–3 for `year`. */
      intervalCount: number;
      pbpId?: never;
    }
) & {
  /**
   * How the change is billed. Omitted: `prorate_immediately`, the difference is worked out and paid
   * now. `next_billing_date`: nothing is paid now; the current plan runs to its expiry, then the
   * plan switches and the renewal is charged at the new price. The booking shows on the
   * subscription as `scheduledChange`.
   */
  prorationMode?: "prorate_immediately" | "next_billing_date";
};

/**
 * What a plan change costs — returned by `subscriptions.changePreview()` and
 * `subscriptions.change()` (`openapi.yaml` `PlanChangeQuote` / `PlanChangeResult`). With
 * `prorationMode: "next_billing_date"` nothing is worked out now: `basis`, the daily rates,
 * `remainingDays` and `creditAdded` are `null`, and `renewalAmount` is set instead.
 */
export interface PlanChangeQuote extends CheckoutSessionReasonFields {
  /** The plan the subscription is on now. `null` only from an API without it (before be-suqo #1725). */
  currentPlan: PlanSwitchPlan | null;
  /** The plan it moves onto. `null` only from an API without it (before be-suqo #1725). */
  newPlan: PlanSwitchPlan | null;
  /**
   * `upgrade`, `downgrade` or `lateral` (both prices cost the same per day: nothing is owed and the
   * expiry stays). Any other string decodes too.
   */
  type: PlanChangeType;
  /**
   * Where the current daily rate came from: `last_payment`, or `current_price` when no payment
   * record was found, so today's price was used. `null` for `next_billing_date`.
   */
  basis: PlanChangeBasis | null;
  /** Decimal string, four places. `null` for `next_billing_date`. */
  currentDailyRate: string | null;
  /** Decimal string, four places. `null` for `next_billing_date`. */
  newDailyRate: string | null;
  /** `null` for `next_billing_date`. */
  remainingDays: number | null;
  /** Whole NPR with VAT inside. Non-zero only on an upgrade, and then at least 50, but never more than one period of the new plan. */
  amountDue: number;
  /**
   * New expiry minus current expiry, in days. Can be negative: when more time is left than one new
   * period, or the unused value covers the new price, the new plan starts today for one period.
   */
  daysAdded: number;
  /**
   * Renewal credit this change adds, decimal string with two places (`"0.00"` when none): the
   * unused value above the new price, or the surplus of an upgrade raised to the NPR 50 minimum
   * (credited when the payment settles). `null` for `next_billing_date`.
   */
  creditAdded: string | null;
  /** `YYYY-MM-DD`. */
  newExpiryDate: string;
  /**
   * When the new plan starts. `prorate_immediately`: midnight today (Asia/Kathmandu) when nothing
   * is owed, `null` when a payment is due (the plan switches when it is paid).
   * `next_billing_date`: the current expiry. Kept as sent.
   */
  effectiveDate: string | null;
  /** The mode the change was quoted or made with. */
  prorationMode: ProrationMode;
  /**
   * `next_billing_date` only: one period of the new plan, whole NPR, offer applied, VAT included.
   * Indicative — the renewal is charged at the new plan's live price. `null` otherwise.
   */
  renewalAmount: number | null;
  /**
   * Set only by `change()` on an upgrade: the checkout session the buyer pays through. The plan
   * switches once they pay. `null` on every preview and whenever no payment is due.
   */
  checkoutSessionId: string | null;
  /** Where to send the buyer to pay for an upgrade; expires after 30 minutes. `null` whenever `checkoutSessionId` is. */
  checkoutUrl: string | null;
}

/** What a credit-covered renewal covers (`openapi.yaml` `CoveredByCredit`). Dates are `YYYY-MM-DD`; amounts are decimal strings. */
export interface CoveredByCredit {
  today: string;
  /** The day the subscription renews by itself, paid from credit. */
  autoRenewsOn: string;
  /** The end of the period that renewal pays for. */
  coveredUntil: string | null;
  planName: string;
  /** Human-readable cadence, e.g. `"Monthly"`. */
  intervalLabel: string;
  currency: string;
  /** The renewal price, all of it paid from credit. */
  renewalPrice: string;
  /** Always `"0.00"` here. */
  youPay: string;
  /** Credit left after the renewal. */
  creditLeft: string;
}

/**
 * `subscriptions.renew()`'s answer when the buyer's renewal credit pays the whole renewal
 * (`openapi.yaml` `RenewalCoveredByCredit`, sent with HTTP 200). No checkout session is opened and
 * there is nothing to pay: the subscription renews by itself on `coveredByCredit.autoRenewsOn`.
 */
export interface RenewalCoveredByCredit {
  /** A sentence saying the renewal is covered by credit. */
  detail: string;
  code: "covered_by_credit";
  coveredByCredit: CoveredByCredit;
}

/**
 * What `subscriptions.renew()` resolves: a checkout link for the buyer, or
 * {@link RenewalCoveredByCredit} when credit pays the whole renewal. Tell them apart with
 * `"checkoutUrl" in result`, or `"coveredByCredit" in result`.
 */
export type SubscriptionRenewal = CheckoutSessionResponse | RenewalCoveredByCredit;
