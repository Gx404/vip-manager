import { renewDate, type Subscription } from "../../../shared/subscriptions.ts";
import { billingProgress } from "../../../shared/presentation.ts";
import { inferCategory } from "../../../shared/brands.ts";

/** Sort by the period shown on cards, keeping final expiry as the fallback and tie-breaker. */
export function comparePeriodExpiry(a: Subscription, b: Subscription, today: string): number {
  const endA = billingProgress(a, today).current?.endDate ?? a.endDate;
  const endB = billingProgress(b, today).current?.endDate ?? b.endDate;
  return endA.localeCompare(endB) || a.endDate.localeCompare(b.endDate);
}

export type MembershipTemplate = {
  key: string;
  name: string;
  plan: string;
  category: string;
  color: string;
  cycle: Subscription["cycle"];
  customDays: number;
};

/** Curated presets only provide identity and billing cadence; they never invent a price. */
export const membershipTemplates: readonly MembershipTemplate[] = ([
  { key: "baidu", name: "百度网盘", plan: "SVIP", color: "#4388d8", cycle: "yearly", customDays: 365 },
  { key: "chatgpt", name: "ChatGPT Plus", plan: "Plus", color: "#10a37f", cycle: "monthly", customDays: 30 },
  { key: "bilibili", name: "哔哩哔哩大会员", plan: "大会员", color: "#fb7299", cycle: "monthly", customDays: 30 },
  { key: "88vip", name: "淘宝88VIP", plan: "88VIP", color: "#ff5000", cycle: "yearly", customDays: 365 },
  { key: "icloud", name: "iCloud+", plan: "iCloud+", color: "#4f8ee8", cycle: "monthly", customDays: 30 },
] as const).map(template => ({ ...template, category: inferCategory(template.name, template.plan) }));

/** Recalculate a draft date only when automatic linking is still enabled. */
export function linkedEndDate(startDate: string, cycle: Subscription["cycle"], customDays: number): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || startDate < "1900-01-01" || startDate > "2200-12-31") return null;
  const parsed = new Date(`${startDate}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10) !== startDate) return null;
  if (cycle === "custom" && (!Number.isInteger(customDays) || customDays < 1 || customDays > 3650)) return null;
  const result = renewDate(startDate, cycle, customDays);
  return result <= "2200-12-31" ? result : null;
}

/** Preserve manual end dates; derive only while a new/edit draft explicitly enables linking. */
export function updateDraftPeriod<T extends { startDate: string; endDate: string; cycle: Subscription["cycle"]; customDays: string }>(draft: T, patch: Partial<T>, linked: boolean): T {
  const next = { ...draft, ...patch };
  if (linked && ("startDate" in patch || "cycle" in patch || "customDays" in patch)) {
    const end = linkedEndDate(next.startDate, next.cycle, Number(next.customDays));
    if (end) next.endDate = end;
  }
  return next;
}

/** Allocate once per operation so a lost response can be retried without duplicating it. */
export function requestId(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6]! & 15) | 64; bytes[8] = (bytes[8]! & 63) | 128;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}

export function formatDateTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-CN", { dateStyle: "short", timeStyle: "short" });
}
