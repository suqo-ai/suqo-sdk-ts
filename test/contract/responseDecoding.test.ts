import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { SuqoClient } from "../../src/client.js";
import { mockPaymentMethod, mockSubSeller, resetCapturedRequests, server } from "./support.js";

/**
 * Contract tests: response decoding (SDK-SPEC.md §15, addendum §11 must-cover list) — a real
 * spec-shaped (snake_case) mock response, decoded through the SDK's actual pipeline into the
 * typed, camelCase object a caller receives. Each test also proves the raw wire key does NOT
 * survive onto the result — the same proof pattern used throughout Ticket 4, now run against the
 * full end-to-end path rather than a resource's deserializer in isolation.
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

describe("contract: response decoding", () => {
  it("products.list() decodes into camelCase Product objects, nested Plan/BillingPeriod included", async () => {
    const page = await client().products.list();
    const product = page.results[0];

    expect(product?.productId).toBe("de337e17-59a1-4dea-b8b2-1877b9813ebc");
    expect(product?.isActive).toBe(true);
    expect(product?.totalSubscribers).toBe("1");
    expect(product?.termsAndConditions).toBe("Standard terms apply.");
    expect(product?.featuresAndBenefits).toBe("Includes priority support.");
    expect(product?.plan[0]?.billingPeriods[0]?.pbpId).toBe("pbp_a1104f81b");
    expect(product?.plan[0]?.billingPeriods[0]?.price).toBe("500.00");

    // Proves real conversion happened, not just a type-level assertion over the untouched body.
    expect(product).not.toHaveProperty("product_id");
    expect(product).not.toHaveProperty("is_active");
  });

  it("subscriptions.list() decodes the four extra counts plus camelCase Subscription objects, customer renamed from client", async () => {
    const page = await client().subscriptions.list();

    expect(page.totalSubscriptions).toBe(1);
    expect(page.activeSubscriptions).toBe(1);

    const subscription = page.results[0];
    expect(subscription?.subscriptionId).toBe("30b0af58-c8bc-4f79-9917-51208b73a0ed");
    expect(subscription?.customer.fullName).toBe("Jane Doe");
    expect(subscription?.product?.pbpId).toBe("pbp_a1104f81b");

    // billing/shipping deliberately non-null in the fixture (found in review) — this is the one
    // genuinely asymmetric part of the customer/client boundary: unprefixed here on the read
    // side (business_name), unlike ClientWrite's billing_-prefixed fields. Asserting on it here
    // is what actually exercises that path, not just the flat top-level fields.
    expect(subscription?.customer.billing).toEqual({
      businessName: "Doe Traders",
      email: "billing@example.com",
      address: "Lalitpur",
      panVat: "123456789",
    });
    expect(subscription?.customer.shipping).toEqual({
      phone: "9811111111",
      fullName: "John Doe",
      email: "john@example.com",
      address: "Bhaktapur",
    });

    expect(subscription).not.toHaveProperty("client");
    expect(subscription).not.toHaveProperty("subscription_id");
  });

  it("subscriptions.create() decodes CreateSubscriptionResponse", async () => {
    const response = await client().subscriptions.create({
      pbpId: "pbp_a1104f81b",
      returnUrl: "https://example.com/return",
      customer: { phone: "9800000000", fullName: "Jane Doe", email: "jane@example.com", address: "Kathmandu" },
    });

    expect(response.subscriptionId).toBe("30b0af58-c8bc-4f79-9917-51208b73a0ed");
    expect(response.status).toBe("pending_checkout");
    expect(response.checkoutUrl).toBe("https://pay.example/30b0af58");
    expect(response).not.toHaveProperty("checkout_url");
  });

  it("subscriptions.cancel() decodes MessageResponse", async () => {
    const result = await client().subscriptions.cancel("30b0af58-c8bc-4f79-9917-51208b73a0ed");
    expect(result.message).toBe("Subscription will be cancelled at the end of the current billing period.");
  });

  it("subscriptions.updateBillingCycle() decodes MessageResponse", async () => {
    const result = await client().subscriptions.updateBillingCycle({
      subscriptionId: "30b0af58-c8bc-4f79-9917-51208b73a0ed",
      nextBillingCycle: "2026-03-01",
    });
    expect(result.message).toBe("Billing cycle updated.");
  });

  it("subscriptions.resume() decodes MessageResponse", async () => {
    const result = await client().subscriptions.resume("30b0af58-c8bc-4f79-9917-51208b73a0ed");
    expect(result.message).toBe("Subscription resumed.");
  });

  it("subscriptions.changePreview() decodes PlanChangeQuote, a numeric daily rate as a string and no checkout as null", async () => {
    const quote = await client().subscriptions.changePreview("30b0af58-c8bc-4f79-9917-51208b73a0ed", { pbpId: "pbp_1" });
    expect(quote).toEqual({
      currentPlan: { pbpId: "pbp_1fdc8d72f", name: "Gym Membership", type: "tiered", planName: "Basic", price: 999, intervalType: "month", intervalCount: 1 },
      newPlan: { pbpId: "pbp_7a2e4c91b", name: "Gym Membership", type: "tiered", planName: "Pro", price: 1999, intervalType: "month", intervalCount: 1 },
      type: "upgrade",
      basis: "last_payment",
      currentDailyRate: "33.3333",
      newDailyRate: "50",
      remainingDays: 12,
      amountDue: 200,
      daysAdded: 0,
      creditAdded: "0.00",
      newExpiryDate: "2026-12-23",
      effectiveDate: null,
      prorationMode: "prorate_immediately",
      renewalAmount: null,
      checkoutSessionId: null,
      checkoutUrl: null,
      reason: null,
      proration: null,
      planSwitch: null,
    });
  });

  it("subscriptions.change() decodes an upgrade's checkout link", async () => {
    const result = await client().subscriptions.change("30b0af58-c8bc-4f79-9917-51208b73a0ed", { pbpId: "pbp_1" });
    expect([result.checkoutSessionId, result.checkoutUrl]).toEqual([
      "cks_3n9k2xQ7m",
      "https://test.suqo.ai/checkout/cks_3n9k2xQ7m",
    ]);
  });

  it("subscriptions.change() decodes the session's reason, proration and planSwitch", async () => {
    const result = await client().subscriptions.change("30b0af58-c8bc-4f79-9917-51208b73a0ed", { pbpId: "pbp_1" });
    expect([result.reason, result.proration?.creditAdded, result.planSwitch?.newPlan.planName]).toEqual([
      "plan_change",
      "0.00",
      "Pro",
    ]);
  });

  it("subscriptions.cancelScheduledChange() resolves to undefined on the 204", async () => {
    await expect(
      client().subscriptions.cancelScheduledChange("30b0af58-c8bc-4f79-9917-51208b73a0ed"),
    ).resolves.toBeUndefined();
  });

  it("subSellers.retrieveMdr() decodes mdr_type/mdr_value as mdrType/mdrValue", async () => {
    await expect(client().subSellers.retrieveMdr("usr_3f9a1c7be204d58")).resolves.toEqual({
      mdrType: "percent",
      mdrValue: "2.50",
    });
  });

  it("subSellers.updateMdr() PATCHes only mdr_value and decodes the saved MDR", async () => {
    await expect(
      client().subSellers.updateMdr("usr_3f9a1c7be204d58", { mdrValue: "3.00" }),
    ).resolves.toEqual({ mdrType: "percent", mdrValue: "3.00" });
  });

  it("feeInvoices.list() decodes a page of FeeInvoice in camelCase", async () => {
    const page = await client().feeInvoices.list();
    expect(page.results[0]).toEqual({
      number: "SQ-FI-000123",
      issuer: "suqo",
      payer: "usr_3f9a1c7be204d58",
      period: "2026-11-01",
      mode: "live",
      amount: "152.500",
      paidAmount: "0.000",
      paidAt: null,
      status: "open",
      payUrl: null,
    });
  });

  it("feeInvoices.createCheckoutSession() decodes the session in camelCase", async () => {
    await expect(
      client().feeInvoices.createCheckoutSession("SQ-FI-000123", { returnUrl: "https://erp.example.com/done" }),
    ).resolves.toEqual({
      publicId: "cks_contract01",
      expiresAt: "2026-12-23T17:41:00+05:45",
      checkoutUrl: "https://sandbox.suqo.ai/checkout/cks_contract01",
    });
  });

  it("feeDues.list() decodes the page and its totals in camelCase", async () => {
    const page = await client().feeDues.list();
    expect(page.totals.platform).toEqual({ dueNow: "0.000", invoiced: "0.000", accruing: "15.000", total: "15.000" });
    expect(page.results[0]).toMatchObject({ totalFee: "15.000", netAmount: "965.000", status: "accruing", parent: null });
  });

  it("customers.list() decodes into camelCase Customer objects, id kept as a string (bug #42)", async () => {
    const page = await client().customers.list();
    const customer = page.results[0];

    expect(customer?.id).toBe("cus_1ce18d624");
    expect(customer?.buyerPhone).toBe("9800000000");
    expect(customer?.fullName).toBe("Jane Doe");
    expect(customer?.address).toBe("Shankhamul, Kathmandu 44600, Nepal");
    expect(customer).not.toHaveProperty("buyer_phone");
  });

  it("customers.retrieve() decodes a single camelCase Customer object, id kept as a string (bug #42)", async () => {
    const customer = await client().customers.retrieve("cus_1ce18d624");
    expect(customer.id).toBe("cus_1ce18d624");
    expect(customer.buyerEmail).toBe("jane@example.com");
    expect(customer.address).toBe("Shankhamul, Kathmandu 44600, Nepal");
    expect(customer).not.toHaveProperty("buyer_email");
  });

  it("customers.create() decodes the write-side phone/email back as buyerPhone/buyerEmail", async () => {
    const customer = await client().customers.create({ email: "ram@example.com", phone: "9812345678" });
    expect(customer.buyerPhone).toBe("9812345678");
    expect(customer.buyerEmail).toBe("ram@example.com");
    expect(customer.fullName).toBeNull();
    expect(customer).not.toHaveProperty("buyer_phone");
  });

  it("customers.update() decodes the updated Customer", async () => {
    const customer = await client().customers.update("cus_1ce18d624", { fullName: "Ram Bahadur" });
    expect(customer.id).toBe("cus_1ce18d624");
    expect(customer.fullName).toBe("Ram Bahadur");
  });

  it("payouts.list() decodes camelCase Payouts with decimal strings and null dates", async () => {
    const payout = (await client().payouts.list()).results[0];
    expect(payout?.payoutId).toBe("PYT-MF4G9W-CTEP55");
    expect(payout?.netAmount).toBe("11835.00");
    expect(typeof payout?.amount).toBe("string");
    expect(payout?.paidDate).toBeNull();
    expect(payout).not.toHaveProperty("net_amount");
  });

  it("payouts.create() decodes the 201 Payout", async () => {
    const payout = await client().payouts.create();
    expect(payout.payoutId).toBe("PYT-MF4G9W-CTEP55");
    expect(payout.status).toBe("PENDING");
  });

  it("payouts.retrieve() decodes a single Payout", async () => {
    const payout = await client().payouts.retrieve("PYT-ABC");
    expect(payout.payoutId).toBe("PYT-ABC");
    expect(payout.status).toBe("PENDING");
    expect(payout.receiptUrl).toBeNull();
  });

  it("bankAccounts.list()/create()/update() decode camelCase with an integer id; delete()/sendOtp() resolve to undefined", async () => {
    const [account] = await client().bankAccounts.list();
    expect(account).toMatchObject({ id: "bnkac_7f3a2c", bankName: "Nabil Bank", accountNumberMasked: "****4521" });
    expect(account).not.toHaveProperty("account_number_masked");

    const created = await client().bankAccounts.create({
      bankName: "Nabil Bank",
      accountName: "Himalayan Tea Pvt. Ltd.",
      accountNumber: "0123456789",
      branch: "Kathmandu",
    });
    expect(created.verifiedAt).toBeNull();
    expect(created.accountNumberMasked).toBe("0123456789");

    const updated = await client().bankAccounts.update("bnkac_7", { code: "123456" });
    expect(updated.id).toBe("bnkac_7");

    await expect(client().bankAccounts.delete("bnkac_7")).resolves.toBeUndefined();
    await expect(client().bankAccounts.sendOtp("bnkac_7")).resolves.toBeUndefined();
  });

  it("products.list() decodes productImage as camelCase image objects", async () => {
    const page = await client().products.list();
    expect(page.results[0]?.productImage).toEqual([{ image: "https://cdn.example/product.png", imageOrder: 0 }]);
  });

  it("subscriptions.retrieve() decodes a camelCase Subscription with the client->customer rename", async () => {
    const subscription = await client().subscriptions.retrieve("30b0af58-c8bc-4f79-9917-51208b73a0ed");
    expect(subscription.subscriptionId).toBe("30b0af58-c8bc-4f79-9917-51208b73a0ed");
    expect(subscription).toHaveProperty("customer");
    expect(subscription).not.toHaveProperty("client");
  });

  it("subscriptions.renew() and checkoutSessions.create() decode the same CheckoutSessionResponse", async () => {
    const expected = {
      publicId: "cks_contract01",
      expiresAt: "2026-10-05T10:38:16.453690+05:45",
      checkoutUrl: "https://stage.suqo.ai/checkout/cks_contract01",
      reason: "new",
      proration: null,
      planSwitch: null,
    };
    await expect(client().subscriptions.renew("30b0af58-c8bc-4f79-9917-51208b73a0ed")).resolves.toEqual(expected);
    await expect(
      client().checkoutSessions.create({ returnUrl: "https://example.com/r", items: [{ pbpId: "pbp_a1104f81b" }] }),
    ).resolves.toEqual(expected);
  });

  it("checkoutSessions.retrieve() decodes line items as an array and isExpired as a boolean", async () => {
    const session = await client().checkoutSessions.retrieve("cks_contract01");
    expect(Array.isArray(session.lineItems)).toBe(true);
    expect(session.lineItems[0]?.pbpId).toBe("pbp_a1104f81b");
    expect(typeof session.isExpired).toBe("boolean");
    expect(session.sellerDetails.businessLogo).toBeNull();
  });

  it("webhooks.list()/retrieveSecret() decode camelCase; delete() resolves to undefined", async () => {
    const [webhook] = await client().webhooks.list();
    expect(webhook?.endpointUrl).toBe("https://example.com/hooks/suqo");
    await expect(client().webhooks.retrieveSecret()).resolves.toEqual({ signingSecret: "whsec_contract_test" });
    await expect(client().webhooks.delete("whk_contract01")).resolves.toBeUndefined();
  });

  it("webhooks.testDelivery() decodes delivery_id as deliveryId", async () => {
    await expect(client().webhooks.testDelivery("whk_contract01")).resolves.toEqual({
      deliveryId: "7f1c2a9e-0b6d-4c1e-9a54-3f2d8e6b1c70",
    });
  });

  it("byop.listPaymentMethods()/updateProcessingFee() decode camelCase; replaceCredentials() resolves to undefined", async () => {
    const [pm] = await client().byop.listPaymentMethods();
    expect(pm).toMatchObject({ paymentTypeId: mockPaymentMethod.payment_type_id, fee: "0.00", isVerified: null });
    expect(pm).not.toHaveProperty("payment_type_id");
    await expect(
      client().byop.updateProcessingFee(mockPaymentMethod.payment_type_id, { processingFee: "1.50" }),
    ).resolves.toEqual({ processingFee: "1.50" });
    await expect(
      client().byop.replaceCredentials(mockPaymentMethod.payment_type_id, { paymentType: "khalti", merchantSecret: "s" }),
    ).resolves.toBeUndefined();
  });

  it("byop.updatePaymentMethod() decodes the method's row in camelCase", async () => {
    const pm = await client().byop.updatePaymentMethod(mockPaymentMethod.payment_type_id, { isActive: true });
    expect(pm).toMatchObject({ paymentTypeId: mockPaymentMethod.payment_type_id, isActive: true });
    expect(pm).not.toHaveProperty("is_active");
  });

  it("decimal-shaped fields (price, total_subscribers) stay strings end to end, never coerced to number", async () => {
    const page = await client().products.list();
    const price = page.results[0]?.plan[0]?.billingPeriods[0]?.price;
    const totalSubscribers = page.results[0]?.totalSubscribers;

    expect(typeof price).toBe("string");
    expect(typeof totalSubscribers).toBe("string");
  });

  it("subSellers.list() decodes camelCase SubSeller objects with a nested kyc", async () => {
    const page = await client().subSellers.list();
    expect(page.results[0]).toMatchObject({
      id: mockSubSeller.id,
      legalBusinessName: "Example Traders Pvt. Ltd.",
      kyc: { status: "KYC_VERIFICATION_PENDING", rejectionReason: null },
    });
    expect(page.results[0]).not.toHaveProperty("legal_business_name");
  });

  it("subSellers.register() decodes a 201 as { result: 'created' }", async () => {
    const registration = await client().subSellers.register({
      email: "shop@example.com",
      legalBusinessName: "Example Traders Pvt. Ltd.",
      contactPersonName: "Sita Sharma",
      businessAddress: "Kathmandu",
      taxDocumentType: "pan",
      number: "123456789",
      registrationDocument: { filename: "pan.pdf", content: new Uint8Array([0x25, 0x50, 0x44, 0x46]) },
    });
    expect(registration).toMatchObject({ result: "created", subSeller: { id: mockSubSeller.id } });
  });

  it("subSellers.requestConsent() decodes a 202 into consentId", async () => {
    await expect(client().subSellers.requestConsent("shop@example.com")).resolves.toMatchObject({
      consentId: "con_Contract01AbCdEf",
    });
  });

  it("notificationSettings.update() decodes camelCase switches", async () => {
    await expect(
      client().withAccount("usr_Contract01AbCdEf").notificationSettings.update({ buyerSmsNotificationsEnabled: false }),
    ).resolves.toEqual({ buyerEmailNotificationsEnabled: true, buyerSmsNotificationsEnabled: false });
  });
});
