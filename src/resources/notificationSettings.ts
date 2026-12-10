import { SuqoConfigError } from "../errors/SuqoError.js";
import type { HttpClient } from "../http/HttpClient.js";
import type { NotificationSettings, UpdateNotificationSettingsParams } from "../models/index.js";

/** No trailing slash here; `HttpClient`/`buildUrl` guarantees it. */
const NOTIFICATIONS_PATH = "/api/v1/configurations/notifications";

interface WireNotificationSettings {
  buyer_email_notifications_enabled: boolean;
  buyer_sms_notifications_enabled: boolean;
}

function deserialize(wire: WireNotificationSettings): NotificationSettings {
  return {
    buyerEmailNotificationsEnabled: wire.buyer_email_notifications_enabled,
    buyerSmsNotificationsEnabled: wire.buyer_sms_notifications_enabled,
  };
}

/**
 * `client.notificationSettings` — your buyer email/SMS override for the sub-seller a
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

  /** The current switches. Both are `true` until you turn one off. */
  async retrieve(): Promise<NotificationSettings> {
    this.#assertAccount("retrieve");
    const wire = await this.#http.request<WireNotificationSettings>({
      method: "GET",
      path: NOTIFICATIONS_PATH,
    });
    return deserialize(wire);
  }

  /** Changes either switch, or both; resolves the full settings. Never retried. */
  async update(params: UpdateNotificationSettingsParams): Promise<NotificationSettings> {
    this.#assertAccount("update");
    const body: Partial<WireNotificationSettings> = {};
    if (params.buyerEmailNotificationsEnabled !== undefined)
      body.buyer_email_notifications_enabled = params.buyerEmailNotificationsEnabled;
    if (params.buyerSmsNotificationsEnabled !== undefined)
      body.buyer_sms_notifications_enabled = params.buyerSmsNotificationsEnabled;
    const wire = await this.#http.request<WireNotificationSettings>({
      method: "PATCH",
      path: NOTIFICATIONS_PATH,
      body,
    });
    return deserialize(wire);
  }
}
