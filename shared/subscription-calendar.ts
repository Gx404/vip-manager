import type { BillingFact, RenewalLog } from "./renewals.ts";
import { paymentState, type Payment } from "./payments.ts";
import type { Subscription } from "./subscriptions.ts";

// 仅在新建订阅并同步登记付款时写入。日历推断不依赖或修改这条备注。
export const initialPaymentNote = "新建订阅时登记的开通首付";

type Identity = { subscriptionId: string; date: string; name: string; alias?: string };
export type CalendarEvent = Identity & (
  | { kind: "expiry"; autoRenew: boolean; expired: boolean }
  | { kind: "opening" | "renewal"; logId: string; payment: Payment }
);

export function subscriptionEvents(items: Subscription[], today: string,
  ledger?: { logs: RenewalLog[]; billingFacts?: BillingFact[] }): CalendarEvent[] {
  const events: CalendarEvent[] = items.map(item => ({
    kind: "expiry", subscriptionId: item.id, autoRenew: item.autoRenew, date: item.endDate, expired: item.endDate < today,
    name: item.name, alias: ledger ? item.alias : undefined,
  }));
  if (ledger) {
    const accounts = new Map(items.map(item => [item.id, item]));
    const earliest = new Map<string, string>();
    function remember(id: string, date: string) {
      if (!earliest.has(id) || date < earliest.get(id)!) earliest.set(id, date);
    }
    // 首期按独立订阅的服务起日判断，提前付款、补录顺序和同名账号不会改变归属。
    for (const item of items) remember(item.id, item.coverageStartDate ?? item.startDate);
    for (const fact of ledger.billingFacts ?? []) {
      if (fact.schedule) remember(fact.subscriptionId, fact.schedule.previousStartDate);
      if (fact.excludedPeriod) remember(fact.subscriptionId, fact.excludedPeriod.startDate);
    }
    const paid = ledger.logs.filter(log => paymentState(log) === "paid" && log.payment!.paidOn <= today);
    for (const log of ledger.logs) {
      if (paymentState(log) !== "void") remember(log.subscriptionId, log.previousStartDate);
    }
    for (const log of paid) {
      remember(log.subscriptionId, log.payment!.startDate);
    }
    for (const log of paid) {
      const p = log.payment!;
      const kind = p.source !== "renewal" && earliest.get(log.subscriptionId) === p.startDate
        ? "opening" : "renewal";
      events.push({ kind, subscriptionId: log.subscriptionId, logId: log.id, payment: p,
        name: log.subscriptionName, alias: accounts.get(log.subscriptionId)?.alias,
        date: kind === "opening" ? p.startDate : p.paidOn });
    }
  }
  return events.sort((a, b) => a.date.localeCompare(b.date));
}
