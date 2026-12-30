import express, { type ErrorRequestHandler } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { DatabaseSync } from "node:sqlite";
import { AuthService, tokenScopes } from "./auth.ts";
import { SubscriptionService } from "./subscriptions.ts";
import { ApiError } from "./errors.ts";
import type { Config } from "./config.ts";
import { RenewalHistory } from "./renewal-history.ts";
import { BackupService } from "./backups.ts";
import { idSchema } from "./validation.ts";
import { ExchangeRates } from "./exchange-rates.ts";
import { PaymentService } from "./payments.ts";
import { PASSWORD_MAX_LENGTH } from "./password-policy.ts";
import type { EmailNotificationService } from "./notifications.ts";
import { EmailSettingsService } from "./email-settings-service.ts";
import { dateInTimeZone } from "../../shared/billing.ts";
import { spendingSummary } from "../../shared/payment-reports.ts";

const cookieName = "membership_session";
function tokenFromCookie(value: string | undefined): string {
  const matches = (value ?? "").split(";").map(v => v.trim()).filter(v => v.startsWith(cookieName + "="));
  return matches.length === 1 ? matches[0].slice(cookieName.length + 1) : "";
}
const loginSchema = z.object({ username: z.string().min(1).max(60), password: z.string().min(1).max(PASSWORD_MAX_LENGTH) }).strict();
const tokenSchema = z.object({
  name: z.string().trim().min(1).max(60).refine(value => !/[\p{Cc}\p{Cf}]|vip_[\w-]{43}/u.test(value), "请使用简短的用途名称。"),
  scopes: z.enum(tokenScopes).default("read"),
}).strict();

// 只读和读写令牌仅能访问显式列出的业务接口。
const readable = new Set([
  "/api/dashboard", "/api/subscriptions", "/api/subscriptions/history", "/api/exchange-rate",
  "/api/payments", "/api/payments/reconciliation", "/api/payments/pending-periods",
]);
const writable = new Set([
  "/api/subscriptions", "/api/subscriptions/history/delete", "/api/payments/backfill",
  "/api/payments/confirm", "/api/payments/void", "/api/payments/date", "/api/payments/update",
]);
const scopeDenied = () => new ApiError(403, "API 令牌无权执行此操作。", "INSUFFICIENT_SCOPE");

/** Build the independent HTTP API. Caller owns server lifecycle and database cleanup. */
type Notifications = Pick<EmailNotificationService, "status" | "sendTest"> &
  Partial<Pick<EmailNotificationService, "preview" | "barkStatus" | "saveBark" | "sendBarkTest">>;

