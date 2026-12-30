import { randomUUID } from "node:crypto";
import { categories, cycles, palette } from "../shared/subscriptions.ts";
import { currencyCodes } from "../shared/currency.ts";

const object = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const string = maxLength => ({ type: "string", maxLength });
const choice = values => ({ type: "string", enum: values });
const integer = (minimum, maximum) => ({ type: "integer", minimum, maximum });
const date = { type: "string", format: "date", description: "YYYY-MM-DD" };
const id = { type: "string", format: "uuid" };
const target = { id, version: { ...integer(0, Number.MAX_SAFE_INTEGER), description: "从订阅列表读取的当前版本" } };
const paging = { offset: integer(0, 1000000), limit: { ...integer(1, 100), default: 25 } };
const amount = { type: "number", minimum: 0, maximum: 10000000, description: "原币金额，最多两位小数" };
const currency = choice(currencyCodes);
const note = string(500);
const payment = object({ amount, currency, paidOn: date, note }, ["amount", "currency", "paidOn"]);
const channel = choice(["email", "bark"]);
const confirm = { type: "boolean", description: "用户明确确认后传 true" };
const revision = { ...string(64), pattern: "^[a-f0-9]{64}$" };
const records = maxItems => ({ type: "array", items: { type: "object" }, maxItems });
const backup = object({
  application: choice(["vip-manager"]), formatVersion: integer(1, 4), exportedAt: string(64), currency: choice(["CNY"]),
  subscriptions: records(2000), renewalLogs: records(10000), billingFacts: records(10000),
}, ["application", "formatVersion", "exportedAt", "currency", "subscriptions", "renewalLogs"]);
const fields = {
  name: { ...string(60), minLength: 1 }, alias: string(24), plan: string(80), category: choice(categories),
  amount, currency, cycle: choice(Object.keys(cycles)), customDays: integer(1, 3650),
  startDate: date, endDate: date, reminderDays: integer(0, 365), autoRenew: { type: "boolean" },
  note, color: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" }, purchaseDate: date,
};
const compact = ({ id, version, name, alias, plan, category, amount, currency, cycle, customDays,
  startDate, endDate, autoRenew, reminderDays, note }) => ({
  id, version, name, alias, plan, category, amount, currency, cycle, customDays,
  startDate, endDate, autoRenew, reminderDays, note,
});
function page(items, { offset = 0, limit = 25 }) {
  return { total: items.length, offset, items: items.slice(offset, offset + limit) };
}

// 只在币种或购买日期变化时重建快照，普通编辑保留历史汇率。
function snapshot(item) {
  const purchaseDate = item.purchaseDate ?? item.startDate;
  return { ...item, purchaseDate, fxRateToCny: 1, fxRateSource: "manual", fxRateDate: purchaseDate,
    ratePending: item.currency !== "CNY" };
}

function requireConfirmation(value, field = "confirm") {
  if (value !== true) throw new ToolError(400, "未执行操作。请先取得用户明确确认，再传 " + field + "=true。");
}

// 只向客户端返回控制提醒所需的字段。地址、服务器和投递历史留在服务端。
function notificationView(channel, value) {
  const { enabled, timeZone, reminderHour, reminderMinute } = value;
  const common = { channel, enabled, timeZone, reminderHour, reminderMinute };
  if (channel === "bark") return { ...common, configured: value.configured, group: value.group };
  return { ...common, configured: value.passwordConfigured, editable: value.editable, revision: value.revision,
    lockedFields: value.lockedFields.filter(key => ["enabled", "reminderHour", "reminderMinute"].includes(key)) };
}

