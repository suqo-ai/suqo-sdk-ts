import { describe, expect, it } from "vitest";
import type {
  ApiKeyCreatedEvent,
  ApiKeyDeletedEvent,
  CheckoutFailedEvent,
  CheckoutSucceededEvent,
  KycStatusChangedEvent,
  SubscriptionRenewalReminderEvent,
  SubscriptionPlanChangedEvent,
  SubscriptionScheduledChangeCancelledEvent,
  InvoiceIssuedEvent,
  InvoiceReminderEvent,
  SubscriptionStatusChangedEvent,
  WebhookEvent,
} from "../../src/index.js";

// Delivery samples captured and shared by the backend team on 2026-11-19, copied key for key.
// Each is assigned to its SDK type, so `npm run typecheck` fails if a type drifts from the wire.

// Predates the API adding subscription_id to line items, so it has none — still valid, the field is optional.
const catalogueSucceeded: CheckoutSucceededEvent = {
  event: "checkout.succeeded",
  session_id: "cks_fLVp0nhm2",
  amount: "1000.00",
  status: "succeeded",
  line_items: [
    {
      name: "Capture Pro",
      amount: "1000.00",
      pbp_id: "pbp_dd4876956363ad3",
      currency: "NPR",
      vat_type: null,
      image_urls: [],
      interval_type: "month",
      interval_count: 1,
      vat_percentage: null,
      discount_amount: null,
    },
  ],
};

// Issue #52 capture (Test mode, 2026-11-17): a new purchase carries subscription_id too.
const newPurchaseSucceeded: CheckoutSucceededEvent = {
  ...catalogueSucceeded,
  line_items: [{ ...catalogueSucceeded.line_items[0]!, subscription_id: "sub-uuid" }],
};

const renewalSucceeded: CheckoutSucceededEvent = {
  ...catalogueSucceeded,
  line_items: [
    {
      name: "Capture Pro",
      amount: "1000.00",
      pbp_id: "pbp_dd4876956363ad3",
      currency: "NPR",
      vat_type: null,
      image_urls: [],
      interval_type: "month",
      interval_count: 1,
      vat_percentage: null,
      discount_amount: null,
      subscription_id: "e403e090-6bfb-4739-a6d7-0d4bd2ac69f5",
    },
  ],
};

const inlineFailed: CheckoutFailedEvent = {
  event: "checkout.failed",
  session_id: "cks_GupfbOumJ",
  amount: "500.00",
  status: "failed",
  line_items: [
    {
      name: "Capture Inline",
      amount: "500.00",
      pbp_id: null,
      currency: "NPR",
      vat_type: null,
      plan_name: null,
      interval_type: "month",
      interval_count: 1,
      vat_percentage: null,
      discount_amount: null,
    },
  ],
};

const statusChanged: SubscriptionStatusChangedEvent = {
  event: "subscription.status_changed",
  subscription_id: "e403e090-6bfb-4739-a6d7-0d4bd2ac69f5",
  previous_status: "pending_checkout",
  current_status: "active",
  changed_at: "2026-11-19T04:20:40.280231+00:00",
};

const apiKeyCreated: ApiKeyCreatedEvent = {
  event: "api_key.created",
  api_key_id: "99",
  name: "capture-main",
  masked_key: "su_key_719*************************d682",
  expires_at: null,
  created_at: "2026-11-19T04:20:39.878329+00:00",
};

const apiKeyDeleted: ApiKeyDeletedEvent = {
  event: "api_key.deleted",
  api_key_id: "101",
  name: "capture-expired",
  masked_key: "su_key_aa0*************************b08d",
  expires_at: "2026-11-19",
  created_at: "2026-11-19T04:20:39.978715+00:00",
  deleted_at: "2026-11-19T04:20:40.000798+00:00",
};

// Captured on dev on 2026-12-10 (a sub-seller's KYC rejected in the admin), copied key for key.
const kycRejected: KycStatusChangedEvent = {
  event: "kyc.status_changed",
  account_id: "usr_gQV4xD8CBrj8Aj8x",
  previous_status: "KYC_VERIFIED",
  current_status: "KYC_RE_VERIFICATION",
  rejection_reason: "wrong data kyc",
  changed_at: "2026-12-10T06:36:00.057408+00:00",
  delivery_id: "5ae9262d-b157-46c2-a243-281e2e7d8e27",
};

// No captured delivery yet: built from be-suqo's emit_renewal_reminder (#1642), which Swagger
// lists by name but documents no payload for. Values invented.
const renewalReminder: SubscriptionRenewalReminderEvent = {
  event: "subscription.renewal_reminder",
  subscription_id: "e403e090-6bfb-4739-a6d7-0d4bd2ac69f5",
  reminder_type: "before_two_days",
  scheduled_at: "2026-12-12",
  delivery_id: "0b7c1f7e-0d7a-4a63-9f43-0f1b0f6f2c11",
};

