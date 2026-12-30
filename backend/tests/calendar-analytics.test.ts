import test from "node:test";
import assert from "node:assert/strict";
import { initialPaymentNote, subscriptionEvents } from "../../shared/subscription-calendar.ts";
import { coveredDays, distributions, memberRanking, paymentCycle, paymentOverview, paymentTrend, priceChanges } from "../../shared/spending-analysis.ts";
import { reportEntries, type ReportEntry } from "../../shared/report-entries.ts";
import type { RenewalLog } from "../../shared/renewals.ts";
import type { Subscription } from "../../shared/subscriptions.ts";
import type { Payment } from "../../shared/payments.ts";

const today = "2026-01-08";
const stamp = "2025-12-28T12:00:00.000Z";
const item: Subscription = {
  id: "a", name: "Netflix", alias: "家庭", plan: "新套餐", category: "其他服务", amount: 89, cycle: "monthly",
  customDays: 30, startDate: "2026-01-31", endDate: "2026-02-28", reminderDays: 3, autoRenew: false,
  note: "", color: "#000000", version: 1,
};
function receipt(overrides: Partial<Payment> = {}): RenewalLog {
  const payment: Payment = {
    startDate: "2025-12-31", endDate: "2026-01-31", amount: 69, currency: "CNY", rate: 1, rateDate: "2025-12-28",
    paidOn: "2025-12-28", source: "backfill", confirmedAt: stamp, voidedAt: null, plan: "标准", category: "影音娱乐",
    note: initialPaymentNote, ...overrides,
  };
  return {
    id: "initial", subscriptionId: item.id, subscriptionName: item.name, kind: "manual", createdAt: stamp,
    previousStartDate: payment.startDate, previousEndDate: payment.endDate, newStartDate: payment.startDate,
    newEndDate: payment.endDate, amount: payment.amount, periods: 1, currency: payment.currency,
    purchaseDate: payment.paidOn, fxRateSource: "manual", undoneAt: null, payment,
  };
}
const renewal = { ...receipt({ source: "renewal", amount: 89, startDate: item.startDate, endDate: item.endDate,
  paidOn: today }), id: "second", previousStartDate: "2025-12-31", previousEndDate: item.startDate };
const events = (logs: RenewalLog[]) => subscriptionEvents([item], today, { logs });
const entries = (logs: RenewalLog[]) => reportEntries(logs, [item], today).confirmed;
const [base, next] = entries([receipt(), renewal]);

test("按首付账期起日、提前续费实付日、最新实际到期日分列跨年事件", () => {
  const list = events([renewal, receipt()]);
  assert.deepEqual(list.map(e => [e.kind, e.date]), [
    ["opening", "2025-12-31"], ["renewal", today], ["expiry", item.endDate],
  ]);
  assert.equal(list[1].alias, item.alias);
  const corrected = receipt({ amount: 72, note: "", corrections: [{ changedAt: stamp, previous: {
    note: initialPaymentNote, amount: 69, currency: "CNY", paidOn: "2025-12-28",
  } }] });
  corrected.amount = 69;
  assert.equal(events([corrected])[0].kind, "opening");
});

test("同名独立账号各自推定首期，后续补录按付款日续费，原账不变", () => {
  const first = receipt({ note: "", startDate: "2025-11-30", endDate: "2025-12-31", paidOn: today });
  const other = { ...receipt({ note: "" }), subscriptionId: "b", id: "other" };
  const logs = [other, { ...receipt(), id: "late" }, first];
  const original = structuredClone(logs);
  const list = subscriptionEvents([item, { ...item, id: "b", alias: "备用" }], today, { logs });
  assert.deepEqual(list.filter(e => e.kind !== "expiry").map(e => [e.kind, e.date, e.alias]), [
    ["opening", "2025-11-30", "家庭"], ["renewal", "2025-12-28", "家庭"], ["opening", "2025-12-31", "备用"],
  ]);
  assert.deepEqual(logs, original);
});

