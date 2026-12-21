import type { HttpClient } from "../http/HttpClient.js";
import { bridgeAutoPaging, toPageQuery, type PageParams, type SubscriptionPage } from "../pagination.js";
import {
  SubscriptionStatus,
  type ScheduledPlanChange,
  type Subscription,
  type SubscriptionProduct,
} from "../models/Subscription.js";
import type {
  CreateSubscriptionParams,
  CreateSubscriptionResponse,
  MessageResponse,
  PlanChangeParams,
  PlanChangeQuote,
  SubscriptionRenewal,
  UpdateBillingCycleParams,
} from "../models/index.js";
import { assertPathId } from "../utils/index.js";
import {
  deserializeCheckoutSessionResponse,
  deserializePlanSwitchPlan,
  deserializeReasonFields,
  deserializeSubscriptionCustomer,
  serializeCustomerInput,
  type WireCheckoutSessionReasonFields,
  type WireCheckoutSessionResponse,
  type WirePlanSwitchPlan,
} from "./serialization.js";

/** No trailing slash here; `HttpClient`/`buildUrl` guarantees it (Ticket 2). */
const SUBSCRIPTIONS_PATH = "/api/v1/subscriptions";
/** Singular `subscription`, unlike every other subscription route — that is the real wire path (R1). */
const RENEW_PATH = "/api/v1/subscription/renew";

/** The wire shape `openapi.yaml`'s `SubscriptionProduct` schema sends — a summary, not the full `Product`. */
interface WireSubscriptionProduct {
  product_id?: string | null;
  name?: string | null;
  plan_name?: string | null;
  pbp_id?: string | null;
  label?: string | null;
  price?: string | null;
  currency?: string | null;
}

/**
 * The wire shape `openapi.yaml`'s `Subscription` schema sends. `client` is `unknown` here, not a
 * typed wire interface — {@link deserializeSubscriptionCustomer} (`./serialization.js`) already
 * accepts `unknown` and is best-effort about its shape, so there's no value duplicating that
 * typing here too.
 */
/** `openapi.yaml`'s `ScheduledPlanChange`. */
interface WireScheduledPlanChange {
  pbp_id?: string | null;
  custom?: { name: string; amount: string | number; interval_type: string; interval_count: number } | null;
  effective_date: string;
  locked: boolean;
  created_at: string;
}

interface WireSubscription {
  subscription_id: string;
  status: string;
  is_active: boolean;
  client: unknown;
  // `WireSubscriptionProduct | null`, optional too (found in review): `openapi.yaml`'s
  // Subscription schema has no `required` list at all, the same gap already handled defensively
  // for Product's `vat` (`WireProductVat | null`, also optional) — so an omitted *or* explicitly
  // null `product` key is spec-legal here too, not just a hypothetical.
  product?: WireSubscriptionProduct | null;
  current_period_start: string | null;
  current_period_end: string | null;
  next_billing_cycle: string | null;
  /** Optional: responses from before the API added it lack it. */
  scheduled_change?: WireScheduledPlanChange | null;
  /** Decimal string; optional for the same reason. */
  credit_balance?: string | number;
  created_at: string;
}

/**
 * `openapi.yaml`'s `PlanChangeResult` (`PlanChangeQuote` on a preview, which omits the two checkout
 * keys). The daily rates are typed as strings by Swagger, but be-suqo hands DRF a `Decimal`, which
 * its JSON encoder may send as a number, so both are accepted.
 */
interface WirePlanChangeResult extends WireCheckoutSessionReasonFields {
  current_plan?: WirePlanSwitchPlan | null;
  new_plan?: WirePlanSwitchPlan | null;
  type: string;
  basis?: string | null;
  current_daily_rate?: string | number | null;
  new_daily_rate?: string | number | null;
  remaining_days?: number | null;
  amount_due: number;
  days_added: number;
  credit_added?: string | number | null;
  new_expiry_date: string;
  effective_date?: string | null;
  proration_mode?: string | null;
  renewal_amount?: number | null;
  checkout_session_id?: string | null;
  checkout_url?: string | null;
}

/** A decimal that may arrive as a number, or `null` when not calculated. */
function decimalOrNull(value: string | number | null | undefined): string | null {
  return value == null ? null : String(value);
}

