import { brands, matchBrand, normalizeName } from "../../../shared/brands.ts";
import type { RenewalLog } from "../../../shared/renewals.ts";
import { initialPaymentNote } from "../../../shared/subscription-calendar.ts";
import { membershipTemplates } from "./dashboard-helpers.ts";

type Account = { id: string; name: string };
const limit = 5;
const defaults = membershipTemplates.map(t => t.name);

function brandKey(name: string) {
  return matchBrand(name)?.key ?? "custom:" + name.normalize("NFKC").trim().toLowerCase();
}

function distinct(items: Account[]) {
  const seen = new Set<string>();
  const result: Account[] = [];
  for (const item of items) {
    const key = brandKey(item.name);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
    if (result.length === limit) break;
  }
  return result;
}

function byId(items: Account[], ids: string[]) {
  const accounts = new Map(items.map(item => [item.id, item]));
  return ids.flatMap(id => accounts.get(id) ?? []);
}

export function recentBrands(items: Account[], ids: string[], logs: RenewalLog[]) {
  if (!items.length) return logs.length ? [] : defaults;
  const created = new Map<string, number>();
  for (const log of logs) {
    // 续费和后补流水不能证明添加时间。修改过付款时查看最初的备注。
    const p = log.payment;
    if (log.undoneAt || log.kind !== "manual" || p?.source !== "backfill" ||
        (p.corrections?.[0]?.previous.note ?? p.note) !== initialPaymentNote ||
        log.previousStartDate !== log.newStartDate || log.previousEndDate !== log.newEndDate) continue;
    const time = Date.parse(log.createdAt);
    if (Number.isFinite(time)) created.set(log.subscriptionId, Math.min(created.get(log.subscriptionId) ?? time, time));
  }
  // 缺少创建证据时只用稳定 ID 补位，不受账期、编辑和服务端列表顺序影响。
  const history = [...items].sort((a, b) =>
    (created.get(b.id) ?? 0) - (created.get(a.id) ?? 0) || a.id.localeCompare(b.id));
  return distinct([...byId(items, ids), ...history]).map(item => matchBrand(item.name)?.label ?? item.name);
}

export function readRecentIds(userId: number | undefined) {
  if (!userId) return [];
  try {
    const ids: unknown = JSON.parse(localStorage.getItem("membership-recent:" + userId) ?? "[]");
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string").slice(0, limit) : [];
  } catch {
    return [];
  }
}

export function rememberCreation(userId: number | undefined, item: Account, items: Account[], ids: string[]) {
  const next = distinct([item, ...byId(items, ids)]).map(account => account.id);
  if (userId) {
    try {
      localStorage.setItem("membership-recent:" + userId, JSON.stringify(next));
    } catch {
      // 禁用存储时只在当前登录页面维护顺序。
    }
  }
  return next;
}

export function searchBrands(input: string) {
  const query = normalizeName(input);
  if (!query) return [];
  const matches = (s: string) => normalizeName(s).includes(query);
  const names = new Map<string, string>();
  for (const name of defaults.filter(matches)) names.set(brandKey(name), name);
  for (const brand of brands) {
    if (!names.has(brand.key) && [brand.label, ...brand.aliases].some(matches)) names.set(brand.key, brand.label);
  }
  return [...names.values()];
}
