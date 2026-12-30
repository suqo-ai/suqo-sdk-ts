import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HttpClient } from "../../src/http/HttpClient.js";
import { SdkConfig } from "../../src/config/SdkConfig.js";
import { FeeInvoicesResource, deserializeFeeInvoice } from "../../src/resources/feeInvoices.js";
import { KycRequiredError, NotFoundError, SuqoConfigError, ValidationError } from "../../src/errors/SuqoError.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function feeInvoices(account?: string): FeeInvoicesResource {
  const config = new SdkConfig({ apiKey: "su_test_key_abc123", ...(account ? { account } : {}) });
  return new FeeInvoicesResource(new HttpClient(config, { sleep: async () => {} }));
}

const wireInvoice = {
  number: "SQ-FI-000123",
  issuer: "usr_parent0000001",
  payer: "usr_3f9a1c7be204d58",
  period: "2026-11-01",
  mode: "live",
  amount: "152.500",
  paid_amount: "152.500",
  paid_at: "2026-12-02T09:00:00+05:45",
  status: "paid",
  pay_url: null,
};

describe("deserializeFeeInvoice", () => {
  it("maps every field to camelCase, keeping decimals as strings", () => {
    expect(deserializeFeeInvoice(wireInvoice)).toEqual({
      number: "SQ-FI-000123",
      issuer: "usr_parent0000001",
      payer: "usr_3f9a1c7be204d58",
      period: "2026-11-01",
      mode: "live",
      amount: "152.500",
      paidAmount: "152.500",
      paidAt: "2026-12-02T09:00:00+05:45",
      status: "paid",
      payUrl: null,
    });
  });

  it("keeps the pay link on an open invoice, and turns a missing one into null", () => {
    const payUrl = "https://suqo.ai/billing/invoice/SQ-FI-000123:abc";
    const { pay_url: _payUrl, ...without } = wireInvoice;
    expect([deserializeFeeInvoice({ ...wireInvoice, pay_url: payUrl }).payUrl, deserializeFeeInvoice(without).payUrl]).toEqual([
      payUrl,
      null,
    ]);
  });

  it("turns a numeric amount into a string and a missing paid_at into null", () => {
    const { paid_at: _paidAt, ...unpaid } = wireInvoice;
    const invoice = deserializeFeeInvoice({ ...unpaid, amount: 10, status: "open" });
    expect([invoice.amount, invoice.paidAt]).toEqual(["10", null]);
  });
});

describe("FeeInvoicesResource", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("list() GETs /api/v1/fees/invoices/ with page params", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ count: 1, next: null, previous: null, results: [wireInvoice] }));
    const page = await feeInvoices().list({ page: 2, pageSize: 50 });
    expect([vi.mocked(fetch).mock.calls[0]![0], page.count]).toEqual([
      "https://test-be.suqo.ai/api/v1/fees/invoices/?page=2&page_size=50",
      1,
    ]);
  });

  it("autoPaging() follows next across pages", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        jsonResponse({ count: 2, next: "https://test-be.suqo.ai/api/v1/fees/invoices/?page=2", previous: null, results: [wireInvoice] }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ count: 2, next: null, previous: null, results: [{ ...wireInvoice, number: "SQ-FI-000124" }] }),
      );
    const numbers: string[] = [];
    for await (const invoice of feeInvoices().autoPaging()) numbers.push(invoice.number);
    expect(numbers).toEqual(["SQ-FI-000123", "SQ-FI-000124"]);
  });

  it("list() refuses a withAccount() client before any request", async () => {
    await expect(feeInvoices("usr_2").list()).rejects.toBeInstanceOf(SuqoConfigError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("list() surfaces an unverified account as KycRequiredError", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({ status_code: "KYC_INCOMPLETE", message: "Complete your KYC first." }, 403),
    );
    await expect(feeInvoices().list()).rejects.toBeInstanceOf(KycRequiredError);
  });

  const returnUrl = "https://erp.example.com/done";

  it("createCheckoutSession() POSTs return_url to the invoice and decodes the session", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse(
        { public_id: "cks_1", expires_at: "2026-12-23T12:00:00+05:45", checkout_url: "https://suqo.ai/checkout/cks_1" },
        201,
      ),
    );
    const session = await feeInvoices().createCheckoutSession("SQ-FI-000123", { returnUrl });
    const [url, init] = vi.mocked(fetch).mock.calls[0]!;
    expect([url, init?.method, JSON.parse(String(init?.body))]).toEqual([
      "https://test-be.suqo.ai/api/v1/fees/invoices/SQ-FI-000123/checkout-session/",
      "POST",
      { return_url: returnUrl },
    ]);
    expect(session).toEqual({
      publicId: "cks_1",
      expiresAt: "2026-12-23T12:00:00+05:45",
      checkoutUrl: "https://suqo.ai/checkout/cks_1",
    });
  });

  it("createCheckoutSession() refuses a withAccount() client and an empty number before any request", async () => {
    await expect(feeInvoices("usr_2").createCheckoutSession("SQ-FI-000123", { returnUrl })).rejects.toBeInstanceOf(SuqoConfigError);
    await expect(feeInvoices().createCheckoutSession("", { returnUrl })).rejects.toBeInstanceOf(SuqoConfigError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("createCheckoutSession() surfaces a payment in progress as ValidationError, retry_at in rawBody", async () => {
    const body = { detail: "A payment is already in progress. Please try again once it completes.", retry_at: "2026-10-15T11:42:00+05:45" };
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(body, 400));
    const err = await feeInvoices().createCheckoutSession("SQ-FI-000123", { returnUrl }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err).toMatchObject({ message: body.detail, rawBody: body });
  });

  it("createCheckoutSession() surfaces a paid or unknown invoice as NotFoundError", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ detail: "Not found." }, 404));
    await expect(feeInvoices().createCheckoutSession("SQ-FI-9", { returnUrl })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("createCheckoutSession() is never retried", async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse({ detail: "boom" }, 503));
    await expect(feeInvoices().createCheckoutSession("SQ-FI-000123", { returnUrl })).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
