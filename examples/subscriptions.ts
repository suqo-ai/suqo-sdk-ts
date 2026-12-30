/**
 * The subscription lifecycle: create, list, cancel, change the billing date, resume, and move a
 * subscription onto another price (preview, then change).
 *
 * `subscriptions.create()` is legacy — still supported, but new integrations should collect
 * payment with `checkoutSessions.create()` (see `checkout-session.ts`).
 *
 * Only `create()` is safe to run unconditionally against a fresh sandbox — `cancel()`,
 * `updateBillingCycle()`, and `resume()` each need a subscription in a particular state (an
 * active one to cancel, a cancelled one to resume, and so on), so this script creates one, then
 * shows the other three as complete, working functions you call once you have a subscription id
 * in the right state — see the notes in `main()` at the bottom.
 *
 * None of `create`/`cancel`/`updateBillingCycle`/`resume` are automatically retried on failure —
 * writes never retry until idempotency ships (SDK-SPEC.md §8, §12).
 *
 * Plan change: set `SUQO_SUBSCRIPTION_ID` and `SUQO_TARGET_PBP_ID` to preview moving that (paid,
 * active) subscription onto that price; the preview changes nothing. Add `SUQO_CHANGE_PLAN=apply`
 * to make the change for real: a downgrade applies at once, an upgrade prints a checkout link.
 * `SUQO_CHANGE_PLAN=schedule` books it for the next billing date instead (nothing is charged now),
 * and `SUQO_CHANGE_PLAN=unschedule` cancels a booked change.
 *
 * Run with a sandbox key — either inline, or via a .env file (see examples/README.md):
 *   SUQO_API_KEY=su_test_key_... npx tsx examples/subscriptions.ts
 */
import "dotenv/config";
import { SuqoClient, type CreateSubscriptionResponse, type PlanSwitchPlan } from "@suqo/sdk";

const suqo = new SuqoClient({ apiKey: requireEnv("SUQO_API_KEY") });

// Team guidance for testing against a live key: SMS goes to a real phone number for whatever you
// put here. Use the shared live test account (9845976839), or increment from 9000000000 per run
// (9000000001, 9000000002, ...) so the same real number doesn't get repeatedly texted. Override
// with SUQO_TEST_PHONE — sandbox calls never send a real SMS, so the default below is fine there.
const testPhone = process.env.SUQO_TEST_PHONE ?? "9000000000";
// Unlike SMS, email sends for real in sandbox too, not just live — override with your own address
// if you want to actually receive it, or leave the placeholder if you don't.
const testEmail = process.env.SUQO_TEST_EMAIL ?? "jane@example.com";

// Exported (not just declared) even though this script only calls createSubscription() below —
// each one is a genuine, complete function you can copy out and call directly once you have a
// subscription id in the right state, same as the other resource examples in this directory.

/** Creates a subscription and returns the checkout URL to redirect the buyer to. */
export async function createSubscription(pbpId: string): Promise<CreateSubscriptionResponse> {
  const response = await suqo.subscriptions.create({
    pbpId,
    returnUrl: "https://your-app.example/return",
    customer: {
      phone: testPhone,
      fullName: "Jane Doe",
      email: testEmail,
      address: "Kathmandu",
    },
  });

  // checkoutUrl is not proof of payment — learn the real outcome from the checkout.succeeded /
  // checkout.failed webhooks (see examples/verify-webhook.ts), not from this response.
  console.log(
    `Created ${response.subscriptionId} in ${response.status} — checkout: ${response.checkoutUrl}`,
  );
  return response;
}

/** Schedules cancellation for the end of the current billing period — not immediate. */
export async function cancelSubscription(subscriptionId: string): Promise<void> {
  const result = await suqo.subscriptions.cancel(subscriptionId);
  console.log(result.message);
}

/** Sets a subscription's next billing date. `nextBillingCycle` is YYYY-MM-DD, today or later. */
export async function updateBillingCycle(
  subscriptionId: string,
  nextBillingCycle: string,
): Promise<void> {
  const result = await suqo.subscriptions.updateBillingCycle({ subscriptionId, nextBillingCycle });
  console.log(result.message);
}

/** Resumes a subscription. */
export async function resumeSubscription(subscriptionId: string): Promise<void> {
  const result = await suqo.subscriptions.resume(subscriptionId);
  console.log(result.message);
}

/** `"Gym Membership (Pro)"` on a tiered product, else just the name. */
function planLabel(plan: PlanSwitchPlan | null): string {
  if (!plan) return "custom";
  return plan.planName ? `${plan.name} (${plan.planName})` : (plan.name ?? "custom");
}

