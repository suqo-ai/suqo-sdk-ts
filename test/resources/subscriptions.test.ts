import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HttpClient } from "../../src/http/HttpClient.js";
import { SdkConfig } from "../../src/config/SdkConfig.js";
import {
  deserializeCreateSubscriptionResponse,
  deserializeSubscription,
  deserializeSubscriptionPage,
  SubscriptionsResource,
} from "../../src/resources/subscriptions.js";
import { NotFoundError, SuqoConfigError, ValidationError } from "../../src/errors/SuqoError.js";
import type { PlanChangeParams } from "../../src/index.js";

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
    ...init,
  });
}

function subscriptions(): SubscriptionsResource {
  const config = new SdkConfig({ apiKey: "su_test_key_abc123" });
  const http = new HttpClient(config, { sleep: async () => {} });
  return new SubscriptionsResource(http);
}

const wireClientRead = {
  phone: "9800000000",
  full_name: "Jane Doe",
  email: "jane@example.com",
  address: "Kathmandu",
  billing: { business_name: "Doe Traders", email: "billing@example.com", address: "Lalitpur", pan_vat: "123456789" },
  shipping: null,
};

const wireSubscriptionProduct = {
  product_id: "prod_1",
  name: "Widget",
  plan_name: "Standard",
  pbp_id: "pbp_1",
  label: "Monthly",
  price: "500.00",
  currency: "NPR",
};

const wireSubscription = {
  subscription_id: "sub_1",
  status: "active",
  is_active: true,
  client: wireClientRead,
  product: wireSubscriptionProduct,
  current_period_start: "2026-01-01T00:00:00Z",
  current_period_end: "2026-02-01T00:00:00Z",
  next_billing_cycle: "2026-02-01T00:00:00Z",
  created_at: "2026-01-01T00:00:00Z",
};

describe("deserializeSubscription", () => {
  it("decodes a booked plan change and the credit balance", () => {
    const subscription = deserializeSubscription({
      ...wireSubscription,
      credit_balance: "120.50",
      scheduled_change: {
        pbp_id: null,
        custom: { name: "Pro", amount: "1999.00", interval_type: "month", interval_count: 1 },
        effective_date: "2027-01-09T10:15:00+05:45",
        locked: false,
        created_at: "2026-12-09T10:15:00+05:45",
      },
    });
    expect([subscription.creditBalance, subscription.scheduledChange]).toEqual([
      "120.50",
      {
        pbpId: null,
        custom: { name: "Pro", amount: "1999.00", intervalType: "month", intervalCount: 1 },
        effectiveDate: "2027-01-09T10:15:00+05:45",
        locked: false,
        createdAt: "2026-12-09T10:15:00+05:45",
      },
    ]);
  });

  it("reads a response without scheduled_change or credit_balance as none", () => {
    const subscription = deserializeSubscription(wireSubscription);
    expect([subscription.scheduledChange, subscription.creditBalance]).toEqual([null, "0.00"]);
  });

  it("maps every field, renaming client to customer via the serialization boundary", () => {
    const subscription = deserializeSubscription(wireSubscription);
    expect(subscription.subscriptionId).toBe("sub_1");
    expect(subscription.status).toBe("active");
    expect(subscription.customer.fullName).toBe("Jane Doe");
    expect(subscription.customer.billing).toEqual({
      businessName: "Doe Traders",
      email: "billing@example.com",
      address: "Lalitpur",
      panVat: "123456789",
    });
    expect(subscription.customer.shipping).toBeNull();
    expect(subscription.product).toEqual({
      productId: "prod_1",
      name: "Widget",
      planName: "Standard",
      pbpId: "pbp_1",
      label: "Monthly",
      price: "500.00",
      currency: "NPR",
    });
    expect(subscription).not.toHaveProperty("client");
  });

  it("a null product stays null rather than being passed to the product deserializer", () => {
    const subscription = deserializeSubscription({ ...wireSubscription, product: null });
    expect(subscription.product).toBeNull();
  });

  it("an entirely omitted product key degrades to null instead of crashing (found in review)", () => {
    const { product: _product, ...withoutProduct } = wireSubscription;
    const subscription = deserializeSubscription(withoutProduct);
    expect(subscription.product).toBeNull();
  });

  it("product fields sent as null stay null (Swagger marks every SubscriptionProduct field nullable)", () => {
    const allNull = Object.fromEntries(Object.keys(wireSubscriptionProduct).map((k) => [k, null]));
    const subscription = deserializeSubscription({ ...wireSubscription, product: allNull });
    expect(subscription.product).toEqual({
      productId: null,
      name: null,
      planName: null,
      pbpId: null,
      label: null,
      price: null,
      currency: null,
    });
  });

  it("omitted product fields come back null, never undefined", () => {
    const subscription = deserializeSubscription({ ...wireSubscription, product: {} });
    expect(Object.values(subscription.product ?? {})).toEqual([null, null, null, null, null, null, null]);
  });
});

