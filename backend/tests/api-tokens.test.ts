import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { once } from "node:events";
import { test, type TestContext } from "node:test";
import { createApp } from "../src/app.ts";
import { AuthService, bootstrapAdmin } from "../src/auth.ts";
import { readConfig } from "../src/config.ts";
import { openDatabase } from "../src/database.ts";
import { sampleSubscriptions } from "./fixtures.ts";
import type { DashboardSnapshot } from "../../shared/subscriptions.ts";
import type { BackupDocument, ImportPreview } from "../../shared/renewals.ts";

async function setup(t: TestContext) {
  const config = readConfig({ ADMIN_PASSWORD: randomUUID(), PUBLIC_ORIGIN: "http://frontend.test", PUBLIC_DASHBOARD: "true" });
  const db = openDatabase(":memory:");
  t.after(() => db.close());
  await bootstrapAdmin(db, config);
  const auth = new AuthService(db, config);
  const session = await auth.login(config.adminUsername, config.adminPassword!, "127.0.0.1");
  const server = createApp(db, config).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = "http://127.0.0.1:" + address.port + "/api/";
  const browser = { Cookie: "membership_session=" + session.token, "X-Requested-With": "membership-dashboard" };
  function call(path: string, headers: Record<string,string> = {}, body?: unknown) {
    return fetch(base + path, {
      headers: { "Content-Type": "application/json", ...headers },
      method: body === undefined ? "GET" : "POST", body: JSON.stringify(body),
    });
  }
  async function issue(scopes?: string, headers: Record<string,string> = browser) {
    const response = await call("tokens", headers, { name: "测试客户端", scopes });
    assert.equal(response.status, 201);
    assert.equal(response.headers.get("set-cookie"), null);
    const { token, item } = await response.json() as { token: string; item: { id:string; tokenPrefix:string; scopes:string } };
    assert.ok(/^vip_[\w-]{43}$/.test(token));
    assert.equal(item.scopes, scopes ?? "read");
    assert.ok(item.tokenPrefix.length === 12 && token.startsWith(item.tokenPrefix));
    const row = db.prepare("SELECT * FROM api_tokens WHERE id=?").get(item.id)!;
    assert.ok(row.token_hash === createHash("sha256").update(token).digest("hex"));
    assert.ok(!JSON.stringify(row).includes(token));
    return { id: item.id, token, prefix: item.tokenPrefix, headers: { Authorization: "Bearer " + token } };
  }

  return { db, auth, session, browser, call, issue };
}

test("API 令牌与浏览器会话隔离，显式认证失败不能回退到公开看板或 Cookie", async t => {
  const { db, session, browser, call, issue } = await setup(t);
  assert.equal((await call("tokens")).status, 401);
  assert.equal((await call("tokens", { Cookie: browser.Cookie }, { name:"测试" })).status, 403);
  assert.equal((await call("tokens", browser, { name:"测试", scopes:"admin" })).status, 400);
  const read = await issue();
  const write = await issue("read_write");
  const mixed = { ...browser, ...write.headers };
  const item = { ...sampleSubscriptions("2026-01-01")[0], id: randomUUID(), alias:"私密别名", note:"内部备注" };
  const create = { action:"create", item };
  for (const path of ["dashboard", "subscriptions", "payments"]) {
    assert.equal((await call(path, read.headers)).status, 200);
  }
  assert.equal((await call("subscriptions", { ...browser, ...read.headers }, create)).status, 403);
  assert.equal((await call("payments/backfill", read.headers, {})).status, 403);
  for (const headers of [mixed, { ...browser, ...read.headers }]) {
    for (const path of ["tokens", "backup", "auth/session", "notifications/settings", "notifications/bark"]) {
      assert.equal((await call(path, headers)).status, 403);
    }
    for (const path of ["tokens/revoke", "auth/logout", "auth/login", "backup/import", "backup/preview", "notifications/settings", "notifications/bark"]) {
      assert.equal((await call(path, headers, { id:read.id })).status, 403);
    }
    assert.equal((await call("tokens", headers, { name:"提权", scopes:"full" })).status, 403);
  }
  for (const Authorization of ["", "Bearer invalid", "Basic invalid", "Bearer " + session.token]) {
    assert.equal((await call("dashboard", { ...browser, Authorization })).status, 401);
  }
  assert.equal((await call("subscriptions", write.headers, { action:"initialize" })).status, 403);
  assert.equal((await call("subscriptions", { ...write.headers, Origin:"https://foreign.test" }, create)).status, 403);
  assert.equal((await call("subscriptions", { ...write.headers, "Content-Type":"text/plain" }, create)).status, 415);
  assert.equal((await call("subscriptions", write.headers, { extra:"x".repeat(21000) })).status, 413);
  assert.equal((await call("payments/backfill", write.headers, { extra:"x".repeat(103000) })).status, 413);
  assert.equal((await call("subscriptions", write.headers, create)).status, 201);
  assert.equal((await call("subscriptions", write.headers, { action:"renew", id:item.id, version:0 })).status, 200);
  const privateView = await (await call("dashboard", read.headers)).json() as DashboardSnapshot;
  assert.equal(privateView.canManage, false);
  assert.equal(privateView.items[0].alias, item.alias);
  const publicView = await (await call("dashboard")).text();
  assert.ok(!publicView.includes(item.alias) && !publicView.includes(item.note) && !publicView.includes('"alias"'));
  const backup = await (await call("backup", browser)).text();
  const list = await (await call("tokens", browser)).text();
  assert.ok(JSON.parse(list).items.every((entry: {lastUsedAt:number}) => entry.lastUsedAt > 0));
  for (const { token, prefix } of [read, write]) {
    assert.ok(list.includes(prefix) && !publicView.includes(prefix) && !backup.includes(prefix));
    assert.ok(!(list + publicView + backup).includes(token));
    assert.ok(!(list + publicView + backup).includes(createHash("sha256").update(token).digest("hex")));
  }
  assert.equal((await call("tokens/revoke", browser, { id:write.id })).status, 200);
  assert.equal((await call("dashboard", mixed)).status, 401);
  assert.equal((await call("subscriptions", mixed, create)).status, 401);
  assert.equal((await call("auth/session", browser)).status, 200);
  assert.equal((await call("auth/logout", browser, {})).status, 200);
  assert.equal((await call("subscriptions", read.headers)).status, 200);
  db.exec("DELETE FROM users");
  assert.equal((await call("subscriptions", read.headers)).status, 401);
});