/**
 * Previews moving a subscription onto another price, then, only when `mode` asks for it, makes the
 * change: `apply` now, or `schedule` for the next billing date. A plan that can't change (same
 * price, unpaid, cancelled, a change already booked, …) answers 422, which surfaces as a
 * `ServerError` with `status` 422.
 */
export async function changePlan(subscriptionId: string, pbpId: string, mode: string | undefined): Promise<void> {
  const prorationMode = mode === "schedule" ? "next_billing_date" : "prorate_immediately";
  const quote = await suqo.subscriptions.changePreview(subscriptionId, { pbpId, prorationMode });
  console.log(
    `${quote.type}: ${planLabel(quote.currentPlan)} → ${planLabel(quote.newPlan)}, ` +
      `${quote.amountDue} NPR due, ${quote.daysAdded} day(s) added, new expiry ${quote.newExpiryDate}` +
      (quote.renewalAmount !== null ? `, renews at ${quote.renewalAmount} NPR` : ""),
  );
  if (mode !== "apply" && mode !== "schedule") return;

  const result = await suqo.subscriptions.change(subscriptionId, { pbpId, prorationMode });
  if (result.checkoutUrl) console.log(`Send the buyer here to pay: ${result.checkoutUrl}`);
  else if (mode === "schedule") console.log(`Plan change booked for ${result.effectiveDate}.`);
  else console.log(`Plan changed. Renewal credit added: ${result.creditAdded ?? "0.00"}`);
}

/** Cancels a plan change booked for the next billing date; the subscription keeps its current plan. */
export async function cancelScheduledChange(subscriptionId: string): Promise<void> {
  await suqo.subscriptions.cancelScheduledChange(subscriptionId);
  const subscription = await suqo.subscriptions.retrieve(subscriptionId);
  console.log(`Booked change cancelled. Scheduled change now: ${JSON.stringify(subscription.scheduledChange)}`);
}

/**
 * Renews a subscription: usually a checkout link for the buyer, or nothing to pay when its renewal
 * credit covers the whole renewal.
 */
export async function renewSubscription(subscriptionId: string): Promise<void> {
  const renewal = await suqo.subscriptions.renew(subscriptionId);
  if ("checkoutUrl" in renewal) console.log(`Send the buyer here to pay: ${renewal.checkoutUrl}`);
  else console.log(`Covered by credit; renews by itself on ${renewal.coveredByCredit.autoRenewsOn}.`);
}

async function main(): Promise<void> {
  const changeSubscriptionId = process.env.SUQO_SUBSCRIPTION_ID;
  const targetPbpId = process.env.SUQO_TARGET_PBP_ID;
  if (changeSubscriptionId && process.env.SUQO_CHANGE_PLAN === "unschedule") {
    await cancelScheduledChange(changeSubscriptionId);
    return;
  }
  if (changeSubscriptionId && targetPbpId) {
    await changePlan(changeSubscriptionId, targetPbpId, process.env.SUQO_CHANGE_PLAN);
    return;
  }

  const page = await suqo.products.list();
  const billingPeriod = page.results[0]?.plan[0]?.billingPeriods[0];
  if (!billingPeriod) {
    throw new Error(
      "No billing period available — create a product with a plan in the sandbox first.",
    );
  }

  const created = await createSubscription(billingPeriod.pbpId);
  const nextBillingCycle = daysFromNow(30);

  console.log(`
A freshly created subscription is in "${created.status}" — the buyer hasn't paid yet, so cancel()/
resume()/updateBillingCycle() aren't demonstrated against it here (each expects a different real
state). Once you have a subscription id in the right state, call any of the functions above
directly, e.g.:

  await cancelSubscription("${created.subscriptionId}");
  await updateBillingCycle("${created.subscriptionId}", "${nextBillingCycle}");
  await resumeSubscription("${created.subscriptionId}");
`);
}

await main();

/**
 * YYYY-MM-DD, `days` from today (UTC). With `days` this large (30), UTC-vs-local skew is a
 * fraction of a day and never crosses `updateBillingCycle`'s "today or later" boundary — don't
 * assume the same holds for `daysFromNow(0)`/`daysFromNow(1)` near a UTC-day rollover.
 */
function daysFromNow(days: number): string {
  const date = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return date.toISOString().slice(0, 10);
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value)
    throw new Error(
      `Missing required env var ${name} — set it to a sandbox key (su_test_key_...).`,
    );
  return value;
}