test("明确续费和已有更早账期均不能推定为开通", () => {
  assert.equal(events([receipt({ source: "renewal" })])[0].kind, "renewal");
  assert.equal(events([{ ...receipt(), previousStartDate: "2025-01-01" }])[0].kind, "renewal");
  assert.equal(subscriptionEvents([], today, { logs: [receipt()], billingFacts: [
    { id: "old", subscriptionId: item.id, excludedPeriod: { startDate: "2024-01-01", endDate: "2024-02-01" } },
  ] })[0].kind, "renewal");
});

test("作废、撤销、待核对、未来付款不会产生支出或实付事件", () => {
  const excluded = [receipt({ voidedAt: stamp }), { ...renewal, undoneAt: stamp },
    { ...renewal, payment: null }, receipt({ paidOn: "2026-01-09" })];
  assert.deepEqual(entries(excluded), []);
  assert.deepEqual(events(excluded).map(e => e.kind), ["expiry"]);
});

test("匿名日历只有到期，过期、当日到期和已删除的历史付款分开处理", () => {
  const publicEvents = subscriptionEvents([{ ...item, endDate: today }, { ...item, id: "b", endDate: "2025-12-31" }], today);
  assert.ok(publicEvents.every(e => e.kind === "expiry" && !e.alias && !("payment" in e) && !("item" in e)));
  assert.deepEqual(publicEvents.map(e => e.kind === "expiry" && e.expired), [true, false]);
  const retained = subscriptionEvents([], today, { logs: [renewal] });
  assert.deepEqual(retained.map(e => e.kind), ["renewal"]);
  assert.equal(reportEntries([renewal], [], today).confirmed[0].deleted, true);
});

test("按 paidOn 和历史分类、汇率分桶，缺汇率保留原币与笔数，跨年环比不漏上月", () => {
  const usd = { ...base, originalAmount: 10, currency: "USD" as const, amount: 71, rate: 7.1 };
  const rows = [base, next, usd, { ...usd, amount: null, rate: null, paidOn: today }];
  const result = paymentOverview(rows, today, "2026-01");
  assert.deepEqual([result.previousMonth?.amount, result.summary.amount, result.summary.missingRates], [140, 89, 1]);
  assert.equal(paymentOverview(rows, "2026-03-01", "2026").average, 89 / 3);
  const { categories, currencies } = distributions(rows);
  assert.equal(categories[0].id, "影音娱乐");
  assert.equal(categories[0].amount, 229);
  const group = currencies.find(c => c.id === "USD")!;
  assert.deepEqual([group.original, group.amount, group.count, group.missingRates], [20, 71, 2, 1]);
});

test("历史年按全年计算，当月按已过天数计算，比较基准不混入明细", () => {
  const last = { ...next, paidOn: "2025-01-08", amount: 29 };
  const rows = [base, next, last];
  const annual = paymentOverview(rows, today, "2025");
  assert.deepEqual(annual.summary.rows, [base, last]);
  assert.equal(annual.average, 98 / 12);
  const month = paymentOverview(rows, today, "2026-01");
  assert.deepEqual(month.summary.rows, [next]);
  assert.deepEqual([month.average, month.previousMonth?.amount, month.previousYear?.amount], [89 / 8, 69, 29]);
  assert.equal(paymentOverview(rows, today, "").elapsed, 13);
});

test("缺汇率不稀释均价，区分无付款、全缺汇率与真实零金额", () => {
  const missing = { ...base, rate: null, amount: null };
  assert.equal(paymentOverview([missing, next], today, "").perPayment, next.amount);
  const historical = paymentOverview([missing, next], today, "2025-12");
  assert.deepEqual([historical.summary.count, historical.summary.missingRates, historical.average, historical.perPayment],
    [1, 1, null, null]);
  const empty = paymentOverview([missing, next], today, "2025-11");
  assert.deepEqual([empty.summary.count, empty.average, empty.perPayment], [0, null, null]);
  assert.equal(paymentOverview([{ ...base, amount: 0 }], today, "").perPayment, 0);
});

