/**
 * Fee dues model types (`specs/openapi.yaml` `FeeDue` — SDK-SPEC.md §5).
 *
 * @packageDocumentation
 */

import type { Page, PageParams } from "../pagination.js";
import type { FeeStatus } from "./wireEnums.js";

/** The split of a fee paid to a parent (`openapi.yaml` `FeeDueParent`). Decimal strings, three places. */
export interface FeeDueParent {
  /** The parent's account id (`usr_…`). */
  id: string;
  /** SUQO's platform fee, which the parent passes on. */
  platformFee: string;
  /** The parent's own fee (its MDR). */
  parentFee: string;
}

/**
 * One live BYOP payment's fee, as the seller pays it (`openapi.yaml` `FeeDue`). Every amount is a
 * decimal string with three places, never coerced to a number.
 */
export interface FeeDue {
  transactionId: string;
  /** When the payment was made (ISO 8601). */
  date: string;
  /** What the buyer paid. */
  amount: string;
  /** The payment gateway's own fee. */
  gatewayFee: string;
  netAmount: string;
  /** What the seller owes: the platform fee, plus the parent's fee when `parent` is set. */
  totalFee: string;
  /**
   * `due` (payable now), `accruing` (waiting for the monthly invoice), `invoiced` or `paid`, or any
   * value the API adds later. When `parent` is set, it follows the parent's invoice.
   */
  status: FeeStatus;
  /** Who the fee is paid to: `null` for SUQO, else the parent the payment was made through. */
  parent: FeeDueParent | null;
}

/** Unpaid fees owed to SUQO (`openapi.yaml` `FeeDuesPlatformTotals`). */
export interface FeeDuesPlatformTotals {
  dueNow: string;
  invoiced: string;
  accruing: string;
  /** `dueNow` + `invoiced` + `accruing`. */
  total: string;
}

/** Unpaid fees owed to a parent, platform fee included (`openapi.yaml` `FeeDuesParentTotals`). */
export interface FeeDuesParentTotals {
  invoiced: string;
  accruing: string;
  /** `invoiced` + `accruing`. */
  total: string;
}

/**
 * What the seller owes, by who it pays (`openapi.yaml` `FeeDuesTotals`). Covers every fee, not just
 * the page or the filters. Decimal strings, three places.
 */
export interface FeeDuesTotals {
  platform: FeeDuesPlatformTotals;
  parent: FeeDuesParentTotals;
  /** Gateway fees on every payment, paid ones included. */
  gatewayFees: string;
}

/** What `feeDues.list()` returns: the usual page, plus `totals`. */
export type FeeDuePage = Page<FeeDue> & { totals: FeeDuesTotals };

/** What `feeDues.list()` and `.autoPaging()` accept. */
export interface ListFeeDuesParams extends PageParams {
  /**
   * Matches the status of SUQO's own fee. For a payment made through a parent that can differ from
   * the row's `status`, which follows the parent's invoice.
   */
  status?: FeeStatus;
  /** `YYYY-MM-DD`, inclusive (Asia/Kathmandu): payments made on or after this day. */
  dateFrom?: string;
  /** `YYYY-MM-DD`, inclusive (Asia/Kathmandu): payments made on or before this day. */
  dateTo?: string;
}