describe("deserializeSubscriptionPage", () => {
  it("maps the four extra counts alongside the deserialized results", () => {
    const page = deserializeSubscriptionPage({
      count: 1,
      next: null,
      previous: null,
      total_subscriptions: 5,
      active_subscriptions: 3,
      due_subscriptions: 1,
      inactive_subscriptions: 1,
      results: [wireSubscription],
    });
    expect(page.totalSubscriptions).toBe(5);
    expect(page.activeSubscriptions).toBe(3);
    expect(page.dueSubscriptions).toBe(1);
    expect(page.inactiveSubscriptions).toBe(1);
    expect(page.results[0]?.subscriptionId).toBe("sub_1");
  });
});

describe("deserializeCreateSubscriptionResponse", () => {
  it("maps every field, status carried through as-is", () => {
    const response = deserializeCreateSubscriptionResponse({
      subscription_id: "sub_1",
      pbp_id: "pbp_1",
      status: "pending_checkout",
      checkout_url: "https://pay.example/sub_1",
      next_billing_cycle: null,
      created_at: "2026-01-01T00:00:00Z",
    });
    expect(response).toEqual({
      subscriptionId: "sub_1",
      pbpId: "pbp_1",
      status: "pending_checkout",
      checkoutUrl: "https://pay.example/sub_1",
      nextBillingCycle: null,
      createdAt: "2026-01-01T00:00:00Z",
    });
  });
});