function deserializePlanChange(wire: WirePlanChangeResult): PlanChangeQuote {
  return {
    // Optional on the wire so a response without them (an API before be-suqo #1725) still decodes:
    // a throw here would lose the checkout of a change the API has already made.
    currentPlan: wire.current_plan ? deserializePlanSwitchPlan(wire.current_plan) : null,
    newPlan: wire.new_plan ? deserializePlanSwitchPlan(wire.new_plan) : null,
    type: wire.type,
    basis: wire.basis ?? null,
    currentDailyRate: decimalOrNull(wire.current_daily_rate),
    newDailyRate: decimalOrNull(wire.new_daily_rate),
    remainingDays: wire.remaining_days ?? null,
    amountDue: wire.amount_due,
    daysAdded: wire.days_added,
    creditAdded: decimalOrNull(wire.credit_added),
    newExpiryDate: wire.new_expiry_date,
    effectiveDate: wire.effective_date ?? null,
    prorationMode: wire.proration_mode ?? "prorate_immediately",
    renewalAmount: wire.renewal_amount ?? null,
    checkoutSessionId: wire.checkout_session_id ?? null,
    checkoutUrl: wire.checkout_url ?? null,
    // A preview carries none of the three; change() carries all three (null on a free switch).
    ...deserializeReasonFields(wire),
  };
}

/** A {@link PlanChangeParams} → the wire body. Only one of the two shapes is sent. */
function serializePlanChange(params: PlanChangeParams): Record<string, unknown> {
  // Only sent when set, so the API's default (`prorate_immediately`) applies otherwise.
  const mode = params.prorationMode !== undefined ? { proration_mode: params.prorationMode } : {};
  if (params.pbpId !== undefined) return { pbp_id: params.pbpId, ...mode };
  return {
    name: params.name,
    amount: params.amount,
    interval_type: params.intervalType,
    interval_count: params.intervalCount,
    ...mode,
  };
}

/** `openapi.yaml`'s `RenewalCoveredByCredit` — the renew route's 200 answer. */
interface WireRenewalCoveredByCredit {
  detail: string;
  code: "covered_by_credit";
  covered_by_credit: {
    today: string;
    auto_renews_on: string;
    covered_until?: string | null;
    plan_name: string;
    interval_label: string;
    currency: string;
    renewal_price: string | number;
    you_pay: string | number;
    credit_left: string | number;
  };
}

function isCoveredByCredit(wire: unknown): wire is WireRenewalCoveredByCredit {
  return typeof wire === "object" && wire !== null && (wire as { code?: unknown }).code === "covered_by_credit";
}

/** Exported for direct unit testing — not part of the SDK's public surface. */
export function deserializeRenewal(wire: WireCheckoutSessionResponse | WireRenewalCoveredByCredit): SubscriptionRenewal {
  if (!isCoveredByCredit(wire)) return deserializeCheckoutSessionResponse(wire);
  const c = wire.covered_by_credit;
  return {
    detail: wire.detail,
    code: wire.code,
    coveredByCredit: {
      today: c.today,
      autoRenewsOn: c.auto_renews_on,
      coveredUntil: c.covered_until ?? null,
      planName: c.plan_name,
      intervalLabel: c.interval_label,
      currency: c.currency,
      renewalPrice: String(c.renewal_price),
      youPay: String(c.you_pay),
      creditLeft: String(c.credit_left),
    },
  };
}

function deserializeScheduledChange(wire: WireScheduledPlanChange): ScheduledPlanChange {
  return {
    pbpId: wire.pbp_id ?? null,
    custom: wire.custom
      ? {
          name: wire.custom.name,
          amount: String(wire.custom.amount),
          intervalType: wire.custom.interval_type,
          intervalCount: wire.custom.interval_count,
        }
      : null,
    effectiveDate: wire.effective_date,
    locked: wire.locked,
    createdAt: wire.created_at,
  };
}

/** `openapi.yaml`'s `SubscriptionListEnvelope` — `PaginationEnvelope` plus the four extra counts. */
interface WireSubscriptionListEnvelope {
  count: number;
  next: string | null;
  previous: string | null;
  total_subscriptions: number;
  active_subscriptions: number;
  due_subscriptions: number;
  inactive_subscriptions: number;
  results: WireSubscription[];
}

/** `openapi.yaml`'s `CreateSubscriptionResponse` — no field renames, just casing (§06). */
interface WireCreateSubscriptionResponse {
  subscription_id: string;
  pbp_id: string;
  /** The wire guarantees this exact const value on every response (openapi.yaml `const: pending_checkout`). */
  status: typeof SubscriptionStatus.PendingCheckout;
  checkout_url: string;
  next_billing_cycle: string | null;
  created_at: string;
}

