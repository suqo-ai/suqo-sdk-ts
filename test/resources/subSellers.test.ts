import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HttpClient } from "../../src/http/HttpClient.js";
import { SdkConfig } from "../../src/config/SdkConfig.js";
import { SubSellersResource, deserializeSubSeller } from "../../src/resources/subSellers.js";
import {
  NotFoundError,
  PermissionDeniedError,
  RateLimitError,
  SuqoConfigError,
  ValidationError,
} from "../../src/errors/SuqoError.js";
import type { RegisterSubSellerParams } from "../../src/models/index.js";

const BASE = "https://test-be.suqo.ai/api/v1/sub-sellers";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function subSellers(account?: string): SubSellersResource {
  const config = new SdkConfig({ apiKey: "su_test_key_abc123", ...(account ? { account } : {}) });
  return new SubSellersResource(new HttpClient(config, { sleep: async () => {} }));
}

function lastInit(): RequestInit {
  const calls = vi.mocked(fetch).mock.calls;
  return calls[calls.length - 1]![1] as RequestInit;
}

function lastUrl(): string {
  const calls = vi.mocked(fetch).mock.calls;
  return calls[calls.length - 1]![0] as string;
}

function lastForm(): FormData {
  return lastInit().body as FormData;
}

/** [key, value] pairs in order. forEach, not iteration: the tsconfig's DOM lib has no DOM.Iterable. */
function formEntries(form: FormData): [string, FormDataEntryValue][] {
  const entries: [string, FormDataEntryValue][] = [];
  form.forEach((value, key) => entries.push([key, value]));
  return entries;
}

function formKeys(form: FormData): string[] {
  return formEntries(form).map(([key]) => key);
}

const wireSubSeller = {
  id: "usr_Ab12Cd34Ef56Gh78",
  email: "shop@example.com",
  legal_business_name: "Example Traders Pvt. Ltd.",
  kyc: {
    status: "KYC_VERIFICATION_PENDING",
    rejection_reason: null,
    resubmitted_at: null,
    verified_at: null,
  },
  created_at: "2026-12-07T10:15:00+05:45",
};

const subSeller = {
  id: "usr_Ab12Cd34Ef56Gh78",
  email: "shop@example.com",
  legalBusinessName: "Example Traders Pvt. Ltd.",
  kyc: {
    status: "KYC_VERIFICATION_PENDING",
    rejectionReason: null,
    resubmittedAt: null,
    verifiedAt: null,
  },
  createdAt: "2026-12-07T10:15:00+05:45",
};

const wireConsent = {
  consent_id: "con_Zx98Yw76Vu54Ts32",
  detail:
    "If this email belongs to a SUQO business, a verification code was sent to its registered email.",
};

const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46]); // "%PDF"

const registration: RegisterSubSellerParams = {
  email: "shop@example.com",
  phone: "9812345678",
  legalBusinessName: "Example Traders Pvt. Ltd.",
  contactPersonName: "Sita Sharma",
  businessAddress: "Kathmandu",
  taxDocumentType: "pan",
  number: "123456789",
  registrationDocument: { filename: "pan.pdf", content: pdf },
};

describe("deserializeSubSeller", () => {
  it("maps every field to camelCase", () => {
    expect(deserializeSubSeller(wireSubSeller)).toEqual(subSeller);
  });

  it("keeps a rejection reason and turns omitted optional fields into null", () => {
    const decoded = deserializeSubSeller({
      id: "usr_1",
      email: "a@example.com",
      kyc: { status: "KYC_RE_VERIFICATION", rejection_reason: "Blurry document." },
      created_at: "2026-12-07T10:15:00Z",
    });
    expect(decoded).toMatchObject({
      legalBusinessName: null,
      kyc: { status: "KYC_RE_VERIFICATION", rejectionReason: "Blurry document.", verifiedAt: null },
    });
  });
});