test("full 可管理令牌、查询会话和通知，但大小写和尾斜线变体均不能登录或退出", async t => {
  const { browser, call, issue } = await setup(t);
  const full = await issue("full");
  const mixed = { ...browser, ...full.headers };
  for (const path of ["auth/login", "auth/logout", "AuTh/LoGiN/", "AUTH/LOGOUT/"]) {
    const response = await call(path, mixed, {});
    assert.equal(response.status, 403);
    assert.equal(response.headers.get("set-cookie"), null);
  }
  for (const path of ["auth/session", "notifications/status", "notifications/settings", "tokens"]) {
    assert.equal((await call(path, full.headers)).status, 200);
  }
  assert.equal((await call("subscriptions", full.headers, { action:"initialize" })).status, 200);
  assert.equal((await call("tokens", { ...full.headers, "Content-Type":"text/plain" }, {})).status, 415);
  assert.equal((await call("tokens", full.headers, { name:"x".repeat(21000) })).status, 413);
  const child = await issue(undefined, full.headers);
  assert.equal((await call("tokens", child.headers)).status, 403);
  const list = await (await call("tokens", full.headers)).text();
  const backup = await (await call("backup", full.headers)).text();
  const dashboard = await (await call("dashboard")).text();
  for (const { token, prefix } of [full, child]) {
    assert.ok(list.includes(prefix) && !(backup + dashboard).includes(prefix));
    assert.ok(!(list + backup + dashboard).includes(token));
    assert.ok(!(list + backup + dashboard).includes(createHash("sha256").update(token).digest("hex")));
  }
  for (const target of [child, full]) {
    assert.equal((await call("tokens/revoke", full.headers, { id: target.id })).status, 200);
    assert.equal((await call("dashboard", { ...browser, ...target.headers })).status, 401);
  }
  assert.equal((await call("auth/session", browser)).status, 200);
});

test("full 与其他用户 Cookie 混用时只拥有令牌所属用户的数据和权限", async t => {
  const { db, auth, browser, call, issue } = await setup(t);
  const owner = await issue("full");
  db.prepare("INSERT INTO users(username,password_hash,created_at) VALUES(?,?,?)").run("secondary", randomUUID(), Date.now());
  const other = auth.createToken(2, "次用户", "full");
  const mixed = { ...browser, Authorization: "Bearer " + other.token };
  const session = await (await call("auth/session", mixed)).json() as {user:{id:number}};
  assert.equal(session.user.id, 2);
  assert.equal((await call("notifications/settings", mixed)).status, 403);
  assert.equal((await call("tokens/revoke", mixed, { id:owner.id })).status, 404);
  const child = await issue("full", mixed);
  const ids = async (headers: Record<string,string>) =>
    ((await (await call("tokens", headers)).json()) as {items:{id:string}[]}).items.map(item => item.id);
  assert.deepEqual(await ids(browser), [owner.id]);
  assert.ok((await ids(mixed)).includes(child.id));
  const item = { ...sampleSubscriptions("2026-01-01")[0], id:randomUUID() };
  assert.equal((await call("subscriptions", mixed, { action:"create", item })).status, 201);
  const backup = async (headers: Record<string,string>) => await (await call("backup", headers)).json() as BackupDocument;
  assert.equal((await backup(browser)).subscriptions.length, 0);
  assert.equal((await backup(mixed)).subscriptions.length, 1);
});

test("full 无 Cookie 可预览和恢复大备份，覆盖需确认，旧版本不可重复导入", async t => {
  const { call, issue } = await setup(t);
  const { headers } = await issue("full");
  const backup = await (await call("backup", headers)).json() as BackupDocument;
  const template = sampleSubscriptions("2026-01-01")[0];
  backup.subscriptions = Array.from({ length: 32 }, () => ({
    ...template, id:randomUUID(), startDate:"2026-01-01", endDate:"2026-02-01", renewalAnchorDate:"2026-01-01",
    note:"x".repeat(500), autoRenew:false,
  }));
  assert.ok(JSON.stringify(backup).length > 20480);
  const preview = await call("Backup/Preview/", headers, { backup });
  assert.equal(preview.status, 200);
  const { revision } = await preview.json() as ImportPreview;
  const input = { backup, expectedRevision:revision, mode:"replace" };
  assert.equal((await call("backup/import", headers, input)).status, 400);
  assert.equal((await call("backup/import", headers, { ...input, confirmReplace:true })).status, 200);
  assert.equal((await call("backup/import", headers, { ...input, confirmReplace:true })).status, 409);
  assert.equal((await (await call("backup", headers)).json() as BackupDocument).subscriptions.length, 32);
});
