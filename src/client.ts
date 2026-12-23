import { SdkConfig } from "./config/index.js";
import type { SuqoEnvironment } from "./config/index.js";
import { HttpClient } from "./http/HttpClient.js";
import {
  ProductsResource,
  SubscriptionsResource,
  CustomersResource,
  CheckoutSessionsResource,
  WebhooksResource,
  PayoutsResource,
  BankAccountsResource,
  ByopResource,
  SubSellersResource,
  NotificationSettingsResource,
  FeeInvoicesResource,
  FeeDuesResource,
} from "./resources/index.js";

/** Options accepted by {@link SuqoClient}'s constructor (SDK-SPEC.md §2, §4; addendum §5). */
export interface SuqoClientOptions {
  /** The seller's API key. Its prefix determines sandbox vs. live — see SDK-SPEC.md §2. */
  apiKey: string;
  /**
   * Optional explicit override. If set AND it disagrees with the key's inferred environment, the
   * constructor throws `SuqoConfigError`. Normally omit this.
   */
  baseUrl?: string;
  /**
   * Per-client default request timeout in milliseconds; per-call override also allowed by
   * `http.ts` (Ticket 2). Default 30_000. Named `timeout`, not `timeoutMs` — per SDK Naming Map
   * v1.1, SDK-surface fields drop the `Ms` suffix.
   */
  timeout?: number;
  /** Max retry attempts for idempotent reads (reads only — writes are never retried, SDK-SPEC.md §8, §12). Default 2. */
  maxRetries?: number;
  /** Advanced: custom undici dispatcher for connection-pool tuning, passed through opaquely (Ticket 2). */
  dispatcher?: unknown;
  /**
   * A sub-seller's id (`usr_…`) to act as: sent as the `Suqo-Account` header on every request, so
   * every call runs as that business. Usually set through {@link SuqoClient.withAccount} instead.
   * An id that isn't one of your active sub-sellers is refused with `PermissionDeniedError`.
   */
  account?: string;
}

/**
 * The SUQO SDK client (SDK-SPEC.md §5).
 *
 * ```ts
 * const suqo = new SuqoClient({ apiKey: process.env.SUQO_API_KEY! });
 * ```
 *
 * The environment (sandbox vs. live) is inferred automatically from the key's prefix — nothing
 * else to configure in the common case (SDK-SPEC.md §2). Construction throws `SuqoConfigError`
 * immediately on a malformed key, or on a `baseUrl` override that disagrees with the key.
 *
 * Every resource shares this one instance's `HttpClient` — same `baseUrl`/`apiKey`/`timeout`/
 * `maxRetries` for every call, regardless of which resource makes it. `webhooks.verify()` is the
 * one method that makes no network call (SDK-SPEC.md §9).
 */
export class SuqoClient {
  readonly #config: SdkConfig;
  readonly #options: SuqoClientOptions;

  /** Browse the seller's active products (SDK-SPEC.md §5, §6). The only resource that works pre-KYC. */
  readonly products: ProductsResource;
  /** Create, list, and manage subscriptions (SDK-SPEC.md §5, §6, §7). */
  readonly subscriptions: SubscriptionsResource;
  /** List, retrieve, create and update the seller's customers (SDK-SPEC.md §5, §6). */
  readonly customers: CustomersResource;
  /** Open and read checkout sessions — the recommended way to collect payment (SDK-SPEC.md §5). */
  readonly checkoutSessions: CheckoutSessionsResource;
  /**
   * Manage webhook registrations, and verify inbound deliveries (SDK-SPEC.md §5, §9). `verify()`
   * makes no network call; the management methods do.
   */
  readonly webhooks: WebhooksResource;
  /** Request, list and retrieve your account's payouts (SDK-SPEC.md §5, §6). */
  readonly payouts: PayoutsResource;
  /** Add, verify (emailed code), edit and delete the bank account payouts go to (SDK-SPEC.md §5). */
  readonly bankAccounts: BankAccountsResource;
  /** BYOP: list payment methods, turn one on or off, replace your own gateway credentials and set the processing fee (SDK-SPEC.md §5). */
  readonly byop: ByopResource;
  /** Register the businesses you act for, ask for consent, and follow or resubmit their KYC. */
  readonly subSellers: SubSellersResource;
  /** Your buyer email/SMS override for the sub-seller a {@link SuqoClient.withAccount} client acts for. */
  readonly notificationSettings: NotificationSettingsResource;
  /** The monthly BYOP fee invoices on your sub-seller links: the ones you issued (platform fee plus your MDR), and SUQO's. Open a checkout for a sub-seller to pay yours (SDK-SPEC.md §5, §6). */
  readonly feeInvoices: FeeInvoicesResource;
  /** The fee on each of your live BYOP payments, what you still owe, and whether you pay SUQO or a parent (SDK-SPEC.md §5, §6). */
  readonly feeDues: FeeDuesResource;

  constructor(options: SuqoClientOptions) {
    this.#config = new SdkConfig(options);
    this.#options = { ...options };
    const http = new HttpClient(this.#config);
    this.products = new ProductsResource(http);
    this.subscriptions = new SubscriptionsResource(http);
    this.customers = new CustomersResource(http);
    this.checkoutSessions = new CheckoutSessionsResource(http);
    this.webhooks = new WebhooksResource(http);
    this.payouts = new PayoutsResource(http);
    this.bankAccounts = new BankAccountsResource(http);
    this.byop = new ByopResource(http);
    this.subSellers = new SubSellersResource(http);
    this.notificationSettings = new NotificationSettingsResource(http);
    this.feeInvoices = new FeeInvoicesResource(http);
    this.feeDues = new FeeDuesResource(http);
  }

  /**
   * A new client, with the same key and settings, that acts as one of your sub-sellers: every call
   * sends its id as the `Suqo-Account` header. This client is left unchanged.
   *
   * ```ts
   * const shop = suqo.withAccount(subSeller.id);
   * await shop.checkoutSessions.create({ ... }); // runs as that business
   * ```
   *
   * Throws `SuqoConfigError` for an empty id or one with whitespace.
   */
  withAccount(subSellerId: string): SuqoClient {
    return new SuqoClient({ ...this.#options, account: subSellerId });
  }

  /** The sub-seller id this client acts as (`Suqo-Account`), or `null` for your own account. */
  get account(): string | null {
    return this.#config.account;
  }

  /** `"sandbox" | "live"` — inferred from the key prefix, never selected explicitly (SDK-SPEC.md §2). */
  get environment(): SuqoEnvironment {
    return this.#config.environment;
  }

  /** The resolved base URL this client sends requests to. */
  get baseUrl(): string {
    return this.#config.baseUrl;
  }

  /** The effective request timeout in milliseconds (default 30_000). */
  get timeout(): number {
    return this.#config.timeout;
  }

  /** The effective max retry count for idempotent reads (default 2). */
  get maxRetries(): number {
    return this.#config.maxRetries;
  }

  /** Redacts the key so it never appears in `JSON.stringify` output (SDK-SPEC.md §4). */
  toJSON(): Record<string, unknown> {
    return this.#config.toJSON();
  }

  /** Redacts the key so it never appears in `util.inspect`/`console.log` output (SDK-SPEC.md §4). */
  [Symbol.for("nodejs.util.inspect.custom")](): Record<string, unknown> {
    return this.toJSON();
  }
}
