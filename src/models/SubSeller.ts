/**
 * Sub-seller model types (SDK-SPEC.md §5). A sub-seller is a business your account acts for: you
 * register it (or, if it is already on SUQO, ask its consent), then send its `id` as the
 * `Suqo-Account` header — `suqo.withAccount(id)` — to run any other call as that business.
 *
 * @packageDocumentation
 */
import type { FeeType, KycStatus, TaxDocumentType } from "./wireEnums.js";

/** A sub-seller's KYC review state. */
export interface SubSellerKyc {
  /**
   * `KYC_VERIFICATION_PENDING` while under review, `KYC_VERIFIED` once approved,
   * `KYC_RE_VERIFICATION` when rejected (see `rejectionReason`), `KYC_INCOMPLETE` when details
   * are missing. Billing calls made as the sub-seller need `KYC_VERIFIED`.
   *
   * On the sandbox nobody reviews KYC, so a submitted KYC shows `KYC_VERIFIED` straight away,
   * with `verifiedAt` still `null`. `kyc.status_changed` events keep the stored
   * `KYC_VERIFICATION_PENDING`.
   */
  status: KycStatus;
  /** Plain text, only while `status` is `KYC_RE_VERIFICATION`; otherwise `null`. */
  rejectionReason: string | null;
  /** ISO 8601, when KYC was last resubmitted, or `null`. */
  resubmittedAt: string | null;
  /** ISO 8601, when KYC was approved, or `null`. */
  verifiedAt: string | null;
}

/** A business your account acts for (`subSellers.list()`, `.register()`, `.verifyConsent()`, `.resubmitKyc()`). */
export interface SubSeller {
  /** `usr_…` — pass it to `suqo.withAccount(id)` to act as this business. */
  id: string;
  email: string;
  legalBusinessName: string | null;
  kyc: SubSellerKyc;
  /** ISO 8601, when the account was created. */
  createdAt: string;
}

/**
 * A file to upload: a `File` (its `name` is used), or any `Blob`/bytes with an explicit
 * `filename`. The extension must match the content — the API checks the file's leading bytes.
 */
export type UploadFile =
  | (Blob & { readonly name: string })
  | { filename: string; content: Blob | ArrayBuffer | Uint8Array };

/** KYC details. Sent as `multipart/form-data`; keys go snake_case on the wire. */
export interface SubSellerKycFields {
  legalBusinessName: string;
  contactPersonName: string;
  businessAddress: string;
  /**
   * Optional. When set, `number` is required too. Registering without them is accepted, but the
   * KYC is then incomplete (`KYC_INCOMPLETE`) until both are sent through `resubmitKyc()`.
   */
  taxDocumentType?: TaxDocumentType;
  /** The PAN or VAT number, at least 9 characters. Optional; required when `taxDocumentType` is set. */
  number?: string;
  /** PDF, PNG, JPEG or WebP, at most 20 MB. */
  registrationDocument: UploadFile;
  /** Optional image, at most 20 MB. */
  businessLogo?: UploadFile;
}

/** What `subSellers.register()` accepts. */
export interface RegisterSubSellerParams extends SubSellerKycFields {
  /** The business's login email. It is emailed an invitation to set a password. */
  email: string;
  /** Optional Nepali mobile number (10 digits starting 96, 97 or 98; `+977`/`0` prefixes accepted). */
  phone?: string;
}

/** What `subSellers.verifyConsent(consentId, params)` accepts. */
export interface VerifySubSellerConsentParams {
  /** The one-time code the business received by email and gave you. */
  code: string;
}

/** What `subSellers.resubmitKyc()` accepts: any of the KYC fields, at least one. */
export type ResubmitSubSellerKycParams = Partial<SubSellerKycFields>;

/**
 * The answer when the email already belongs to a SUQO account: nothing was created, and a code
 * may have gone to that business (the answer is the same either way). Send the code the business
 * gives you to `subSellers.verifyConsent(consentId, { code })`.
 */
export interface SubSellerConsent {
  /** `con_…` */
  consentId: string;
  detail: string;
}

/**
 * What `subSellers.register()` resolves: `"created"` with the new sub-seller (`201`), or
 * `"consent_requested"` when the email is already on SUQO (`202`).
 */
export type SubSellerRegistration =
  | { result: "created"; subSeller: SubSeller }
  | ({ result: "consent_requested" } & SubSellerConsent);

/**
 * Your MDR (merchant discount rate) on one sub-seller's BYOP payments (`openapi.yaml`
 * `SubSellerMdr`): charged to the sub-seller on top of SUQO's platform fee and invoiced to it
 * monthly. Both `null` means no MDR.
 */
export interface SubSellerMdr {
  /**
   * `percent` or `fixed` (NPR per payment), or any value the API adds later. Either works
   * whatever type SUQO's platform fee is. `null` when no MDR is set.
   */
  mdrType: FeeType | null;
  /** Decimal string, two places (e.g. `"2.50"`). `null` when no MDR is set. */
  mdrValue: string | null;
}

/**
 * What `subSellers.updateMdr(subSellerId, params)` accepts (`openapi.yaml` `UpdateSubSellerMdrRequest`,
 * renamed). A partial update: send either field or both. The saved MDR must end up with both set,
 * or both `null` (no MDR), so to set or clear it send both. Send both to change the type too: the
 * value isn't converted.
 */
export interface UpdateSubSellerMdrParams {
  /** `percent` or `fixed` (NPR per payment), whatever type SUQO's platform fee is. */
  mdrType?: "percent" | "fixed" | null;
  /** Decimal string, 0 or more, two places at most; at most `"100"` for `percent`. Never a `number`. */
  mdrValue?: string | null;
}
