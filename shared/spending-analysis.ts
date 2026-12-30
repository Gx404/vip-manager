import { matchBrand } from "./brands.ts";
import type { ReportEntry } from "./report-entries.ts";
import { dateNumber, shiftDate, type Subscription } from "./subscriptions.ts";

export function totals(rows: ReportEntry[]) {
  let amount = 0, missingRates = 0;
  for (const row of rows) {
    if (row.amount === null) missingRates++;
    else amount += row.amount;
  }
  return { amount, missingRates, count: rows.length, rows };
}
export type Totals = ReturnType<typeof totals>;

function groups<K extends string>(rows: ReportEntry[], key: (row: ReportEntry) => K) {
  const map = new Map<K, ReportEntry[]>();
  for (const row of rows) {
    const id = key(row);
    if (!map.has(id)) map.set(id, []);
    map.get(id)!.push(row);
  }
  return [...map].map(([id, entries]) => ({ id, ...totals(entries) }))
    .sort((a, b) => b.amount - a.amount || b.count - a.count);
}

const monthIndex = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
const day = (date: string) => Number(date.slice(8));

function daysInMonth(month: string) {
  return new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
}

// 仅比较基准可跨范围。统计卡片、图表和明细共用 summary.rows。
export function paymentOverview(rows: ReportEntry[], today: string, range: string) {
  const period = (key: string) => totals(rows.filter(r => r.paidOn.startsWith(key)));
  const summary = period(range);
  const monthly = range.length === 7;
  const first = summary.rows.reduce((date, row) => row.paidOn < date ? row.paidOn : date, today);
  const elapsed = monthly ? (today.startsWith(range) ? day(today) : daysInMonth(range))
    : !range ? monthIndex(today) - monthIndex(first) + 1
    : today.startsWith(range) ? Number(today.slice(5, 7)) : 12;
  const converted = summary.count - summary.missingRates;
  return {
    summary, elapsed,
    average: converted ? summary.amount / elapsed : null,
    perPayment: converted ? summary.amount / converted : null,
    previousMonth: monthly ? period(shiftDate(range + "-01", -1).slice(0, 7)) : null,
    previousYear: range ? period(String(Number(range.slice(0, 4)) - 1) + range.slice(4)) : null,
  };
}

export function paymentTrend(rows: ReportEntry[], years: string[], range: string, category: string) {
  const keys = range ? Array.from({ length: range.length === 7 ? daysInMonth(range) : 12 },
    (_, i) => range + "-" + String(i + 1).padStart(2, "0")) : years;
  const map = new Map(keys.map(key => [key, [] as ReportEntry[]]));
  const length = range ? range.length + 3 : 4;
  for (const row of rows) {
    if (!category || row.category === category) map.get(row.paidOn.slice(0, length))?.push(row);
  }
  return [...map].map(([key, entries]) => ({ key, ...totals(entries) }));
}

// 账期为左闭右开区间。合并品牌后，同一天有多个账号在订也只计一天。
export function coveredDays(rows: ReportEntry[]) {
  let days = 0, end = -Infinity;
  for (const row of [...rows].sort((a, b) => a.startDate.localeCompare(b.startDate))) {
    const until = dateNumber(row.endDate);
    days += Math.max(0, until - Math.max(end, dateNumber(row.startDate)));
    end = Math.max(end, until);
  }
  return days;
}

export function memberRanking(rows: ReportEntry[], merged: boolean) {
  const accounts = groups(rows, r => r.subscriptionId);
  const names = new Map(accounts.map(group => {
    const last = group.rows.reduce((a, b) => a.startDate > b.startDate ? a : b);
    return [group.id, last.label];
  }));
  function brand(id: string) {
    const name = names.get(id)!;
    return matchBrand(name)?.key ?? "name:" + name.normalize("NFKC").trim().toLowerCase();
  }
  const ranked = merged ? groups(rows, r => brand(r.subscriptionId)) : accounts;
  return ranked.map(group => {
    const first = group.rows[0];
    const name = names.get(first.subscriptionId)!;
    const count = new Set(group.rows.map(r => r.subscriptionId)).size;
    const label = merged ? matchBrand(name)?.label ?? name :
      [name, first.alias, first.deleted && "已删除", !first.alias && first.subscriptionId.slice(0, 6)].filter(Boolean).join(" · ");
    return { ...group, name, label, accounts: count, days: coveredDays(group.rows) };
  });
}

// 短月截断后，下个自然月可以回到原锚点，例如 1/31 → 2/28 → 3/31。
function fitsAnchor(date: string, anchor: number) {
  return day(date) === anchor || (day(date) < anchor && day(shiftDate(date, 1)) === 1);
}
export function paymentCycle({ startDate, endDate }: ReportEntry): Subscription["cycle"] {
  const months = monthIndex(endDate) - monthIndex(startDate);
  const anchor = Math.max(day(startDate), day(endDate));
  if (!fitsAnchor(startDate, anchor) || !fitsAnchor(endDate, anchor)) return "custom";
  return months === 1 ? "monthly" : months === 3 ? "quarterly" : months === 12 ? "yearly" : "custom";
}

function comparable(a: ReportEntry, b: ReportEntry) {
  if (!a.plan.trim() || a.plan !== b.plan || a.currency !== b.currency || a.endDate !== b.startDate) return false;
  const cycle = paymentCycle(a);
  if (cycle !== paymentCycle(b)) return false;
  if (cycle === "custom") {
    return dateNumber(a.endDate) - dateNumber(a.startDate) === dateNumber(b.endDate) - dateNumber(b.startDate);
  }
  const dates = [a.startDate, a.endDate, b.endDate];
  const anchor = Math.max(...dates.map(day));
  return dates.every(date => fitsAnchor(date, anchor));
}

export function priceChanges(rows: ReportEntry[]) {
  const changes: { before: ReportEntry; after: ReportEntry }[] = [];
  for (const account of groups(rows, r => r.subscriptionId)) {
    const ordered = [...account.rows].sort((a, b) => a.startDate.localeCompare(b.startDate));
    for (let i = 1; i < ordered.length; i++) {
      const before = ordered[i - 1], after = ordered[i];
      if (comparable(before, after) && before.originalAmount !== after.originalAmount) changes.push({ before, after });
    }
  }
  return changes.sort((a, b) => b.after.paidOn.localeCompare(a.after.paidOn));
}

export function distributions(rows: ReportEntry[]) {
  return {
    categories: groups(rows, r => r.category),
    currencies: groups(rows, r => r.currency).map(group => ({
      ...group, original: group.rows.reduce((sum, row) => sum + row.originalAmount, 0),
    })),
    cycles: groups(rows, paymentCycle),
  };
}
