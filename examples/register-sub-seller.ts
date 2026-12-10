/**
 * Sub-seller writes: register a business, add one already on SUQO (consent), and resubmit KYC.
 *
 * Every step is opt-in through env vars, and a run with none of them set only prints what you can
 * set. These calls do real things: `register()` creates a real account and emails the business an
 * invitation; `requestConsent()` emails the business a code. Use an address you control. All of
 * them need your own account to be KYC-verified, and share a limit of 10 an hour by default.
 *
 * 1. Register a new business (KYC goes up with it; files must match their extension):
 *      SUB_SELLER_REGISTER_EMAIL=shop@example.com SUB_SELLER_DOCUMENT=./pan.pdf \
 *        npx tsx examples/register-sub-seller.ts
 *    Optional: SUB_SELLER_PHONE, SUB_SELLER_LOGO (image path), SUB_SELLER_BUSINESS_NAME,
 *    SUB_SELLER_CONTACT_NAME, SUB_SELLER_ADDRESS, SUB_SELLER_TAX_TYPE (pan|vat),
 *    SUB_SELLER_TAX_NUMBER. If the email is already on SUQO, this turns into a consent request.
 * 2. Add a business already on SUQO — ask, then verify the code it gives you:
 *      SUB_SELLER_CONSENT_EMAIL=owner@business.example npx tsx examples/register-sub-seller.ts
 *      SUB_SELLER_CONSENT_ID=con_... SUB_SELLER_CODE=123456 npx tsx examples/register-sub-seller.ts
 * 3. Resubmit a rejected sub-seller's KYC document:
 *      SUQO_SUB_SELLER_ID=usr_... SUB_SELLER_KYC_DOCUMENT=./pan-clear.pdf \
 *        npx tsx examples/register-sub-seller.ts
 *
 * Run with a sandbox key — either inline, or via a .env file (see examples/README.md).
 */
import "dotenv/config";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import {
  RateLimitError,
  SuqoClient,
  ValidationError,
  type SubSeller,
  type UploadFile,
} from "@suqo/sdk";

const suqo = new SuqoClient({ apiKey: requireEnv("SUQO_API_KEY") });
const env = process.env;
let ran = false;

try {
  // 1. Register.
  if (env.SUB_SELLER_REGISTER_EMAIL && env.SUB_SELLER_DOCUMENT) {
    ran = true;
    const res = await suqo.subSellers.register({
      email: env.SUB_SELLER_REGISTER_EMAIL,
      ...(env.SUB_SELLER_PHONE ? { phone: env.SUB_SELLER_PHONE } : {}),
      legalBusinessName: env.SUB_SELLER_BUSINESS_NAME ?? "Example Traders Pvt. Ltd.",
      contactPersonName: env.SUB_SELLER_CONTACT_NAME ?? "Sita Sharma",
      businessAddress: env.SUB_SELLER_ADDRESS ?? "Kathmandu",
      taxDocumentType: env.SUB_SELLER_TAX_TYPE ?? "pan",
      number: env.SUB_SELLER_TAX_NUMBER ?? "123456789",
      registrationDocument: await fileFrom(env.SUB_SELLER_DOCUMENT),
      ...(env.SUB_SELLER_LOGO ? { businessLogo: await fileFrom(env.SUB_SELLER_LOGO) } : {}),
    });
    if (res.result === "created") {
      print("Registered", res.subSeller);
      console.log(
        `Act as it: SUQO_SUB_SELLER_ID=${res.subSeller.id} npx tsx examples/sub-sellers.ts`,
      );
    } else {
      // The email is already on SUQO: nothing was created, the KYC was ignored.
      console.log(`Already on SUQO — consent requested: ${res.consentId}\n${res.detail}`);
      console.log(
        `Then: SUB_SELLER_CONSENT_ID=${res.consentId} SUB_SELLER_CODE=<code> npx tsx examples/register-sub-seller.ts`,
      );
    }
  }

  // 2a. Ask a business already on SUQO for consent.
  if (env.SUB_SELLER_CONSENT_EMAIL) {
    ran = true;
    const { consentId, detail } = await suqo.subSellers.requestConsent(
      env.SUB_SELLER_CONSENT_EMAIL,
    );
    console.log(`Consent requested: ${consentId}\n${detail}`);
    console.log(
      `Then: SUB_SELLER_CONSENT_ID=${consentId} SUB_SELLER_CODE=<code> npx tsx examples/register-sub-seller.ts`,
    );
  }

  // 2b. Verify the code the business gave you.
  if (env.SUB_SELLER_CONSENT_ID && env.SUB_SELLER_CODE) {
    ran = true;
    print(
      "Added",
      await suqo.subSellers.verifyConsent(env.SUB_SELLER_CONSENT_ID, { code: env.SUB_SELLER_CODE }),
    );
  }

  // 3. Resubmit KYC — only while it is KYC_RE_VERIFICATION or KYC_INCOMPLETE.
  if (env.SUQO_SUB_SELLER_ID && env.SUB_SELLER_KYC_DOCUMENT) {
    ran = true;
    const subSeller = await suqo.subSellers.resubmitKyc(env.SUQO_SUB_SELLER_ID, {
      registrationDocument: await fileFrom(env.SUB_SELLER_KYC_DOCUMENT),
    });
    print("Resubmitted", subSeller);
  }
} catch (err) {
  // fieldErrors keys are the snake_case wire names, e.g. legal_business_name or code.
  if (err instanceof ValidationError) console.error("Rejected:", err.message, err.fieldErrors);
  else if (err instanceof RateLimitError)
    console.error(`Rate-limited — try again later: ${err.message}`);
  else throw err;
}

if (!ran) {
  console.log(
    "Nothing to do — set the env vars for a step (see the comment at the top of this file).",
  );
}

/** Reads a file from disk as an UploadFile; its name tells the API the type. */
async function fileFrom(path: string): Promise<UploadFile> {
  return { filename: basename(path), content: await readFile(path) };
}

function print(label: string, s: SubSeller): void {
  console.log(`${label}: ${s.id}  ${s.legalBusinessName ?? s.email}  KYC ${s.kyc.status}`);
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value)
    throw new Error(
      `Missing required env var ${name} — set it to a sandbox key (su_test_key_...).`,
    );
  return value;
}
