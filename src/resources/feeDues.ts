import type { HttpClient } from "../http/HttpClient.js";
import { bridgeAutoPaging, deserializePage, toPageQuery, type Page } from "../pagination.js";
import type { FeeDue, FeeDuePage, FeeDuesTotals, ListFeeDuesParams } from "../models/index.js";

/** No trailing slash here; `HttpClient`/`buildUrl` guarantees it. */
const FEE_DUES_PATH = "/api/v1/fees/dues";

interface WireFeeDue {
  transaction_id: string;
  date: string;
  amount: string | number;
  gateway_fee: string | number;
  net_amount: string | number;
  total_fee: string | number;
  status: string;
  parent?: { id: string; platform_fee: string | number; parent_fee: string | number } | null;
}

interface WireFeeDuesTotals {
  platform: {
    due_now: string | number;
    invoiced: string | number;
    accruing: string | number;
    total: string | number;
  };
  parent: { invoiced: string | number; accruing: string | number; total: string | number };
  gateway_fees: string | number;
}

type WireFeeDueListEnvelope = Page<WireFeeDue> & { totals: WireFeeDuesTotals };

/** Exported for direct unit testing — not part of the SDK's public surface. */
export function deserializeFeeDue(wire: WireFeeDue): FeeDue {
  return {
    transactionId: wire.transaction_id,
    date: wire.date,
    amount: String(wire.amount),
    gatewayFee: String(wire.gateway_fee),
    netAmount: String(wire.net_amount),
    totalFee: String(wire.total_fee),
    status: wire.status,
    parent: wire.parent
      ? {
          id: wire.parent.id,
          platformFee: String(wire.parent.platform_fee),
          parentFee: String(wire.parent.parent_fee),
        }
      : null,
  };
}

function deserializeTotals(wire: WireFeeDuesTotals): FeeDuesTotals {
  return {
    platform: {
      dueNow: String(wire.platform.due_now),
      invoiced: String(wire.platform.invoiced),
      accruing: String(wire.platform.accruing),
      total: String(wire.platform.total),
    },
    parent: {
      invoiced: String(wire.parent.invoiced),
      accruing: String(wire.parent.accruing),
      total: String(wire.parent.total),
    },
    gatewayFees: String(wire.gateway_fees),
  };
}

function deserializeFeeDuePage(wire: WireFeeDueListEnvelope): FeeDuePage {
  return { ...deserializePage(wire, deserializeFeeDue), totals: deserializeTotals(wire.totals) };
}

/**
 * `client.feeDues` (SDK-SPEC.md §5, §6; `openapi.yaml` `listFeeDues`). The fee on each of your live
 * BYOP payments, what you still owe, and who you pay it to: SUQO, or the parent the payment was
 * made through. On a `withAccount()` client, only that sub-seller's payments made through you.
 */
export class FeeDuesResource {
  readonly #http: HttpClient;

  constructor(http: HttpClient) {
    this.#http = http;
  }

  /**
   * Fees on your live BYOP payments, newest first, with `totals` alongside the common envelope
   * (SDK-SPEC.md §6). `totals` ignore the page and the filters. Test-mode payments are never listed.
   * Needs the account's KYC verified (`KycRequiredError`).
   */
  async list(params?: ListFeeDuesParams): Promise<FeeDuePage> {
    const wire = await this.#http.request<WireFeeDueListEnvelope>({
      method: "GET",
      path: FEE_DUES_PATH,
      query: {
        ...toPageQuery(params),
        status: params?.status,
        date_from: params?.dateFrom,
        date_to: params?.dateTo,
      },
    });
    return deserializeFeeDuePage(wire);
  }

  /** Iterates every fee across every page, following `next` until it's `null` (SDK-SPEC.md §6). */
  autoPaging(params?: ListFeeDuesParams): AsyncIterableIterator<FeeDue> {
    return bridgeAutoPaging(() => this.list(params), async (nextUrl) => {
      const wire = await this.#http.request<WireFeeDueListEnvelope>({ method: "GET", path: nextUrl });
      return deserializeFeeDuePage(wire);
    });
  }
}
