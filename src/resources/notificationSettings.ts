import { SuqoConfigError } from "../errors/SuqoError.js";
import type { HttpClient } from "../http/HttpClient.js";
import type { NotificationSettings, UpdateNotificationSettingsParams } from "../models/index.js";

/** No trailing slash here; `HttpClient`/`buildUrl` guarantees it. */
const NOTIFICATIONS_PATH = "/api/v1/configurations/notifications";

interface WireNotificationSettings {
  buyer_email_notifications_enabled: boolean;
  /** Gone from the API since be-suqo #1761; kept while the public field is deprecated. */
  buyer_sms_notifications_enabled: boolean;
}

let warnedAboutSms = false;

/** The API accepts the removed SMS switch without an error, so say so once per process. */
function warnSmsDeprecated(): void {
  if (warnedAboutSms) return;
  warnedAboutSms = true;
  console.warn(
    "[@suqo/sdk] notificationSettings.update(): buyerSmsNotificationsEnabled is deprecated and has no effect. " +
      "The API no longer has this switch.",
  );
}

function deserialize(wire: WireNotificationSettings): NotificationSettings {
  return {
    buyerEmailNotificationsEnabled: wire.buyer_email_notifications_enabled,
    buyerSmsNotificationsEnabled: wire.buyer_sms_notifications_enabled,
  };
}

/**
 * `client.notificationSettings` — your buyer email override for the sub-seller a
 * `withAccount()` client acts for. It governs only your own sales of that business. Needs an
 * account: on a client without one, both methods throw `SuqoConfigError` before any request. The
 * sub-seller must be KYC-verified (`KycRequiredError` otherwise).
 */
export class NotificationSettingsResource {
  readonly #http: HttpClient;

  constructor(http: HttpClient) {
    this.#http = http;
  }

  #assertAccount(method: string): void {
    if (this.#http.account === null) {
      throw new SuqoConfigError(
        `notificationSettings.${method}() applies to a sub-seller — call it on suqo.withAccount(subSellerId)`,
      );
    }
  }

  /** The current settings. `buyerEmailNotificationsEnabled` is `true` until you turn it off. */
  async retrieve(): Promise<NotificationSettings> {
    this.#assertAccount("retrieve");
    const wire = await this.#http.request<WireNotificationSettings>({
      method: "GET",
      path: NOTIFICATIONS_PATH,
    });
    return deserialize(wire);
  }

  /** Turns buyer emails on or off; resolves the full settings. Never retried. */
  async update(params: UpdateNotificationSettingsParams): Promise<NotificationSettings> {
    this.#assertAccount("update");
    const body: Partial<WireNotificationSettings> = {};
    if (params.buyerEmailNotificationsEnabled !== undefined)
      body.buyer_email_notifications_enabled = params.buyerEmailNotificationsEnabled;
    if (params.buyerSmsNotificationsEnabled !== undefined) {
      warnSmsDeprecated();
      body.buyer_sms_notifications_enabled = params.buyerSmsNotificationsEnabled;
    }
    const wire = await this.#http.request<WireNotificationSettings>({
      method: "PATCH",
      path: NOTIFICATIONS_PATH,
      body,
    });
    return deserialize(wire);
  }
}
