import { money } from "../../shared/currency.ts";
import { resolveAppTitle } from "../../shared/display-settings.ts";
import { cycles, type Subscription } from "../../shared/subscriptions.ts";

export type Reminder = { item: Subscription; days: number; advanced?: boolean };
export type ReminderContent = { subject: string; html: string; text: string };

const html = (value: unknown) => String(value).replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char] ?? char));
const line = (value: string) => value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
const urgency = (days: number) => days < 0 ? "已逾期 " + -days + " 天" : days === 0 ? "今日到期" : days === 1 ? "明天到期" : days + " 天后到期";
const cadence = (item: Subscription) => item.cycle === "custom" ? "每 " + item.customDays + " 天" : cycles[item.cycle];
const mode = (item: Subscription) => item.autoRenew ? "自动续费" : "手动续费";
const shade = (days: number) => days < 1 ? ["#991f32", "#fff0f2"] : days <= 3 ? ["#8b430c", "#fff4dc"] : ["#214f9c", "#edf4ff"];
const cleanName = (item: Subscription) => [line(item.name), line(item.alias ?? "")].filter(Boolean).join(" · ");
const price = (item: Subscription) => money(item.amount, item.currency);

function ordered(reminders: Reminder[]) {
  return [...reminders].sort((a, b) => a.days - b.days || a.item.endDate.localeCompare(b.item.endDate));
}

function title(reminders: Reminder[], test: boolean, appTitle: string) {
  const first = reminders[0];
  const start = (test ? "[测试] " : "") + "【" + appTitle + "】";
  if (reminders.length === 1) return start + cleanName(first.item) + " " + urgency(first.days) + " · " + price(first.item);
  const todays = reminders.filter(({ days }) => days === 0).length;
  const overdue = reminders.filter(({ days }) => days < 0).length;
  const lead = overdue ? "逾期 " + overdue + " 项" : todays ? "今日到期 " + todays + " 项" : "最近 " + urgency(first.days);
  return start + lead + "（" + cleanName(first.item) + " 等共 " + reminders.length + " 项）";
}

function itemMarkup({ item, days, advanced }: Reminder) {
  const [ink, wash] = shade(days);
  const plan = item.plan ? " · " + html(line(item.plan)) : "";
  const detail = advanced ? "原账期今日结束，会员看板已进入下一期。" : "";
  return "" +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #dce5f2;border-radius:10px;background:#ffffff;">' +
    '<tr><td style="padding:15px 16px 16px;">' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>' +
    '<td valign="top" style="font-size:16px;line-height:24px;color:#18293e;font-weight:700;">' +
    '<span style="color:#48586e;" aria-hidden="true">&#9632;</span>&nbsp;' + html(cleanName(item)) +
    '<span style="font-size:13px;font-weight:400;color:#48586e;">' + plan + "</span></td>" +
    '<td align="right" valign="top" style="padding-left:8px;white-space:nowrap;">' +
    '<span style="display:inline-block;padding:3px 7px;background:' + wash + ';color:' + ink +
    ';border-radius:4px;font-size:12px;line-height:18px;font-weight:700;">' + html(urgency(days)) + "</span></td></tr></table>" +
    '<p style="margin:10px 0 4px;font-size:23px;line-height:31px;color:#142b50;font-weight:700;">' + html(price(item)) +
    '<span style="font-weight:400;font-size:13px;color:#48586e;">&nbsp;/&nbsp;' + html(cadence(item)) + "</span></p>" +
    '<p style="margin:0;color:#425469;font-size:13px;line-height:22px;">' + html(item.endDate) + " 到期 · " +
    html(line(item.category)) + " · " + mode(item) + "</p>" +
    (detail ? '<p style="margin:5px 0 0;color:#48586e;font-size:13px;line-height:21px;">' + detail + "</p>" : "") +
    "</td></tr></table>";
}

