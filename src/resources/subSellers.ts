import { SuqoConfigError } from "../errors/SuqoError.js";
import type { HttpClient } from "../http/HttpClient.js";
import {
  bridgeAutoPaging,
  deserializePage,
  toPageQuery,
  type Page,
  type PageParams,
} from "../pagination.js";
import type {
  RegisterSubSellerParams,
  ResubmitSubSellerKycParams,
  SubSeller,
  SubSellerConsent,
  SubSellerMdr,
  SubSellerRegistration,
  UpdateSubSellerMdrParams,
  UploadFile,
  VerifySubSellerConsentParams,
} from "../models/index.js";
import { assertPathId } from "../utils/index.js";

/** No trailing slash here; `HttpClient`/`buildUrl` guarantees it. */
const SUB_SELLERS_PATH = "/api/v1/sub-sellers";

interface WireSubSellerKyc {
  status: string;
  rejection_reason?: string | null;
  resubmitted_at?: string | null;
  verified_at?: string | null;
}

interface WireSubSeller {
  id: string;
  email: string;
  legal_business_name?: string | null;
  kyc: WireSubSellerKyc;
  created_at: string;
}

/** `openapi.yaml`'s `SubSellerMdr`. `mdr_value` is a decimal string (it may arrive as a number). */
interface WireSubSellerMdr {
  mdr_type?: string | null;
  mdr_value?: string | number | null;
}

function deserializeMdr(wire: WireSubSellerMdr): SubSellerMdr {
  return {
    mdrType: wire.mdr_type ?? null,
    mdrValue: wire.mdr_value == null ? null : String(wire.mdr_value),
  };
}

interface WireConsentRequest {
  consent_id: string;
  detail: string;
}

/** Exported for direct unit testing — not part of the SDK's public surface. */
export function deserializeSubSeller(wire: WireSubSeller): SubSeller {
  return {
    id: wire.id,
    email: wire.email,
    legalBusinessName: wire.legal_business_name ?? null,
    kyc: {
      status: wire.kyc.status,
      rejectionReason: wire.kyc.rejection_reason ?? null,
      resubmittedAt: wire.kyc.resubmitted_at ?? null,
      verifiedAt: wire.kyc.verified_at ?? null,
    },
    createdAt: wire.created_at,
  };
}

function deserializeConsent(wire: WireConsentRequest): SubSellerConsent {
  return { consentId: wire.consent_id, detail: wire.detail };
}

/** `legalBusinessName` → `legal_business_name`. */
function toSnakeCase(key: string): string {
  return key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}

function isUploadFile(value: unknown): value is UploadFile {
  return (
    value instanceof Blob || (typeof value === "object" && value !== null && "content" in value)
  );
}

function appendFile(form: FormData, key: string, file: UploadFile, method: string): void {
  if (file instanceof Blob) {
    const name = (file as { name?: unknown }).name;
    // A bare Blob would go up as "blob", and the API refuses a file whose extension doesn't match
    // its content — fail here with the fix rather than with a confusing 400.
    if (typeof name !== "string" || name.length === 0) {
      throw new SuqoConfigError(
        `${method}(): "${key}" needs a filename — pass a File, or { filename, content }`,
      );
    }
    form.append(key, file, name);
    return;
  }
  if (!file.filename) {
    throw new SuqoConfigError(`${method}(): "${key}" needs a non-empty filename`);
  }
  // Cast: TS 5.7+ types a Uint8Array over a possibly shared buffer as not a BlobPart; Blob copies it.
  const blob = file.content instanceof Blob ? file.content : new Blob([file.content as BlobPart]);
  form.append(key, blob, file.filename);
}

/** camelCase fields → a multipart body with snake_case keys. `undefined` fields are left out. */
function toFormData(fields: object, method: string): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    const wireKey = toSnakeCase(key);
    if (isUploadFile(value)) appendFile(form, wireKey, value, method);
    else form.append(wireKey, String(value));
  }
  return form;
}

