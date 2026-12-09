import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { openDatabase } from "../src/database.ts";
import { readConfig } from "../src/config.ts";
import { SubscriptionService } from "../src/subscriptions.ts";
import { EmailNotificationService } from "../src/notifications.ts";
import { BarkSettings, sendBark, type BarkMessage } from "../src/bark.ts";
import { MailDeliveryError, type MailMessage } from "../src/email.ts";
import { barkReminder, renderReminder } from "../src/reminder-content.ts";
import type { Subscription } from "../../shared/subscriptions.ts";

const sample = (changes: Partial<Subscription> = {}): Subscription => ({
  id: randomUUID(), name: "示例服务", plan: "标准", category: "云服务与网络", amount: 100, currency: "CNY",
  cycle: "monthly", customDays: 30, startDate: "2026-12-01", endDate: "2026-12-09",
  reminderDays: 7, autoRenew: false, note: "private note", color: "#269979", version: 0,
  purchaseDate: "2026-12-01", fxRateToCny: 1, fxRateDate: "2026-12-01", fxRateSource: "manual", ...changes,
});
const time = (date: string, hhmm = "04:00") => new Date(date + "T" + hhmm + ":00Z");

function fixture(t: import("node:test").TestContext) {
  const root = mkdtempSync(join(tmpdir(), "vip-notifications-"));
  const config = readConfig({
    PUBLIC_ORIGIN: "https://members.example.com", DATABASE_PATH: join(root, "memberships.sqlite"),
    EMAIL_CONFIG_FILE: join(root, "email-settings.json"), EMAIL_NOTIFICATIONS: "true", EMAIL_REMINDER_HOUR: "12",
    SMTP_USER: "user@example.com", SMTP_PASSWORD: "fake-test-password",
  });
  const db = openDatabase(config.databasePath);
  t.after(() => { db.close(); rmSync(root, { recursive: true, force: true }); });
  db.exec("INSERT INTO users VALUES(1,'fixture','test-hash',0),(2,'second','test-hash',0)");
  db.prepare("UPDATE reminder_rollout SET started_at=? WHERE id=1").run(time("2026-12-07").getTime());
  const subscriptions = new SubscriptionService(db, config.timeZone);
  const record = (changes?: Partial<Subscription>) => subscriptions.execute(1, { action: "create", item: sample(changes) }).item!;
  const settings = new BarkSettings(config);
  settings.save({ enabled: true, deviceKey: "fixture-key-only" });
  const emails: MailMessage[] = [], pushes: BarkMessage[] = [];
  const service = new EmailNotificationService(db, config, { send: async mail => { emails.push(mail); } },
    () => time("2026-12-08"), async push => { pushes.push(push); });
  return { db, config, subscriptions, record, service, emails, pushes, settings };
}

test("按账期和阶段去重，切换当天保留旧记录，后续补 1d 和 0d", async t => {
  const { db, record, service, emails, pushes } = fixture(t);
  const item = record();
  db.prepare("INSERT INTO bark_existing_periods VALUES(?,?,?)").run(1,item.id,item.endDate);
  db.prepare("INSERT INTO email_notification_deliveries(user_id,notification_key,channel,subscription_id,end_date,reminder_days,status,sent_at,created_at,updated_at) VALUES(1,?,'email',?,?,7,'sent',?,?,?)")
    .run(item.id+":"+item.endDate,item.id,item.endDate,time("2026-12-07").getTime(),1,1);
  assert.equal(await service.sendDueReminders(time("2026-12-07")),0);
  assert.equal(await service.sendDueReminders(time("2026-12-08","03:59")),0);
  assert.equal(await service.sendDueReminders(time("2026-12-08")),2);
  assert.equal(await service.sendDueReminders(time("2026-12-08","04:01")),0);
  assert.equal(await service.sendDueReminders(time("2026-12-09")),2);
  assert.equal(await service.sendDueReminders(time("2026-12-10")),0);
  assert.deepEqual(emails.map(e=>e.subject.match(/明天到期|今日到期/)?.[0]),["明天到期","今日到期"]);
  assert.equal(pushes.length,2);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM email_notification_deliveries").get()?.n,3);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM bark_notification_deliveries").get()?.n,2);
});

test("Bark 不补发迁移前已进入提醒窗口的首轮，邮件与 Bark 独立", async t => {
  const { db, config, record, service, emails, pushes, settings } = fixture(t);
  const legacy = record({ endDate:"2026-12-12" });
  db.prepare("INSERT INTO bark_existing_periods VALUES(?,?,?)").run(1,legacy.id,legacy.endDate);
  assert.equal(await service.sendDueReminders(time("2026-12-08")),1);
  assert.equal(emails.length,1); assert.equal(pushes.length,0);
  record({ name:"新服务",endDate:"2026-12-16" });
  const failure = new EmailNotificationService(db, config, { send: async () => { throw new MailDeliveryError("SMTP 不可用"); } },
    () => time("2026-12-09"), async push => { pushes.push(push); });
  await assert.rejects(failure.sendDueReminders(time("2026-12-09")), /SMTP/);
  assert.equal(pushes.length,1);
  assert.equal(db.prepare("SELECT status FROM bark_notification_deliveries").get()?.status,"sent");
  assert.equal(db.prepare("SELECT status FROM email_notification_deliveries WHERE status='failed'").get()?.status,"failed");
  assert.throws(() => service.barkStatus(2), { status:403 });
  settings.save({enabled:false});
  assert.equal(service.barkStatus(1).configured,true);
  assert.equal(service.barkStatus(1).enabled,false);
  assert(!JSON.stringify(service.barkStatus(1)).includes("fixture-key-only"));
});

