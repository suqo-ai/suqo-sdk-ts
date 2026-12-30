import { http, HttpResponse, type HttpHandler } from "msw";
import { setupServer } from "msw/node";

/**
 * The contract-test harness (Ticket 7; SDK-SPEC.md §15, addendum §11). Stands up a real HTTP mock
 * server via `msw` — the SDK's actual `HttpClient` makes real `fetch` calls against it, exactly as
 * it would against the real API, so these tests exercise the true request-building and
 * response-decoding path end to end, not a stubbed shortcut.
 *
 * Every handler here mirrors one operation from `specs/openapi.yaml` — same path, same method,
 * same response shape (snake_case, exactly as the real API sends it). If `openapi.yaml` changes
 * and these handlers don't get updated to match, the contract tests built on top of this harness
 * fail — that's the point of a *contract* test, as distinct from a unit test.
 *
 * @packageDocumentation
 */

const SANDBOX_BASE_URL = "https://test-be.suqo.ai";

/** One HTTP call as the mock server actually received it — what the contract tests assert against. */
export interface CapturedRequest {
  method: string;
  /** Full URL, including query string. */
  url: string;
  /** Lowercased header names, matching the `Headers` object's own normalization. */
  headers: Record<string, string>;
  /** Parsed JSON body, or `undefined` if the request had none. */
  body: unknown;
}

let capturedRequests: CapturedRequest[] = [];

/** Clears captured requests. Call in `beforeEach`/`afterEach` so tests don't leak into each other. */
export function resetCapturedRequests(): void {
  capturedRequests = [];
}

/** Every request captured since the last {@link resetCapturedRequests} call, in call order. */
export function getCapturedRequests(): readonly CapturedRequest[] {
  return capturedRequests;
}

/** The most recent captured request, or `undefined` if none has been made yet. */
export function getLastRequest(): CapturedRequest | undefined {
  return capturedRequests[capturedRequests.length - 1];
}

async function capture(request: Request): Promise<void> {
  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    headers[key] = value;
  });
  // Clone before reading — msw's handler still needs the original request usable afterward, and a
  // body can only be read once from a given Request/clone.
  const clone = request.clone();
  const text = await clone.text();
  let body: unknown;
  if (text.length > 0) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  capturedRequests.push({ method: request.method, url: request.url, headers, body });
}

// ---------------------------------------------------------------------------------------------
// Mock response bodies — deliberately realistic, matching the exact shapes confirmed live
// elsewhere in this project (see test/resources/*.test.ts fixtures), not placeholder data.
// ---------------------------------------------------------------------------------------------

const mockBillingPeriod = {
  pbp_id: "pbp_a1104f81b",
  interval_type: "month",
  interval_count: 1,
  label: "Monthly",
  price: "500.00",
  currency: "NPR",
  is_current: true,
  is_limited: false,
  is_archived: false,
  offers: [],
};

const mockPlan = {
  plan_id: "3",
  plan_name: "Standard",
  description: "Standard plan",
  billing_periods: [mockBillingPeriod],
};

const mockProduct = {
  product_id: "de337e17-59a1-4dea-b8b2-1877b9813ebc",
  name: "Test Product",
  description: "",
  type: "tiered",
  is_active: true,
  // openapi.yaml declares both as plain `{ type: string }` — non-nullable — not `null` (found in
  // review: the fixture must match what it claims to mirror, since nothing else checks it).
  terms_and_conditions: "Standard terms apply.",
  features_and_benefits: "Includes priority support.",
  vat: { is_vat_active: false, vat_type: "inclusive", vat_percentage: "0.00" },
  product_image: [{ image: "https://cdn.example/product.png", image_order: 0 }],
  plan: [mockPlan],
  total_subscribers: "1",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-02T00:00:00Z",
};

// Non-null billing/shipping, deliberately (found in review) — an all-null fixture would never
// exercise SubscriptionCustomer's billing/shipping deserialization at all, the one genuinely
// asymmetric part of the customer/client boundary (unprefixed here on the read side, unlike
// ClientWrite's billing_-prefixed fields — see src/resources/serialization.ts).
const mockClientRead = {
  phone: "9800000000",
  full_name: "Jane Doe",
  email: "jane@example.com",
  address: "Kathmandu",
  billing: { business_name: "Doe Traders", email: "billing@example.com", address: "Lalitpur", pan_vat: "123456789" },
  shipping: { phone: "9811111111", full_name: "John Doe", email: "john@example.com", address: "Bhaktapur" },
};

