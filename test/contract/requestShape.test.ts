import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { SuqoClient } from "../../src/client.js";
import { getCapturedRequests, getLastRequest, resetCapturedRequests, server } from "./support.js";

/**
 * Contract tests: outgoing request shape (SDK-SPEC.md §15, addendum §11 must-cover list) — every
 * request the SDK actually builds, asserted against a real mock server, not a stubbed `fetch`.
 * Covers every documented operation in `specs/openapi.yaml`, one at a time.
 */
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetCapturedRequests();
});
afterAll(() => server.close());

function client(): SuqoClient {
  return new SuqoClient({ apiKey: "su_test_key_abc123" });
}

describe("contract: outgoing request shape", () => {
  describe("trailing slash — every built URL, including with query params", () => {
    it("products.list() with no params", async () => {
      await client().products.list();
      expect(getLastRequest()?.url).toBe("https://test-be.suqo.ai/api/v1/products/");
    });

    it("products.list() with query params — slash lands before the ?, not after", async () => {
      await client().products.list({ page: 2, pageSize: 50 });
      expect(getLastRequest()?.url).toBe(
        "https://test-be.suqo.ai/api/v1/products/?page=2&page_size=50",
      );
    });

    it("subscriptions.list() with query params", async () => {
      await client().subscriptions.list({ page: 1, pageSize: 20 });
      expect(getLastRequest()?.url).toBe(
        "https://test-be.suqo.ai/api/v1/subscriptions/?page=1&page_size=20",
      );
    });

    it("subscriptions.create()", async () => {
      await client().subscriptions.create({
        pbpId: "pbp_a1104f81b",
        returnUrl: "https://example.com/return",
        customer: { phone: "9800000000", fullName: "Jane Doe", email: "jane@example.com", address: "Kathmandu" },
      });
      expect(getLastRequest()?.url).toBe("https://test-be.suqo.ai/api/v1/subscriptions/");
    });

    it("subscriptions.cancel(id) — path-templated route", async () => {
      await client().subscriptions.cancel("30b0af58-c8bc-4f79-9917-51208b73a0ed");
      expect(getLastRequest()?.url).toBe(
        "https://test-be.suqo.ai/api/v1/subscriptions/30b0af58-c8bc-4f79-9917-51208b73a0ed/cancel/",
      );
    });

    it("subscriptions.updateBillingCycle() — collection-level route", async () => {
      await client().subscriptions.updateBillingCycle({
        subscriptionId: "30b0af58-c8bc-4f79-9917-51208b73a0ed",
        nextBillingCycle: "2026-03-01",
      });
      expect(getLastRequest()?.url).toBe(
        "https://test-be.suqo.ai/api/v1/subscriptions/update-billing-cycle/",
      );
    });

    it("subscriptions.resume(id)", async () => {
      await client().subscriptions.resume("30b0af58-c8bc-4f79-9917-51208b73a0ed");
      expect(getLastRequest()?.url).toBe(
        "https://test-be.suqo.ai/api/v1/subscriptions/30b0af58-c8bc-4f79-9917-51208b73a0ed/resume/",
      );
    });

    it("subscriptions.changePreview(id, { pbpId }) sends pbp_id alone", async () => {
      await client().subscriptions.changePreview("30b0af58-c8bc-4f79-9917-51208b73a0ed", { pbpId: "pbp_dd4876956363ad3" });
      expect(getLastRequest()?.url).toBe(
        "https://test-be.suqo.ai/api/v1/subscriptions/30b0af58-c8bc-4f79-9917-51208b73a0ed/change-preview/",
      );
      expect(getLastRequest()?.body).toEqual({ pbp_id: "pbp_dd4876956363ad3" });
    });

    it("subscriptions.change(id, inline) sends the four inline fields snake_case", async () => {
      await client().subscriptions.change("30b0af58-c8bc-4f79-9917-51208b73a0ed", {
        name: "Pro custom",
        amount: "1500",
        intervalType: "month",
        intervalCount: 1,
      });
      expect(getLastRequest()?.body).toEqual({
        name: "Pro custom",
        amount: "1500",
        interval_type: "month",
        interval_count: 1,
      });
    });

    it("customers.list()", async () => {
      await client().customers.list();
      expect(getLastRequest()?.url).toBe("https://test-be.suqo.ai/api/v1/customers/");
    });

    it("customers.retrieve(id)", async () => {
      await client().customers.retrieve("cus_1ce18d624");
      expect(getLastRequest()?.url).toBe("https://test-be.suqo.ai/api/v1/customers/cus_1ce18d624/");
    });

    it("customers.create()", async () => {
      await client().customers.create({ email: "jane@example.com" });
      expect(getLastRequest()?.method).toBe("POST");
      expect(getLastRequest()?.url).toBe("https://test-be.suqo.ai/api/v1/customers/");
    });

    it("customers.update(id)", async () => {
      await client().customers.update("cus_1ce18d624", { fullName: "Ram Bahadur" });
      expect(getLastRequest()?.method).toBe("PATCH");
      expect(getLastRequest()?.url).toBe("https://test-be.suqo.ai/api/v1/customers/cus_1ce18d624/");
    });

    it("payouts.list() with query params", async () => {
      await client().payouts.list({ page: 1, pageSize: 100 });
      expect(getLastRequest()?.method).toBe("GET");
      expect(getLastRequest()?.url).toBe("https://test-be.suqo.ai/api/v1/payouts/?page=1&page_size=100");
    });

    it("payouts.create() — a POST with no body", async () => {
      await client().payouts.create();
      expect(getLastRequest()?.method).toBe("POST");
      expect(getLastRequest()?.url).toBe("https://test-be.suqo.ai/api/v1/payouts/");
      expect(getLastRequest()?.body).toBeUndefined();
    });

    it("payouts.retrieve(id)", async () => {
      await client().payouts.retrieve("PYT-MF4G9W-CTEP55");
      expect(getLastRequest()?.method).toBe("GET");
      expect(getLastRequest()?.url).toBe("https://test-be.suqo.ai/api/v1/payouts/PYT-MF4G9W-CTEP55/");
    });

    it("bankAccounts.list() / retrieve(id) / delete(id) / sendOtp(id)", async () => {
      const suqo = client();
      await suqo.bankAccounts.list();
      expect(getLastRequest()?.method).toBe("GET");
      expect(getLastRequest()?.url).toBe("https://test-be.suqo.ai/api/v1/bank-accounts/");
      await suqo.bankAccounts.retrieve("bnkac_7f3a2c");
      expect(getLastRequest()?.url).toBe("https://test-be.suqo.ai/api/v1/bank-accounts/bnkac_7f3a2c/");
      await suqo.bankAccounts.delete("bnkac_7f3a2c");
      expect(getLastRequest()?.method).toBe("DELETE");
      expect(getLastRequest()?.url).toBe("https://test-be.suqo.ai/api/v1/bank-accounts/bnkac_7f3a2c/");
      await suqo.bankAccounts.sendOtp("bnkac_7f3a2c");
      expect(getLastRequest()?.method).toBe("POST");
      expect(getLastRequest()?.url).toBe("https://test-be.suqo.ai/api/v1/bank-accounts/bnkac_7f3a2c/send-otp/");
      expect(getLastRequest()?.body).toBeUndefined();
    });

    it("bankAccounts.create(params) / update(id, params) send snake_case bodies", async () => {
      const suqo = client();
      await suqo.bankAccounts.create({
        bankName: "Nabil Bank",
        accountName: "Himalayan Tea Pvt. Ltd.",
        accountNumber: "0123456789",
        branch: "Kathmandu",
      });
      expect(getLastRequest()?.method).toBe("POST");
      expect(getLastRequest()?.body).toEqual({
        bank_name: "Nabil Bank",
        account_name: "Himalayan Tea Pvt. Ltd.",
        account_number: "0123456789",
        branch: "Kathmandu",
      });
      await suqo.bankAccounts.update("bnkac_7f3a2c", { code: "012345", accountName: "New Name" });
      expect(getLastRequest()?.method).toBe("PATCH");
      expect(getLastRequest()?.url).toBe("https://test-be.suqo.ai/api/v1/bank-accounts/bnkac_7f3a2c/");
      expect(getLastRequest()?.body).toEqual({ code: "012345", account_name: "New Name" });
    });

    it("subscriptions.retrieve(id)", async () => {
      await client().subscriptions.retrieve("30b0af58-c8bc-4f79-9917-51208b73a0ed");
      expect(getLastRequest()?.url).toBe(
        "https://test-be.suqo.ai/api/v1/subscriptions/30b0af58-c8bc-4f79-9917-51208b73a0ed/",
      );
    });

    it("subscriptions.renew(id) — the singular /subscription/ path", async () => {
      await client().subscriptions.renew("30b0af58-c8bc-4f79-9917-51208b73a0ed");
      expect(getLastRequest()?.method).toBe("POST");
      expect(getLastRequest()?.url).toBe("https://test-be.suqo.ai/api/v1/subscription/renew/");
    });

    it("checkoutSessions.create()", async () => {
      await client().checkoutSessions.create({ returnUrl: "https://example.com/r", items: [{ pbpId: "pbp_a1104f81b" }] });
      expect(getLastRequest()?.method).toBe("POST");
      expect(getLastRequest()?.url).toBe("https://test-be.suqo.ai/api/v1/checkout-sessions/");
    });

    it("checkoutSessions.retrieve(id)", async () => {
      await client().checkoutSessions.retrieve("cks_contract01");
      expect(getLastRequest()?.url).toBe("https://test-be.suqo.ai/api/v1/checkout-sessions/cks_contract01/");
    });

    it.each([
      ["webhooks.list()", (c: SuqoClient) => c.webhooks.list(), "GET", "/api/v1/webhooks/"],
      ["webhooks.create()", (c: SuqoClient) => c.webhooks.create({ event: "checkout.failed", endpointUrl: "https://example.com/h" }), "POST", "/api/v1/webhooks/"],
      ["webhooks.retrieve(id)", (c: SuqoClient) => c.webhooks.retrieve("whk_contract01"), "GET", "/api/v1/webhooks/whk_contract01/"],
      ["webhooks.replace(id)", (c: SuqoClient) => c.webhooks.replace("whk_contract01", { event: "checkout.failed", endpointUrl: "https://example.com/h" }), "PUT", "/api/v1/webhooks/whk_contract01/"],
      ["webhooks.update(id)", (c: SuqoClient) => c.webhooks.update("whk_contract01", { isActive: false }), "PATCH", "/api/v1/webhooks/whk_contract01/"],
      ["webhooks.delete(id)", (c: SuqoClient) => c.webhooks.delete("whk_contract01"), "DELETE", "/api/v1/webhooks/whk_contract01/"],
      ["webhooks.retrieveSecret()", (c: SuqoClient) => c.webhooks.retrieveSecret(), "GET", "/api/v1/webhooks/secret/"],
      ["webhooks.testDelivery(id)", (c: SuqoClient) => c.webhooks.testDelivery("whk_contract01"), "POST", "/api/v1/webhooks/whk_contract01/test-delivery/"],
      ["byop.listPaymentMethods()", (c: SuqoClient) => c.byop.listPaymentMethods(), "GET", "/api/v1/byop/payment-methods/"],
      ["byop.updatePaymentMethod(id)", (c: SuqoClient) => c.byop.updatePaymentMethod("pm_contract01", { isActive: true }), "PATCH", "/api/v1/byop/payment-methods/pm_contract01/"],
      ["byop.replaceCredentials(id)", (c: SuqoClient) => c.byop.replaceCredentials("pm_contract01", { paymentType: "khalti", merchantSecret: "s" }), "PATCH", "/api/v1/byop/credentials/pm_contract01/"],
      ["byop.updateProcessingFee(id)", (c: SuqoClient) => c.byop.updateProcessingFee("pm_contract01", { processingFee: "1.75" }), "PATCH", "/api/v1/byop/fees/pm_contract01/"],
      ["subSellers.list()", (c: SuqoClient) => c.subSellers.list(), "GET", "/api/v1/sub-sellers/"],
      ["subSellers.requestConsent(email)", (c: SuqoClient) => c.subSellers.requestConsent("shop@example.com"), "POST", "/api/v1/sub-sellers/registration/"],
      ["subSellers.verifyConsent(id, { code })", (c: SuqoClient) => c.subSellers.verifyConsent("con_Contract01AbCdEf", { code: "123456" }), "POST", "/api/v1/sub-sellers/consent/con_Contract01AbCdEf/verify/"],
      ["subSellers.resubmitKyc(id, params)", (c: SuqoClient) => c.subSellers.resubmitKyc("usr_Contract01AbCdEf", { businessAddress: "Lalitpur" }), "PATCH", "/api/v1/sub-sellers/usr_Contract01AbCdEf/kyc/"],
      ["feeInvoices.createCheckoutSession(number)", (c: SuqoClient) => c.feeInvoices.createCheckoutSession("SQ-FI-000123", { returnUrl: "https://erp.example.com/done" }), "POST", "/api/v1/fees/invoices/SQ-FI-000123/checkout-session/"],
      ["feeDues.list(filters)", (c: SuqoClient) => c.feeDues.list({ status: "invoiced", dateFrom: "2026-12-01" }), "GET", "/api/v1/fees/dues/?status=invoiced&date_from=2026-12-01"],
      ["withAccount().feeDues.list()", (c: SuqoClient) => c.withAccount("usr_Contract01AbCdEf").feeDues.list(), "GET", "/api/v1/fees/dues/"],
      ["withAccount().notificationSettings.retrieve()", (c: SuqoClient) => c.withAccount("usr_Contract01AbCdEf").notificationSettings.retrieve(), "GET", "/api/v1/configurations/notifications/"],
      ["withAccount().notificationSettings.update()", (c: SuqoClient) => c.withAccount("usr_Contract01AbCdEf").notificationSettings.update({ buyerEmailNotificationsEnabled: false }), "PATCH", "/api/v1/configurations/notifications/"],
    ] as const)("%s", async (_name, call, method, path) => {
      await call(client());
      expect(getLastRequest()?.method).toBe(method);
      expect(getLastRequest()?.url).toBe(`https://test-be.suqo.ai${path}`);
    });
  });

  describe("Suqo-Account header", () => {
    it("is sent on every request from a withAccount() client", async () => {
      await client().withAccount("usr_Contract01AbCdEf").products.list();
      expect(getLastRequest()?.headers["suqo-account"]).toBe("usr_Contract01AbCdEf");
    });

    it("is not sent from a plain client", async () => {
      await client().products.list();
      expect(getLastRequest()?.headers).not.toHaveProperty("suqo-account");
    });

    it("a multipart write goes up as multipart/form-data with its boundary", async () => {
      await client().subSellers.requestConsent("shop@example.com");
      expect(getLastRequest()?.headers["content-type"]).toMatch(/^multipart\/form-data; boundary=/);
    });
  });

  describe("Bearer header — present on every request", () => {
    it("on a GET (products.list)", async () => {
      await client().products.list();
      expect(getLastRequest()?.headers["authorization"]).toBe("Bearer su_test_key_abc123");
    });

    it("on a POST (subscriptions.cancel)", async () => {
      await client().subscriptions.cancel("30b0af58-c8bc-4f79-9917-51208b73a0ed");
      expect(getLastRequest()?.headers["authorization"]).toBe("Bearer su_test_key_abc123");
    });
  });

  describe("Content-Type — every write, even one with no body", () => {
    it("subscriptions.create() (has a body)", async () => {
      await client().subscriptions.create({
        pbpId: "pbp_a1104f81b",
        returnUrl: "https://example.com/return",
        customer: { phone: "9800000000", fullName: "Jane Doe", email: "jane@example.com", address: "Kathmandu" },
      });
      expect(getLastRequest()?.headers["content-type"]).toBe("application/json");
    });

    it("subscriptions.cancel() (no body at all)", async () => {
      await client().subscriptions.cancel("30b0af58-c8bc-4f79-9917-51208b73a0ed");
      expect(getLastRequest()?.headers["content-type"]).toBe("application/json");
      expect(getLastRequest()?.body).toBeUndefined();
    });

    it("webhooks.replace() (a PUT)", async () => {
      await client().webhooks.replace("whk_contract01", { event: "checkout.failed", endpointUrl: "https://example.com/h" });
      expect(getLastRequest()?.headers["content-type"]).toBe("application/json");
    });

    it("webhooks.delete() (a DELETE, no body)", async () => {
      await client().webhooks.delete("whk_contract01");
      expect(getLastRequest()?.headers["content-type"]).toBe("application/json");
      expect(getLastRequest()?.body).toBeUndefined();
    });

    it("customers.update() (a PATCH)", async () => {
      await client().customers.update("cus_1ce18d624", { address: "Lalitpur" });
      expect(getLastRequest()?.headers["content-type"]).toBe("application/json");
    });

    it("a GET never sends Content-Type", async () => {
      await client().products.list();
      expect(getLastRequest()?.headers["content-type"]).toBeUndefined();
    });
  });

  describe("request bodies are snake_case, matching openapi.yaml exactly", () => {
    it("customers.create() — write-side names (phone/email, not buyer_*), every field", async () => {
      await client().customers.create({
        email: "jane@example.com",
        phone: "9800000000",
        fullName: "Jane Doe",
        address: "Kathmandu",
      });
      expect(getLastRequest()?.body).toEqual({
        phone: "9800000000",
        full_name: "Jane Doe",
        email: "jane@example.com",
        address: "Kathmandu",
      });
    });

    it("customers.create() — only email is required; omitted optional fields are left out, not sent as null", async () => {
      await client().customers.create({ email: "jane@example.com" });
      expect(getLastRequest()?.body).toEqual({ email: "jane@example.com" });
    });

    it("checkoutSessions.create() — customer_id, return_url and both item shapes in wire names", async () => {
      await client().checkoutSessions.create({
        customerId: "cus_1ce18d624",
        returnUrl: "https://example.com/r",
        items: [
          { pbpId: "pbp_a1104f81b" },
          { name: "Setup", amount: "2500.00", intervalType: "one_time", intervalCount: 0 },
        ],
      });
      expect(getLastRequest()?.body).toEqual({
        customer_id: "cus_1ce18d624",
        return_url: "https://example.com/r",
        items: [
          { pbp_id: "pbp_a1104f81b" },
          { name: "Setup", amount: "2500.00", interval_type: "one_time", interval_count: 0 },
        ],
      });
    });

    it("subscriptions.renew() — subscription_id in the body", async () => {
      await client().subscriptions.renew("30b0af58-c8bc-4f79-9917-51208b73a0ed");
      expect(getLastRequest()?.body).toEqual({ subscription_id: "30b0af58-c8bc-4f79-9917-51208b73a0ed" });
    });

    it("webhooks.update() — only the fields being changed", async () => {
      await client().webhooks.update("whk_contract01", { isActive: false });
      expect(getLastRequest()?.body).toEqual({ is_active: false });
    });

    it("byop.updatePaymentMethod() — is_active only", async () => {
      await client().byop.updatePaymentMethod("pm_contract01", { isActive: false });
      expect(getLastRequest()?.body).toEqual({ is_active: false });
    });

    it("customers.update() — only the fields being changed, and \"\" passed through as a clear", async () => {
      await client().customers.update("cus_1ce18d624", { email: "" });
      expect(getLastRequest()?.body).toEqual({ email: "" });
    });

    it("subscriptions.create() — top-level fields and the customer->client rename", async () => {
      await client().subscriptions.create({
        pbpId: "pbp_a1104f81b",
        returnUrl: "https://example.com/return",
        customer: {
          phone: "9800000000",
          fullName: "Jane Doe",
          email: "jane@example.com",
          address: "Kathmandu",
          billing: { businessName: "Doe Traders", email: "billing@example.com", address: "Lalitpur", panVat: "123456789" },
        },
      });
      expect(getLastRequest()?.body).toEqual({
        pbp_id: "pbp_a1104f81b",
        return_url: "https://example.com/return",
        client: {
          phone: "9800000000",
          full_name: "Jane Doe",
          email: "jane@example.com",
          address: "Kathmandu",
          billing: {
            billing_business_name: "Doe Traders",
            billing_email: "billing@example.com",
            billing_address: "Lalitpur",
            billing_pan_vat: "123456789",
          },
        },
      });
    });

    it("subscriptions.updateBillingCycle()", async () => {
      await client().subscriptions.updateBillingCycle({
        subscriptionId: "30b0af58-c8bc-4f79-9917-51208b73a0ed",
        nextBillingCycle: "2026-03-01",
      });
      expect(getLastRequest()?.body).toEqual({
        subscription_id: "30b0af58-c8bc-4f79-9917-51208b73a0ed",
        next_billing_cycle: "2026-03-01",
      });
    });
  });

  it("a full walkthrough (product -> subscription -> cancel) captures every request in call order", async () => {
    const suqo = client();
    await suqo.products.list();
    await suqo.subscriptions.create({
      pbpId: "pbp_a1104f81b",
      returnUrl: "https://example.com/return",
      customer: { phone: "9800000000", fullName: "Jane Doe", email: "jane@example.com", address: "Kathmandu" },
    });
    await suqo.subscriptions.cancel("30b0af58-c8bc-4f79-9917-51208b73a0ed");

    const requests = getCapturedRequests();
    expect(requests.map((r) => `${r.method} ${new URL(r.url).pathname}`)).toEqual([
      "GET /api/v1/products/",
      "POST /api/v1/subscriptions/",
      "POST /api/v1/subscriptions/30b0af58-c8bc-4f79-9917-51208b73a0ed/cancel/",
    ]);
  });
});
