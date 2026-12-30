/**
 * Your buyer-notification override for one sub-seller you act for (`GET`/`PATCH
 * /configurations/notifications/`). It governs only your own sales of that business; its own
 * dashboard switches still govern its direct sales. Buyer emails are on until you turn them off.
 *
 * @packageDocumentation
 */

/** What `notificationSettings.retrieve()` and `.update()` return. */
export interface NotificationSettings {
  buyerEmailNotificationsEnabled: boolean;
  /**
   * @deprecated The API no longer has this switch: it reads `undefined`, and sending it to
   * `update()` changes nothing. Removed at the next major.
   */
  buyerSmsNotificationsEnabled: boolean;
}

/** What `notificationSettings.update()` accepts. Only the email switch has an effect. */
export type UpdateNotificationSettingsParams = Partial<NotificationSettings>;