const mockSubscriptionProduct = {
  product_id: "de337e17-59a1-4dea-b8b2-1877b9813ebc",
  name: "Test Product",
  plan_name: "Standard",
  pbp_id: "pbp_a1104f81b",
  label: "Monthly",
  price: "500.00",
  currency: "NPR",
};

const mockSubscription = {
  subscription_id: "30b0af58-c8bc-4f79-9917-51208b73a0ed",
  status: "active",
  is_active: true,
  client: mockClientRead,
  product: mockSubscriptionProduct,
  current_period_start: "2026-01-01T00:00:00Z",
  current_period_end: "2026-02-01T00:00:00Z",
  next_billing_cycle: "2026-02-01T00:00:00Z",
  created_at: "2026-01-01T00:00:00Z",
};

// id is an opaque prefixed string (e.g. "cus_1ce18d624"), not an integer — bug #42.
const mockCustomer = {
  id: "cus_1ce18d624",
  buyer_phone: "9800000000",
  buyer_email: "jane@example.com",
  full_name: "Jane Doe",
  address: "Shankhamul, Kathmandu 44600, Nepal",
  created_at: "2026-01-01T00:00:00Z",
};

/** What opening or renewing a checkout session returns. */
const mockCheckoutLink = {
  public_id: "cks_contract01",
  expires_at: "2026-10-05T10:38:16.453690+05:45",
  checkout_url: "https://stage.suqo.ai/checkout/cks_contract01",
  reason: "new",
  proration: null,
  plan_switch: null,
};

// Shape confirmed against a captured GET /api/v1/checkout-sessions/{public_id}/ (2026-10-05);
// values invented.
const mockCheckoutSession = {
  public_id: "cks_contract01",
  line_items: [
    {
      name: "Widget",
      amount: "1222.00",
      pbp_id: "pbp_a1104f81b",
      currency: "NPR",
      vat_type: null,
      image_urls: [],
      interval_type: "month",
      interval_count: 1,
      vat_percentage: null,
      discount_amount: null,
      display_label: "Monthly",
      current_period_end: null,
      extends_to: "2026-11-05",
      next_payment_due: "2026-11-05",
    },
  ],
  customer_id: "cus_1ce18d624",
  seller_details: {
    id: "00000000-0000-0000-0000-000000000001",
    phone: "9800000000",
    business_logo: null,
    business_name: "Example Traders",
  },
  return_url: "https://example.com/return",
  expires_at: "2026-10-05T10:38:16.453690+05:45",
  completed_at: null,
  is_expired: false,
};

const mockWebhook = {
  id: "whk_contract01",
  event: "checkout.succeeded",
  endpoint_url: "https://example.com/hooks/suqo",
  is_active: true,
  created_at: "2026-07-03T10:15:00Z",
};

const mockBankAccount = {
  id: "bnkac_7f3a2c",
  bank_name: "Nabil Bank",
  account_name: "Himalayan Tea Pvt. Ltd.",
  branch: "Kathmandu",
  account_number_masked: "****4521",
  verified_at: "2026-07-03T10:15:00Z",
  created_at: "2026-07-03T10:05:00Z",
  updated_at: "2026-07-03T10:15:00Z",
};

const mockPayout = {
  payout_id: "PYT-MF4G9W-CTEP55",
  status: "PENDING",
  amount: "12500.00",
  provider_charge: "250.00",
  suqo_platform_fee: "375.00",
  sms_charge: "40.00",
  net_amount: "11835.00",
  requested_date: "2026-07-03T10:15:00Z",
  paid_date: null,
  receipt_url: null,
};

// Shape confirmed against a captured GET /api/v1/byop/payment-methods/ (2026-11-20); values invented.
export const mockPaymentMethod = {
  company_id: "00000000-0000-0000-0000-000000000001",
  payment_type_id: "3fa85f64-5717-4562-b3fc-2c963f66afa6",
  payment_type: "esewa",
  alias: null,
  logo: null,
  order: 1,
  is_active: true,
  fee: "0.00",
  is_configured: false,
  is_verified: null,
};

