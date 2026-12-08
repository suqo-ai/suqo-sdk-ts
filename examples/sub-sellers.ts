/**
 * Sub-sellers: list the businesses you act for, then act as one with withAccount().
 *
 * Read-only by default: lists your sub-sellers and their KYC status. Set SUQO_SUB_SELLER_ID to act
 * as one — it lists that business's products and reads your buyer-notification settings for it.
 * Registering is left out on purpose (it creates a real account and emails the business); see
 * docs/user/sub-sellers.md. Your account must be KYC-verified.
 *
 * Run with a sandbox key — either inline, or via a .env file (see examples/README.md):
 *   SUQO_API_KEY=su_test_key_... npx tsx examples/sub-sellers.ts
 *   SUQO_API_KEY=su_test_key_... SUQO_SUB_SELLER_ID=usr_... npx tsx examples/sub-sellers.ts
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
  // A new client that sends Suqo-Account on every call; `suqo` itself is unchanged.
  const shop = suqo.withAccount(subSellerId);
  try {
    const products = await shop.products.list();
    console.log(`\n${subSellerId} has ${products.count} active product(s).`);

    const settings = await shop.notificationSettings.retrieve();
    console.log(
      `Buyer notifications for your sales: email=${settings.buyerEmailNotificationsEnabled} ` +
        `sms=${settings.buyerSmsNotificationsEnabled}`,
    );
  } catch (err) {
    if (err instanceof PermissionDeniedError)
      console.error(`\nNot one of your sub-sellers: ${err.message}`);
    else if (err instanceof KycRequiredError)
      console.error(`\nKYC not verified yet: ${err.message}`);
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
