import { describe, expect, it } from "vitest";
import type {
  ApiKeyCreatedEvent,
  ApiKeyDeletedEvent,
  CheckoutFailedEvent,
  CheckoutSucceededEvent,
  KycStatusChangedEvent,
  SubscriptionRenewalReminderEvent,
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

// The pre-fix shape (`items` with no `line_items`) must no longer type-check.
// @ts-expect-error — `items` is not the wire key; `line_items` is required.
const oldShape: CheckoutSucceededEvent = { event: "checkout.succeeded", session_id: "cks_1", amount: "1.00", status: "succeeded", items: [{ pbp_id: "pbp_1" }] };

describe("WebhookEvent types match the backend's captured deliveries", () => {
  const all: WebhookEvent[] = [catalogueSucceeded, renewalSucceeded, inlineFailed, statusChanged, apiKeyCreated, apiKeyDeleted, kycRejected, renewalReminder];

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