const definitions = [
  {
    name: "vip_dashboard", description: "查询今天、时区、订阅数和月度及年度人民币支出汇总。",
    inputSchema: object({}),
    async run(api) {
      const { today, timeZone, spending, items } = await api("dashboard");
      return { today, timeZone, subscriptions: items.length, spending };
    },
  },
  {
    name: "vip_list_subscriptions", description: "按名称或别名搜索订阅，返回 id、版本及账期。默认每页 25 条。",
    inputSchema: object({ query: string(80), ...paging }),
    async run(api, args) {
      const { items } = await api("subscriptions");
      const q = (args.query ?? "").toLowerCase();
      return page(items.filter(i => [i.name, i.alias ?? ""].some(s => s.toLowerCase().includes(q))).map(compact), args);
    },
  },
  {
    name: "vip_create_subscription",
    description: "新建订阅。默认人民币、月付、不自动续期。仅传 payment 时记首笔实付。可传固定 UUID 防重复创建。",
    inputSchema: object({ ...fields, id, payment }, ["name", "amount", "startDate", "endDate"]),
    async run(api, { payment, ...values }) {
      const item = snapshot({ id: randomUUID(), plan: "", category: "其他服务", currency: "CNY", cycle: "monthly",
        customDays: 30, reminderDays: 3, autoRenew: false, note: "", color: palette[0], ...values });
      const result = await api("subscriptions", { action: "create", item, payment });
      return { item: compact(result.item) };
    },
  },
  {
    name: "vip_update_subscription", description: "按 id 和版本修改订阅，只传需变更的字段。不会修改已付款金额。",
    inputSchema: object({ ...target, changes: { ...object(fields), minProperties: 1 } }, ["id", "version", "changes"]),
    async run(api, { id, version, changes }) {
      const current = (await api("subscriptions")).items.find(i => i.id === id);
      if (!current || current.version !== version) throw new ToolError(409, "订阅不存在或版本已变化，请重新查询。");
      let item = { ...current, ...changes };
      if (item.currency !== current.currency || item.purchaseDate !== current.purchaseDate) item = snapshot(item);
      const result = await api("subscriptions", { action: "update", id, version, item });
      return { item: compact(result.item) };
    },
  },
  {
    name: "vip_renew_subscription",
    description: "续费一期并登记实付，省略 payment 时按原价与今天记账。默认接原到期日，restart 从付款日重开。相同请求复用 requestId。",
    inputSchema: object({ ...target, requestId: id, renewalMode: choice(["continue", "restart"]), payment }, ["id", "version"]),
    async run(api, args) {
      const requestId = args.requestId ?? randomUUID();
      const { item, renewal } = await api("subscriptions", { action: "renew", renewalMode: "continue", ...args, requestId });
      return { item: compact(item), requestId, paymentId: renewal.id };
    },
  },
  {
    name: "vip_list_payments", description: "分页查询已付记录，可按订阅 UUID 筛选。排除未确认和作废记录。",
    inputSchema: object({ subscriptionId: id, ...paging }),
    async run(api, args) {
      const { logs } = await api("payments");
      return page(logs.filter(log => log.payment && !log.undoneAt && !log.payment.voidedAt &&
        (!args.subscriptionId || args.subscriptionId === log.subscriptionId))
        .map(({ id, subscriptionId, subscriptionName, payment: p }) => ({
          id, subscriptionId, subscriptionName, amount: p.amount, currency: p.currency,
          paidOn: p.paidOn, startDate: p.startDate, endDate: p.endDate, note: p.note,
        })), args);
    },
  },
  {
    name: "vip_add_payment", description: "补录一笔真实付款，不推进订阅。paidOn 不能晚于今天，重叠账期会跳过。",
    inputSchema: object({ subscriptionId: id, ...payment.properties, startDate: date, endDate: date },
      ["subscriptionId", "amount", "currency", "paidOn", "startDate", "endDate"]),
    async run(api, { subscriptionId, ...entry }) {
      const { added, skipped } = await api("payments/backfill", { subscriptionId, entries: [{ note: "", ...entry }] });
      return { added, skipped };
    },
  },
  {
    name: "vip_delete_subscription", description: "按 id 和版本删除订阅，保留已付历史。仅在明确要求删除时调用。",
    inputSchema: object(target, ["id", "version"]),
    async run(api, args) {
      const { id } = await api("subscriptions", { action: "delete", ...args, deleteMode: "keep-payments" });
      return { id, deleted: true };
    },
  },
  {
    name: "vip_get_notification_settings", description: "全部权限。查看 email 或 bark 的提醒开关、配置状态及提醒时间。",
    inputSchema: object({ channel }, ["channel"]),
    async run(api, { channel }) {
      const value = await api(channel === "email" ? "notifications/settings" : "notifications/bark");
      return notificationView(channel, value);
    },
  },
  {
    name: "vip_update_notification_settings",
    description: "全部权限。需 confirm=true。email 可改开关和提醒时分，须提供查询所得 expectedRevision。bark 可改开关和分组。不会发送测试通知。",
    inputSchema: object({ channel, expectedRevision: revision, confirm, changes: { ...object({
      enabled: { type: "boolean" }, reminderHour: integer(0, 23), reminderMinute: integer(0, 59), group: string(100),
    }), minProperties: 1 } }, ["channel", "changes", "confirm"]),
    async run(api, { channel, changes, expectedRevision, confirm }) {
      requireConfirmation(confirm);
      if (channel === "bark") {
        if (expectedRevision || "reminderHour" in changes || "reminderMinute" in changes) {
          throw new ToolError(400, "Bark 仅支持 enabled 和 group。");
        }
        const { enabled } = await api("notifications/bark");
        return notificationView(channel, await api("notifications/bark", { enabled, ...changes }));
      }
      if (!expectedRevision || "group" in changes) throw new ToolError(400, "邮件需提供 expectedRevision，仅支持开关和提醒时分。");
      const { enabled, host, port, username, from, to, reminderHour, reminderMinute } = await api("notifications/settings");
      const settings = { enabled, host, port, username, from, to, reminderHour, reminderMinute, ...changes };
      return notificationView(channel, await api("notifications/settings", { revision: expectedRevision, settings }));
    },
  },
  {
    name: "vip_export_backup", description: "全部权限。返回业务备份 JSON，含私人备注和流水，仅交给获授权客户端。不会写文件。",
    inputSchema: object({}),
    async run(api) {
      const data = await api("backup");
      if (!valid(backup, data)) throw new ToolError(502, "备份格式异常或超过可恢复规模。");
      return { backup: data };
    },
  },
  {
    name: "vip_preview_backup", description: "全部权限。校验备份并返回冲突、数量和当前 revision，不写入数据。",
    inputSchema: object({ backup }, ["backup"]),
    async run(api, { backup }) {
      return api("backup/preview", { backup });
    },
  },
  {
    name: "vip_import_backup",
    description: "全部权限。传入预览过的 backup 和 expectedRevision。merge 跳过已有记录。replace 覆盖当前业务数据，必须明确确认 confirmReplace=true。",
    inputSchema: object({ backup, mode: choice(["merge", "replace"]), expectedRevision: revision, confirmReplace: confirm },
      ["backup", "mode", "expectedRevision"]),
    async run(api, args) {
      if (args.mode === "replace") requireConfirmation(args.confirmReplace, "confirmReplace");
      return api("backup/import", args);
    },
  },
  {
    name: "vip_list_tokens", description: "全部权限。查询当前用户有效令牌的管理 ID、名称、权限和使用时间，不返回凭据。",
    inputSchema: object({}),
    async run(api) {
      const { items } = await api("tokens");
      return { items: items.map(({ id, name, scopes, createdAt, lastUsedAt }) => ({ id, name, scopes, createdAt, lastUsedAt })) };
    },
  },
  {
    name: "vip_revoke_token", description: "全部权限。按管理 ID 立即吊销令牌，须 confirm=true。吊销自身后将失去访问权限。",
    inputSchema: object({ id, confirm }, ["id", "confirm"]),
    async run(api, { id, confirm }) {
      requireConfirmation(confirm);
      return api("tokens/revoke", { id });
    },
  },
];