function deserializeSubscriptionProduct(wire: WireSubscriptionProduct): SubscriptionProduct {
  return {
    productId: wire.product_id ?? null,
    name: wire.name ?? null,
    planName: wire.plan_name ?? null,
    pbpId: wire.pbp_id ?? null,
    label: wire.label ?? null,
    price: wire.price ?? null,
    currency: wire.currency ?? null,
  };
}

/** Exported for direct unit testing — not part of the SDK's public surface. */
export function deserializeSubscription(wire: WireSubscription): Subscription {
  return {
    subscriptionId: wire.subscription_id,
    status: wire.status,
    isActive: wire.is_active,
    // Renamed from the wire's `client` — SDK Naming Map v1.1 §11 "Customer boundary".
    customer: deserializeSubscriptionCustomer(wire.client),
    // `== null` (not `=== null`) is deliberate — same reasoning as Product's `vat` field: catches
    // both an explicit `null` and an entirely omitted `product` key, either of which is spec-legal
    // since `openapi.yaml`'s Subscription schema has no `required` list. The old unconditional call
    // crashed on `deserializeSubscriptionProduct(undefined)` when the key was omitted (found in
    // review, reproduced).
    product: wire.product == null ? null : deserializeSubscriptionProduct(wire.product),
    currentPeriodStart: wire.current_period_start,
    currentPeriodEnd: wire.current_period_end,
    nextBillingCycle: wire.next_billing_cycle,
    scheduledChange: wire.scheduled_change ? deserializeScheduledChange(wire.scheduled_change) : null,
    // The API sends "0.00" when there is none; a response from before it added the field is read the same way.
    creditBalance: wire.credit_balance == null ? "0.00" : String(wire.credit_balance),
    createdAt: wire.created_at,
  };
}

/**
 * Exported for direct unit testing — not part of the SDK's public surface. Unlike
 * {@link import("../pagination.js").deserializePage}, this can't be the generic helper — the four
 * extra counts aren't part of `Page<T>`'s shape at all, so this envelope needs its own mapping.
 */
export function deserializeSubscriptionPage(wire: WireSubscriptionListEnvelope): SubscriptionPage<Subscription> {
  return {
    count: wire.count,
    next: wire.next,
    previous: wire.previous,
    totalSubscriptions: wire.total_subscriptions,
    activeSubscriptions: wire.active_subscriptions,
    dueSubscriptions: wire.due_subscriptions,
    inactiveSubscriptions: wire.inactive_subscriptions,
    results: wire.results.map(deserializeSubscription),
  };
}

/** Exported for direct unit testing — not part of the SDK's public surface. */
export function deserializeCreateSubscriptionResponse(
  wire: WireCreateSubscriptionResponse,
): CreateSubscriptionResponse {
  return {
    subscriptionId: wire.subscription_id,
    pbpId: wire.pbp_id,
    status: wire.status,
    checkoutUrl: wire.checkout_url,
    nextBillingCycle: wire.next_billing_cycle,
    createdAt: wire.created_at,
  };
}

/**
 * `client.subscriptions` (SDK-SPEC.md §5, §6, §7; `openapi.yaml` `listSubscriptions`/
 * `retrieveSubscription`/`createSubscription`/`cancelSubscription`/`updateBillingCycle`/
 * `resumeSubscription`/`renewSubscription`/`previewSubscriptionChange`/`changeSubscription`/
 * `cancelSubscriptionScheduledChange`).
 *
 * One-time purchases (a billing period whose `intervalType` is `one_time`) appear in `list()` but
 * can't be cancelled, resumed, rescheduled or renewed — those calls throw `ValidationError`.
 */
export class SubscriptionsResource {
  readonly #http: HttpClient;

  constructor(http: HttpClient) {
    this.#http = http;
  }

