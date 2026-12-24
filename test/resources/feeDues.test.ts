import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HttpClient } from "../../src/http/HttpClient.js";
import { SdkConfig } from "../../src/config/SdkConfig.js";
import { FeeDuesResource, deserializeFeeDue } from "../../src/resources/feeDues.js";
import { KycRequiredError, ValidationError } from "../../src/errors/SuqoError.js";

const URL_ = "https://test-be.suqo.ai/api/v1/fees/dues/";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function feeDues(account?: string): FeeDuesResource {
  const config = new SdkConfig({ apiKey: "su_test_key_abc123", ...(account ? { account } : {}) });
  return new FeeDuesResource(new HttpClient(config, { sleep: async () => {} }));
}

const wireDue = {
  transaction_id: "9f1c2a34-0000-4000-8000-000000000001",
  date: "2026-12-20T10:00:00+05:45",
  amount: "1000.000",
  gateway_fee: "20.000",
  net_amount: "955.000",
  total_fee: "25.000",
  status: "accruing",
  parent: { id: "usr_parent0000001", platform_fee: "15.000", parent_fee: "10.000" },
};

const wireTotals = {
  platform: { due_now: "1.000", invoiced: "2.000", accruing: "3.000", total: "6.000" },
  parent: { invoiced: "4.000", accruing: "5.000", total: "9.000" },
  gateway_fees: "20.000",
};

function wirePage(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { totals: wireTotals, count: 1, next: null, previous: null, results: [wireDue], ...overrides };
}

describe("deserializeFeeDue", () => {
  it("maps every field to camelCase, with the parent's split", () => {
    expect(deserializeFeeDue(wireDue)).toEqual({
      transactionId: "9f1c2a34-0000-4000-8000-000000000001",
      date: "2026-12-20T10:00:00+05:45",
      amount: "1000.000",
      gatewayFee: "20.000",
      netAmount: "955.000",
      totalFee: "25.000",
      status: "accruing",
      parent: { id: "usr_parent0000001", platformFee: "15.000", parentFee: "10.000" },
    });
  });

  it("decodes a null or missing parent as null", () => {
    const { parent: _parent, ...noParent } = wireDue;
    expect([deserializeFeeDue({ ...wireDue, parent: null }).parent, deserializeFeeDue(noParent).parent]).toEqual([
      null,
      null,
    ]);
  });
});

describe("FeeDuesResource", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("list() GETs /api/v1/fees/dues/ without a query by default", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wirePage()));
    await feeDues().list();
    expect(vi.mocked(fetch).mock.calls[0]![0]).toBe(URL_);
  });

  it("list() sends paging and filters in snake_case", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wirePage()));
    await feeDues().list({ page: 2, pageSize: 50, status: "due", dateFrom: "2026-12-01", dateTo: "2026-12-31" });
    expect(vi.mocked(fetch).mock.calls[0]![0]).toBe(
      `${URL_}?page=2&page_size=50&status=due&date_from=2026-12-01&date_to=2026-12-31`,
    );
  });

  it("list() returns the totals in camelCase next to the page", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wirePage()));
    const page = await feeDues().list();
    expect(page.count).toBe(1);
    expect(page.totals).toEqual({
      platform: { dueNow: "1.000", invoiced: "2.000", accruing: "3.000", total: "6.000" },
      parent: { invoiced: "4.000", accruing: "5.000", total: "9.000" },
      gatewayFees: "20.000",
    });
  });

  it("list() works on a withAccount() client and sends Suqo-Account", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wirePage()));
    await feeDues("usr_2").list();
    const init = vi.mocked(fetch).mock.calls[0]![1] as RequestInit;
    expect((init.headers as Record<string, string>)["Suqo-Account"]).toBe("usr_2");
  });

  it("autoPaging() follows next across pages", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(jsonResponse(wirePage({ count: 2, next: `${URL_}?page=2&status=due` })))
      .mockResolvedValueOnce(jsonResponse(wirePage({ count: 2, results: [{ ...wireDue, transaction_id: "second" }] })));
    const ids: string[] = [];
    for await (const due of feeDues().autoPaging({ status: "due" })) ids.push(due.transactionId);
    expect(ids).toEqual([wireDue.transaction_id, "second"]);
    expect(vi.mocked(fetch).mock.calls[1]![0]).toBe(`${URL_}?page=2&status=due`);
  });

  it("list() surfaces a refused filter as ValidationError", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ date_from: ["Enter a valid date."] }, 400));
    await expect(feeDues().list({ dateFrom: "yesterday" })).rejects.toBeInstanceOf(ValidationError);
  });

  it("list() surfaces an unverified account as KycRequiredError", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({ status_code: "KYC_INCOMPLETE", message: "Complete your KYC first." }, 403),
    );
    await expect(feeDues().list()).rejects.toBeInstanceOf(KycRequiredError);
  });
});
