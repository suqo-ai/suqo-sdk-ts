/**
 * Sub-sellers: list the businesses you act for, then act as one with withAccount().
 *
 * Read-only by default: lists your sub-sellers and their KYC status. Set SUQO_SUB_SELLER_ID to act
 * as one — it lists that business's products and reads your buyer-notification settings for it.
 * Also set SUQO_BUYER_EMAIL and/or SUQO_BUYER_SMS to `on` or `off` to change those settings (they
 * govern only your own sales of that business). It also reads your MDR on that business's BYOP
 * payments; set SUQO_MDR_TYPE (`percent`/`fixed`) and SUQO_MDR_VALUE to change it, or
 * SUQO_MDR_TYPE=clear to remove it. Your fee invoices are listed last, with their pay links; set
 * SUQO_FEE_INVOICE_NUMBER to open a checkout for a sub-seller to pay one of yours. Registering, consent and KYC
 * resubmission are in register-sub-seller.ts. Your account must be KYC-verified.
 *
 * Run with a sandbox key — either inline, or via a .env file (see examples/README.md):
 *   SUQO_API_KEY=su_test_key_... npx tsx examples/sub-sellers.ts
 *   SUQO_API_KEY=su_test_key_... SUQO_SUB_SELLER_ID=usr_... npx tsx examples/sub-sellers.ts
 *   SUQO_API_KEY=su_test_key_... SUQO_SUB_SELLER_ID=usr_... SUQO_BUYER_SMS=off npx tsx examples/sub-sellers.ts
 */
import "dotenv/config";
import { KycRequiredError, PermissionDeniedError, SuqoClient } from "@suqo/sdk";

const suqo = new SuqoClient({ apiKey: requireEnv("SUQO_API_KEY") });

for await (const s of suqo.subSellers.autoPaging()) {
  const reason = s.kyc.rejectionReason ? ` — ${s.kyc.rejectionReason}` : "";
  console.log(`${s.id}  ${s.legalBusinessName ?? s.email}  ${s.kyc.status}${reason}`);
}

const subSellerId = process.env.SUQO_SUB_SELLER_ID;
if (subSellerId) {
  // Your MDR is managed from your own client, not withAccount().
  const mdr = await suqo.subSellers.retrieveMdr(subSellerId);
  console.log(`\nYour MDR on ${subSellerId}: ${mdr.mdrType ? `${mdr.mdrValue} (${mdr.mdrType})` : "none"}`);
  const mdrType = process.env.SUQO_MDR_TYPE;
  if (mdrType === "clear") {
    await suqo.subSellers.updateMdr(subSellerId, { mdrType: null, mdrValue: null });
    console.log("MDR cleared.");
  } else if (mdrType === "percent" || mdrType === "fixed") {
    const updated = await suqo.subSellers.updateMdr(subSellerId, { mdrType, mdrValue: requireEnv("SUQO_MDR_VALUE") });
    console.log(`MDR set: ${updated.mdrValue} (${updated.mdrType})`);
  }

  // A new client that sends Suqo-Account on every call; `suqo` itself is unchanged.
  const shop = suqo.withAccount(subSellerId);
  try {
    const products = await shop.products.list();
    console.log(`\n${subSellerId} has ${products.count} active product(s).`);

    let settings = await shop.notificationSettings.retrieve();
    console.log(
      `Buyer notifications for your sales: email=${settings.buyerEmailNotificationsEnabled} ` +
        `sms=${settings.buyerSmsNotificationsEnabled}`,
    );

    // Opt-in write: send only the switch(es) you set.
    const email = onOff("SUQO_BUYER_EMAIL");
    const sms = onOff("SUQO_BUYER_SMS");
    if (email !== undefined || sms !== undefined) {
      settings = await shop.notificationSettings.update({
        ...(email !== undefined ? { buyerEmailNotificationsEnabled: email } : {}),
        ...(sms !== undefined ? { buyerSmsNotificationsEnabled: sms } : {}),
      });
      console.log(
        `Updated: email=${settings.buyerEmailNotificationsEnabled} sms=${settings.buyerSmsNotificationsEnabled}`,
      );
    }
  } catch (err) {
    if (err instanceof PermissionDeniedError)
      console.error(`\nNot one of your sub-sellers: ${err.message}`);
    else if (err instanceof KycRequiredError)
      console.error(`\nKYC not verified yet: ${err.message}`);
    else throw err;
  }
}

// Opt-in write: a checkout for the sub-seller to pay one of your invoices. Redirect it there right
// away (10 minutes), and wait for the invoice.paid webhook.
const invoiceNumber = process.env.SUQO_FEE_INVOICE_NUMBER;
if (invoiceNumber) {
  const session = await suqo.feeInvoices.createCheckoutSession(invoiceNumber, {
    returnUrl: process.env.SUQO_RETURN_URL ?? "https://example.com/invoices/done",
  });
  console.log(`\nCheckout for ${invoiceNumber}: ${session.checkoutUrl} (until ${session.expiresAt})`);
}

for await (const invoice of suqo.feeInvoices.autoPaging()) {
  console.log(`${invoice.number}  ${invoice.period}  from ${invoice.issuer} to ${invoice.payer}  ${invoice.amount}  ${invoice.status}`);
  if (invoice.payUrl) console.log(`  pay link: ${invoice.payUrl}`);
}

/** `on` → true, `off` → false, unset → undefined; anything else is a mistake worth stopping on. */
function onOff(name: string): boolean | undefined {
  const value = process.env[name];
  if (value === undefined || value === "") return undefined;
  if (value === "on" || value === "off") return value === "on";
  throw new Error(`${name} must be "on" or "off", got "${value}".`);
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value)
    throw new Error(
      `Missing required env var ${name} — set it to a sandbox key (su_test_key_...).`,
    );
  return value;
}
