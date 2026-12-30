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
}
