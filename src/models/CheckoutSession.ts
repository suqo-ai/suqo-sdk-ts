import type {
  CheckoutSessionReason,
  CheckoutSessionType,
  IntervalType,
  PlanChangeBasis,
  PlanChangeType,
  ProductType,
  VatType,
} from "./wireEnums.js";

/**
 * The `checkoutSessions` resource's model types (`specs/openapi.yaml` `CreateCheckoutSessionRequest`
 * / `CheckoutSessionResponse` / `CheckoutSession` — SDK-SPEC.md §5). Names per SDK Naming Map §5:
 * the request body is `*Params`, nested write shapes are `*Input` (as {@link
 * import("./Customer.js").CustomerInput}), and the response shared by `checkoutSessions.create()`
 * and `subscriptions.renew()` is {@link CheckoutSessionResponse}.
 *
 * @packageDocumentation
 */

/**
 * A catalogue item: charges an existing billing period at its catalogue price. The plan sets the
 * price and cadence, so none of the partner-priced fields may be sent alongside `pbpId` — the
 * `never` fields make that a compile error rather than an API 400.
 */
export interface CatalogueItemInput {
  /** Billing period to charge — `products.list()`'s `plan[].billingPeriods[].pbpId`. */
  pbpId: string;
  name?: never;
  amount?: never;
  intervalType?: never;
  intervalCount?: never;
}

/** A partner-priced item: charges a price you set, with no billing period behind it. */
export interface PartnerPricedItemInput {
  /** What the buyer sees on the checkout page. */
  name: string;
  /**
   * The exact price to charge, as a decimal string (e.g. `"2500.00"`). Must already include any
   * discount — SUQO charges this number as sent. Never a `number` (SDK-SPEC.md §5).
   */
  amount: string;
  /** `day`, `week`, `month`, `year` or `one_time`. */
  intervalType: IntervalType;
  /**
   * Cadence multiplier — `1` with `month` bills monthly. 1–1095 for `day`, 1–156 for `week`, 1–36
   * for `month`, 1–3 for `year`; must be `0` for `one_time`.
   */
  intervalCount: number;
  pbpId?: never;
}

/** One item in {@link CreateCheckoutSessionParams.items}: either a catalogue or a partner-priced item, never a mix. */
export type CheckoutItemInput = CatalogueItemInput | PartnerPricedItemInput;

/** What `checkoutSessions.create(params)` accepts (`openapi.yaml` `CreateCheckoutSessionRequest`, renamed). */
export interface CreateCheckoutSessionParams {
  /**
   * One to ten items. If two resolve to the same product (e.g. two billing periods of one
   * product), only the last is kept — silently, with no error.
   */
  items: CheckoutItemInput[];
  /** Where the buyer lands after paying. Not proof of payment — learn the outcome from the `checkout.*` webhooks. */
  returnUrl: string;
  /**
   * A `cus_…` already on your account (`customers.create()`). The buyer then goes straight to
   * payment and can't edit their details there. Omit it to have the buyer enter their full name,
   * email, phone and address at checkout.
   */
  customerId?: string;
}

/**
 * One side of a plan switch (`openapi.yaml` `PlanSwitchPlan`): the plan being left or the plan
 * being bought. Also on `subscriptions.change()`/`changePreview()` results as `currentPlan` and
 * `newPlan`.
 */
export interface PlanSwitchPlan {
  /** `null` for an inline price. */
  pbpId: string | null;
  /** The product's name, or the name of an inline price. */
  name: string | null;
  /** The product's type: `simple` or `tiered`. `null` for an inline price, or when the API doesn't send it. */
  type: ProductType | null;
  /** The plan's name (e.g. `"Pro"`). Set only on a `tiered` product; `null` otherwise. */
  planName: string | null;
  /**
   * One period at today's checkout price, whole NPR, offer applied and VAT included. `null` when
   * SUQO can't price the plan (Swagger says it is always an integer; be-suqo's `plan_summary` can
   * send `null`).
   */
  price: number | null;
  intervalType: IntervalType;
  intervalCount: number;
}

/** The plan being left and the plan being bought, on a plan-change session (`openapi.yaml` `PlanSwitch`). */
export interface PlanSwitch {
  oldPlan: PlanSwitchPlan;
  newPlan: PlanSwitchPlan;
}

/**
 * The quote a plan-change session was opened with (`openapi.yaml` `CheckoutSessionProration`).
 * Decimal fields are strings, never coerced to numbers.
 */