describe("SubSellersResource", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("list() GETs /sub-sellers/ with page params and maps the page", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({ count: 1, next: null, previous: null, results: [wireSubSeller] }),
    );
    const page = await subSellers().list({ page: 2, pageSize: 50 });
    expect(page.results).toEqual([subSeller]);
    expect(lastUrl()).toBe(`${BASE}/?page=2&page_size=50`);
  });

  it("autoPaging() follows next across pages", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        jsonResponse({
          count: 2,
          next: `${BASE}/?page=2`,
          previous: null,
          results: [wireSubSeller],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          count: 2,
          next: null,
          previous: null,
          results: [{ ...wireSubSeller, id: "usr_2" }],
        }),
      );
    const ids: string[] = [];
    for await (const s of subSellers().autoPaging()) ids.push(s.id);
    expect(ids).toEqual(["usr_Ab12Cd34Ef56Gh78", "usr_2"]);
  });

  it("register() POSTs multipart to /sub-sellers/registration/ with snake_case keys", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wireSubSeller, 201));
    await subSellers().register(registration);
    const form = lastForm();
    expect(lastUrl()).toBe(`${BASE}/registration/`);
    expect(formKeys(form)).toEqual([
      "email",
      "phone",
      "legal_business_name",
      "contact_person_name",
      "business_address",
      "tax_document_type",
      "number",
      "registration_document",
    ]);
  });

  it("register() accepts no tax document and leaves both tax keys out", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wireSubSeller, 201));
    const { taxDocumentType: _type, number: _number, ...withoutTax } = registration;
    await subSellers().register(withoutTax);
    expect(formKeys(lastForm())).not.toContain("tax_document_type");
  });

  it("register() sends a file under its filename", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wireSubSeller, 201));
    await subSellers().register(registration);
    expect((lastForm().get("registration_document") as File).name).toBe("pan.pdf");
  });

  it("register() leaves Content-Type to fetch so the multipart boundary survives", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wireSubSeller, 201));
    await subSellers().register(registration);
    expect((lastInit().headers as Record<string, string>)["Content-Type"]).toBeUndefined();
  });

  it("register() resolves { result: 'created', subSeller } on 201", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wireSubSeller, 201));
    await expect(subSellers().register(registration)).resolves.toEqual({
      result: "created",
      subSeller,
    });
  });

  it("register() resolves { result: 'consent_requested', consentId } on 202", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wireConsent, 202));
    await expect(subSellers().register(registration)).resolves.toEqual({
      result: "consent_requested",
      consentId: "con_Zx98Yw76Vu54Ts32",
      detail: wireConsent.detail,
    });
  });

  it("register() accepts a named Blob (a File) as is", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wireSubSeller, 201));
    const file = Object.assign(new Blob([pdf]), { name: "doc.pdf" });
    await subSellers().register({ ...registration, registrationDocument: file });
    expect((lastForm().get("registration_document") as File).name).toBe("doc.pdf");
  });

  it("register() rejects a Blob with no filename before any request", async () => {
    const bare = new Blob([pdf]) as unknown as RegisterSubSellerParams["registrationDocument"];
    await expect(
      subSellers().register({ ...registration, registrationDocument: bare }),
    ).rejects.toBeInstanceOf(SuqoConfigError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("register() surfaces a 400 as ValidationError with snake_case fieldErrors, and never retries", async () => {
    const body = { email: ["You already act for this account."] };
    vi.mocked(fetch).mockResolvedValue(jsonResponse(body, 400));
    const err = await subSellers()
      .register(registration)
      .catch((e: unknown) => e);
    expect((err as ValidationError).fieldErrors).toEqual(body);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("register() surfaces the hourly limit as RateLimitError", async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse({ detail: "Request was throttled." }, 429));
    await expect(subSellers().register(registration)).rejects.toBeInstanceOf(RateLimitError);
  });

  it("requestConsent(email) sends only the email, as multipart", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wireConsent, 202));
    await subSellers().requestConsent("shop@example.com");
    expect(formEntries(lastForm())).toEqual([["email", "shop@example.com"]]);
  });

  it("requestConsent(email) resolves the consentId", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wireConsent, 202));
    await expect(subSellers().requestConsent("shop@example.com")).resolves.toEqual({
      consentId: "con_Zx98Yw76Vu54Ts32",
      detail: wireConsent.detail,
    });
  });

  it("verifyConsent(id, { code }) POSTs JSON { code } to /sub-sellers/consent/{id}/verify/", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wireSubSeller));
    await subSellers().verifyConsent("con_Zx98Yw76Vu54Ts32", { code: "123456" });
    expect(lastUrl()).toBe(`${BASE}/consent/con_Zx98Yw76Vu54Ts32/verify/`);
    expect(JSON.parse(lastInit().body as string)).toEqual({ code: "123456" });
  });

  it("verifyConsent() resolves the added sub-seller", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wireSubSeller));
    await expect(subSellers().verifyConsent("con_1", { code: "123456" })).resolves.toEqual(subSeller);
  });

  it("verifyConsent() surfaces a wrong code as ValidationError on fieldErrors.code", async () => {
    const body = { code: ["Invalid or expired verification code."] };
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(body, 400));
    const err = await subSellers()
      .verifyConsent("con_1", { code: "000000" })
      .catch((e: unknown) => e);
    expect((err as ValidationError).fieldErrors).toEqual(body);
  });

  it("resubmitKyc(id, params) PATCHes multipart to /sub-sellers/{id}/kyc/ with only the given fields", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wireSubSeller));
    await subSellers().resubmitKyc("usr_Ab12Cd34Ef56Gh78", {
      businessAddress: "Lalitpur",
      registrationDocument: { filename: "pan.pdf", content: new Blob([pdf]) },
    });
    expect(lastUrl()).toBe(`${BASE}/usr_Ab12Cd34Ef56Gh78/kyc/`);
    expect(lastInit().method).toBe("PATCH");
    expect(formKeys(lastForm())).toEqual(["business_address", "registration_document"]);
  });

  it("resubmitKyc() resolves the sub-seller", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wireSubSeller));
    await expect(subSellers().resubmitKyc("usr_1", { number: "987654321" })).resolves.toEqual(
      subSeller,
    );
  });

  it("resubmitKyc() with no fields throws SuqoConfigError before any request", async () => {
    await expect(subSellers().resubmitKyc("usr_1", {})).rejects.toBeInstanceOf(SuqoConfigError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("resubmitKyc() for an id that isn't yours is NotFoundError", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ detail: "Not found." }, 404));
    await expect(subSellers().resubmitKyc("usr_x", { number: "987654321" })).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it.each([
    ["verifyConsent", (s: SubSellersResource, id: string) => s.verifyConsent(id, { code: "1" })],
    ["resubmitKyc", (s: SubSellersResource, id: string) => s.resubmitKyc(id, { number: "1" })],
  ] as const)('%s() rejects an empty, "." or ".." id before any request', async (_name, call) => {
    for (const id of ["", ".", ".."]) {
      await expect(call(subSellers(), id)).rejects.toBeInstanceOf(SuqoConfigError);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["list", (s: SubSellersResource) => s.list()],
    ["register", (s: SubSellersResource) => s.register(registration)],
    ["requestConsent", (s: SubSellersResource) => s.requestConsent("a@example.com")],
    ["verifyConsent", (s: SubSellersResource) => s.verifyConsent("con_1", { code: "1" })],
    ["resubmitKyc", (s: SubSellersResource) => s.resubmitKyc("usr_1", { number: "1" })],
  ] as const)(
    "%s() on a withAccount() client throws SuqoConfigError before any request",
    async (_name, call) => {
      await expect(call(subSellers("usr_Ab12Cd34Ef56Gh78"))).rejects.toBeInstanceOf(
        SuqoConfigError,
      );
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it("autoPaging() on a withAccount() client throws SuqoConfigError", () => {
    expect(() => subSellers("usr_1").autoPaging()).toThrow(SuqoConfigError);
  });

  it("an unverified parent account gets PermissionDeniedError for a plain 403", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({ detail: "You do not have permission to perform this action." }, 403),
    );
    await expect(subSellers().list()).rejects.toBeInstanceOf(PermissionDeniedError);
  });
});

