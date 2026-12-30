import { SuqoConfigError } from "../errors/SuqoError.js";
import type { HttpClient } from "../http/HttpClient.js";
import { bridgeAutoPaging, deserializePage, toPageQuery, type Page, type PageParams } from "../pagination.js";
import type { FeeInvoice } from "../models/index.js";

/** No trailing slash here; `HttpClient`/`buildUrl` guarantees it. */
const FEE_INVOICES_PATH = "/api/v1/fees/invoices";

interface WireFeeInvoice {
  number: string;
  issuer: string;
  payer: string;
  period: string;
  mode: string;
  amount: string | number;
  paid_amount: string | number;
  paid_at?: string | null;
  status: string;
}

/** Exported for direct unit testing — not part of the SDK's public surface. */
export function deserializeFeeInvoice(wire: WireFeeInvoice): FeeInvoice {
  return {
    number: wire.number,
    issuer: wire.issuer,
    payer: wire.payer,
    period: wire.period,
    mode: wire.mode,
    amount: String(wire.amount),
    paidAmount: String(wire.paid_amount),
    paidAt: wire.paid_at ?? null,
    status: wire.status,
  };
}

/**
 * `client.feeInvoices` (SDK-SPEC.md §5, §6; `openapi.yaml` `listFeeInvoices`). The monthly fee
 * invoices on your sub-seller links: the ones you issued (SUQO's platform fee plus your MDR,
 * `subSellers.updateMdr()`), and SUQO's own on those links.
 */
export class FeeInvoicesResource {
  readonly #http: HttpClient;

  constructor(http: HttpClient) {
    this.#http = http;
  }

  #assertOwnAccount(method: string): void {
    if (this.#http.account !== null) {
      throw new SuqoConfigError(
        `feeInvoices.${method}() lists your own invoices and can't be sent with an account — ` +
          "call it on a client without withAccount()",
      );
    }
  }

  /**
   * Fee invoices you issued, plus SUQO's on your sub-seller links, newest period first. Paginated
   * (SDK-SPEC.md §6). Needs your KYC verified (`KycRequiredError`).
   */
  async list(params?: PageParams): Promise<Page<FeeInvoice>> {
    this.#assertOwnAccount("list");
    const wire = await this.#http.request<Page<WireFeeInvoice>>({
      method: "GET",
      path: FEE_INVOICES_PATH,
      query: toPageQuery(params),
    });
    return deserializePage(wire, deserializeFeeInvoice);
  }

  /** Iterates every fee invoice across every page, following `next` until it's `null` (SDK-SPEC.md §6). */
  autoPaging(params?: PageParams): AsyncIterableIterator<FeeInvoice> {
    this.#assertOwnAccount("autoPaging");
    return bridgeAutoPaging(() => this.list(params), async (nextUrl) => {
      const wire = await this.#http.request<Page<WireFeeInvoice>>({ method: "GET", path: nextUrl });
      return deserializePage(wire, deserializeFeeInvoice);
    });
  }
}