/**
 * `client.subSellers` (SDK-SPEC.md §5, §6) — the businesses your account acts for. Register one
 * (or ask an existing SUQO business for consent), watch its KYC, and resubmit KYC after a
 * rejection. To act *as* one, use `suqo.withAccount(subSeller.id)`.
 *
 * Every method here manages your own sub-sellers, so the API refuses them with a `Suqo-Account`
 * header: called on a `withAccount()` client they throw `SuqoConfigError` before any request.
 * Your own account must be KYC-verified (`KycRequiredError` otherwise).
 */
export class SubSellersResource {
  readonly #http: HttpClient;

  constructor(http: HttpClient) {
    this.#http = http;
  }

  #assertOwnAccount(method: string): void {
    if (this.#http.account !== null) {
      throw new SuqoConfigError(
        `subSellers.${method}() manages your own sub-sellers and can't be sent with an account — ` +
          "call it on a client without withAccount()",
      );
    }
  }

  /**
   * Your active sub-sellers, newest first. Paginated (SDK-SPEC.md §6). Deactivated ones are left
   * out.
   */
  async list(params?: PageParams): Promise<Page<SubSeller>> {
    this.#assertOwnAccount("list");
    const wire = await this.#http.request<Page<WireSubSeller>>({
      method: "GET",
      path: SUB_SELLERS_PATH,
      query: toPageQuery(params),
    });
    return deserializePage(wire, deserializeSubSeller);
  }

  /** Iterates every sub-seller across every page, following `next` until it's `null` (SDK-SPEC.md §6). */
  autoPaging(params?: PageParams): AsyncIterableIterator<SubSeller> {
    this.#assertOwnAccount("autoPaging");
    return bridgeAutoPaging(
      () => this.list(params),
      async (nextUrl) => {
        const wire = await this.#http.request<Page<WireSubSeller>>({
          method: "GET",
          path: nextUrl,
        });
        return deserializePage(wire, deserializeSubSeller);
      },
    );
  }

  /**
   * Creates a sub-seller and submits its KYC in one `multipart/form-data` call. It starts at
   * `KYC_VERIFICATION_PENDING` and can't bill until SUQO approves it; the business is emailed an
   * invitation to set a password.
   *
   * If `email` already belongs to a SUQO account, nothing is created and the KYC is ignored:
   * resolves `{ result: "consent_requested", consentId }` instead — finish with
   * {@link SubSellersResource.verifyConsent}. A rejected field is a `ValidationError` (keys are
   * snake_case wire names, e.g. `fieldErrors.legal_business_name`); an account you already act for
   * is `fieldErrors.email`. Rate-limited (10 an hour by default, `RateLimitError`); never retried.
   */
  async register(params: RegisterSubSellerParams): Promise<SubSellerRegistration> {
    this.#assertOwnAccount("register");
    const wire = await this.#http.request<WireSubSeller | WireConsentRequest>({
      method: "POST",
      path: `${SUB_SELLERS_PATH}/registration`,
      body: toFormData(params, "subSellers.register"),
    });
    // 201 carries the sub-seller, 202 a consent request; the body tells them apart.
    if ("consent_id" in wire)
      return { result: "consent_requested", ...deserializeConsent(wire) };
    return { result: "created", subSeller: deserializeSubSeller(wire) };
  }

  /**
   * Asks a business already on SUQO to let you act for it: a one-time code goes to its registered
   * email, and the answer is the same whether or not one did. The business gives you the code;
   * send it to {@link SubSellersResource.verifyConsent}. Sends only the email — if it isn't on
   * SUQO, the API treats the call as a registration and answers `ValidationError` for the missing
   * KYC fields; use {@link SubSellersResource.register} for a new business. Shares `register()`'s
   * rate limit; never retried.
   */
  async requestConsent(email: string): Promise<SubSellerConsent> {
    this.#assertOwnAccount("requestConsent");
    const wire = await this.#http.request<WireConsentRequest>({
      method: "POST",
      path: `${SUB_SELLERS_PATH}/registration`,
      body: toFormData({ email }, "subSellers.requestConsent"),
    });
    return deserializeConsent(wire);
  }

  /**
   * Checks the code the business gave you and, on success, adds it: resolves the {@link SubSeller}
   * to pass to `suqo.withAccount()`. A consent allows 5 wrong tries and 10 minutes; every failure
   * (wrong, expired or reused code, unknown `consentId`) is the same `ValidationError` on
   * `fieldErrors.code`. Rate-limited per account (20 an hour by default, from be-suqo's
   * `THROTTLE_RATE_SUB_SELLER_CONSENT`; Swagger doesn't state the figure); never retried.
   */
  async verifyConsent(
    consentId: string,
    params: VerifySubSellerConsentParams,
  ): Promise<SubSeller> {
    this.#assertOwnAccount("verifyConsent");
    assertPathId(consentId, "subSellers.verifyConsent");
    const wire = await this.#http.request<WireSubSeller>({
      method: "POST",
      path: `${SUB_SELLERS_PATH}/consent/${encodeURIComponent(consentId)}/verify`,
      body: { code: params.code },
    });
    return deserializeSubSeller(wire);
  }

  /**
   * Sends a sub-seller's KYC again, e.g. after a rejection — only the fields given, as
   * `multipart/form-data`. Works only while its KYC is `KYC_RE_VERIFICATION` or `KYC_INCOMPLETE`
   * (otherwise `ValidationError`); the status then moves to `KYC_VERIFICATION_PENDING`. An id that
   * isn't one of your active sub-sellers is `NotFoundError`. Shares `register()`'s rate limit;
   * never retried. Throws `SuqoConfigError` for an empty `params`, before any request.
   */
  async resubmitKyc(subSellerId: string, params: ResubmitSubSellerKycParams): Promise<SubSeller> {
    this.#assertOwnAccount("resubmitKyc");
    assertPathId(subSellerId, "subSellers.resubmitKyc");
    if (!Object.values(params ?? {}).some((v) => v !== undefined)) {
      throw new SuqoConfigError("subSellers.resubmitKyc() needs at least one field to resubmit");
    }
    const wire = await this.#http.request<WireSubSeller>({
      method: "PATCH",
      path: `${SUB_SELLERS_PATH}/${encodeURIComponent(subSellerId)}/kyc`,
      body: toFormData(params, "subSellers.resubmitKyc"),
    });
    return deserializeSubSeller(wire);
  }

  /**
   * Your MDR (merchant discount rate) on one sub-seller's BYOP payments. Both fields are `null`
   * when no MDR is set. An id that isn't one of your active sub-sellers is `NotFoundError`; needs
   * your own KYC verified (`KycRequiredError`).
   */
  async retrieveMdr(subSellerId: string): Promise<SubSellerMdr> {
    this.#assertOwnAccount("retrieveMdr");
    assertPathId(subSellerId, "subSellers.retrieveMdr");
    const wire = await this.#http.request<WireSubSellerMdr>({
      method: "GET",
      path: `${SUB_SELLERS_PATH}/${encodeURIComponent(subSellerId)}/mdr`,
    });
    return deserializeMdr(wire);
  }

  /**
   * Sets your MDR on one sub-seller's BYOP payments, or clears it with both fields `null`. A
   * partial update (`PATCH`): only the fields you pass are sent, and the saved MDR must end up with
   * both set or both `null`. The type must match SUQO's platform fee type on that sub-seller
   * (`fieldErrors.mdr_type`); a negative value is `fieldErrors.mdr_value`; a lone type or value or
   * a percent over 100 is a `ValidationError` with `fieldErrors.non_field_errors`. A change applies
   * to later payments only. Not auto-retryable (SDK-SPEC.md §8, §12).
   */
  async updateMdr(subSellerId: string, params: UpdateSubSellerMdrParams): Promise<SubSellerMdr> {
    this.#assertOwnAccount("updateMdr");
    assertPathId(subSellerId, "subSellers.updateMdr");
    const body: { mdr_type?: string | null; mdr_value?: string | null } = {};
    if (params?.mdrType !== undefined) body.mdr_type = params.mdrType;
    if (params?.mdrValue !== undefined) body.mdr_value = params.mdrValue;
    if (Object.keys(body).length === 0) {
      throw new SuqoConfigError("subSellers.updateMdr() needs mdrType, mdrValue or both");
    }
    const wire = await this.#http.request<WireSubSellerMdr, unknown>({
      method: "PATCH",
      path: `${SUB_SELLERS_PATH}/${encodeURIComponent(subSellerId)}/mdr`,
      body,
    });
    return deserializeMdr(wire);
  }
}
