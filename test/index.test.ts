import { describe, expect, it } from "vitest";
import * as sdk from "../src/index.js";
import packageJson from "../package.json";
// Type-only exports have no runtime value, so this import is the test: `npm run typecheck` fails
// if any of them stops being exported from the package root (BYOP's four were missing in 2.2.0).
import type {
  Payout,
  BankAccount,
  CreateBankAccountParams,
  UpdateBankAccountParams,
  PaymentMethod,
  ByopCredentials,
  UpdateByopFeeParams,
  UpdateByopPaymentMethodParams,
  ByopFee,
  WebhookTestDelivery,
  SubSeller,
  SubSellerKyc,
  SubSellerKycFields,
  RegisterSubSellerParams,
  ResubmitSubSellerKycParams,
  SubSellerConsent,
  SubSellerRegistration,
  UploadFile,
  VerifySubSellerConsentParams,
  NotificationSettings,
  UpdateNotificationSettingsParams,
  SubscriptionRenewalReminderEvent,
  RenewalReminderType,
  PlanChangeParams,
  PlanChangeQuote,
  ScheduledPlanChange,
  ScheduledPlanChangeCustom,
  CheckoutSessionProration,
  PlanSwitch,
  PlanSwitchPlan,
  CoveredByCredit,
  RenewalCoveredByCredit,
  SubscriptionRenewal,
  SubSellerMdr,
  UpdateSubSellerMdrParams,
  FeeInvoice,
  CreateFeeInvoiceCheckoutSessionParams,
  FeeInvoiceCheckoutSession,
  FeeDue,
  FeeDueParent,
  FeeDuesPlatformTotals,
  FeeDuesParentTotals,
  FeeDuesTotals,
  FeeDuePage,
  ListFeeDuesParams,
  SubscriptionPlanChangedEvent,
  SubscriptionScheduledChangeCancelledEvent,
  InvoiceIssuedEvent,
  InvoicePaidEvent,
  InvoiceReminderEvent,
} from "../src/index.js";