export function renderReminder(input: Reminder[], date: string, zone: string, origin: string, options: { test?: boolean; sample?: boolean; appTitle?: string } = {}): ReminderContent {
  const items = ordered(input);
  if (!items.length) throw new Error("A reminder needs at least one subscription");
  const test = Boolean(options.test);
  const manual = items.filter(({ item }) => !item.autoRenew).length;
  const auto = items.length - manual;
  const totals = new Map<Subscription["currency"], number>();
  for (const { item } of items) totals.set(item.currency, (totals.get(item.currency) ?? 0) + Math.round(item.amount * 100));
  const amounts = Array.from(totals, ([currency, cents]) => currency + " " + money(cents / 100, currency)).join(" · ");
  const appTitle = resolveAppTitle(options.appTitle);
  const subject = title(items, test, appTitle);
  const intro = items.length + " 项待关注 · 需手动续费 " + manual + " 项 · 自动续费 " + auto + " 项";
  const sample = options.sample ? "预览样例，日期按示例场景显示。" : "";
  const preheader = (test ? "测试邮件。 " : "") + intro + "。最近：" + cleanName(items[0].item) + " " + urgency(items[0].days);
  const notice = "这是一封账期提醒，实际扣款以订阅平台为准。";
  const button = "打开会员看板";
  const safeLink = html(origin + "/");
  const cardRows = items.map(item => '<tr><td style="padding:0 0 10px;">' + itemMarkup(item) + "</td></tr>").join("");
  const document = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
    '<body style="margin:0;padding:0;background:#edf1f6;color:#18293e;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Microsoft YaHei,Arial,sans-serif;">' +
    '<div style="display:none!important;visibility:hidden;mso-hide:all;height:0;width:0;overflow:hidden;opacity:0;color:transparent;">' + html(preheader) + "</div>" +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#edf1f6"><tr><td align="center" style="padding:14px 10px;">' +
    '<!--[if mso]><table role="presentation" width="600" align="center"><tr><td><![endif]-->' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;text-align:left;">' +
    '<tr><td bgcolor="#162e51" style="padding:19px 17px 18px;background:#162e51;color:#ffffff;border-radius:11px 11px 0 0;">' +
    '<p style="margin:0;color:#c6d8f4;font-size:13px;line-height:20px;">' + html(appTitle) + '</p>' +
    '<h1 style="margin:5px 0 0;color:#ffffff;font-size:25px;line-height:34px;font-weight:700;">' + (test ? "续费提醒 · 测试" : "续费提醒") + "</h1>" +
    '<p style="margin:6px 0 0;color:#edf4ff;font-size:13px;line-height:21px;">检查日期 ' + html(date) + " · " + html(zone) + "</p></td></tr>" +
    '<tr><td bgcolor="#ffffff" style="padding:14px 17px 15px;background:#ffffff;border-radius:0 0 10px 10px;">' +
    '<p style="margin:0;color:#213a5d;font-size:15px;line-height:25px;font-weight:700;">' + html(intro) + "</p>" +
    '<p style="margin:2px 0 0;color:#425469;font-size:13px;line-height:22px;">按原币汇总 ' + html(amounts) + "</p>" +
    (sample ? '<p style="margin:4px 0 0;color:#8b430c;font-size:13px;line-height:21px;">' + html(sample) + "</p>" : "") +
    '</td></tr><tr><td height="12" style="font-size:0;line-height:0;">&nbsp;</td></tr>' + cardRows +
    '<tr><td style="padding:5px 2px 12px;"><table role="presentation" cellspacing="0" cellpadding="0"><tr>' +
    '<td bgcolor="#2455a3" style="border-radius:7px;background:#2455a3;mso-padding-alt:11px 15px;">' +
    '<a href="' + safeLink + '" style="display:inline-block;color:#ffffff;text-decoration:none;padding:11px 15px;font-weight:700;font-size:14px;line-height:20px;">' +
    html(button) + "</a></td></tr></table>" +
    '<p style="margin:10px 0 0;color:#48586e;font-size:12px;line-height:20px;">' + html(notice) + "</p></td></tr>" +
    "</table><!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>";
  const text = [appTitle + (test ? " · 续费提醒测试" : " · 续费提醒"), sample, date + "（" + zone + "）", intro,
    "按原币汇总 " + amounts, "", ...items.flatMap(({ item, days, advanced }) => [
      "• " + cleanName(item) + (item.plan ? "（" + line(item.plan) + "）" : ""),
      "  " + item.endDate + " · " + urgency(days) + " · " + line(item.category),
      "  " + price(item) + " / " + cadence(item) + " · " + mode(item),
      ...(advanced ? ["  原账期今日结束，会员看板已进入下一期。"] : []), "",
    ]), notice, button + " " + origin + "/"].filter((value, i) => value || i !== 1).join("\n");
  return { subject, text, html: document };
}

