import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HttpClient } from "../../src/http/HttpClient.js";
import { SdkConfig } from "../../src/config/SdkConfig.js";
import { ByopResource, deserializePaymentMethod } from "../../src/resources/byop.js";
import {
  PermissionDeniedError,
  RateLimitError,
  SuqoConfigError,
  ValidationError,
} from "../../src/errors/SuqoError.js";
import type { ByopCredentials } from "../../src/models/index.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function byop(): ByopResource {
  const config = new SdkConfig({ apiKey: "su_test_key_abc123" });
  return new ByopResource(new HttpClient(config, { sleep: async () => {} }));
}

const KHALTI: ByopCredentials = { paymentType: "khalti", merchantSecret: "s" };
const NPS: ByopCredentials = {
  paymentType: "nps",
  merchantId: "m1",
  merchantName: "Shop",
  apiUsername: "u",
  apiPassword: "p",
  merchantSecret: "s",
  isWebhooksUrlSet: true,
};

const PM_ID = "3fa85f64-5717-4562-b3fc-2c963f66afa6";
const BASE = "https://test-be.suqo.ai/api/v1/byop";

// Shape confirmed against a captured GET /api/v1/byop/payment-methods/ (2026-11-20); values invented.
const wirePaymentMethod = {
  company_id: "00000000-0000-0000-0000-000000000001",
  payment_type_id: PM_ID,
  payment_type: "esewa",
  alias: "eSewa",
  logo: "https://cdn.example.com/esewa.png",
  order: 0,
  is_active: false,
  fee: "1.75",
  is_configured: true,
  is_verified: false,
};

const paymentMethod = {
  companyId: "00000000-0000-0000-0000-000000000001",
  paymentTypeId: PM_ID,
  paymentType: "esewa",
  alias: "eSewa",
  logo: "https://cdn.example.com/esewa.png",
  order: 0,
  isActive: false,
  fee: "1.75",
  isConfigured: true,
  isVerified: false,
};

function lastCall(): { url: string; method: string | undefined; body: unknown } {
  const [url, init] = vi.mocked(fetch).mock.calls.at(-1)!;
  return {
    url: url as string,
    method: init?.method,
    body: init?.body === undefined ? undefined : JSON.parse(init.body as string),
  };
}

describe("deserializePaymentMethod", () => {
  it("maps to camelCase, keeping fee a string", () => {
    expect(deserializePaymentMethod(wirePaymentMethod)).toEqual(paymentMethod);
  });

  it("decodes omitted nullable keys as null, not undefined", () => {
    const { alias, logo, fee, is_verified, ...rest } = wirePaymentMethod;
    (void alias, void logo, void fee, void is_verified);
    expect(deserializePaymentMethod(rest)).toMatchObject({
      alias: null,
      logo: null,
      fee: null,
      isVerified: null,
    });
  });
});