describe("public export surface", () => {
  it("exports the version, kept in sync with package.json (found in review: this used to assert a hardcoded literal that silently drifted from the real version)", () => {
    expect(sdk.VERSION).toBe(packageJson.version);
  });

  it("exports the full SuqoError hierarchy and mapHttpError", () => {
    expect(sdk.SuqoError).toBeTypeOf("function");
    expect(sdk.SuqoConfigError).toBeTypeOf("function");
    expect(sdk.AuthenticationError).toBeTypeOf("function");
    expect(sdk.KycRequiredError).toBeTypeOf("function");
    expect(sdk.PermissionDeniedError).toBeTypeOf("function");
    expect(sdk.ValidationError).toBeTypeOf("function");
    expect(sdk.NotFoundError).toBeTypeOf("function");
    expect(sdk.RateLimitError).toBeTypeOf("function");
    expect(sdk.ServerError).toBeTypeOf("function");
    expect(sdk.NetworkError).toBeTypeOf("function");
    expect(sdk.mapHttpError).toBeTypeOf("function");
  });

  it("exports SuqoClient, constructible end-to-end from the public surface", () => {
    expect(sdk.SuqoClient).toBeTypeOf("function");
    const suqo = new sdk.SuqoClient({ apiKey: "su_test_key_abc123" });
    expect(suqo.environment).toBe("sandbox");
    expect(suqo.baseUrl).toBe("https://test-be.suqo.ai");
  });

  it("attaches .products/.subscriptions/.customers/.webhooks onto the client built from the public surface", () => {
    const suqo = new sdk.SuqoClient({ apiKey: "su_test_key_abc123" });
    expect(suqo.products).toBeDefined();
    expect(suqo.subscriptions).toBeDefined();
    expect(suqo.customers).toBeDefined();
    expect(suqo.checkoutSessions).toBeDefined();
    expect(suqo.webhooks).toBeDefined();
    expect(suqo.webhooks.verify).toBeTypeOf("function");
    expect(suqo.payouts).toBeDefined();
    expect(suqo.bankAccounts).toBeDefined();
    expect(suqo.byop).toBeDefined();
    expect(suqo.feeDues).toBeDefined();
  });

  it("exports every payout, bank-account and BYOP model type from the package root", () => {
    const credentials: ByopCredentials = { paymentType: "khalti", merchantSecret: "s" };
    const fee: UpdateByopFeeParams = { processingFee: null };
    const status: UpdateByopPaymentMethodParams = { isActive: true };
    const shapes: [Payout?, BankAccount?, CreateBankAccountParams?, UpdateBankAccountParams?, PaymentMethod?, ByopFee?] = [];
    expect(credentials.paymentType).toBe("khalti");
    expect(fee.processingFee).toBeNull();
    expect(status.isActive).toBe(true);
    expect(shapes).toEqual([]);
  });

  it("exports WebhookTestDelivery from the package root", () => {
    const delivery: WebhookTestDelivery = { deliveryId: null };
    expect(delivery.deliveryId).toBeNull();
  });

  it("exports every sub-seller and notification-settings model type from the package root", () => {
    const file: UploadFile = { filename: "pan.pdf", content: new Uint8Array() };
    const update: UpdateNotificationSettingsParams = { buyerEmailNotificationsEnabled: false };
    const shapes: [
      SubSeller?,
      SubSellerKyc?,
      SubSellerKycFields?,
      RegisterSubSellerParams?,
      ResubmitSubSellerKycParams?,
      SubSellerConsent?,
      SubSellerRegistration?,
      VerifySubSellerConsentParams?,
      NotificationSettings?,
    ] = [];
    expect([typeof file, update.buyerEmailNotificationsEnabled, shapes]).toEqual(["object", false, []]);
  });

  it("exports the renewal-reminder and plan-change types from the package root", () => {
    const slot: RenewalReminderType = "expiry";
    const shapes: [SubscriptionRenewalReminderEvent?, PlanChangeParams?, PlanChangeQuote?] = [];
    expect([slot, shapes]).toEqual(["expiry", []]);
  });

  it("exports the scheduled-change, renewal-credit, MDR, fee-invoice and new webhook event types from the package root", () => {
    const mdr: UpdateSubSellerMdrParams = { mdrType: null, mdrValue: null };
    const shapes: [
      ScheduledPlanChange?,
      ScheduledPlanChangeCustom?,
      CheckoutSessionProration?,
      PlanSwitch?,
      PlanSwitchPlan?,
      CoveredByCredit?,
      RenewalCoveredByCredit?,
      SubscriptionRenewal?,
      SubSellerMdr?,
      FeeInvoice?,
      SubscriptionPlanChangedEvent?,
      SubscriptionScheduledChangeCancelledEvent?,
      InvoiceIssuedEvent?,
      InvoicePaidEvent?,
      InvoiceReminderEvent?,
    ] = [];
    expect([mdr.mdrType, shapes]).toEqual([null, []]);
  });

  it("exports the fee-invoice checkout types from the package root", () => {
    const params: CreateFeeInvoiceCheckoutSessionParams = { returnUrl: "https://erp.example.com/done" };
    const shapes: [FeeInvoiceCheckoutSession?] = [];
    expect([params.returnUrl, shapes]).toEqual(["https://erp.example.com/done", []]);
  });

  it("exports every fee-dues type from the package root", () => {
    const params: ListFeeDuesParams = { status: "due", dateFrom: "2026-12-01" };
    const shapes: [FeeDue?, FeeDueParent?, FeeDuesPlatformTotals?, FeeDuesParentTotals?, FeeDuesTotals?, FeeDuePage?] = [];
    expect([params.status, shapes]).toEqual(["due", []]);
  });

  it("exports the pagination runtime helpers", () => {
    expect(sdk.toPageQuery).toBeTypeOf("function");
    expect(sdk.listAll).toBeTypeOf("function");
    expect(sdk.bridgeAutoPaging).toBeTypeOf("function");
    expect(sdk.deserializePage).toBeTypeOf("function");
  });

  it("exports SubscriptionStatus with every wire value", () => {
    expect(sdk.SubscriptionStatus.Active).toBe("active");
    expect(sdk.SubscriptionStatus.PendingCheckout).toBe("pending_checkout");
  });
});