describe("SubscriptionsResource", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("list() hits GET /api/v1/subscriptions/ and deserializes the envelope with its extra counts", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({
        count: 1,
        next: null,
        previous: null,
        total_subscriptions: 1,
        active_subscriptions: 1,
        due_subscriptions: 0,
        inactive_subscriptions: 0,
        results: [wireSubscription],
      }),
    );

    const page = await subscriptions().list({ page: 1, pageSize: 20 });

    expect(fetch).toHaveBeenCalledWith(
      "https://test-be.suqo.ai/api/v1/subscriptions/?page=1&page_size=20",
      expect.anything(),
    );
    expect(page.activeSubscriptions).toBe(1);
    expect(page.results[0]?.customer.fullName).toBe("Jane Doe");
  });

  it("autoPaging() follows next across pages, fully deserialized", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        jsonResponse({
          count: 2,
          next: "https://test-be.suqo.ai/api/v1/subscriptions/?page=2",
          previous: null,
          total_subscriptions: 2,
          active_subscriptions: 2,
          due_subscriptions: 0,
          inactive_subscriptions: 0,
          results: [wireSubscription],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          count: 2,
          next: null,
          previous: null,
          total_subscriptions: 2,
          active_subscriptions: 2,
          due_subscriptions: 0,
          inactive_subscriptions: 0,
          results: [{ ...wireSubscription, subscription_id: "sub_2" }],
        }),
      );

    const ids: string[] = [];
    for await (const subscription of subscriptions().autoPaging()) {
      ids.push(subscription.subscriptionId);
    }
    expect(ids).toEqual(["sub_1", "sub_2"]);
  });

  it("create() sends pbp_id/return_url/client (customer, serialized) and deserializes the response", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse(
        {
          subscription_id: "sub_1",
          pbp_id: "pbp_1",
          status: "pending_checkout",
          checkout_url: "https://pay.example/sub_1",
          next_billing_cycle: null,
          created_at: "2026-01-01T00:00:00Z",
        },
        { status: 201 },
      ),
    );

    const response = await subscriptions().create({
      pbpId: "pbp_1",
      returnUrl: "https://example.com/return",
      customer: { phone: "9800000000", fullName: "Jane Doe", email: "jane@example.com", address: "Kathmandu" },
    });

    const [, init] = vi.mocked(fetch).mock.calls[0]!;
    expect(JSON.parse(init?.body as string)).toEqual({
      pbp_id: "pbp_1",
      return_url: "https://example.com/return",
      client: { phone: "9800000000", full_name: "Jane Doe", email: "jane@example.com", address: "Kathmandu" },
    });
    expect(response.checkoutUrl).toBe("https://pay.example/sub_1");
  });

  it("create() surfaces the duplicate-active-subscription 400 as ValidationError.message, not fieldErrors", async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response(
        JSON.stringify({
          detail: "An active subscription already exists for this buyer, product, and billing period.",
        }),
        { status: 400 },
      ),
    );

    await expect(
      subscriptions().create({
        pbpId: "pbp_1",
        returnUrl: "https://example.com/return",
        customer: { phone: "9800000000", fullName: "Jane Doe", email: "jane@example.com", address: "Kathmandu" },
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("cancel() posts to /{id}/cancel/ with no body and returns the message", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({ message: "Subscription will be cancelled at the end of the current billing period." }),
    );

    const result = await subscriptions().cancel("sub_1");

    expect(fetch).toHaveBeenCalledWith(
      "https://test-be.suqo.ai/api/v1/subscriptions/sub_1/cancel/",
      expect.anything(),
    );
    const [, init] = vi.mocked(fetch).mock.calls[0]!;
    expect(init?.body).toBeUndefined();
    expect(result.message).toBe("Subscription will be cancelled at the end of the current billing period.");
  });

  it("cancel() URL-encodes an id containing reserved characters (found in review)", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ message: "Subscription cancelled." }));

    await subscriptions().cancel("sub?1#a/b");

    expect(fetch).toHaveBeenCalledWith(
      "https://test-be.suqo.ai/api/v1/subscriptions/sub%3F1%23a%2Fb/cancel/",
      expect.anything(),
    );
  });

  it("updateBillingCycle() posts subscription_id/next_billing_cycle to the collection-level route", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ message: "Billing cycle updated." }));

    await subscriptions().updateBillingCycle({ subscriptionId: "sub_1", nextBillingCycle: "2026-03-01" });

    expect(fetch).toHaveBeenCalledWith(
      "https://test-be.suqo.ai/api/v1/subscriptions/update-billing-cycle/",
      expect.anything(),
    );
    const [, init] = vi.mocked(fetch).mock.calls[0]!;
    expect(JSON.parse(init?.body as string)).toEqual({
      subscription_id: "sub_1",
      next_billing_cycle: "2026-03-01",
    });
  });

  const wireDowngrade = {
    current_plan: { pbp_id: "pbp_2", name: "Pro", price: 1500, interval_type: "month", interval_count: 1 },
    new_plan: { pbp_id: "pbp_1", name: "Basic", price: 1000, interval_type: "month", interval_count: 1 },
    type: "downgrade",
    basis: "current_price",
    current_daily_rate: "50.0000",
    new_daily_rate: "33.3333",
    remaining_days: 10,
    amount_due: 0,
    days_added: 5,
    credit_added: "0.00",
    new_expiry_date: "2026-12-26",
    effective_date: "2026-12-17T00:00:00+05:45",
    proration_mode: "prorate_immediately",
    renewal_amount: null,
    checkout_session_id: null,
    checkout_url: null,
    reason: null,
    proration: null,
    plan_switch: null,
  };

  it("change() posts pbp_id alone to /{id}/change/", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wireDowngrade));

    await subscriptions().change("sub_1", { pbpId: "pbp_1" });

    const [url, init] = vi.mocked(fetch).mock.calls[0]!;
    expect([url, JSON.parse(init?.body as string)]).toEqual([
      "https://test-be.suqo.ai/api/v1/subscriptions/sub_1/change/",
      { pbp_id: "pbp_1" },
    ]);
  });

  it("change() decodes a downgrade that applied at once, with no checkout", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wireDowngrade));

    const result = await subscriptions().change("sub_1", { pbpId: "pbp_1" });

    expect([result.daysAdded, result.checkoutUrl]).toEqual([5, null]);
  });

  it("change() still decodes an upgrade without current_plan, new_plan or proration_mode (older API)", async () => {
    const { current_plan: _c, new_plan: _n, proration_mode: _p, ...older } = wireDowngrade;
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({ ...older, checkout_session_id: "cs_1", checkout_url: "https://pay.suqo.ai/cs_1" }),
    );

    const result = await subscriptions().change("sub_1", { pbpId: "pbp_1" });

    expect([result.currentPlan, result.newPlan, result.prorationMode, result.checkoutUrl]).toEqual([
      null,
      null,
      "prorate_immediately",
      "https://pay.suqo.ai/cs_1",
    ]);
  });

  it("changePreview() URL-encodes the id", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wireDowngrade));

    await subscriptions().changePreview("sub?1#a/b", { pbpId: "pbp_1" });

    expect(fetch).toHaveBeenCalledWith(
      "https://test-be.suqo.ai/api/v1/subscriptions/sub%3F1%23a%2Fb/change-preview/",
      expect.anything(),
    );
  });

  it("changePreview() rejects an empty id before any request", async () => {
    const err = await subscriptions().changePreview("", { pbpId: "pbp_1" }).catch((e: unknown) => e);

    expect([err instanceof SuqoConfigError, vi.mocked(fetch).mock.calls.length]).toEqual([true, 0]);
  });

  it("change() surfaces a 422 (plan can't change) as a ValidationError with status 422", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({ detail: "Resume the subscription before changing its plan." }, { status: 422 }),
    );

    const err = await subscriptions().change("sub_1", { pbpId: "pbp_1" }).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).status).toBe(422);
    expect((err as ValidationError).message).toBe("Resume the subscription before changing its plan.");
  });

  it("changePreview() surfaces a field-keyed 422 as a ValidationError with fieldErrors", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ amount: ["Ensure this value is greater than or equal to 50."] }, { status: 422 }));

    const err = await subscriptions()
      .changePreview("sub_1", { name: "Pro", amount: "10", intervalType: "month", intervalCount: 1 })
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).fieldErrors).toEqual({ amount: ["Ensure this value is greater than or equal to 50."] });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("changePreview() surfaces an unknown pbpId as NotFoundError", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ detail: "Price not found." }, { status: 404 }));

    const err = await subscriptions().changePreview("sub_1", { pbpId: "pbp_x" }).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(NotFoundError);
  });

  it("PlanChangeParams refuses a pbpId mixed with inline fields at compile time", () => {
    // @ts-expect-error — pbpId and the inline fields are mutually exclusive.
    const mixed: PlanChangeParams = { pbpId: "pbp_1", name: "x", amount: "50", intervalType: "month", intervalCount: 1 };
    // @ts-expect-error — one_time can't be a plan change target.
    const oneTime: PlanChangeParams = { name: "x", amount: "50", intervalType: "one_time", intervalCount: 0 };
    expect([mixed.pbpId, oneTime.name]).toEqual(["pbp_1", "x"]);
  });

  it("resume() posts to /{id}/resume/ with no body and returns the message", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ message: "Subscription resumed." }));

    const result = await subscriptions().resume("sub_1");

    expect(fetch).toHaveBeenCalledWith(
      "https://test-be.suqo.ai/api/v1/subscriptions/sub_1/resume/",
      expect.anything(),
    );
    expect(result.message).toBe("Subscription resumed.");
  });

  it("resume() URL-encodes an id containing reserved characters (found in review)", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ message: "Subscription resumed." }));

    await subscriptions().resume("sub?1#a/b");

    expect(fetch).toHaveBeenCalledWith(
      "https://test-be.suqo.ai/api/v1/subscriptions/sub%3F1%23a%2Fb/resume/",
      expect.anything(),
    );
  });

  it("retrieve(id) GETs /api/v1/subscriptions/{id}/ and deserializes the Subscription", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wireSubscription));

    const result = await subscriptions().retrieve("30b0af58-c8bc-4f79-9917-51208b73a0ed");

    expect(fetch).toHaveBeenCalledWith(
      "https://test-be.suqo.ai/api/v1/subscriptions/30b0af58-c8bc-4f79-9917-51208b73a0ed/",
      expect.objectContaining({ method: "GET" }),
    );
    expect(result).toEqual(deserializeSubscription(wireSubscription));
  });

  it.each(["", ".", ".."])("retrieve(%j) throws SuqoConfigError before any request (would hit list()'s URL)", async (id) => {
    await expect(subscriptions().retrieve(id)).rejects.toBeInstanceOf(SuqoConfigError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("renew(subscriptionId) POSTs { subscription_id } to the singular /api/v1/subscription/renew/ and returns the checkout link", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse(
        { public_id: "cks_1", expires_at: "2026-10-05T10:38:16+05:45", checkout_url: "https://stage.suqo.ai/checkout/cks_1" },
        { status: 201 },
      ),
    );

    const result = await subscriptions().renew("30b0af58-c8bc-4f79-9917-51208b73a0ed");

    const [url, init] = vi.mocked(fetch).mock.calls[0]!;
    expect(url).toBe("https://test-be.suqo.ai/api/v1/subscription/renew/");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(init?.body as string)).toEqual({ subscription_id: "30b0af58-c8bc-4f79-9917-51208b73a0ed" });
    expect(result).toEqual({
      publicId: "cks_1",
      expiresAt: "2026-10-05T10:38:16+05:45",
      checkoutUrl: "https://stage.suqo.ai/checkout/cks_1",
      reason: null,
      proration: null,
      planSwitch: null,
    });
  });

  it("renew() resolves RenewalCoveredByCredit on the API's 200 covered_by_credit answer", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({
        detail: "This renewal is covered by credit and renews automatically on 2026-12-29.",
        code: "covered_by_credit",
        covered_by_credit: {
          today: "2026-12-15",
          auto_renews_on: "2026-12-29",
          covered_until: "2026-12-30",
          plan_name: "Test product",
          interval_label: "Daily",
          currency: "NPR",
          renewal_price: "1000.00",
          you_pay: "0.00",
          credit_left: "2000.00",
        },
      }),
    );

    const result = await subscriptions().renew("sub_1");

    expect(result).toEqual({
      detail: "This renewal is covered by credit and renews automatically on 2026-12-29.",
      code: "covered_by_credit",
      coveredByCredit: {
        today: "2026-12-15",
        autoRenewsOn: "2026-12-29",
        coveredUntil: "2026-12-30",
        planName: "Test product",
        intervalLabel: "Daily",
        currency: "NPR",
        renewalPrice: "1000.00",
        youPay: "0.00",
        creditLeft: "2000.00",
      },
    });
  });

  it("change() sends proration_mode only when set", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(wireDowngrade));

    await subscriptions().change("sub_1", { pbpId: "pbp_1", prorationMode: "next_billing_date" });

    const [, init] = vi.mocked(fetch).mock.calls[0]!;
    expect(JSON.parse(init?.body as string)).toEqual({ pbp_id: "pbp_1", proration_mode: "next_billing_date" });
  });

  it("changePreview() decodes a next_billing_date quote's uncalculated fields as null", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({
        ...wireDowngrade,
        basis: null,
        current_daily_rate: null,
        new_daily_rate: null,
        remaining_days: null,
        credit_added: null,
        days_added: 0,
        effective_date: "2027-01-09T10:15:00+05:45",
        proration_mode: "next_billing_date",
        renewal_amount: 1000,
      }),
    );

    const quote = await subscriptions().changePreview("sub_1", { pbpId: "pbp_1", prorationMode: "next_billing_date" });

    expect([quote.currentDailyRate, quote.creditAdded, quote.renewalAmount]).toEqual([null, null, 1000]);
  });

  it("cancelScheduledChange() sends DELETE to /{id}/scheduled-change/", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 204 }));

    await subscriptions().cancelScheduledChange("sub_1");

    const [url, init] = vi.mocked(fetch).mock.calls[0]!;
    expect([url, init?.method]).toEqual(["https://test-be.suqo.ai/api/v1/subscriptions/sub_1/scheduled-change/", "DELETE"]);
  });

  it("cancelScheduledChange() rejects an empty id before any request", async () => {
    await expect(subscriptions().cancelScheduledChange("")).rejects.toBeInstanceOf(SuqoConfigError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("renew() surfaces the API's bare-list 400 message (e.g. a cancelled subscription) and never retries", async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse(["This subscription was cancelled and cannot be renewed."], { status: 400 }),
    );

    const err = await subscriptions().renew("sub").catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).message).toBe("This subscription was cancelled and cannot be renewed.");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["cancel", (id: string) => subscriptions().cancel(id)],
    ["resume", (id: string) => subscriptions().resume(id)],
  ] as const)("%s() rejects an empty, \".\" or \"..\" id before any request (found in review: cancel('..') POSTed to /api/v1/cancel/)", async (_name, call) => {
    for (const id of ["", ".", ".."]) {
      await expect(call(id)).rejects.toBeInstanceOf(SuqoConfigError);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("cancel() on a one-time purchase surfaces the bare-list 400 message", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse(["This is a one-time purchase, so there is nothing to cancel."], { status: 400 }),
    );

    await expect(subscriptions().cancel("sub")).rejects.toThrow("This is a one-time purchase, so there is nothing to cancel.");
  });
});
