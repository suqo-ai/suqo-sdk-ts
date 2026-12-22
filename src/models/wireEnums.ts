/**
 * Wire enums shared by several models. Each is the known values **or** any other string — the
 * same "loose autocomplete" idiom as {@link import("./Subscription.js").SubscriptionStatus}: a
 * value the API adds later still decodes instead of breaking deployed code (SDK Naming Map §9,
 * "decoders must round-trip an unknown value").
 *
 * Internal aliases only — not exported from the package barrel, because the Naming Map registers
 * no public name for them. Fields that use them show the expanded union to callers.
 *
 * @packageDocumentation
 */

// eslint-disable-next-line @typescript-eslint/ban-types
export type Loose = string & {};

/** Billing cadence. `one_time` is a single purchase, not a cadence (no next billing date). */
export type IntervalType = "day" | "week" | "month" | "year" | "one_time" | Loose;

/** Whether a VAT percentage is already included in a price or added on top. */
export type VatType = "inclusive" | "exclusive" | Loose;

/** A product's pricing model. */
export type ProductType = "simple" | "tiered" | Loose;

/** What a checkout session was opened for. `parent_invoice`: a sub-seller paying its parent's fee invoice. */
export type CheckoutSessionType = "subscription" | "billing" | "parent_invoice" | Loose;

/** Why a checkout session was opened. Unlike {@link CheckoutSessionType}, this tells a renewal and a plan change apart. */
export type CheckoutSessionReason = "new" | "renewal" | "plan_change" | "billing_fee" | Loose;

/** A plan change's direction: `lateral` costs the same per day. */
export type PlanChangeType = "upgrade" | "downgrade" | "lateral" | Loose;

/** Where a plan change's current daily rate came from. */
export type PlanChangeBasis = "last_payment" | "current_price" | Loose;

/** How a plan change is billed: now, or at the current expiry. */
export type ProrationMode = "prorate_immediately" | "next_billing_date" | Loose;

/** Whether a fee type is a percentage or a fixed NPR amount. */
export type FeeType = "percent" | "fixed" | Loose;

/** Where a BYOP fee stands: payable now, waiting for the monthly invoice, on an open invoice, or paid. */
export type FeeStatus = "due" | "accruing" | "invoiced" | "paid" | Loose;

/** A gateway environment: `test` (gateway UAT) or `live`. */
export type GatewayMode = "test" | "live" | Loose;

/** A payout's state. Upper-case on the wire, unlike every other enum here. */
export type PayoutStatus = "PENDING" | "COMPLETED" | Loose;
/** A BYOP payment method's gateway. The list sends `fonepay-checkout` where Swagger says `fonepay`. */
export type PaymentType =
  | "esewa"
  | "khalti"
  | "nps"
  | "connectips"
  | "fonepay-checkout"
  | Loose;

/** A sub-seller's KYC state. Upper-case on the wire, like {@link PayoutStatus}. */
export type KycStatus =
  | "KYC_INCOMPLETE"
  | "KYC_VERIFICATION_PENDING"
  | "KYC_VERIFIED"
  | "KYC_RE_VERIFICATION"
  | Loose;

/** The tax document a business registers with. */
export type TaxDocumentType = "pan" | "vat" | Loose;
