
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { dateInTimeZone } from "../../shared/billing.ts";
import { remaining, shiftDate, type Subscription } from "../../shared/subscriptions.ts";
import type { BarkStatus, DeliveryState, EmailStatus, ReminderPreview } from "../../shared/notifications.ts";
import type { Config } from "./config.ts";
import { ApiError } from "./errors.ts";
import { transaction } from "./database.ts";
import { SubscriptionService } from "./subscriptions.ts";
import { SmtpMailer, safeMailError, type MailMessage } from "./email.ts";
import { BarkSettings, sendBark, type BarkDelivery } from "./bark.ts";
import { barkReminder, renderReminder, type Reminder, type ReminderContent } from "./reminder-content.ts";

const tables = {
  email: { deliveries: "email_notification_deliveries", tests: "email_test_attempts", name: "邮件" },
  bark: { deliveries: "bark_notification_deliveries", tests: "bark_test_attempts", name: "Bark" },
} as const;
type Channel = keyof typeof tables;
type Batch = { channel: "email" } | { channel: "bark"; settings: BarkDelivery };
type Candidate = Reminder & { key: string; period: string; staged: boolean };
const retryMinutes = [5, 30, 120, 360];
const testCooldown = 60_000;
const leaseMs = 120_000;

function maskedEmail(value: string): string {
  const [local, domain] = value.split("@");
  return local && domain ? local.slice(0, 2) + "***@" + domain : "未配置";
}

export class EmailNotificationService {
  private readonly db: DatabaseSync;
  private readonly config: Config;
  private readonly subscriptions: SubscriptionService;
  private readonly sender: Pick<SmtpMailer, "send">;
  private readonly bark: BarkSettings;
  private readonly sendPush: typeof sendBark;
  private readonly clock: () => Date;
  private readonly inFlight = new Set<Promise<unknown>>();

  constructor(
    db: DatabaseSync, config: Config, sender: Pick<SmtpMailer, "send"> = new SmtpMailer(config.email),
    clock: () => Date = () => new Date(), push = sendBark,
  ) {
    this.db = db;
    this.config = config;
    this.subscriptions = new SubscriptionService(db, config.timeZone);
    this.sender = sender;
    this.bark = new BarkSettings(config);
    this.sendPush = push;
    this.clock = clock;
  }

  private owner(): number | undefined {
    const row = this.db.prepare("SELECT id FROM users ORDER BY id LIMIT 1").get();
    return row ? Number(row.id) : undefined;
  }

  private authorize(user: number): void {
    if (user !== this.owner()) throw new ApiError(403, "提醒设置仅供主管理员使用。", "EMAIL_OWNER_REQUIRED");
  }

  private expireLeases(channel: Channel, now: number): void {
    const message = "上次发送中断，结果待核实。请查看收件箱或设备通知。";
    const { deliveries, tests } = tables[channel];
    this.db.prepare("UPDATE " + deliveries + " SET status='uncertain',last_error=?,next_attempt_at=NULL WHERE status='pending' AND updated_at<?")
      .run(message, now - leaseMs);
    this.db.prepare("UPDATE " + tests + " SET status='uncertain',last_error=? WHERE status='pending' AND attempted_at<?")
      .run(message, now - leaseMs);
  }

  private recent(user: number, channel: Channel) {
    const { deliveries, tests } = tables[channel];
    this.expireLeases(channel, this.clock().getTime());
    const rows = this.db.prepare(
      "SELECT 'reminder' AS kind,COALESCE(s.name,'已删除订阅') AS name,s.alias,d.status,d.updated_at AS time,d.last_error AS error " +
      "FROM " + deliveries + " d LEFT JOIN subscriptions s ON s.user_id=d.user_id AND s.id=d.subscription_id WHERE d.user_id=? " +
      "UNION ALL SELECT 'test',?,NULL,status,attempted_at,last_error FROM " + tests + " WHERE user_id=? ORDER BY time DESC LIMIT 5"
    ).all(user, "测试" + tables[channel].name, user);
    const test = this.db.prepare("SELECT attempted_at FROM " + tests + " WHERE user_id=?").get(user);
    return {
      testAvailableAt: test ? Number(test.attempted_at) + testCooldown : 0,
      recent: rows.map(row => ({
        kind: row.kind as "test" | "reminder", name: String(row.name), ...(row.alias ? { alias: String(row.alias) } : {}), status: row.status as DeliveryState,
        updatedAt: Number(row.time), error: row.error ? String(row.error) : null,
      })),
    };
  }

