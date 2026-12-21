/**
 * BYOP ("bring your own payment") model types (`specs/openapi.yaml` `PaymentMethod` /
 * `ByopFee` / `UpdateByopFeeRequest` /
 * `UpdateByopPaymentMethodRequest` — SDK-SPEC.md §5). An account on BYOP collects payments on
 * its own gateway accounts; Suqo switches an account to BYOP, the API can't.
 *
 * @packageDocumentation
 */

import type { PaymentType } from "./wireEnums.js";

/** One of the account's payment methods (`openapi.yaml` `PaymentMethod`), hidden ones included. */
export interface PaymentMethod {
  companyId: string;
  /**
   * The id `byop.replaceCredentials()`, `byop.updateProcessingFee()` and
   * `byop.updatePaymentMethod()` take. A UUID.
   */
  paymentTypeId: string;
  /**
   * The gateway, e.g. `"esewa"`, `"khalti"`, `"nps"`, `"connectips"`,
   * `"fonepay-checkout"`, or any other string: a gateway the API adds later still decodes.
   */
  paymentType: PaymentType;
  alias: string | null;
  logo: string | null;
  order: number;
  /** `false` when turned off (hidden at checkout). Set it with `byop.updatePaymentMethod()`. */
  isActive: boolean;
  /**
   * Gateway commission in percent, a decimal string. On BYOP, your own `processingFee` (`"0.00"`
   * when unset); `null` for Khalti/NPS (they report their fee per payment) and for cash, and may be
   * `null` when the account isn't on BYOP.
   */
  fee: string | null;
  /** `true` once credentials have been saved. */
  isConfigured: boolean;
  /** The background check on saved credentials: `true` accepted, `false` refused, `null` not run yet. */
  isVerified: boolean | null;
}

/**
 * What `byop.replaceCredentials(id, credentials)` accepts: `paymentType` (the method's
 * `PaymentMethod.paymentType`) plus every credential field that gateway needs. Every field is
 * required and none may be empty, except eSewa's optional `intentMerchantSecret`; checkboxes are
 * confirmations and must be `true`; any other key is refused. TypeScript checks this at compile time; at runtime the API does, and a refused set
 * is a `ValidationError` whose `fieldErrors` use the snake_case wire names. Keys are camelCase
 * (a snake_case key throws `SuqoConfigError`) and are sent snake_case (`merchantSecret` →
 * `merchant_secret`); `paymentType` is never sent. Text/secret values are capped at 500
 * characters; files (`pfx`, `privateKey`) are base64 strings under 2.5 MB.
 */
export type ByopCredentials =
  | {
      paymentType: "esewa";
      productCode: string;
      merchantSecret: string;
      /**
       * Optional. Your eSewa Intent access key: turns on eSewa's mobile (Intent) payments for this
       * method. Left out (or `""`), a mobile buyer gets eSewa's web form.
       */
      intentMerchantSecret?: string;
    }
  | { paymentType: "khalti"; merchantSecret: string }
  | {
      paymentType: "nps";
      merchantId: string;
      merchantName: string;
      apiUsername: string;
      apiPassword: string;
      merchantSecret: string;
      /** Confirms the webhook URL is set on your NPS account. */
      isWebhooksUrlSet: true;
    }
  | {
      paymentType: "connectips";
      merchantId: string;
      appId: string;
      appName: string;
      appPassword: string;
      /** base64 */
      pfx: string;
      pfxPassword: string;
      /** Confirms the response URL is set on your connectIPS account. */
      isResponseUrlConfirmation: true;
    }
  | {
      paymentType: "fonepay-checkout";
      username: string;
      password: string;
      /** base64 */
      privateKey: string;
      terminalId: string;
    };

/** What `byop.updateProcessingFee(id, params)` accepts (`openapi.yaml` `UpdateByopFeeRequest`, renamed). */
export interface UpdateByopFeeParams {
  /** Percent, 0 to 100 with two decimals, as a string (e.g. `"1.75"`). `null` clears it. */
  processingFee: string | null;
}

/** What `byop.updateProcessingFee()` returns (`openapi.yaml` `ByopFee`). */
export interface ByopFee {
  /** As stored, with two decimals — `"1.5"` sent reads back `"1.50"`. */
  processingFee: string | null;
}

/**
 * What `byop.updatePaymentMethod(id, params)` accepts (`openapi.yaml`
 * `UpdateByopPaymentMethodRequest`, renamed).
 */
export interface UpdateByopPaymentMethodParams {
  /** `true` turns the method on at checkout, `false` turns it off. Required. */
  isActive: boolean;
}