test("自动续费当天从原账期生成 0d，预览和测试共用邮件模板", async t => {
  const { db, record, service, emails, pushes, subscriptions } = fixture(t);
  record({name:"自动续费",autoRenew:true,endDate:"2026-12-08"});
  subscriptions.advanceAutomaticRenewals(time("2026-12-08","00:00"));
  const preview=service.preview(1);
  assert.match(preview.html,/原账期今日结束/);
  assert.equal(preview.sample,false);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM email_notification_deliveries").get()?.n,0);
  await service.sendTest(1);
  assert.match(emails[0].subject,/^\[测试\]/);
  assert.match(emails[0].html ?? "",/打开会员看板/);
  assert.match(emails[0].text,/原账期今日结束/);
  await service.sendBarkTest(1);
  assert.equal(pushes.length,1);
  await assert.rejects(service.sendBarkTest(1),{status:429});
  assert.equal(await service.sendDueReminders(time("2026-12-08")),2);
});

test("模板原币汇总、紧急程度、无图片仍可读并转义动态订阅名", () => {
  const reminder=renderReminder([
    {item:sample({name:"<img src=x>",currency:"USD",amount:4,plan:"<script>"}),days:0},
    {item:sample({name:"自动",autoRenew:true,amount:38}),days:3},
  ],"2026-12-08","Asia/Taipei","https://members.example.com");
  assert.match(reminder.subject,/今日到期 1 项/);
  assert.match(reminder.html,/USD/); assert.match(reminder.html,/CNY/);
  assert.match(reminder.html,/需手动续费 1 项/);
  assert.match(reminder.html,/&lt;img src=x&gt;/);
  assert(!reminder.html.includes("<img src=x>"));
  assert(!reminder.html.includes("private note"));
  assert.match(reminder.text,/今日到期/);
});

test("Bark 使用自托管 HTTPS 端点，Device Key 仅出现在请求体且默认省略图标", async () => {
  const key = randomUUID();
  await sendBark({ title: "测试", subtitle: "副标题", body: "示例" }, {
    enabled: true, deviceKey: key, serverUrl: "https://bark.example.com/notify/", iconUrl: "", group: "会员提醒",
  }, "https://members.example.com", async (url, options) => {
    assert.equal(url, "https://bark.example.com/notify/push");
    assert.equal(options?.method, "POST");
    assert.equal(options?.redirect, "error");
    assert.deepEqual(JSON.parse(String(options?.body)), {
      title: "测试", subtitle: "副标题", body: "示例", device_key: key, group: "会员提醒",
      level: "timeSensitive", url: "https://members.example.com", isArchive: "1",
    });
    return Response.json({ code: 200 });
  });
});

test("Bark 设置保留相同服务器的密钥，更换服务器时要求重新授权", t => {
  const { settings, service } = fixture(t);
  assert.equal(service.barkStatus(1).serverUrl, "https://api.day.app");
  assert.throws(() => settings.save({ enabled: true, serverUrl: "http://bark.example.com" }), { code: "INVALID_BARK_URL" });
  assert.throws(() => settings.save({ enabled: true, serverUrl: "https://bark.example.com" }), { code: "BARK_KEY_REQUIRED" });
  const key = randomUUID();
  const saved = settings.save({
    enabled: true, serverUrl: "https://bark.example.com/", deviceKey: key,
    iconUrl: "https://bark.example.com/icon.png?v=2", group: "示例提醒",
  });
  assert.equal(saved.serverUrl, "https://bark.example.com");
  assert.equal(saved.iconUrl, "https://bark.example.com/icon.png?v=2");
  assert.equal(saved.group, "示例提醒");
  assert.equal(saved.configured, true);
  assert.ok(!JSON.stringify(saved).includes(key));
  settings.save({ enabled: false, serverUrl: "https://bark.example.com" });
  assert.equal(settings.delivery()?.deviceKey, key);
});

test("Bark 单项强调日期和金额，多项按紧急度排序并换算金额", () => {
  const main = sample({ name: "示例主机", plan: "标准 https://example.test/private", currency: "CAD", amount: 10.8 });
  const card = barkReminder([{ item: main, days: 2 }], true, { count: 2, totalCents: 11080 });
  assert.equal(card.title, "示例主机 · 2 天后到期");
  assert.equal(card.subtitle, "");
  assert.match(card.body, /套餐：标准（月付）\n金额：CAD 10.80/);
  assert.match(card.body, /未来 7 天共 2 项待续费/);
  assert.match(card.body, /测试预览/);
  assert.ok(!card.body.includes("https://"));
  const merge = barkReminder([{ item: main, days: 2 }, { item: sample({ name: "示例自动续费", autoRenew: true }), days: 0 }]);
  assert.ok(merge.body.indexOf("示例自动续费") < merge.body.indexOf("示例主机"));
  assert.match(merge.body, /手动续费 1 项，自动扣款 1 项/);
});

test("新安装的订阅可在首次启动日独立发送 Bark", async t => {
  const { config, record, service, emails, pushes } = fixture(t);
  config.email.enabled = false;
  record({ endDate: "2026-12-09" });
  assert.equal(await service.sendDueReminders(time("2026-12-07")), 1);
  assert.equal(await service.sendDueReminders(time("2026-12-07", "04:01")), 0);
  assert.equal(emails.length, 0);
  assert.equal(pushes.length, 1);
});