  status(user: number): EmailStatus {
    this.authorize(user);
    const email = this.config.email;
    return {
      enabled: email.enabled, configured: Boolean(email.password && email.username && email.from && email.to),
      recipient: maskedEmail(email.to), timeZone: this.config.timeZone, reminderHour: email.reminderHour,
      reminderMinute: email.reminderMinute, ...this.recent(user, "email"),
    };
  }

  barkStatus(user: number): BarkStatus {
    this.authorize(user);
    const { timeZone, email } = this.config;
    return { ...this.bark.status(), timeZone, reminderHour: email.reminderHour, reminderMinute: email.reminderMinute,
      ...this.recent(user, "bark") };
  }

  saveBark(user: number, settings: unknown) {
    this.authorize(user);
    this.bark.save(settings);
    return this.barkStatus(user);
  }

  private async track<T>(pending: Promise<T>): Promise<T> {
    this.inFlight.add(pending);
    try { return await pending; } finally { this.inFlight.delete(pending); }
  }

  async drain(): Promise<void> { await Promise.allSettled([...this.inFlight]); }

  private today(now: Date) { return dateInTimeZone(now, this.config.timeZone); }

  private rolloutDay() {
    const rollout = this.db.prepare("SELECT started_at FROM reminder_rollout WHERE id=1").get();
    return this.today(new Date(Number(rollout?.started_at)));
  }

  private candidates(owner: number, today: string, stagesEnabled: boolean): Candidate[] {
    const found = new Map<string, Candidate>();
    const add = (item: Subscription, days: number, advanced = false) => {
      const period = item.id + ":" + item.endDate;
      const staged = stagesEnabled && item.reminderDays > 1 && days <= 1;
      const key = staged ? period + ":" + days + "d" : period;
      found.set(key, { item, days, advanced, period, staged, key });
    };
    const previous = this.db.prepare(
      "SELECT subscription_name,previous_start_date,amount_cents,periods,currency,fx_rate_to_cny,previous_rate_pending FROM subscription_renewal_logs " +
      "WHERE user_id=? AND subscription_id=? AND kind='automatic' AND previous_end_date=? AND undone_at IS NULL ORDER BY created_at DESC LIMIT 1"
    );
    for (const item of this.subscriptions.list(owner).items) {
      const days = remaining(item, today);
      if (item.startDate <= today && days >= 0 && days <= item.reminderDays) add(item, days);
      if (item.autoRenew && (item.reminderDays === 0 || (stagesEnabled && item.reminderDays > 1))) {
        const log = previous.get(owner, item.id, today);
        if (log) add({
          ...item, name: String(log.subscription_name), startDate: String(log.previous_start_date), endDate: today,
          amount: log.amount_cents === null ? item.amount : Number(log.amount_cents) / 100 / Math.max(1, Number(log.periods)),
          currency: String(log.currency) as Subscription["currency"],
          fxRateToCny: log.fx_rate_to_cny == null ? undefined : Number(log.fx_rate_to_cny),
          ratePending: Boolean(log.previous_rate_pending),
        }, 0, true);
      }
    }
    return [...found.values()].sort((a, b) => a.days - b.days);
  }

  private upcomingBarkRenewals(owner: number, today: string) {
    const row = this.db.prepare(
      "SELECT COUNT(*) AS count,COUNT(cny_cents) AS priced,SUM(cny_cents) AS total_cents FROM (" +
      "SELECT CASE WHEN COALESCE(NULLIF(currency,''),'CNY')='CNY' " +
      "THEN COALESCE(original_amount_cents,amount_cents) WHEN COALESCE(rate_pending,0)=0 " +
      "THEN CASE WHEN fx_rate_to_cny>0 AND original_amount_cents IS NOT NULL " +
      "THEN ROUND(original_amount_cents*fx_rate_to_cny) ELSE amount_cents END END AS cny_cents " +
      "FROM subscriptions WHERE user_id=? AND start_date<=? AND end_date BETWEEN ? AND ?)"
    ).get(owner, today, today, shiftDate(today, 7));
    const count = Number(row?.count ?? 0);
    if (!count || Number(row?.priced) !== count) return undefined;
    return { count, totalCents: Number(row?.total_cents) };
  }