export interface CheckoutSessionProration {
  type: PlanChangeType;
  basis: PlanChangeBasis | null;
  currentDailyRate: string;
  newDailyRate: string;
  remainingDays: number;
  /** Whole NPR. */
  amountDue: number;
  /** Decimal string, two places. */
  creditAdded: string;
  daysAdded: number;
  /** `YYYY-MM-DD`. */
  newExpiryDate: string;
}

/**
 * Why a session was opened, and on a plan-change session what it switches. Shared by
 * {@link CheckoutSessionResponse} and {@link CheckoutSession}.
 */
export interface CheckoutSessionReasonFields {
  /**
   * `new`, `renewal`, `plan_change` or `billing_fee`, or any value the API adds later. `null` only
   * on a `subscriptions.change()` result that opened no session (a free switch).
   */
  reason: CheckoutSessionReason | null;
  /** Plan-change sessions only: the quote the session was opened with. `null` otherwise, and on plan-change sessions opened before the API added it. */
  proration: CheckoutSessionProration | null;
  /** Plan-change sessions only: the plan being left and the plan being bought. `null` otherwise. */
  planSwitch: PlanSwitch | null;
}

/**
 * The checkout link returned by `checkoutSessions.create()` and `subscriptions.renew()`
 * (`openapi.yaml` `CheckoutSessionResponse`).
 */
export interface CheckoutSessionResponse extends CheckoutSessionReasonFields {
  /** `cks_…` — also the `session_id` on the `checkout.*` webhooks. */
  publicId: string;
  /** When `checkoutUrl` stops working, about 30 minutes out. Kept as sent (may carry a `+05:45` offset). */
  expiresAt: string;
  /** Send the buyer here. Not proof of payment — wait for `checkout.succeeded`. */
  checkoutUrl: string;
}

/** One line of a {@link CheckoutSession} (`openapi.yaml` `CheckoutLineItem`). */
export interface CheckoutLineItem {
  /** The product name for a catalogue item; the name you sent for a partner-priced one. */
  name: string;
  /** Decimal string. Never coerced to a number — SDK-SPEC.md §5. */
  amount: string;
  /** The billing period for a catalogue item; `null` for a partner-priced one. */
  pbpId: string | null;
  currency: string;
  vatType: VatType | null;
  /** Decimal string, or `null`. */
  vatPercentage: string | null;
  /** Decimal string, or `null`. */
  discountAmount: string | null;
  intervalType: IntervalType;
  intervalCount: number;
  /** Human-readable cadence, e.g. `"Monthly"` or `"Every 2 months"`. */
  displayLabel: string;
  currentPeriodEnd: string | null;
  /** `YYYY-MM-DD` — how far a payment now would extend the subscription. */
  extendsTo: string | null;
  /** `YYYY-MM-DD`. */
  nextPaymentDue: string | null;
  /** Catalogue items only. */
  imageUrls?: string[];
  /** Partner-priced items only. */
  planName?: string | null;
  /**
   * The subscription this line pays for, on a renewal or plan-change item. Absent on a new
   * purchase, even once the buyer has started paying: get that id from the `line_items` of the
   * `checkout.succeeded` webhook.
   */
  subscriptionId?: string;
  /** Renewal items only, when the buyer has renewal credit: the balance this checkout was opened with. Decimal string. */
  creditBalance?: string;
  /** With `creditBalance`: the credit this payment spends. Decimal string. */
  creditApplied?: string;
  /** With `creditBalance`: what the buyer is charged, price and VAT less `creditApplied`. Decimal string. */
  payableAmount?: string;
}

/** The seller shown on a {@link CheckoutSession} (`openapi.yaml` `CheckoutSeller`). */
export interface CheckoutSeller {
  id: string;
  /** The seller's own contact number — personal data; don't log it. */
  phone: string;
  businessLogo: string | null;
  businessName: string;
}

/**
 * An open checkout session, as returned by `checkoutSessions.retrieve()` (`openapi.yaml`
 * `CheckoutSession`). Only an open session can be read: once paid or expired, retrieving it throws
 * `NotFoundError`. A started or failed payment doesn't close it: the buyer can try again until then.
 */
export interface CheckoutSession extends CheckoutSessionReasonFields {
  publicId: string;
  lineItems: CheckoutLineItem[];
  /** The `cus_…` the session was opened with, or `null` if the buyer enters their own details. */
  customerId: string | null;
  sellerDetails: CheckoutSeller;
  returnUrl: string;
  /** Kept as sent (may carry a `+05:45` offset). */
  expiresAt: string;
  completedAt: string | null;
  isExpired: boolean;
  /**
   * What the session was opened for: `"subscription"`, `"billing"` or `"parent_invoice"` today, and
   * any value the API adds later. `null` if the API doesn't send it.
   */
  sessionType: CheckoutSessionType | null;
}