  /**
   * Lists the seller's subscriptions. Paginated, with four extra status counts alongside the
   * common envelope (SDK-SPEC.md §6).
   */
  async list(params?: PageParams): Promise<SubscriptionPage<Subscription>> {
    const wire = await this.#http.request<WireSubscriptionListEnvelope>({
      method: "GET",
      path: SUBSCRIPTIONS_PATH,
      query: toPageQuery(params),
    });
    return deserializeSubscriptionPage(wire);
  }

  /**
   * Auto-iterates every subscription across every page, following `next` until it's `null`
   * (SDK-SPEC.md §6). Manual `list({ page, pageSize })` remains available independently.
   */
  autoPaging(params?: PageParams): AsyncIterableIterator<Subscription> {
    return bridgeAutoPaging(() => this.list(params), async (nextUrl) => {
      const wire = await this.#http.request<WireSubscriptionListEnvelope>({ method: "GET", path: nextUrl });
      return deserializeSubscriptionPage(wire);
    });
  }

  /**
   * Retrieves one of your own subscriptions by id. Built from Swagger's schema; not yet checked
   * against a captured response.
   */
  async retrieve(id: string): Promise<Subscription> {
    // Same guard as customers.retrieve(): "" would collapse onto list()'s URL.
    assertPathId(id, "subscriptions.retrieve");
    const wire = await this.#http.request<WireSubscription>({
      method: "GET",
      path: `${SUBSCRIPTIONS_PATH}/${encodeURIComponent(id)}`,
    });
    return deserializeSubscription(wire);
  }

  /**
   * **Legacy** — prefer `checkoutSessions.create()`, which takes up to ten items in one payment
   * and doesn't need a full customer object. Still supported; existing integrations keep working.
   *
   * Creates a subscription in `pending_checkout` state and returns a checkout URL for the buyer
   * to pay (SDK-SPEC.md §5). Redirect the buyer to `checkoutUrl`; the return is **not** proof of
   * payment — learn the real outcome via the `checkout.succeeded`/`checkout.failed` webhooks.
   *
   * `customer.email` identifies the buyer. A buyer may hold only one live recurring subscription
   * per product: a second one on any billing period of the same product throws `ValidationError`.
   * To restart an inactive subscription, use `renew()` rather than creating a new one.
   *
   * Not auto-retryable — writes never retry until idempotency ships (SDK-SPEC.md §8, §12).
   */
  async create(params: CreateSubscriptionParams): Promise<CreateSubscriptionResponse> {
    const wire = await this.#http.request<WireCreateSubscriptionResponse, unknown>({
      method: "POST",
      path: SUBSCRIPTIONS_PATH,
      body: {
        pbp_id: params.pbpId,
        return_url: params.returnUrl,
        // Renamed from the wire's `client` — SDK Naming Map v1.1 §11 "Customer boundary".
        client: serializeCustomerInput(params.customer),
      },
    });
    return deserializeCreateSubscriptionResponse(wire);
  }

  /**
   * Schedules cancellation for the end of the current billing period — **not** immediate
   * (confirmed with backend 2026-08-17; immediate cancellation is a future capability). Status
   * moves to `pending_cancellation`; the subscription stays active until the period ends. Calling
   * it on a subscription already cancelled or pending cancellation returns it unchanged, so a
   * retry by the caller is safe.
   *
   * Not auto-retryable — writes never retry until idempotency ships (SDK-SPEC.md §8, §12).
   */
  async cancel(id: string): Promise<MessageResponse> {
    // "", "." and ".." would POST to a different route (e.g. ".." -> /api/v1/cancel/).
    assertPathId(id, "subscriptions.cancel");
    // encodeURIComponent, found in review: an unescaped id containing `?`/`#`/`/` would otherwise
    // be parsed as URL structure by buildUrl's `new URL(path, base)`, silently corrupting the
    // path instead of erroring — e.g. `?` truncates everything after it, swallowing `/cancel`
    // into the query string.
    return this.#http.request<MessageResponse>({
      method: "POST",
      path: `${SUBSCRIPTIONS_PATH}/${encodeURIComponent(id)}/cancel`,
    });
  }

  /**
   * Sets a subscription's next billing date. Collection-level action — the subscription id
   * travels in the body, not the path, mirroring the wire (SDK Naming Map v1.1 §04). Refused with
   * a 422 (`ValidationError`) while a plan change is scheduled (`scheduledChange`); cancel it first with
   * {@link cancelScheduledChange}.
   *
   * Not auto-retryable — writes never retry until idempotency ships (SDK-SPEC.md §8, §12).
   */
  async updateBillingCycle(params: UpdateBillingCycleParams): Promise<MessageResponse> {
    return this.#http.request<MessageResponse, unknown>({
      method: "POST",
      path: `${SUBSCRIPTIONS_PATH}/update-billing-cycle`,
      body: {
        subscription_id: params.subscriptionId,
        next_billing_cycle: params.nextBillingCycle,
      },
    });
  }

  /**
   * Undoes a scheduled cancellation and returns the subscription to `active`. An already-active
   * subscription is returned unchanged. Once a subscription is `cancelled` there is nothing to
   * resume — use `renew()`.
   *
   * Not auto-retryable — writes never retry until idempotency ships (SDK-SPEC.md §8, §12).
   */
  async resume(id: string): Promise<MessageResponse> {
    assertPathId(id, "subscriptions.resume");
    // encodeURIComponent, found in review: same path-corruption risk as cancel() above.
    return this.#http.request<MessageResponse>({
      method: "POST",
      path: `${SUBSCRIPTIONS_PATH}/${encodeURIComponent(id)}/resume`,
    });
  }

  /**
   * Shows what moving a subscription onto another price would cost (an upgrade's `amountDue`) or
   * how many days it adds (a downgrade's `daysAdded`). Changes nothing. With
   * `prorationMode: "next_billing_date"` it shows what the booked switch would renew at
   * (`renewalAmount`). Field errors and refusals (same price, expired or expiring within 30
   * minutes, unpaid, cancelled or set to cancel, target unavailable, a plan-change payment already
   * pending, or a change already scheduled) both answer 422, surfaced as a `ValidationError` with
   * `status` 422 (field errors in `fieldErrors`); an unknown `pbpId` is a `NotFoundError`.
   * Not auto-retried (POST), though it changes nothing.
   */
  async changePreview(id: string, params: PlanChangeParams): Promise<PlanChangeQuote> {
    assertPathId(id, "subscriptions.changePreview");
    const wire = await this.#http.request<WirePlanChangeResult, unknown>({
      method: "POST",
      path: `${SUBSCRIPTIONS_PATH}/${encodeURIComponent(id)}/change-preview`,
      body: serializePlanChange(params),
    });
    return deserializePlanChange(wire);
  }

  /**
   * Moves a subscription onto another price. A downgrade or a free switch applies at once
   * (`checkoutUrl` is `null`). An upgrade returns a `checkoutUrl` for the buyer; the plan switches
   * once they pay, and the link expires after 30 minutes. With `prorationMode: "next_billing_date"`
   * nothing is charged now: the change is booked for the current expiry and shows on the
   * subscription as `scheduledChange`. Errors as for {@link changePreview}.
   *
   * Not auto-retryable — writes never retry until idempotency ships (SDK-SPEC.md §8, §12).
   */
  async change(id: string, params: PlanChangeParams): Promise<PlanChangeQuote> {
    assertPathId(id, "subscriptions.change");
    const wire = await this.#http.request<WirePlanChangeResult, unknown>({
      method: "POST",
      path: `${SUBSCRIPTIONS_PATH}/${encodeURIComponent(id)}/change`,
      body: serializePlanChange(params),
    });
    return deserializePlanChange(wire);
  }

  /**
   * Cancels a plan change booked with `prorationMode: "next_billing_date"`. The subscription stays
   * on its current plan and renews at its price; open renewal checkouts are expired. No plan
   * change scheduled (or not your subscription): `NotFoundError`. Once a renewal was paid at the
   * new price (`scheduledChange.locked`), it answers 422, surfaced as a `ValidationError` with
   * `status` 422.
   *
   * Not auto-retryable — writes never retry until idempotency ships (SDK-SPEC.md §8, §12).
   */
  async cancelScheduledChange(id: string): Promise<void> {
    assertPathId(id, "subscriptions.cancelScheduledChange");
    await this.#http.request<undefined>({
      method: "DELETE",
      path: `${SUBSCRIPTIONS_PATH}/${encodeURIComponent(id)}/scheduled-change`,
    });
  }

  /**
   * Opens a checkout session for the next payment on one of your own subscriptions, reusing its
   * customer and billing period (or partner-priced item) rather than resubmitting them — how an
   * inactive subscription is restarted. Send the buyer to the returned `checkoutUrl`, and learn
   * the outcome from the `checkout.*` webhooks, matched on `publicId`.
   *
   * When the buyer's renewal credit pays the whole renewal, no session is opened and it resolves
   * {@link RenewalCoveredByCredit} instead (`code: "covered_by_credit"`): there is nothing to pay,
   * and the subscription renews by itself on `coveredByCredit.autoRenewsOn`. Check
   * `"checkoutUrl" in result` before sending the buyer anywhere.
   *
   * A cancelled or archived subscription, or a paid one-time purchase, can't be renewed: that
   * throws `ValidationError`. Not auto-retryable — writes never retry until idempotency ships
   * (SDK-SPEC.md §8, §12).
   */
  async renew(subscriptionId: string): Promise<SubscriptionRenewal> {
    const wire = await this.#http.request<WireCheckoutSessionResponse | WireRenewalCoveredByCredit, unknown>({
      method: "POST",
      path: RENEW_PATH,
      body: { subscription_id: subscriptionId },
    });
    return deserializeRenewal(wire);
  }
}
