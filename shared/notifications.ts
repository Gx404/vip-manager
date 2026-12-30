export const DEFAULT_BARK_SERVER_URL = "https://api.day.app";

export type DeliveryState = "pending" | "sent" | "failed" | "uncertain";
export type DeliveryHistory = {
  testAvailableAt: number;
  recent: Array<{ kind: "test" | "reminder"; name: string; alias?: string; status: DeliveryState; updatedAt: number; error: string | null }>;
};

export type EmailStatus = DeliveryHistory & {
  enabled: boolean; configured: boolean; recipient: string; timeZone: string;
  reminderHour: number; reminderMinute: number;
};

export type BarkSettingsValue = {
  enabled: boolean;
  serverUrl: string;
  iconUrl: string;
  group: string;
};

export type BarkStatus = DeliveryHistory & BarkSettingsValue & {
  configured: boolean;
  timeZone: string;
  reminderHour: number;
  reminderMinute: number;
};

export type ReminderPreview = { sample: boolean; count: number; subject: string; html: string; text: string };

/** Editable server email settings. Passwords are accepted on save and never returned. */
export type EmailSettingsValue = {
  enabled: boolean; host: string; port: number; username: string; from: string; to: string;
  reminderHour: number; reminderMinute: number;
};
export type EmailSettingsView = EmailSettingsValue & {
  passwordConfigured: boolean; timeZone: string; revision: string; editable: boolean;
  lockedFields: Array<keyof EmailSettingsValue | "password">;
};