  private previewItems(user: number) {
    this.authorize(user);
    const today = this.today(this.clock());
    const candidates = this.candidates(user, today, today > this.rolloutDay()).slice(0, 100);
    if (candidates.length) return { today, items: candidates as Reminder[], sample: false };
    const items = this.subscriptions.list(user).items.sort((a, b) =>
      Math.abs(remaining(a, today)) - Math.abs(remaining(b, today))).slice(0, 2)
      .map((item, i) => ({ item: { ...item, endDate: shiftDate(today, i * 3) }, days: i * 3 }));
    if (!items.length) items.push({
      days: 0, item: {
        id: "preview", name: "示例订阅", plan: "标准版", category: "其他服务", amount: 38, currency: "CNY",
        cycle: "monthly", customDays: 30, startDate: today, endDate: today, reminderDays: 7, autoRenew: false,
        note: "", color: "#3b82f6", version: 0, purchaseDate: today, fxRateToCny: 1, fxRateDate: today, fxRateSource: "manual",
      },
    });
    return { today, items, sample: true };
  }

  preview(user: number): ReminderPreview {
    const { today, items, sample } = this.previewItems(user);
    return { sample, count: items.length, ...renderReminder(items, today, this.config.timeZone, this.config.publicOrigin, { sample, appTitle: this.config.appTitle }) };
  }

  sendTest(user: number): Promise<void> { return this.track(this.test(user, "email")); }
  sendBarkTest(user: number): Promise<void> { return this.track(this.test(user, "bark")); }

  private async test(user: number, channel: Channel): Promise<void> {
    this.authorize(user);
    const name = tables[channel].name;
    const bark = channel === "bark" ? this.bark.delivery() : undefined;
    if (channel === "email" ? !this.config.email.password : !bark)
      throw new ApiError(503, name + "尚未配置。", channel === "email" ? "EMAIL_NOT_CONFIGURED" : "BARK_NOT_CONFIGURED");
    const now = this.clock().getTime();
    const table = tables[channel].tests;
    transaction(this.db, () => {
      const last = this.db.prepare("SELECT attempted_at FROM " + table + " WHERE user_id=?").get(user);
      const wait = last ? Number(last.attempted_at) + testCooldown - now : 0;
      if (wait > 0) throw new ApiError(429, "每分钟可发送一次测试" + name + "。",
        channel === "email" ? "EMAIL_TEST_LIMIT" : "BARK_TEST_LIMIT", Math.ceil(wait / 1000));
      this.db.prepare("INSERT INTO " + table + "(user_id,attempted_at,status) VALUES(?,?,'pending') " +
        "ON CONFLICT(user_id) DO UPDATE SET attempted_at=excluded.attempted_at,status='pending',last_error=NULL").run(user, now);
    });
    try {
      const { today, items, sample } = this.previewItems(user);
      if (channel === "email") {
        await this.sender.send(this.message(renderReminder(items, today, this.config.timeZone, this.config.publicOrigin, { test: true, sample, appTitle: this.config.appTitle })));
      } else {
        const upcoming = items.length === 1 ? this.upcomingBarkRenewals(user, today) : undefined;
        await this.sendPush(barkReminder(items, true, upcoming), bark!, this.config.publicOrigin);
      }
    } catch (error) {
      const safe = safeMailError(error);
      this.db.prepare("UPDATE " + table + " SET status=?,last_error=? WHERE user_id=? AND attempted_at=?")
        .run(safe.uncertain ? "uncertain" : "failed", safe.message, user, now);
      throw new ApiError(502, safe.message, channel.toUpperCase() + (safe.uncertain ? "_UNCERTAIN" : "_SEND_FAILED"));
    }
    this.db.prepare("UPDATE " + table + " SET status='sent',last_error=NULL WHERE user_id=? AND attempted_at=?").run(user, now);
  }

  sendDueReminders(now = this.clock()): Promise<number> { return this.track(this.sendDueInternal(now)); }

  private async sendDueInternal(now: Date): Promise<number> {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: this.config.timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
    const value = (name: string) => Number(parts.find(part => part.type === name)?.value ?? 0);
    if (value("hour") * 60 + value("minute") < this.config.email.reminderHour * 60 + this.config.email.reminderMinute) return 0;
    const owner = this.owner();
    if (!owner) return 0;
    const today = this.today(now);
    const rolloutDay = this.rolloutDay();
    const stagesEnabled = today > rolloutDay;
    const candidates = this.candidates(owner, today, stagesEnabled);
    const jobs: Promise<number>[] = [];
    if (this.config.email.enabled) jobs.push(this.sendBatch({ channel: "email" }, owner, now, today, candidates));
    jobs.push(this.sendBarkBatch(owner, now, today, rolloutDay, candidates));
    const outcomes = await Promise.allSettled(jobs);
    const failed = outcomes.find(result => result.status === "rejected");
    if (failed?.status === "rejected") throw failed.reason;
    return outcomes.reduce((total, result) => total + (result.status === "fulfilled" ? result.value : 0), 0);
  }

