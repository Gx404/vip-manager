export const DEFAULT_APP_TITLE = "VIP Manager";
export const DEFAULT_TIME_ZONE = "Asia/Taipei";

export function resolveAppTitle(value?: string): string {
  const title = value?.trim() || DEFAULT_APP_TITLE;
  if (title.length > 80 || /[\u0000-\u001f\u007f]/.test(title)) {
    throw new Error("APP_TITLE 或 VITE_APP_TITLE 应为不含控制字符的 1–80 字符标题。");
  }
  return title;
}

export function resolveTimeZone(value?: string): string {
  const timeZone = value?.trim() || DEFAULT_TIME_ZONE;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone });
  } catch {
    throw new Error("TZ 必须是有效的 IANA 时区，例如 Asia/Taipei。");
  }
  return timeZone;
}