type BarkRenewalSummary = { count: number; totalCents: number };

function cnyCents(item: Subscription): number | null {
  if (!item.currency || item.currency === "CNY") return Math.round(item.amount * 100);
  const rate = item.fxRateToCny;
  if (item.ratePending || typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0) return null;
  return Math.round(item.amount * rate * 100);
}

function barkAmount(item: Subscription) {
  const original = money(item.amount, item.currency);
  const converted = cnyCents(item);
  return item.currency && item.currency !== "CNY" && converted !== null
    ? original + "（约 " + money(converted / 100) + "）"
    : original;
}

export function barkReminder(input: Reminder[], test = false, upcoming?: BarkRenewalSummary) {
  const items = ordered(input);
  if (!items.length) throw new Error("A reminder needs at least one subscription");
  const field = (value: string) => line(value).replace(/\bhttps?:\/\/\S+|\bwww\.\S+/gi, "").replace(/\s+/g, " ").trim();
  const name = (item: Subscription) => [field(item.name) || "订阅", field(item.alias ?? "")].filter(Boolean).join(" · ");
  const testLabel = test ? "（测试预览）" : "";

  if (items.length === 1) {
    const { item, days } = items[0];
    const due = days > 0 ? days + " 天后到期" : days === 0 ? "今日到期" : "已逾期 " + -days + " 天";
    const plan = field(item.plan);
    const details = [
      plan ? "套餐：" + plan + "（" + cadence(item) + "）" : "周期：" + cadence(item),
      "金额：" + barkAmount(item),
      "到期：" + item.endDate,
      "续费：" + (item.autoRenew ? "将自动扣款，不续请提前关闭" : "需手动续费"),
    ].join("\n");
    const note = Array.from(field(item.note ?? ""));
    const context = [
      note.length ? "备注：" + note.slice(0, 60).join("") + (note.length > 60 ? "…" : "") : "",
      upcoming && upcoming.count > 0
        ? "未来 7 天共 " + upcoming.count + " 项待续费，合计约 " + money(upcoming.totalCents / 100)
        : "",
      testLabel,
    ].filter(Boolean).join("\n");
    return {
      title: name(item) + " · " + due,
      subtitle: "",
      body: [details, context].filter(Boolean).join("\n\n"),
    };
  }

  const converted = items.map(({ item }) => cnyCents(item)).filter((amount): amount is number => amount !== null);
  const total = converted.reduce((sum, amount) => sum + amount, 0);
  const manual = items.filter(({ item }) => !item.autoRenew).length;
  const totalLine = converted.length === items.length
    ? "本期预计人民币总计约 " + money(total / 100)
    : converted.length
      ? "本期已折算 " + converted.length + " 项，约 " + money(total / 100)
      : "本期人民币总计待补汇率";
  const footer = [totalLine, "手动续费 " + manual + " 项，自动扣款 " + (items.length - manual) + " 项", testLabel]
    .filter(Boolean).join("\n");

  const details: string[] = [];
  let bodyBytes = Buffer.byteLength(footer) + 40;
  for (const { item, days } of items) {
    const due = days > 0 ? "剩 " + days + " 天" : days === 0 ? "今日到期" : "已逾期 " + -days + " 天";
    const detail = "• " + name(item) + "（" + due + "）\n  " + barkAmount(item) +
      "，" + (item.autoRenew ? "自动扣款" : "手动续费");
    const bytes = Buffer.byteLength(detail) + 1;
    if (bodyBytes + bytes > 2800) break;
    details.push(detail);
    bodyBytes += bytes;
  }
  if (items.length > details.length) details.push("另 " + (items.length - details.length) + " 项");
  return {
    title: items.length + " 项会员即将到期",
    subtitle: "",
    body: details.join("\n") + "\n\n" + footer,
  };
}
