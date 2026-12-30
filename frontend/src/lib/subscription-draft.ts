import type { CurrencyCode } from "../../../shared/currency.ts";
import { renewDate, type Subscription } from "../../../shared/subscriptions.ts";
import { membershipTemplates, requestId, updateDraftPeriod } from "./dashboard-helpers.ts";

export type CurrencyDraft = {
  currency: CurrencyCode; purchaseDate: string; fxRateToCny: string; fxRateDate: string; fxRateSource: "manual" | "frankfurter"; ratePending?: boolean;
};
export type Draft = Omit<Subscription, "amount" | "customDays" | "reminderDays" | keyof CurrencyDraft> &
  CurrencyDraft & { amount: string; customDays: string; reminderDays: string };
export type ManualFields = Partial<Record<"plan" | "amount" | "currency" | "category" | "cycle" | "customDays", boolean>>;

const defaults = {
  plan: "", color: "#269979", cycle: "monthly", customDays: "30", amount: "0", currency: "CNY",
} as const;

export function blankDraft(today: string): Draft {
  return {
    ...defaults,
    id: requestId(),
    name: "",
    alias: "",
    category: "其他服务",
    startDate: today,
    endDate: renewDate(today, defaults.cycle, Number(defaults.customDays)),
    reminderDays: "7",
    autoRenew: false,
    note: "",
    version: 0,
    purchaseDate: today,
    fxRateToCny: "1",
    fxRateDate: today,
    fxRateSource: "manual",
  };
}

// 新建时只替换自动带出的值。普通品牌、清空和自由输入均回到空白模板。
export function applyTemplate(draft: Draft, name: string, manual: ManualFields, linked: boolean): Draft {
  const key = name.trim().toLowerCase();
  const template = membershipTemplates.find(t => t.name.toLowerCase() === key) ?? defaults;
  return updateDraftPeriod(draft, {
    name,
    plan: manual.plan ? draft.plan : template.plan,
    color: template.color,
    cycle: manual.cycle ? draft.cycle : template.cycle,
    customDays: manual.customDays ? draft.customDays : String(template.customDays),
    amount: manual.amount ? draft.amount : defaults.amount,
    ...(!manual.currency && draft.currency !== defaults.currency ? {
      currency: defaults.currency, fxRateToCny: "1", fxRateDate: draft.purchaseDate, fxRateSource: "manual", ratePending: false,
    } : {}),
  }, linked);
}

// 后台补齐汇率不算用户编辑。
export function hasDraftChanges(draft: Draft, initial: Draft) {
  return (Object.keys(draft) as (keyof Draft)[]).some(key =>
    !["fxRateToCny", "fxRateDate", "fxRateSource", "ratePending"].includes(key) && draft[key] !== initial[key]);
}
