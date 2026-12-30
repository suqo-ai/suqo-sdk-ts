import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HttpClient } from "../../src/http/HttpClient.js";
import { SdkConfig } from "../../src/config/SdkConfig.js";
import { FeeInvoicesResource, deserializeFeeInvoice } from "../../src/resources/feeInvoices.js";
import { KycRequiredError, SuqoConfigError } from "../../src/errors/SuqoError.js";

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
    });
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
});