/** One `msw` handler per documented operation in `specs/openapi.yaml`. */
// Shape from be-suqo's ExternalSubSellerSerializer (API v1.6.3); values invented.
export const mockSubSeller = {
  id: "usr_Contract01AbCdEf",
  email: "shop@example.com",
  legal_business_name: "Example Traders Pvt. Ltd.",
  kyc: { status: "KYC_VERIFICATION_PENDING", rejection_reason: null, resubmitted_at: null, verified_at: null },
  created_at: "2026-12-07T10:15:00+05:45",
};

export const handlers: HttpHandler[] = [
  http.get(`${SANDBOX_BASE_URL}/api/v1/products/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json({ count: 1, next: null, previous: null, results: [mockProduct] });
  }),

  http.get(`${SANDBOX_BASE_URL}/api/v1/subscriptions/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json({
      count: 1,
      next: null,
      previous: null,
      total_subscriptions: 1,
      active_subscriptions: 1,
      due_subscriptions: 0,
      inactive_subscriptions: 0,
      results: [mockSubscription],
    });
  }),

  http.post(`${SANDBOX_BASE_URL}/api/v1/subscriptions/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json(
      {
        subscription_id: "30b0af58-c8bc-4f79-9917-51208b73a0ed",
        pbp_id: "pbp_a1104f81b",
        status: "pending_checkout",
        checkout_url: "https://pay.example/30b0af58",
        next_billing_cycle: null,
        created_at: "2026-01-01T00:00:00Z",
      },
      { status: 201 },
    );
  }),

  http.post(`${SANDBOX_BASE_URL}/api/v1/subscriptions/:id/cancel/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json({
      message: "Subscription will be cancelled at the end of the current billing period.",
    });
  }),

  http.post(`${SANDBOX_BASE_URL}/api/v1/subscriptions/update-billing-cycle/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json({ message: "Billing cycle updated." });
  }),

  // Shapes from be-suqo's swagger (PlanChangeQuote/PlanChangeResult). The daily rates come as JSON
  // numbers here on purpose: DRF's encoder may send a Decimal that way, whatever Swagger says.
  http.post(`${SANDBOX_BASE_URL}/api/v1/subscriptions/:id/change-preview/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json({
      current_plan: { pbp_id: "pbp_1fdc8d72f", name: "Gym Membership", type: "tiered", plan_name: "Basic", price: 999, interval_type: "month", interval_count: 1 },
      new_plan: { pbp_id: "pbp_7a2e4c91b", name: "Gym Membership", type: "tiered", plan_name: "Pro", price: 1999, interval_type: "month", interval_count: 1 },
      type: "upgrade",
      basis: "last_payment",
      current_daily_rate: 33.3333,
      new_daily_rate: 50.0,
      remaining_days: 12,
      amount_due: 200,
      days_added: 0,
      credit_added: "0.00",
      new_expiry_date: "2026-12-23",
      effective_date: null,
      proration_mode: "prorate_immediately",
      renewal_amount: null,
    });
  }),

  http.post(`${SANDBOX_BASE_URL}/api/v1/subscriptions/:id/change/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json({
      current_plan: { pbp_id: "pbp_1fdc8d72f", name: "Gym Membership", type: "tiered", plan_name: "Basic", price: 999, interval_type: "month", interval_count: 1 },
      new_plan: { pbp_id: "pbp_7a2e4c91b", name: "Gym Membership", type: "tiered", plan_name: "Pro", price: 1999, interval_type: "month", interval_count: 1 },
      type: "upgrade",
      basis: "last_payment",
      current_daily_rate: "33.3333",
      new_daily_rate: "50.0000",
      remaining_days: 12,
      amount_due: 200,
      days_added: 0,
      credit_added: "0.00",
      new_expiry_date: "2026-12-23",
      effective_date: null,
      proration_mode: "prorate_immediately",
      renewal_amount: null,
      checkout_session_id: "cks_3n9k2xQ7m",
      checkout_url: "https://test.suqo.ai/checkout/cks_3n9k2xQ7m",
      reason: "plan_change",
      proration: {
        type: "upgrade",
        basis: "last_payment",
        current_daily_rate: "33.3333",
        new_daily_rate: "50.0000",
        remaining_days: 12,
        amount_due: 200,
        credit_added: "0.00",
        days_added: 0,
        new_expiry_date: "2026-12-23",
      },
      plan_switch: {
        old_plan: { pbp_id: "pbp_1fdc8d72f", name: "Gym Membership", type: "tiered", plan_name: "Basic", price: 999, interval_type: "month", interval_count: 1 },
        new_plan: { pbp_id: "pbp_7a2e4c91b", name: "Gym Membership", type: "tiered", plan_name: "Pro", price: 1999, interval_type: "month", interval_count: 1 },
      },
    });
  }),

  http.post(`${SANDBOX_BASE_URL}/api/v1/subscriptions/:id/resume/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json({ message: "Subscription resumed." });
  }),

  // be-suqo's ExternalScheduledPlanChangeView answers an empty 204.
  http.delete(`${SANDBOX_BASE_URL}/api/v1/subscriptions/:id/scheduled-change/`, async ({ request }) => {
    await capture(request);
    return new HttpResponse(null, { status: 204 });
  }),

  // ExternalTenantMdrSerializer: mdr_type and mdr_value (stored as Tenant.cut_*), a DecimalField sent as a string.
  http.get(`${SANDBOX_BASE_URL}/api/v1/sub-sellers/:id/mdr/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json({ mdr_type: "percent", mdr_value: "2.50" });
  }),

  // PATCH, a partial update: an unsent field keeps the stored value.
  http.patch(`${SANDBOX_BASE_URL}/api/v1/sub-sellers/:id/mdr/`, async ({ request }) => {
    await capture(request);
    const body = (await request.clone().json()) as { mdr_type?: string | null; mdr_value?: string | null };
    return HttpResponse.json({
      mdr_type: body.mdr_type === undefined ? "percent" : body.mdr_type,
      mdr_value: body.mdr_value === undefined ? "2.50" : body.mdr_value,
    });
  }),

  // ExternalFeeDuesResponseSerializer: the page with totals on top.
  http.get(`${SANDBOX_BASE_URL}/api/v1/fees/dues/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json({
      totals: {
        platform: { due_now: "0.000", invoiced: "0.000", accruing: "15.000", total: "15.000" },
        parent: { invoiced: "0.000", accruing: "0.000", total: "0.000" },
        gateway_fees: "20.000",
      },
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          transaction_id: "9f1c2a34-0000-4000-8000-000000000001",
          date: "2026-12-20T10:00:00+05:45",
          amount: "1000.000",
          gateway_fee: "20.000",
          net_amount: "965.000",
          total_fee: "15.000",
          status: "accruing",
          parent: null,
        },
      ],
    });
  }),

  // ExternalFeeInvoiceSerializer, paginated by BasePagination.
  http.get(`${SANDBOX_BASE_URL}/api/v1/fees/invoices/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json({
      count: 1,
      next: null,
      previous: null,
      results: [
        {
          number: "SQ-FI-000123",
          issuer: "suqo",
          payer: "usr_3f9a1c7be204d58",
          period: "2026-11-01",
          mode: "live",
          amount: "152.500",
          paid_amount: "0.000",
          paid_at: null,
          status: "open",
          pay_url: null,
        },
      ],
    });
  }),

  // ExternalFeeInvoiceCheckoutSerializer; built from be-suqo's code, not captured yet.
  http.post(`${SANDBOX_BASE_URL}/api/v1/fees/invoices/:number/checkout-session/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json(
      {
        public_id: "cks_contract01",
        expires_at: "2026-12-23T17:41:00+05:45",
        checkout_url: "https://sandbox.suqo.ai/checkout/cks_contract01",
      },
      { status: 201 },
    );
  }),

  http.get(`${SANDBOX_BASE_URL}/api/v1/customers/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json({ count: 1, next: null, previous: null, results: [mockCustomer] });
  }),

  http.get(`${SANDBOX_BASE_URL}/api/v1/customers/:id/`, async ({ request, params }) => {
    await capture(request);
    // Echoes back whatever id was actually requested (a string, per msw path params, matching the
    // real wire shape post-#42) — a real API returns the customer matching the id you asked for,
    // not an unrelated fixed one. A caller requesting "cus_x" getting back "cus_1ce18d624" looks
    // like a bug even when the intent was only to prove :id path-matching works, not to simulate a
    // real per-id lookup.
    return HttpResponse.json({ ...mockCustomer, id: params.id });
  }),

  http.post(`${SANDBOX_BASE_URL}/api/v1/customers/`, async ({ request }) => {
    await capture(request);
    // The write side's `phone`/`email` read back as `buyer_phone`/`buyer_email`.
    const body = (await request.clone().json()) as Record<string, string | undefined>;
    return HttpResponse.json(
      {
        ...mockCustomer,
        buyer_phone: body.phone ?? mockCustomer.buyer_phone,
        buyer_email: body.email ?? null,
        full_name: body.full_name ?? null,
        address: body.address ?? null,
      },
      { status: 201 },
    );
  }),

  http.patch(`${SANDBOX_BASE_URL}/api/v1/customers/:id/`, async ({ request, params }) => {
    await capture(request);
    const body = (await request.clone().json()) as Record<string, string | undefined>;
    return HttpResponse.json({
      ...mockCustomer,
      id: params.id,
      ...(body.full_name !== undefined ? { full_name: body.full_name } : {}),
      ...(body.email !== undefined ? { buyer_email: body.email } : {}),
      ...(body.address !== undefined ? { address: body.address } : {}),
    });
  }),

  http.get(`${SANDBOX_BASE_URL}/api/v1/subscriptions/:id/`, async ({ request, params }) => {
    await capture(request);
    return HttpResponse.json({ ...mockSubscription, subscription_id: params.id });
  }),

  http.post(`${SANDBOX_BASE_URL}/api/v1/subscription/renew/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json(mockCheckoutLink, { status: 201 });
  }),

  http.post(`${SANDBOX_BASE_URL}/api/v1/checkout-sessions/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json(mockCheckoutLink, { status: 201 });
  }),

  http.get(`${SANDBOX_BASE_URL}/api/v1/checkout-sessions/:id/`, async ({ request, params }) => {
    await capture(request);
    return HttpResponse.json({ ...mockCheckoutSession, public_id: params.id });
  }),

  http.get(`${SANDBOX_BASE_URL}/api/v1/webhooks/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json([mockWebhook]);
  }),

  http.post(`${SANDBOX_BASE_URL}/api/v1/webhooks/`, async ({ request }) => {
    await capture(request);
    const body = (await request.clone().json()) as Record<string, unknown>;
    return HttpResponse.json({ ...mockWebhook, ...body }, { status: 201 });
  }),

  // Registered before the `:id` routes so `secret` isn't swallowed as an id.
  http.get(`${SANDBOX_BASE_URL}/api/v1/webhooks/secret/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json({ signing_secret: "whsec_contract_test" });
  }),

  http.get(`${SANDBOX_BASE_URL}/api/v1/webhooks/:id/`, async ({ request, params }) => {
    await capture(request);
    return HttpResponse.json({ ...mockWebhook, id: params.id });
  }),

  http.put(`${SANDBOX_BASE_URL}/api/v1/webhooks/:id/`, async ({ request, params }) => {
    await capture(request);
    const body = (await request.clone().json()) as Record<string, unknown>;
    return HttpResponse.json({ ...mockWebhook, ...body, id: params.id });
  }),

  http.patch(`${SANDBOX_BASE_URL}/api/v1/webhooks/:id/`, async ({ request, params }) => {
    await capture(request);
    const body = (await request.clone().json()) as Record<string, unknown>;
    return HttpResponse.json({ ...mockWebhook, ...body, id: params.id });
  }),

  http.delete(`${SANDBOX_BASE_URL}/api/v1/webhooks/:id/`, async ({ request }) => {
    await capture(request);
    return new HttpResponse(null, { status: 204 });
  }),

  http.post(`${SANDBOX_BASE_URL}/api/v1/webhooks/:id/test-delivery/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json(
      { detail: "Test webhook enqueued.", delivery_id: "7f1c2a9e-0b6d-4c1e-9a54-3f2d8e6b1c70" },
      { status: 202 },
    );
  }),

  http.get(`${SANDBOX_BASE_URL}/api/v1/payouts/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json({ count: 1, next: null, previous: null, results: [mockPayout] });
  }),

  http.post(`${SANDBOX_BASE_URL}/api/v1/payouts/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json(mockPayout, { status: 201 });
  }),

  http.get(`${SANDBOX_BASE_URL}/api/v1/payouts/:public_id/`, async ({ request, params }) => {
    await capture(request);
    return HttpResponse.json({ ...mockPayout, payout_id: params.public_id });
  }),

  http.get(`${SANDBOX_BASE_URL}/api/v1/bank-accounts/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json([mockBankAccount]);
  }),

  http.post(`${SANDBOX_BASE_URL}/api/v1/bank-accounts/`, async ({ request }) => {
    await capture(request);
    // Unverified: the API returns the full number, unmasked.
    return HttpResponse.json(
      { ...mockBankAccount, verified_at: null, account_number_masked: "0123456789" },
      { status: 201 },
    );
  }),

  http.get(`${SANDBOX_BASE_URL}/api/v1/bank-accounts/:id/`, async ({ request, params }) => {
    await capture(request);
    return HttpResponse.json({ ...mockBankAccount, id: params.id });
  }),

  http.patch(`${SANDBOX_BASE_URL}/api/v1/bank-accounts/:id/`, async ({ request, params }) => {
    await capture(request);
    return HttpResponse.json({ ...mockBankAccount, id: params.id });
  }),

  http.delete(`${SANDBOX_BASE_URL}/api/v1/bank-accounts/:id/`, async ({ request }) => {
    await capture(request);
    return new HttpResponse(null, { status: 204 });
  }),

  http.post(`${SANDBOX_BASE_URL}/api/v1/bank-accounts/:id/send-otp/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json({ detail: "Verification code sent." });
  }),
  
  // BYOP — list and fee shapes captured 2026-11-20; credentials 200 body from Swagger.
  http.get(`${SANDBOX_BASE_URL}/api/v1/byop/payment-methods/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json([mockPaymentMethod]);
  }),

  http.patch(`${SANDBOX_BASE_URL}/api/v1/byop/credentials/:id/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json({ detail: "Credentials saved successfully." });
  }),

  // Status PATCH: body from be-suqo BYOP_PAYMENT_METHOD_STATUS_DOCS (the method's row); not captured yet.
  http.patch(`${SANDBOX_BASE_URL}/api/v1/byop/payment-methods/:id/`, async ({ request }) => {
    await capture(request);
    const body = (await request.clone().json()) as Record<string, unknown>;
    return HttpResponse.json({ ...mockPaymentMethod, is_active: body.is_active });
  }),

  http.patch(`${SANDBOX_BASE_URL}/api/v1/byop/fees/:id/`, async ({ request }) => {
    await capture(request);
    const body = (await request.clone().json()) as Record<string, unknown>;
    return HttpResponse.json({ processing_fee: body.processing_fee });
  }),

  http.get(`${SANDBOX_BASE_URL}/api/v1/sub-sellers/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json({ count: 1, next: null, previous: null, results: [mockSubSeller] });
  }),

  // 201 with the sub-seller for a full registration; 202 with a consent request when only the
  // email is sent (standing in for "the email is already on SUQO").
  http.post(`${SANDBOX_BASE_URL}/api/v1/sub-sellers/registration/`, async ({ request }) => {
    const form = await request.clone().formData();
    await capture(request);
    if (form.has("legal_business_name")) return HttpResponse.json(mockSubSeller, { status: 201 });
    return HttpResponse.json(
      { consent_id: "con_Contract01AbCdEf", detail: "If this email belongs to a SUQO business, a verification code was sent to its registered email." },
      { status: 202 },
    );
  }),

  http.post(`${SANDBOX_BASE_URL}/api/v1/sub-sellers/consent/:id/verify/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json(mockSubSeller);
  }),

  http.patch(`${SANDBOX_BASE_URL}/api/v1/sub-sellers/:id/kyc/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json(mockSubSeller);
  }),

  http.get(`${SANDBOX_BASE_URL}/api/v1/configurations/notifications/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json({ buyer_email_notifications_enabled: true, buyer_sms_notifications_enabled: true });
  }),

  http.patch(`${SANDBOX_BASE_URL}/api/v1/configurations/notifications/`, async ({ request }) => {
    await capture(request);
    return HttpResponse.json({ buyer_email_notifications_enabled: true, buyer_sms_notifications_enabled: false });
  }),
];

/** The mock server instance. Started/stopped/reset by whichever test file imports it. */
export const server = setupServer(...handlers);
