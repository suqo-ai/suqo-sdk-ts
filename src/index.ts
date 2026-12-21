/**
 * SDK entry point — the single, complete public export surface (SDK-SPEC.md §5).
 * Nothing outside this file's exports is part of the public contract.
 *
 * @packageDocumentation
 */

/** SDK version, stamped into request headers. Bumped by release-please with package.json — the trailing marker is what it looks for, so keep it on this line. */
export const VERSION = "2.5.0"; // x-release-please-version

export {
  SuqoError,
  SuqoConfigError,
  AuthenticationError,
  KycRequiredError,
  PermissionDeniedError,
  ValidationError,
  NotFoundError,
  RateLimitError,
  ServerError,
  NetworkError,
  mapHttpError,
  type SuqoErrorOptions,
  type KycRequiredErrorOptions,
  type ValidationErrorOptions,
  type FieldErrors,
  type RateLimitErrorOptions,
  type HttpErrorInput,
} from "./errors/index.js";

export { SuqoClient, type SuqoClientOptions } from "./client.js";
export type { SuqoEnvironment } from "./config/index.js";

export {
  bridgeAutoPaging,
  deserializePage,
  listAll,
  toPageQuery,
  type Page,
  type PageParams,
  type SubscriptionPage,
  type SubscriptionStatusCounts,
} from "./pagination.js";

export {
  SubscriptionStatus,
  type Product,
  type ProductVat,
  type ProductImage,
  type Offer,
  type Plan,
  type BillingPeriod,
  type Subscription,
  type SubscriptionProduct,
  type ScheduledPlanChange,
  type ScheduledPlanChangeCustom,
  type SubscriptionCustomer,
  type SubscriptionCustomerBilling,
  type SubscriptionCustomerShipping,
  type CustomerInput,
  type CustomerInputBilling,
  type CustomerInputShipping,
  type Customer,
  type CreateCustomerParams,
  type UpdateCustomerParams,
  type CatalogueItemInput,
  type PartnerPricedItemInput,
  type CheckoutItemInput,
  type CreateCheckoutSessionParams,
  type CheckoutSessionResponse,
  type CheckoutLineItem,
  type CheckoutSeller,
  type CheckoutSession,
  type CheckoutSessionProration,
  type PlanSwitch,
  type PlanSwitchPlan,
  type Webhook,
  type CreateWebhookParams,
  type ReplaceWebhookParams,
  type UpdateWebhookParams,
  type WebhookSecret,
  type WebhookTestDelivery,
  type Payout,
  type FeeInvoice,
  type BankAccount,
  type CreateBankAccountParams,
  type UpdateBankAccountParams,
  type PaymentMethod,
  type ByopCredentials,
  type UpdateByopFeeParams,
  type UpdateByopPaymentMethodParams,
  type ByopFee,
  type SubSeller,
  type SubSellerKyc,
  type SubSellerKycFields,
  type RegisterSubSellerParams,
  type ResubmitSubSellerKycParams,
  type SubSellerConsent,
  type SubSellerMdr,
  type SubSellerRegistration,
  type UpdateSubSellerMdrParams,
  type UploadFile,
  type VerifySubSellerConsentParams,
  type NotificationSettings,
  type UpdateNotificationSettingsParams,
  type CreateSubscriptionParams,
  type CreateSubscriptionResponse,
  type PlanChangeParams,
  type PlanChangeQuote,
  type UpdateBillingCycleParams,
  type CoveredByCredit,
  type RenewalCoveredByCredit,
  type SubscriptionRenewal,
  type MessageResponse,
  type CheckoutSucceededEvent,
  type CheckoutFailedEvent,
  type SubscriptionStatusChangedEvent,
  type SubscriptionRenewalReminderEvent,
  type RenewalReminderType,
  type ApiKeyCreatedEvent,
  type ApiKeyDeletedEvent,
  type ApiKeyExpiredEvent,
  type ApiKeyExpiringSoonEvent,
  type KycStatusChangedEvent,
  type SubscriptionPlanChangedEvent,
  type SubscriptionScheduledChangeCancelledEvent,
  type InvoiceIssuedEvent,
  type InvoicePaidEvent,
  type InvoiceReminderEvent,
  type WebhookEvent,
  type WebhookEventType,
} from "./models/index.js";

export type { VerifyWebhookOptions } from "./resources/webhooks.js";

// ProductsResource/SubscriptionsResource/CustomersResource/WebhooksResource are intentionally NOT
// exported here — consumers reach them through suqo.products/.subscriptions/.customers/.webhooks,
// never by constructing one directly (SDK-SPEC.md §5's public surface never shows a resource
// class being constructed).
