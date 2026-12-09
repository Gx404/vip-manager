import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "../src/database.ts";
import { readConfig } from "../src/config.ts";
import { bootstrapAdmin } from "../src/auth.ts";
import { createApp } from "../src/app.ts";
import { EmailNotificationService } from "../src/notifications.ts";

test("邮件接口要求登录、来源校验、空参数和持久化测试限流", async t => {
  const directory = mkdtempSync(join(tmpdir(), "vip-notification-api-"));
  t.after(() => { rmSync(join(directory, "bark-settings.json"), { force: true }); rmdirSync(directory); });
  const config = readConfig({ DATABASE_PATH:join(directory, "memberships.sqlite"), PUBLIC_ORIGIN:"http://frontend.test", COOKIE_SECURE:"false", PUBLIC_DASHBOARD:"true", ADMIN_PASSWORD:"test-only-password", SMTP_USER:"user@example.com", SMTP_PASSWORD:"test-only-secret" });
  const db = openDatabase(":memory:");
  await bootstrapAdmin(db,config);
  let sends = 0;
  const pushes: string[] = [];
  const service = new EmailNotificationService(db,config,{ send:async () => { sends++; } }, undefined,
    async (_message, settings) => { pushes.push(settings.serverUrl); });
  const server = createApp(db,config,service).listen(0,"127.0.0.1");
  await new Promise<void>((resolve,reject) => { server.once("listening",resolve); server.once("error",reject); });
  t.after(async () => { await new Promise<void>((resolve,reject) => server.close(error => error ? reject(error) : resolve())); db.close(); });
  const address = server.address(); assert.ok(address && typeof address !== "string");
  const url = "http://127.0.0.1:" + address.port;
  const headers = { "Content-Type":"application/json", "X-Requested-With":"membership-dashboard", Origin:config.publicOrigin };
  assert.equal((await fetch(url+"/api/notifications/status")).status,401);
  assert.equal((await fetch(url+"/api/notifications/test",{ method:"POST",headers,body:"{}" })).status,401);
  const login = await fetch(url+"/api/auth/login",{ method:"POST",headers,body:JSON.stringify({ username:"admin",password:config.adminPassword }) });
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  const post = (body:unknown, extra = {}) => fetch(url+"/api/notifications/test",{ method:"POST",headers:{ ...headers,Cookie:cookie,...extra },body:JSON.stringify(body) });
  assert.equal((await post({}, { Origin:"https://other.test" })).status,403);
  assert.equal((await post({ to:"other@example.com" })).status,400);
  assert.equal((await post({})).status,200);
  const limited = await post({}); assert.equal(limited.status,429); assert.ok(Number(limited.headers.get("Retry-After"))<=60);
  assert.equal(sends,1);
  const status = await (await fetch(url+"/api/notifications/status",{ headers:{ Cookie:cookie } })).text();
  assert.ok(!status.includes("test-only-secret")); assert.ok(!status.includes("user@example.com")); assert.match(status,/us\*\*\*@example\.com/);
  const key = randomUUID();
  const path = url + "/api/notifications/bark";
  const barkPost = (destination: string, data: object, extra = {}) => fetch(path + destination, {
    method: "POST", headers: { ...headers, Cookie: cookie, ...extra }, body: JSON.stringify(data),
  });
  assert.equal((await fetch(path)).status, 401);
  assert.equal((await barkPost("", { enabled: true, deviceKey: key }, { Origin: "https://other.test" })).status, 403);
  const saved = await barkPost("", { enabled: true, serverUrl: "https://bark.example.com", deviceKey: key });
  assert.equal(saved.status, 200);
  const settings: unknown = await saved.json();
  assert.ok(settings && typeof settings === "object" && "configured" in settings);
  assert.equal(settings.configured, true);
  assert.equal(Object.hasOwn(settings, "deviceKey"), false);
  assert.ok(!JSON.stringify(settings).includes(key));
  assert.equal((await barkPost("/test", {})).status, 200);
  assert.equal((await barkPost("/test", {})).status, 429);
  assert.deepEqual(pushes, ["https://bark.example.com"]);
});