test("按月趋势仅含当月自然日，闰日、历史分类和缺汇率笔数正确", () => {
  const leap = { ...base, paidOn: "2024-02-29", amount: null, rate: null };
  const rows = [base, leap, { ...leap, category: "其他服务" }, { ...next, paidOn: "2024-03-01" }];
  const buckets = paymentTrend(rows, [], "2024-02", base.category);
  assert.equal(buckets.length, 29);
  assert.equal(buckets[0].key, "2024-02-01");
  assert.deepEqual(buckets.flatMap(b => b.rows), [leap]);
  assert.equal(buckets[28].missingRates, 1);
  assert.equal(paymentTrend(rows, [], "2025-02", "").length, 28);
  assert.equal(paymentTrend(rows, [], "2025-12", "")[30].key, "2025-12-31");
});

test("按分类查看 12 个月和历年，空档保持零笔", () => {
  const rows = [base, next, { ...next, category: "购物电商" }];
  const years = ["2024", "2025", "2026"];
  const monthly = paymentTrend(rows, years, "2026", "影音娱乐");
  assert.equal(monthly.length, 12);
  assert.deepEqual(monthly.slice(0, 2).map(b => b.count), [1, 0]);
  assert.deepEqual(paymentTrend(rows, years, "", "").map(b => b.amount), [0, 69, 178]);
});

test("品牌合并保留账号明细，重叠区间、相接区间和断档去重", () => {
  const rows = [base, next, { ...base, subscriptionId: "b", alias: "备用", label: "netflix" }];
  const merged = memberRanking(rows, true);
  assert.equal(merged.length, 1);
  assert.deepEqual([merged[0].days, merged[0].accounts, merged[0].amount], [59, 2, 227]);
  assert.deepEqual(memberRanking(rows, false).map(r => r.label), ["Netflix · 家庭", "netflix · 备用"]);
  assert.equal(coveredDays([base, { ...next, startDate: "2026-02-27" }]), 32);
});

function interval(startDate: string, endDate: string, originalAmount = 10): ReportEntry {
  return { ...base, startDate, endDate, originalAmount };
}
test("自然月含月末回弹与闰年，不按固定 30 天判断", () => {
  const feb = interval("2024-01-31", "2024-02-29"), mar = interval("2024-02-29", "2024-03-31", 12);
  const rows = [feb, mar, interval("2024-02-29", "2025-02-28"), interval("2024-03-31", "2024-06-30"),
    interval("2024-03-31", "2024-04-29")];
  assert.deepEqual(rows.map(paymentCycle), ["monthly", "monthly", "yearly", "quarterly", "custom"]);
  assert.equal(priceChanges([mar, feb]).length, 1);
  assert.equal(priceChanges([interval("2024-01-29", "2024-02-29"), mar]).length, 0);
});

test("不把币种、汇率、不同套餐或账号、账期长度及非连续价格差当作调价", () => {
  for (const changed of [{ subscriptionId: "b" }, { currency: "USD" as const }, { plan: "其他" },
    { originalAmount: 69, amount: 420, rate: 6 }, { endDate: "2026-04-30" }, { startDate: "2026-02-01" }]) {
    assert.equal(priceChanges([base, { ...next, ...changed }]).length, 0);
  }
  const week = interval("2026-01-01", "2026-01-08");
  assert.equal(priceChanges([week, interval("2026-01-08", "2026-01-16", 11)]).length, 0);
  assert.equal(priceChanges([week, interval("2026-01-08", "2026-01-15", 11)]).length, 1);
  assert.equal(priceChanges([{ ...base, plan: "" }, { ...next, plan: "" }]).length, 0);
});
