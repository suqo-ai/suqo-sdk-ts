import { SuqoConfigError } from "../errors/SuqoError.js";
import type { HttpClient } from "../http/HttpClient.js";
import { bridgeAutoPaging, deserializePage, toPageQuery, type Page, type PageParams } from "../pagination.js";
import type {
  CreateFeeInvoiceCheckoutSessionParams,
  FeeInvoice,
  FeeInvoiceCheckoutSession,
} from "../models/index.js";
import { assertPathId } from "../utils/index.js";

/** No trailing slash here; `HttpClient`/`buildUrl` guarantees it. */
const FEE_INVOICES_PATH = "/api/v1/fee-invoices";

/** Where be-suqo #1761 moved the invoices; the list above still waits on a decision (openapi.yaml `listFeeInvoices`). */
const FEE_INVOICE_CHECKOUT_BASE_PATH = "/api/v1/fees/invoices";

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
  pay_url?: string | null;
}

interface WireFeeInvoiceCheckoutSession {
  public_id: string;
  expires_at: string;
  checkout_url: string;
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
    payUrl: wire.pay_url ?? null,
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
        `feeInvoices.${method}() works on your own invoices and can't be sent with an account — ` +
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

  /**
   * Opens the checkout in which a sub-seller pays one of the invoices you issued, in full, on your
   * own payment accounts (`openapi.yaml` `createFeeInvoiceCheckoutSession`). Redirect the
   * sub-seller to `checkoutUrl` right away: it lasts 10 minutes. Calling again returns the same
   * session while it is open and unpaid. The `invoice.paid` webhook says when the invoice is paid.
   *
   * `number` is the invoice's `number` (`invoice_id` on the `invoice.*` webhooks). Throws
   * `NotFoundError` unless it is an open live-mode invoice you issued, and `ValidationError` when it
   * can't be paid online or a payment is already in progress (`rawBody.retry_at` then says when to
   * try again). Shares `checkoutSessions.create()`'s rate limit (`RateLimitError`). Needs your KYC
   * verified (`KycRequiredError`). Never retried automatically (SDK-SPEC.md §8, §12).
   */
  async createCheckoutSession(
    number: string,
    params: CreateFeeInvoiceCheckoutSessionParams,
  ): Promise<FeeInvoiceCheckoutSession> {
    this.#assertOwnAccount("createCheckoutSession");
    assertPathId(number, "feeInvoices.createCheckoutSession");
    const wire = await this.#http.request<WireFeeInvoiceCheckoutSession, unknown>({
      method: "POST",
      path: `${FEE_INVOICE_CHECKOUT_BASE_PATH}/${encodeURIComponent(number)}/checkout-session`,
      body: { return_url: params.returnUrl },
    });
    return { publicId: wire.public_id, expiresAt: wire.expires_at, checkoutUrl: wire.checkout_url };
  }
}