// No captured deliveries yet: be-suqo Swagger's own examples (PlanChangedWebhookPayload,
// ScheduledChangeCancelledWebhookPayload) and emit_invoice_event / emit_fee_reminder for invoices.
const planChanged: SubscriptionPlanChangedEvent = {
  event: "subscription.plan_changed",
  subscription_id: "e403e090-6bfb-4739-a6d7-0d4bd2ac69f5",
  previous_plan: { pbp_id: "pbp_1fdc8d72f", name: "Gym Membership", type: "tiered", plan_name: "Basic", price: 999, interval_type: "month", interval_count: 1 },
  new_plan: { pbp_id: "pbp_7a2e4c91b", name: "Gym Membership", type: "tiered", plan_name: "Pro", price: 1999, interval_type: "month", interval_count: 1 },
  source: "prorate_immediately",
  effective_date: "2026-12-09T10:15:00+05:45",
  credit_added: "0.00",
  credit_balance: "0.00",
  new_expiry_date: "2027-01-21",
  delivery_id: "2c9d4f1e-8a7b-4c3d-9e2f-1a0b9c8d7e6f",
};

const scheduledChangeCancelled: SubscriptionScheduledChangeCancelledEvent = {
  event: "subscription.scheduled_change_cancelled",
  subscription_id: "e403e090-6bfb-4739-a6d7-0d4bd2ac69f5",
  reason: "seller_cancelled",
  pbp_id: "pbp_7a2e4c91b",
  custom: null,
  effective_date: "2027-01-09T10:15:00+05:45",
  delivery_id: "4e1a2b3c-5d6e-4f70-8a9b-0c1d2e3f4a5b",
};

const invoiceIssued: InvoiceIssuedEvent = {
  event: "invoice.issued",
  invoice_id: "SQ-FI-000123",
  issuer: "suqo",
  account_id: "usr_gQV4xD8CBrj8Aj8x",
  period: "2026-11",
  mode: "live",
  amount: "152.500",
  paid_amount: "0.000",
  status: "open",
  paid_at: null,
  delivery_id: "6a7b8c9d-0e1f-4a2b-8c3d-4e5f6a7b8c9d",
};

const invoiceReminder: InvoiceReminderEvent = {
  event: "invoice.reminder",
  account_id: "usr_gQV4xD8CBrj8Aj8x",
  period: "2026-11",
  days_from_month_end: 4,
  overdue: true,
  amount_due: "152.500",
  invoice_ids: ["SQ-FI-000123"],
  delivery_id: "8c9d0e1f-2a3b-4c4d-9e5f-6a7b8c9d0e1f",
};

// The pre-fix shape (`items` with no `line_items`) must no longer type-check.
// @ts-expect-error — `items` is not the wire key; `line_items` is required.
const oldShape: CheckoutSucceededEvent = { event: "checkout.succeeded", session_id: "cks_1", amount: "1.00", status: "succeeded", items: [{ pbp_id: "pbp_1" }] };

describe("WebhookEvent types match the backend's captured deliveries", () => {
  const all: WebhookEvent[] = [catalogueSucceeded, renewalSucceeded, inlineFailed, statusChanged, apiKeyCreated, apiKeyDeleted, kycRejected, renewalReminder, planChanged, scheduledChangeCancelled, invoiceIssued, invoiceReminder];

  it("every sample narrows on `event`", () => {
    expect(all.map((e) => e.event)).toEqual([
      "checkout.succeeded",
      "checkout.succeeded",
      "checkout.failed",
      "subscription.status_changed",
      "api_key.created",
      "api_key.deleted",
      "kyc.status_changed",
      "subscription.renewal_reminder",
      "subscription.plan_changed",
      "subscription.scheduled_change_cancelled",
      "invoice.issued",
      "invoice.reminder",
    ]);
    expect(oldShape.event).toBe("checkout.succeeded");
  });

  it("a line item carries its subscription_id", () => {
    expect(newPurchaseSucceeded.line_items[0]?.subscription_id).toBeDefined();
    expect(renewalSucceeded.line_items[0]?.subscription_id).toBe("e403e090-6bfb-4739-a6d7-0d4bd2ac69f5");
  });

  it("a renewal reminder's scheduled_at is a date, not a timestamp", () => {
    expect(renewalReminder.scheduled_at).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("delivery_id is optional on events that predate it", () => {
    expect(catalogueSucceeded.delivery_id).toBeUndefined();
  });

  it("amounts stay decimal strings", () => {
    expect(typeof inlineFailed.amount).toBe("string");
    expect(typeof inlineFailed.line_items[0]?.amount).toBe("string");
  });
});