export class ToolError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// 网络层只发送工具声明的字段，避免调用方覆盖 action 或传入额外参数。
function valid(schema, value) {
  // 备份记录由后端现有迁移与校验逻辑逐项检查，保留旧格式兼容性。
  if (schema.type === "array") {
    return Array.isArray(value) && value.length <= schema.maxItems
      && value.every(item => item !== null && typeof item === "object" && !Array.isArray(item));
  }
  if (schema.type === "object") {
    return value !== null && typeof value === "object" && !Array.isArray(value)
      && Object.keys(value).length >= (schema.minProperties ?? 0)
      && schema.required.every(key => Object.hasOwn(value, key))
      && Object.keys(value).every(key => Object.hasOwn(schema.properties, key) && valid(schema.properties[key], value[key]));
  }
  if (schema.type === "string") {
    return typeof value === "string" && (!schema.enum || schema.enum.includes(value))
      && value.length >= (schema.minLength ?? 0) && value.length <= (schema.maxLength ?? 60)
      && (!schema.pattern || new RegExp(schema.pattern).test(value))
      && (schema.format !== "uuid" || /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value))
      && (schema.format !== "date" || /^\d{4}-\d{2}-\d{2}$/.test(value));
  }
  if (schema.type === "boolean") return typeof value === "boolean";
  return Number.isFinite(value) && (schema.type !== "integer" || Number.isInteger(value))
    && value >= schema.minimum && value <= schema.maximum;
}

export const tools = definitions.map(({ run, ...tool }) => tool);
export async function callTool(api, name, args = {}) {
  const tool = definitions.find(item => item.name === name);
  if (!tool || !valid(tool.inputSchema, args)) throw new ToolError(400, "工具名或参数无效，请检查 tools/list。");
  return tool.run(api, args);
}
