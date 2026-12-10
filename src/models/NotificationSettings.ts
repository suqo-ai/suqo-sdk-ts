/**
 * Your buyer-notification override for one sub-seller you act for (`GET`/`PATCH
 * /configurations/notifications/`). It governs only your own sales of that business; its own
 * dashboard switches still govern its direct sales. Both channels are on until you turn one off.
 *
 * @packageDocumentation
 */

/** What `notificationSettings.retrieve()` and `.update()` return. */
export interface NotificationSettings {
  buyerEmailNotificationsEnabled: boolean;
  buyerSmsNotificationsEnabled: boolean;
}

/** What `notificationSettings.update()` accepts: either switch, or both. */
export type UpdateNotificationSettingsParams = Partial<NotificationSettings>;