describe("ByopResource", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("listPaymentMethods() GETs /byop/payment-methods/ and maps the unpaginated array", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse([wirePaymentMethod]));
    await expect(byop().listPaymentMethods()).resolves.toEqual([paymentMethod]);
    expect(lastCall()).toMatchObject({ url: `${BASE}/payment-methods/`, method: "GET" });
  });

  it("replaceCredentials() PATCHes the full set with snake_case keys, without paymentType, and resolves void", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({ detail: "Credentials saved successfully." }),
    );
    await expect(byop().replaceCredentials(PM_ID, NPS)).resolves.toBeUndefined();
    expect(lastCall()).toEqual({
      url: `${BASE}/credentials/${PM_ID}/`,
      method: "PATCH",
      body: {
        merchant_id: "m1",
        merchant_name: "Shop",
        api_username: "u",
        api_password: "p",
        merchant_secret: "s",
        is_webhooks_url_set: true,
      },
    });
  });

  it("replaceCredentials() surfaces byop_payment_pending as ValidationError, and never retries", async () => {
    const body = { detail: "A payment is still being processed.", code: "byop_payment_pending" };
    vi.mocked(fetch).mockResolvedValue(jsonResponse(body, 400));
    const err = await byop()
      .replaceCredentials(PM_ID, KHALTI)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).message).toBe(body.detail);
    expect((err as ValidationError).rawBody).toEqual(body);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("a write on a non-BYOP account is PermissionDeniedError", async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ detail: "Your own payment account isn't enabled." }, 403),
    );
    await expect(byop().updateProcessingFee(PM_ID, { processingFee: "1" })).rejects.toBeInstanceOf(
      PermissionDeniedError,
    );
  });

  it("a 429 is RateLimitError with retryAfter read from detail, and is not retried", async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ detail: "Request was throttled. Expected available in 41 seconds." }, 429),
    );
    const err = await byop()
      .replaceCredentials(PM_ID, KHALTI)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RateLimitError);
    expect((err as RateLimitError).retryAfter).toBe(41_000);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("updateProcessingFee() PATCHes processing_fee as a string and returns it", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ processing_fee: "1.75" }));
    await expect(byop().updateProcessingFee(PM_ID, { processingFee: "1.75" })).resolves.toEqual({
      processingFee: "1.75",
    });
    expect(lastCall()).toEqual({
      url: `${BASE}/fees/${PM_ID}/`,
      method: "PATCH",
      body: { processing_fee: "1.75" },
    });
  });

  it('updateProcessingFee() returns the fee as the API normalizes it ("1.5" → "1.50"), still a string', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ processing_fee: "1.50" }));
    await expect(byop().updateProcessingFee(PM_ID, { processingFee: "1.5" })).resolves.toEqual({
      processingFee: "1.50",
    });
  });

  it("updateProcessingFee() surfaces an out-of-range fee as a field error (captured 400)", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({ processing_fee: ["Ensure this value is less than or equal to 100."] }, 400),
    );
    const err = await byop()
      .updateProcessingFee(PM_ID, { processingFee: "150" })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).fieldErrors).toEqual({
      processing_fee: ["Ensure this value is less than or equal to 100."],
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("updateProcessingFee() sends null to clear the fee", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ processing_fee: null }));
    await expect(byop().updateProcessingFee(PM_ID, { processingFee: null })).resolves.toEqual({
      processingFee: null,
    });
    expect(lastCall().body).toEqual({ processing_fee: null });
  });

  it("updateProcessingFee() surfaces the Khalti/NPS refusal as a field error", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({ processing_fee: ["This gateway reports its own fee on each payment."] }, 400),
    );
    const err = await byop()
      .updateProcessingFee(PM_ID, { processingFee: "1" })
      .catch((e: unknown) => e);
    expect((err as ValidationError).fieldErrors).toEqual({
      processing_fee: ["This gateway reports its own fee on each payment."],
    });
  });

  it.each(["", ".", ".."])("rejects path id %j before any request", async (id) => {
    await expect(byop().replaceCredentials(id, KHALTI)).rejects.toBeInstanceOf(SuqoConfigError);
    await expect(byop().updateProcessingFee(id, { processingFee: null })).rejects.toBeInstanceOf(
      SuqoConfigError,
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  // Review finding: two keys colliding on one wire key used to save a stale secret.
  it("replaceCredentials() refuses a snake_case key before any request", async () => {
    await expect(
      byop().replaceCredentials(PM_ID, {
        ...KHALTI,
        merchant_secret: "old",
      } as unknown as ByopCredentials),
    ).rejects.toBeInstanceOf(SuqoConfigError);
    expect(fetch).not.toHaveBeenCalled();
  });

  // Design review: the API validates the set, so a gateway added after this release still works.
  it("replaceCredentials() sends an unknown paymentType's keys snake_cased", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({ detail: "Credentials saved successfully." }),
    );
    await byop().replaceCredentials(PM_ID, {
      paymentType: "newpay",
      shopToken: "t",
    } as unknown as ByopCredentials);
    expect(lastCall().body).toEqual({ shop_token: "t" });
  });

  it("replaceCredentials() sends eSewa's optional intentMerchantSecret as intent_merchant_secret", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({ detail: "Credentials saved successfully." }),
    );
    await byop().replaceCredentials(PM_ID, {
      paymentType: "esewa",
      productCode: "EPAYTEST",
      merchantSecret: "s",
      intentMerchantSecret: "i",
    });
    expect(lastCall().body).toEqual({
      product_code: "EPAYTEST",
      merchant_secret: "s",
      intent_merchant_secret: "i",
    });
  });

  it("replaceCredentials() accepts an eSewa set without intentMerchantSecret", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({ detail: "Credentials saved successfully." }),
    );
    await byop().replaceCredentials(PM_ID, {
      paymentType: "esewa",
      productCode: "EPAYTEST",
      merchantSecret: "s",
    });
    expect(lastCall().body).toEqual({ product_code: "EPAYTEST", merchant_secret: "s" });
  });

  it("replaceCredentials() leaves a missing field to the API, surfaced as ValidationError", async () => {
    const body = { product_code: ["This field is required."] };
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(body, 400));
    const err = await byop()
      .replaceCredentials(PM_ID, { paymentType: "esewa", merchantSecret: "s" } as ByopCredentials)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).fieldErrors).toEqual(body);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each<ByopCredentials>([
    {
      paymentType: "connectips",
      merchantId: "m",
      appId: "a",
      appName: "n",
      appPassword: "p",
      pfx: "TUlJ",
      pfxPassword: "q",
      isResponseUrlConfirmation: true,
    },
    {
      paymentType: "fonepay-checkout",
      username: "u",
      password: "p",
      privateKey: "TUlJ",
      terminalId: "t",
    },
  ])("replaceCredentials() accepts a full $paymentType set", async (credentials) => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({ detail: "Credentials saved successfully." }),
    );
    await expect(byop().replaceCredentials(PM_ID, credentials)).resolves.toBeUndefined();
    expect(lastCall().body).not.toHaveProperty("payment_type");
  });

  // Review findings: a missing processingFee sent `{}` (read back as "cleared"); a number sent a float.
  it.each<[string, unknown]>([
    ["a missing processingFee (wrong key from JS)", { fee: "1.5" }],
    ["a number processingFee", { processingFee: 1.75 }],
  ])("updateProcessingFee() refuses %s before any request", async (_name, params) => {
    await expect(
      byop().updateProcessingFee(PM_ID, params as { processingFee: string }),
    ).rejects.toBeInstanceOf(SuqoConfigError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("updatePaymentMethod() PATCHes is_active to /byop/payment-methods/{id}/ and returns the method's row", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ ...wirePaymentMethod, is_active: true }));
    await expect(byop().updatePaymentMethod(PM_ID, { isActive: true })).resolves.toEqual({
      ...paymentMethod,
      isActive: true,
    });
    expect(lastCall()).toEqual({
      url: `${BASE}/payment-methods/${PM_ID}/`,
      method: "PATCH",
      body: { is_active: true },
    });
  });

  it("updatePaymentMethod() sends is_active false to turn a method off", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wirePaymentMethod));
    await byop().updatePaymentMethod(PM_ID, { isActive: false });
    expect(lastCall().body).toEqual({ is_active: false });
  });

  it("updatePaymentMethod() surfaces turning on an unconfigured method as a field error on is_active", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({ is_active: ["Configure eSewa before turning it on."] }, 400),
    );
    const err = await byop()
      .updatePaymentMethod(PM_ID, { isActive: true })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).fieldErrors).toEqual({
      is_active: ["Configure eSewa before turning it on."],
    });
  });

  it("updatePaymentMethod() on a non-BYOP account is PermissionDeniedError", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({ detail: "Your own payment account isn't enabled." }, 403),
    );
    await expect(byop().updatePaymentMethod(PM_ID, { isActive: false })).rejects.toBeInstanceOf(
      PermissionDeniedError,
    );
  });

  it("updatePaymentMethod() is not retried on a 429", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({ detail: "Request was throttled. Expected available in 6 seconds." }, 429),
    );
    await expect(byop().updatePaymentMethod(PM_ID, { isActive: true })).rejects.toBeInstanceOf(
      RateLimitError,
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each<[string, unknown]>([
    ["a missing isActive", {}],
    ["a string isActive", { isActive: "true" }],
    ["no params", undefined],
  ])("updatePaymentMethod() refuses %s before any request", async (_name, params) => {
    await expect(
      byop().updatePaymentMethod(PM_ID, params as { isActive: boolean }),
    ).rejects.toBeInstanceOf(SuqoConfigError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("updatePaymentMethod() refuses an empty id before any request", async () => {
    await expect(byop().updatePaymentMethod("", { isActive: true })).rejects.toBeInstanceOf(
      SuqoConfigError,
    );
    expect(fetch).not.toHaveBeenCalled();
  });
});
