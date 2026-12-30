import assert from "node:assert/strict";
import { test } from "node:test";
import { brands, matchBrand } from "../../shared/brands.ts";
import type { RenewalLog } from "../../shared/renewals.ts";
import { initialPaymentNote } from "../../shared/subscription-calendar.ts";
import { recentBrands, rememberCreation, searchBrands } from "../../frontend/src/lib/brand-history.ts";
import { clampDate, firstDate, lastDate, monthDays, moveDay, moveMonth, parseDateInput } from "../../frontend/src/lib/date-picker.ts";

const items = ["百度云", "Gemini", "自定义会员", "Netflix", "百度网盘", "Claude", "Spotify", "我的订阅"].map(
  (name, i) => ({ name, id: String(i), alias: "账号" + i }),
);

function receipt(id: string, day: string, note = initialPaymentNote): RenewalLog {
  const startDate = "2026-01-01", endDate = "2026-02-01";
  const createdAt = "2026-01-" + day + "T00:00:00.000Z";
  return {
    id: id + day, subscriptionId: id, subscriptionName: items[Number(id)].name, kind: "manual",
    previousStartDate: startDate, previousEndDate: endDate, newStartDate: startDate, newEndDate: endDate,
    amount: 10, periods: 1, createdAt, undoneAt: null,
    payment: { startDate, endDate, paidOn: startDate, amount: 10, currency: "CNY", rate: 1, rateDate: startDate,
      category: "其他服务", plan: "", source: "backfill", confirmedAt: createdAt, voidedAt: null, note },
  };
}

test("只有无历史时提供默认五项，少量订阅不混入模板，已删账号不复现", () => {
  assert.equal(recentBrands([], [], []).length, 5);
  assert.deepEqual(recentBrands(items.slice(0, 2), ["gone", "1"], []), ["Gemini", "百度网盘"]);
  assert.deepEqual(recentBrands([], ["1"], [receipt("1", "12")]), []);
});

test("只保留最近五个品牌的 ID，别名、多账号、自定义名称合并", () => {
  let ids: string[] = [];
  for (const item of items) ids = rememberCreation(undefined, item, items, ids);
  assert.deepEqual(ids, ["7", "6", "5", "4", "3"]);
  const latest = { id: "8", name: " 百度云 " };
  const next = rememberCreation(undefined, latest, items, ids);
  assert.deepEqual(next, ["8", "7", "6", "5", "3"]);
  assert.deepEqual(recentBrands([...items, latest], next, []), ["百度网盘", "我的订阅", "Spotify", "Claude", "Netflix"]);
  assert.deepEqual(recentBrands([{id:"a",name:"ABC"}, {id:"b",name:"ａｂｃ "}], ["a","b"], []), ["ABC"]);
});

test("旧项仅按可确认的首次流水创建时间排序，改付款、补录和续费不重排", () => {
  const corrected = receipt("3", "15", "修改后的备注");
  corrected.payment!.corrections = [{ previous: { currency: "CNY", amount: 10, paidOn: "2026-01-01", note: initialPaymentNote },
    changedAt: "2026-01-28T00:00:00.000Z" }];
  const renewal = receipt("1", "30");
  renewal.payment!.source = "renewal";
  const logs = [receipt("5", "10"), receipt("6", "29", "普通补录"), renewal, corrected, receipt("0", "07")];
  const expected = ["我的订阅", "Netflix", "Claude", "百度网盘", "Gemini"];
  assert.deepEqual(recentBrands(items, ["7"], logs), expected);
  assert.deepEqual(recentBrands([...items].reverse(), ["7"], logs.reverse()), expected);
});

test("可检索全部内置品牌和别名，超出五条仍显示，自定义名称无强制匹配", () => {
  for (const brand of brands) {
    for (const term of [brand.label, ...brand.aliases]) {
      assert.ok(searchBrands(term).some(name => matchBrand(name)?.key === brand.key), term);
    }
  }
  assert.ok(searchBrands("a").length > 5);
  assert.deepEqual(searchBrands("Google Gemini"), ["Gemini"]);
  assert.deepEqual(searchBrands("自定义会费 99"), []);
});

test("手输支持数字、斜线和标准日期，拒绝溢出、非闰年和混合分隔符", () => {
  for (const value of ["20240229", "2024-02-29", "2024/02/29"]) assert.equal(parseDateInput(value), "2024-02-29");
  for (const value of ["", "2026-2-1", "2026-02-29", "2026-02/03", "2026-04-31", "2026-13-01", "20260100"]) {
    assert.equal(parseDateInput(value), null);
  }
  assert.equal(parseDateInput("202612", true), "2026-12-01");
  assert.equal(parseDateInput("2026-13", true), null);
});

test("日历翻月自动截断月末，跨年、世纪闰年与日期上下限正确", () => {
  assert.equal(monthDays("1900-02"), 28);
  assert.equal(monthDays("2000-02"), 29);
  assert.equal(moveMonth("2024-01-31", 1), "2024-02-29");
  assert.equal(moveMonth("2026-12-31", 1), "2027-01-31");
  assert.equal(moveMonth("2026-01-31", -1), "2025-12-31");
  assert.equal(clampDate("1899-12-31", firstDate, lastDate), firstDate);
  assert.equal(clampDate("2201-01-01", firstDate, lastDate), lastDate);
  assert.equal(clampDate("2027-01-01", firstDate, "2026-12-28"), "2026-12-28");
});

test("键盘按周、按月、按年移动，周一为起点", () => {
  const move = (key: string, shift = false) => moveDay("2024-02-29", key, shift);
  assert.equal(move("Home"), "2024-02-26");
  assert.equal(move("End"), "2024-03-03");
  assert.equal(move("ArrowRight"), "2024-03-01");
  assert.equal(move("ArrowUp"), "2024-02-22");
  assert.equal(move("PageUp"), "2024-01-29");
  assert.equal(move("PageDown", true), "2025-02-28");
  assert.equal(move("Tab"), null);
});
