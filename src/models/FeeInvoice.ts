/**
 * Fee invoice model type (`specs/openapi.yaml` `FeeInvoice` — SDK-SPEC.md §5).
 *
 * @packageDocumentation
 */

import type { GatewayMode, Loose } from "./wireEnums.js";

/**
 * A monthly invoice for BYOP platform fees on one of your sub-seller links (`openapi.yaml`
 * `FeeInvoice`): one you issued, for the platform fee
 * plus your MDR, or one SUQO issued for its own fee.
 */
export interface FeeInvoice {
  /** The invoice number, e.g. `"SQ-FI-000123"`; also `invoice_id` on the `invoice.*` webhooks. */
  number: string;
  /** Who issued it: your own account id (`usr_…`), or `"suqo"`. */
  issuer: string;
  /** Who owes it (`usr_…`): the sub-seller, or you on SUQO's invoice for fees you collect. */
  payer: string;
  /** `YYYY-MM-DD`, the first day of the month the fees were taken in (Asia/Kathmandu). */
  period: string;
  /** `test` or `live`: the gateway environment the fees were taken in. */
  mode: GatewayMode;
  /** Decimal string, three places. Never coerced to a number. */
  amount: string;
  /** Decimal string, three places. */
  paidAmount: string;
  /** When it was paid; `null` while open. */
  paidAt: string | null;
  /** `open` or `paid`, or any value the API adds later. */
  status: "open" | "paid" | Loose;
  /**
   * A link the sub-seller pays this invoice with, without logging in; it works until the invoice is
   * paid. Anyone holding it can open it. `null` when it wouldn't work: SUQO's own invoice, one
   * that is paid, test-mode or under NPR 50, a deactivated sub-seller, or when you have no verified
   * payment method of your own.
   */
  payUrl: string | null;
}

/** What `feeInvoices.createCheckoutSession()` accepts (`openapi.yaml` `CreateFeeInvoiceCheckoutSessionRequest`, renamed). */
export interface CreateFeeInvoiceCheckoutSessionParams {
  /**
   * Where the sub-seller lands after paying, at most 200 characters. Not proof of payment: wait for
   * the `invoice.paid` webhook. If the sub-seller opens the same session from its invoice email or
   * dashboard before paying, this is dropped.
   */
  returnUrl: string;
}

/** The checkout in which a sub-seller pays one of your invoices (`openapi.yaml` `FeeInvoiceCheckoutSession`). */
export interface FeeInvoiceCheckoutSession {
  /** `cks_…`. */
  publicId: string;
  /** When `checkoutUrl` stops working, 10 minutes after the session was opened. Kept as sent. */
  expiresAt: string;
  /** Redirect the sub-seller here right away. */
  checkoutUrl: string;
}