  private async sendBarkBatch(owner: number, now: Date, today: string, rolloutDay: string, candidates: Candidate[]) {
    const settings = this.bark.delivery();
    if (!settings?.enabled) return 0;
    const legacy = this.db.prepare("SELECT 1 FROM bark_existing_periods WHERE user_id=? AND subscription_id=? AND end_date=?");
    const eligible = candidates.filter(({ item, staged }) => staged || item.startDate > rolloutDay ||
      remaining(item, rolloutDay) > item.reminderDays || !legacy.get(owner, item.id, item.endDate));
    return this.sendBatch({ channel: "bark", settings }, owner, now, today, eligible);
  }

  private async sendBatch(batch: Batch, owner: number, now: Date, today: string, candidates: Candidate[]): Promise<number> {
    const { channel } = batch;
    const { deliveries } = tables[channel];
    const token = randomUUID();
    const timestamp = now.getTime();
    const pending = transaction(this.db, () => {
      this.expireLeases(channel, timestamp);
      const claimed: Candidate[] = [];
      const sent = this.db.prepare("SELECT sent_at FROM " + deliveries + " WHERE user_id=? AND channel=? AND notification_key=? AND status='sent'");
      const claim = this.db.prepare(
        "INSERT INTO " + deliveries + "(user_id,notification_key,channel,subscription_id,end_date,reminder_days,status,attempts,created_at,updated_at,claim_token) " +
        "VALUES(?,?,?,?,?,?,'pending',1,?,?,?) ON CONFLICT(user_id,notification_key,channel) DO UPDATE SET " +
        "status='pending',attempts=attempts+1,last_error=NULL,updated_at=excluded.updated_at,claim_token=excluded.claim_token,next_attempt_at=NULL " +
        "WHERE status='failed' AND attempts<5 AND next_attempt_at IS NOT NULL AND next_attempt_at<=excluded.updated_at"
      );
      for (const candidate of candidates) {
        if (claimed.length >= 100) break;
        const prior = candidate.staged ? sent.get(owner, channel, candidate.period) : undefined;
        if (prior?.sent_at && this.today(new Date(Number(prior.sent_at))) === today) continue;
        const result = claim.run(owner, candidate.key, channel, candidate.item.id, candidate.item.endDate, candidate.item.reminderDays, timestamp, timestamp, token);
        if (Number(result.changes) === 1) claimed.push(candidate);
      }
      return claimed;
    });
    if (!pending.length) return 0;
    try {
      if (channel === "email") await this.sender.send(this.message(renderReminder(pending, today, this.config.timeZone, this.config.publicOrigin, { appTitle: this.config.appTitle })));
      else {
        const upcoming = pending.length === 1 ? this.upcomingBarkRenewals(owner, today) : undefined;
        await this.sendPush(barkReminder(pending, false, upcoming), batch.settings, this.config.publicOrigin);
      }
    } catch (error) {
      const safe = safeMailError(error);
      transaction(this.db, () => {
        for (const candidate of pending) {
          const row = this.db.prepare("SELECT attempts FROM " + deliveries + " WHERE user_id=? AND notification_key=? AND claim_token=?")
            .get(owner, candidate.key, token);
          const delay = retryMinutes[Number(row?.attempts) - 1];
          const next = safe.retryable && delay ? timestamp + delay * 60_000 : null;
          this.db.prepare("UPDATE " + deliveries + " SET status=?,last_error=?,next_attempt_at=? WHERE user_id=? AND notification_key=? AND claim_token=?")
            .run(safe.uncertain ? "uncertain" : "failed", safe.message, next, owner, candidate.key, token);
        }
      });
      throw new Error(safe.message);
    }
    transaction(this.db, () => {
      for (const candidate of pending) this.db.prepare(
        "UPDATE " + deliveries + " SET status='sent',sent_at=?,last_error=NULL,next_attempt_at=NULL WHERE user_id=? AND notification_key=? AND claim_token=?"
      ).run(timestamp, owner, candidate.key, token);
    });
    return pending.length;
  }

  private message(content: ReminderContent): MailMessage {
    return { from: this.config.email.from, to: this.config.email.to, ...content };
  }
}
