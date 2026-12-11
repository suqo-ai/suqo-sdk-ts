import type { CustomerInput } from "./Customer.js";
import { SubscriptionStatus } from "./Subscription.js";
import type { Loose } from "./wireEnums.js";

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
export type PlanChangeParams =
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
      /** `day`, `week`, `month` or `year`. `one_time` is refused (`ValidationError`). */
      intervalType: "day" | "week" | "month" | "year";
      /** 1–1095 for `day`, 1–156 for `week`, 1–36 for `month`, 1–3 for `year`. */
      intervalCount: number;
      pbpId?: never;
    };

/**
 * What a plan change costs — returned by `subscriptions.changePreview()` and
 * `subscriptions.change()` (`openapi.yaml` `PlanChangeQuote` / `PlanChangeResult`).
 */
export interface PlanChangeQuote {
  /**
   * `upgrade`, `downgrade` or `lateral` (both prices cost the same per day: nothing is owed and the
   * expiry stays). Any other string decodes too.
   */
  type: "upgrade" | "downgrade" | "lateral" | Loose;
  /**
   * Where the current daily rate came from: `last_payment`, or `current_price` when no payment
   * record was found, so today's price was used. Any other string decodes too.
   */
  basis: "last_payment" | "current_price" | Loose;
  /** Decimal string, four places. */
  currentDailyRate: string;
  /** Decimal string, four places. */
  newDailyRate: string;
  remainingDays: number;
  /** Whole NPR with VAT inside. Non-zero only on an upgrade, and then at least 50. */
  amountDue: number;
  /** Days added to the expiry: a downgrade's extra days, or the top-up when an upgrade is rounded up to the 50 minimum. */
  daysAdded: number;
  /** `YYYY-MM-DD`. */
  newExpiryDate: string;
  /**
   * Set only by `change()` on an upgrade: the checkout session the buyer pays through. The plan
   * switches once they pay. `null` on every preview and whenever the change applied at once.
   */
  checkoutSessionId: string | null;
  /** Where to send the buyer to pay for an upgrade; expires after 30 minutes. `null` whenever `checkoutSessionId` is. */
  checkoutUrl: string | null;
}
