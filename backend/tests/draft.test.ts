import assert from "node:assert/strict";
import { test } from "node:test";
import { linkedEndDate, updateDraftPeriod, membershipTemplates } from "../../frontend/src/lib/dashboard-helpers.ts";
import { applyTemplate, blankDraft, hasDraftChanges } from "../../frontend/src/lib/subscription-draft.ts";
import { reportRanges } from "../../frontend/src/lib/spending-overview.ts";
import { categories, type Subscription } from "../../shared/subscriptions.ts";
import { inferCategory, matchBrand } from "../../shared/brands.ts";

test("draft dates link at month-end, leap years and custom intervals, preserving manually edited dates", () => {
  const draft = { startDate:"2026-01-31", endDate:"2026-02-28", cycle:"monthly" as Subscription["cycle"], customDays:"30" };
  assert.equal(updateDraftPeriod(draft,{startDate:"2026-03-31"},true).endDate,"2026-04-30");
  assert.equal(updateDraftPeriod(draft,{cycle:"quarterly"},true).endDate,"2026-04-30");
  assert.equal(updateDraftPeriod(draft,{startDate:"2028-02-29",cycle:"yearly"},true).endDate,"2029-02-28");
  assert.equal(updateDraftPeriod(draft,{cycle:"custom",customDays:"5"},true).endDate,"2026-02-05");
  assert.equal(updateDraftPeriod(draft,{cycle:"yearly"},false).endDate,draft.endDate);
  assert.equal(updateDraftPeriod(draft,{startDate:""},true).endDate,draft.endDate);
  assert.equal(linkedEndDate("2026-02-30","monthly",30),null);
  assert.equal(linkedEndDate("2200-12-31","monthly",30),null);
  assert.equal(linkedEndDate("2026-01-31","custom",0),null);
  assert.equal(linkedEndDate("2026-01-31","custom",1.5),null);
});

test("all VIP templates have local brand icons, existing categories and no fabricated prices", () => {
  assert.equal(membershipTemplates.length,5);
  for (const template of membershipTemplates) {
    assert.ok(categories.some(category => category === template.category));
    assert.ok(matchBrand(template.name));
    assert.match(template.color,/^#[a-f0-9]{6}$/);
    assert.equal("amount" in template,false);
  }
});

test("百度网盘清空后再选普通品牌，自动套餐、周期、价格与到期日回到默认值", () => {
  const initial = blankDraft("2028-01-31");
  const baidu = applyTemplate(initial, "百度网盘", {}, true);
  assert.deepEqual([baidu.plan, baidu.cycle, baidu.endDate], ["SVIP", "yearly", "2029-01-31"]);
  const empty = applyTemplate({ ...baidu, amount: "88", currency: "USD", fxRateToCny: "7" }, "", {}, true);
  assert.deepEqual({ ...empty, ratePending: undefined }, { ...initial, ratePending: undefined });
  const gemini = applyTemplate(empty, "Gemini", {}, true);
  assert.deepEqual([gemini.plan, gemini.endDate, inferCategory(gemini.name, gemini.plan)], ["", "2028-02-29", "AI 工具"]);
  assert.equal(applyTemplate(baidu, "ChatGPT Plus", {}, true).plan, "Plus");
});

test("手改字段独立保护，自动周期仍联动，手动到期日不被覆盖", () => {
  const draft = { ...blankDraft("2026-05-01"), plan: "", currency: "HKD" as const, amount: "99", category: "办公效率" };
  const manual = { plan: true, currency: true, amount: true, category: true };
  const next = applyTemplate(draft, "百度网盘", manual, true);
  assert.deepEqual([next.plan, next.amount, next.currency, next.category, next.endDate], ["", "99", "HKD", "办公效率", "2027-05-01"]);
  const custom = applyTemplate({ ...next, cycle: "custom", customDays: "45" }, "ChatGPT Plus",
    { cycle: true, customDays: true, amount: true }, true);
  assert.deepEqual([custom.plan, custom.amount, custom.currency, custom.endDate], ["Plus", "99", "CNY", "2026-06-15"]);
  assert.equal(applyTemplate(next, "Gemini", manual, false).endDate, next.endDate);
});

test("未来开通仅联动到期日，默认首付和自选付款日、报价日均保持不变", () => {
  const draft = blankDraft("2026-12-28");
  for (const paidOn of [draft.purchaseDate, "2026-11-25"]) {
    const next = updateDraftPeriod({ ...draft, purchaseDate: paidOn, fxRateDate: paidOn }, { startDate: "2027-01-31" }, true);
    assert.deepEqual([next.endDate, next.purchaseDate, next.fxRateDate], ["2027-02-28", paidOn, paidOn]);
  }
});

test("统计周期按月、年、全部排列，并保留所选月份与年份", () => {
  assert.deepEqual(reportRanges("2025-03"), [
    { label: "月度统计", value: "2025-03" },
    { label: "年度统计", value: "2025" },
    { label: "全部记录", value: "" },
  ]);
});

test("详情有编辑时阻止续费，恢复原值或仅自动补齐汇率不阻止", () => {
  const draft = blankDraft("2026-12-28");
  const changed = { ...draft, amount: "12" };
  assert.ok(hasDraftChanges(changed, draft));
  assert.ok(hasDraftChanges({ ...draft, alias: "新别名" }, draft));
  assert.equal(hasDraftChanges({ ...changed, amount: draft.amount, ratePending: false }, draft), false);
});