describe("SubSellersResource MDR", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("retrieveMdr() GETs /{id}/mdr/ and decodes mdrType/mdrValue", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ mdr_type: "fixed", mdr_value: "5.00" }));
    const mdr = await subSellers().retrieveMdr("usr_1");
    expect([lastUrl(), mdr]).toEqual([`${BASE}/usr_1/mdr/`, { mdrType: "fixed", mdrValue: "5.00" }]);
  });

  it("retrieveMdr() reads no MDR as both null", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ mdr_type: null, mdr_value: null }));
    await expect(subSellers().retrieveMdr("usr_1")).resolves.toEqual({ mdrType: null, mdrValue: null });
  });

  it("updateMdr() PATCHes both fields snake_case, nulls included", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ mdr_type: null, mdr_value: null }));
    await subSellers().updateMdr("usr_1", { mdrType: null, mdrValue: null });
    expect([lastInit().method, JSON.parse(lastInit().body as string)]).toEqual([
      "PATCH",
      { mdr_type: null, mdr_value: null },
    ]);
  });

  it("updateMdr() sends only the fields passed", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ mdr_type: "percent", mdr_value: "3.00" }));
    await subSellers().updateMdr("usr_1", { mdrValue: "3.00" });
    expect(JSON.parse(lastInit().body as string)).toEqual({ mdr_value: "3.00" });
  });

  it("updateMdr() refuses an empty update before any request", async () => {
    await expect(subSellers().updateMdr("usr_1", {})).rejects.toBeInstanceOf(SuqoConfigError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("updateMdr() surfaces a constraint error under fieldErrors.non_field_errors", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({ non_field_errors: ["A percent value must be at most 100."] }, 400),
    );
    const err = await subSellers().updateMdr("usr_1", { mdrType: "percent", mdrValue: "101" }).catch((e: unknown) => e);
    expect((err as ValidationError).fieldErrors.non_field_errors).toEqual(["A percent value must be at most 100."]);
  });

  it("updateMdr() refuses a withAccount() client before any request", async () => {
    await expect(
      subSellers("usr_2").updateMdr("usr_1", { mdrType: "fixed", mdrValue: "5" }),
    ).rejects.toBeInstanceOf(SuqoConfigError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("retrieveMdr() rejects an empty id before any request", async () => {
    await expect(subSellers().retrieveMdr("")).rejects.toBeInstanceOf(SuqoConfigError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("retrieveMdr() surfaces an id that isn't yours as NotFoundError", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ detail: "Not found." }, 404));
    await expect(subSellers().retrieveMdr("usr_x")).rejects.toBeInstanceOf(NotFoundError);
  });
});
