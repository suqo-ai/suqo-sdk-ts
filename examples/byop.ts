/**
 * BYOP (bring your own payment): list payment methods, then optionally turn one on or off, set
 * its fee, or save your eSewa credentials.
 *
 * Read-only unless you opt in:
 * - BYOP_PAYMENT_METHOD_ID and BYOP_ACTIVE ("true" or "false") turn that method on or off.
 * - BYOP_PAYMENT_METHOD_ID and BYOP_FEE set that method's processing fee ("clear" removes it).
 * - BYOP_ESEWA_METHOD_ID, ESEWA_PRODUCT_CODE and ESEWA_SECRET save your eSewa credentials;
 *   add ESEWA_INTENT_SECRET (your Intent access key) to turn on eSewa mobile payments. This
 *   REPLACES the stored credentials and emails your company address (see docs/user/byop.md).
 * The account must be switched to BYOP by Suqo, or writes throw PermissionDeniedError.
 *
 * Run with a sandbox key — either inline, or via a .env file (see examples/README.md):
 *   SUQO_API_KEY=su_test_key_... npx tsx examples/byop.ts
 *   SUQO_API_KEY=su_test_key_... BYOP_PAYMENT_METHOD_ID=<paymentTypeId> BYOP_ACTIVE=true npx tsx examples/byop.ts
 *   SUQO_API_KEY=su_test_key_... BYOP_PAYMENT_METHOD_ID=<paymentTypeId> BYOP_FEE=1.75 npx tsx examples/byop.ts
 *   SUQO_API_KEY=su_test_key_... BYOP_ESEWA_METHOD_ID=<paymentTypeId> ESEWA_PRODUCT_CODE=EPAYTEST \
 *     ESEWA_SECRET=... ESEWA_INTENT_SECRET=... npx tsx examples/byop.ts
 */
import "dotenv/config";
import { PermissionDeniedError, SuqoClient, ValidationError } from "@suqo/sdk";

const suqo = new SuqoClient({ apiKey: requireEnv("SUQO_API_KEY") });

const methods = await suqo.byop.listPaymentMethods();
for (const m of methods) {
  console.log(
    `${m.paymentType.padEnd(18)} ${m.paymentTypeId}  fee=${m.fee ?? "n/a"}  ` +
      `active=${m.isActive}  configured=${m.isConfigured}  verified=${m.isVerified ?? "not checked"}`,
  );
}

const id = process.env.BYOP_PAYMENT_METHOD_ID;
const active = process.env.BYOP_ACTIVE;
if (id && (active === "true" || active === "false")) {
  try {
    // A method can't be turned on before its credentials are saved, and one must stay on once
    // you have a verified one; both are a ValidationError on is_active.
    const updated = await suqo.byop.updatePaymentMethod(id, { isActive: active === "true" });
    console.log(`\n${updated.paymentType} is now ${updated.isActive ? "on" : "off"}.`);
  } catch (err) {
    if (err instanceof PermissionDeniedError) console.error(`\nNot on BYOP: ${err.message}`);
    else if (err instanceof ValidationError)
      console.error("\nRejected:", err.fieldErrors, err.message);
    else throw err;
  }
}

const fee = process.env.BYOP_FEE;
if (id && fee) {
  try {
    // "clear" sends null, which removes the fee.
    const saved = await suqo.byop.updateProcessingFee(id, {
      processingFee: fee === "clear" ? null : fee,
    });
    console.log(`\nFee saved: ${saved.processingFee ?? "cleared"}`);
  } catch (err) {
    if (err instanceof PermissionDeniedError) console.error(`\nNot on BYOP: ${err.message}`);
    else if (err instanceof ValidationError)
      console.error("\nRejected:", err.fieldErrors, err.message);
    else throw err;
  }
}

const esewaId = process.env.BYOP_ESEWA_METHOD_ID;
const productCode = process.env.ESEWA_PRODUCT_CODE;
const merchantSecret = process.env.ESEWA_SECRET;
if (esewaId && productCode && merchantSecret) {
  const intentMerchantSecret = process.env.ESEWA_INTENT_SECRET;
  try {
    // Replaces the full set. intentMerchantSecret is optional: without it, mobile buyers get
    // eSewa's web form. Credentials are never returned — check isVerified on a later list.
    await suqo.byop.replaceCredentials(esewaId, {
      paymentType: "esewa",
      productCode,
      merchantSecret,
      ...(intentMerchantSecret ? { intentMerchantSecret } : {}),
    });
    console.log(`\neSewa credentials saved${intentMerchantSecret ? " (mobile Intent on)" : ""}.`);
  } catch (err) {
    if (err instanceof PermissionDeniedError) console.error(`\nNot on BYOP: ${err.message}`);
    // Keys are snake_case wire names, e.g. intent_merchant_secret.
    else if (err instanceof ValidationError)
      console.error("\nRejected:", err.fieldErrors, err.message);
    else throw err;
  }
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value)
    throw new Error(
      `Missing required env var ${name} — set it to a sandbox key (su_test_key_...).`,
    );
  return value;
}