export function createApp(db: DatabaseSync, config: Config, notifications?: Notifications, exchangeRates = new ExchangeRates()) {
  const app = express();
  const auth = new AuthService(db, config);
  const subscriptions = new SubscriptionService(db, config.timeZone, () => new Date(), exchangeRates);
  const history = new RenewalHistory(db);
  const backups = new BackupService(db,{timeZone:config.timeZone});
  const payments = new PaymentService(db,exchangeRates,{timeZone:config.timeZone});
  const emailSettings = new EmailSettingsService(db,config);
  const cookieOptions = { httpOnly: true, sameSite: "lax" as const, secure: config.cookieSecure, path: "/" };
  app.disable("x-powered-by");
  app.set("trust proxy", config.trustProxy ? config.trustedProxyRanges : false);
  app.use((req, res, next) => {
    res.locals.requestId = randomUUID();
    res.set({
      "X-Request-ID": res.locals.requestId,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cross-Origin-Resource-Policy": "same-site",
    });
    const origin = req.get("Origin");
    if (origin && origin !== config.publicOrigin) return next(new ApiError(403, "请求来源未获允许。", "ORIGIN_DENIED"));
    if (origin) {
      res.set("Access-Control-Allow-Origin", config.publicOrigin);
      res.set("Access-Control-Allow-Credentials", "true");
      res.vary("Origin");
    }
    if (req.method === "OPTIONS") {
      res.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.set("Access-Control-Allow-Headers", "Content-Type, X-Requested-With");
      res.sendStatus(204);
      return;
    }
    const authorization = req.headersDistinct.authorization;
    if (authorization) {
      const { user, scopes, tokenId } = auth.bearer(authorization.length === 1 ? authorization[0] : "");
      const allowed = (scopes === "full" && /^\/api\//i.test(req.path))
        || (req.method === "GET" && readable.has(req.path))
        || (req.method === "POST" && scopes === "read_write" && writable.has(req.path));
      if (!allowed) return next(scopeDenied());
      res.locals.user = user;
      res.locals.scopes = scopes;
      res.locals.tokenId = tokenId;
    }
    next();
  });
  // 与登录、退出使用相同的 Express 匹配规则，含大小写变体和可选尾斜线。
  app.all(["/api/auth/login", "/api/auth/logout"], (_req,res,next) => {
    if (res.locals.tokenId) return next(scopeDenied());
    next();
  });
  app.use((req,res,next) => {
    if (!["GET","HEAD"].includes(req.method)) {
      if (!res.locals.scopes && req.get("X-Requested-With") !== "membership-dashboard") return next(new ApiError(403,"请求校验失败，请刷新页面。","CSRF_REJECTED"));
      if (!req.is("application/json")) return next(new ApiError(415,"接口只接受 JSON 请求。"));
    }
    next();
  });
  const smallJson = express.json({ limit: "20kb", strict: true });
  // The schema still caps record counts; 20 MB permits a complete personal export with notes/history.
  const paymentJson = express.json({limit:"100kb",strict:true});
  const backupJson = express.json({ limit: "20mb", strict: true });
  app.use((req,res,next) => {
    // Authenticate before buffering a potentially large private import request.
    if (/^\/api\/backup\/(import|preview)\/?$/i.test(req.path)) {
      if (res.locals.scopes !== "full" && !auth.session(tokenFromCookie(req.get("Cookie")))) return next(new ApiError(401,"请先登录自己的管理员账号。","AUTH_REQUIRED"));
      return backupJson(req,res,next);
    }
    if (/^\/api\/payments\//i.test(req.path)) {
      if (!res.locals.tokenId && !auth.session(tokenFromCookie(req.get("Cookie")))) return next(new ApiError(401,"请先登录。","AUTH_REQUIRED"));
      return paymentJson(req,res,next);
    }
    return smallJson(req,res,next);
  });
  app.use((req,res,next) => {
    // 上传期间可能已退出或吊销，在进入业务路由前复核。
    if (res.locals.tokenId) auth.recordTokenUse(res.locals.tokenId);
    else res.locals.user = auth.session(tokenFromCookie(req.get("Cookie")));
    next();
  });

  app.get("/api/health", (_req,res) => {
    db.prepare("SELECT 1").get();
    res.json({ status:"ok" });
  });
  app.post("/api/auth/login", async (req,res) => {
    const body = loginSchema.parse(req.body);
    const result = await auth.login(body.username,body.password,req.ip ?? "unknown");
    const previous = tokenFromCookie(req.get("Cookie"));
    if (previous) auth.logout(previous);
    res.cookie(cookieName,result.token,{ ...cookieOptions,maxAge:config.sessionSeconds*1000 });
    res.json({ user:result.user });
  });
  app.post("/api/auth/logout", (req,res) => {
    auth.logout(tokenFromCookie(req.get("Cookie")));
    res.clearCookie(cookieName,cookieOptions);
    res.json({ signedOut:true });
  });
  // Public reading is an explicit deployment choice. Editing always goes through authentication below.
  app.get("/api/dashboard", (_req,res) => {
    const user = res.locals.user;
    const today=dateInTimeZone(new Date(),config.timeZone);
    if (user) {
      res.json({ items: subscriptions.list(user.id).items, canManage: res.locals.scopes !== "read", publicDashboard: config.publicDashboard,
        today,timeZone:config.timeZone,spending:spendingSummary(payments.all(user.id),today) });
      return;
    }
    if (!config.publicDashboard) throw new ApiError(401,"请先登录自己的管理员账号。","AUTH_REQUIRED");
    // Public expenditure totals were explicitly approved; receipt details remain private.
    const owner=Number(db.prepare("SELECT id FROM users ORDER BY id LIMIT 1").get()?.id??0);
    res.json({ items: subscriptions.listPublic(), canManage: false, publicDashboard: true,
      today,timeZone:config.timeZone,spending:spendingSummary(payments.all(owner),today) });
  });
  app.use("/api", (_req,res,next) => {
    if (!res.locals.user) return next(new ApiError(401,"请先登录自己的管理员账号。","AUTH_REQUIRED"));
    next();
  });
  app.get("/api/tokens", (_req,res) => res.json({ items: auth.listTokens(res.locals.user.id) }));
  app.post("/api/tokens", (req,res) => {
    const { name, scopes } = tokenSchema.parse(req.body);
    res.status(201).json(auth.createToken(res.locals.user.id, name, scopes));
  });
  app.post("/api/tokens/revoke", (req,res) => {
    const { id } = z.object({ id: idSchema }).strict().parse(req.body);
    auth.revokeToken(res.locals.user.id, id);
    res.json({ revoked: true });
  });
  app.get("/api/auth/session", (_req,res) => res.json({ user:res.locals.user }));
  app.get("/api/notifications/settings", (_req,res) => res.json(emailSettings.get(res.locals.user.id)));
  app.post("/api/notifications/settings", (req,res) => res.json(emailSettings.save(res.locals.user.id,req.body)));
  app.get("/api/notifications/status", (_req,res) => res.json(notifications?.status(res.locals.user.id) ?? { enabled:false, configured:false, recipient:"未配置", timeZone:config.timeZone, reminderHour:9, reminderMinute:0, testAvailableAt:0, recent:[] }));
  app.get("/api/notifications/preview", (_req,res) => {
    if (!notifications?.preview) throw new ApiError(503,"邮件预览暂不可用。","PREVIEW_UNAVAILABLE");
    res.json(notifications.preview(res.locals.user.id));
  });
  app.get("/api/notifications/bark", (_req,res) => {
    if (!notifications?.barkStatus) throw new ApiError(503,"Bark 服务暂不可用。","BARK_UNAVAILABLE");
    res.json(notifications.barkStatus(res.locals.user.id));
  });
  app.post("/api/notifications/bark", (req,res) => {
    if (!notifications?.saveBark) throw new ApiError(503,"Bark 服务暂不可用。","BARK_UNAVAILABLE");
    res.json(notifications.saveBark(res.locals.user.id,req.body));
  });
  app.post("/api/notifications/bark/test", async (req,res) => {
    z.object({}).strict().parse(req.body);
    if (!notifications?.sendBarkTest) throw new ApiError(503,"Bark 服务暂不可用。","BARK_UNAVAILABLE");
    await notifications.sendBarkTest(res.locals.user.id);
    res.json({ accepted:true });
  });
  app.post("/api/notifications/test", async (req,res) => {
    z.object({}).strict().parse(req.body);
    if (!notifications) throw new ApiError(503,"邮件提醒尚未配置，请先设置 QQ 邮箱 SMTP。","EMAIL_NOT_CONFIGURED");
    await notifications.sendTest(res.locals.user.id);
    res.json({ accepted:true });
  });
  app.get("/api/exchange-rate", async (req,res) => res.json(await exchangeRates.lookup(req.query)));
  app.get("/api/subscriptions", (_req,res) => res.json(subscriptions.list(res.locals.user.id)));
  app.get("/api/payments", (_req,res) => res.json({logs:payments.all(res.locals.user.id),billingFacts:history.facts(res.locals.user.id)}));
  app.get("/api/payments/reconciliation", (_req,res) => res.json(payments.reconciliation(res.locals.user.id)));
  app.get("/api/payments/pending-periods", (req,res) => {
    const query=z.object({id:idSchema}).strict().parse(req.query);
    res.json(payments.pendingPeriods(res.locals.user.id,query.id));
  });
  app.post("/api/payments/preview", async (req,res) => res.json(await payments.preview(res.locals.user.id,req.body)));
  app.post("/api/payments/backfill", async (req,res) => res.json(await payments.add(res.locals.user.id,req.body)));
  app.post("/api/payments/confirm", async (req,res) => res.json(await payments.confirm(res.locals.user.id,req.body)));
  app.post("/api/payments/void", (req,res) => res.json(payments.void(res.locals.user.id,req.body)));
  app.post("/api/payments/date", async (req,res) => res.json(await payments.correctDate(res.locals.user.id,req.body)));
  app.post("/api/payments/update", async (req,res) => res.json(await payments.correct(res.locals.user.id,req.body)));
  app.get("/api/subscriptions/history", (req,res) => {
    const query = z.object({ subscriptionId:idSchema.optional(), offset:z.coerce.number().int().min(0).max(1_000_000).default(0), limit:z.coerce.number().int().min(1).max(100).default(50) }).strict().parse(req.query);
    res.json(history.list(res.locals.user.id,query.subscriptionId,query.offset,query.limit));
  });
  app.post("/api/subscriptions/history/delete", (req,res) => {
    const input = z.object({ id:idSchema }).strict().parse(req.body);
    res.json(history.deleteUndone(res.locals.user.id,input.id));
  });
  app.get("/api/backup", (_req,res) => {
    res.set("Content-Disposition",'attachment; filename="vip-manager-backup.json"');
    res.json(backups.export(res.locals.user.id));
  });
  app.post("/api/backup/preview", (req,res) => {
    const input = z.object({ backup:z.unknown() }).strict().parse(req.body);
    res.json(backups.preview(res.locals.user.id,input.backup));
  });
  app.post("/api/backup/import", (req,res) => res.json(backups.import(res.locals.user.id,req.body)));
  app.post("/api/subscriptions", async (req,res) => {
    if (res.locals.scopes === "read_write" && !["create","update","delete","renew","undoRenew"].includes(req.body?.action)) throw scopeDenied();
    if (["create","update"].includes(req.body.action) && req.body.item?.ratePending) {
      const draft = req.body.item;
      const purchaseDate = draft.purchaseDate ?? draft.startDate;
      try {
        const fx = await exchangeRates.lookup({currency:draft.currency ?? "CNY",date:purchaseDate});
        req.body.item = {...draft,fxRateToCny:fx.rate,fxRateDate:fx.rateDate,fxRateSource:fx.source,ratePending:false};
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        req.body.item = {...draft,fxRateToCny:1,fxRateDate:purchaseDate,fxRateSource:"manual",ratePending:true};
      }
    }
    const result = subscriptions.execute(res.locals.user.id,req.body);
    res.status(req.body.action === "create" ? 201 : 200).json(result);
    if (req.body.action === "renew" || (req.body.action === "create" && req.body.payment)) {
      void Promise.all([subscriptions.refreshPendingRates(),payments.refreshPendingRates()]).catch(error => {
        console.error("续费汇率暂未补齐，下次将重试：",error instanceof Error ? error.name : "UnknownError");
      });
    }
  });
  app.use((_req,_res,next) => next(new ApiError(404,"接口不存在。","NOT_FOUND")));
  const handleError: ErrorRequestHandler = (error,_req,res,_next) => {
    if (error instanceof ApiError) {
      if (error.status === 429) res.set("Retry-After",String(error.retryAfterSeconds ?? 900));
      res.status(error.status).json({ error:error.message,code:error.code });
    } else if (error instanceof z.ZodError) {
      const message = (error.issues[0]?.message ?? "请检查输入。").replace(/vip_[\w-]{43}/g, "[已隐藏]");
      res.status(400).json({ error:"提交内容不正确：" + message,code:"INVALID_INPUT" });
    } else if (error?.type === "entity.parse.failed") {
      res.status(400).json({ error:"JSON 格式不正确。",code:"INVALID_JSON" });
    } else if (error?.type === "entity.too.large") {
      res.status(413).json({ error:"提交内容超过大小限制。",code:"BODY_TOO_LARGE" });
    } else {
      console.error("API error", { requestId:res.locals.requestId,name:error instanceof Error ? error.name : "UnknownError" });
      res.status(500).json({ error:"服务暂时不可用，数据未确认保存，请稍后重试。",code:"INTERNAL_ERROR",requestId:res.locals.requestId });
    }
  };
  app.use(handleError);
  return app;
}
