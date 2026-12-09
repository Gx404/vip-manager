import assert from "node:assert/strict";
import { test } from "node:test";
import { openDatabase } from "../src/database.ts";
import { AuthService, bootstrapAdmin, loginAttemptKey } from "../src/auth.ts";
import { configurationWarnings, readConfig } from "../src/config.ts";
import { createApp } from "../src/app.ts";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, rmdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const password = "test-only-long-admin-password";
const config = readConfig({ ADMIN_USERNAME: "owner", ADMIN_PASSWORD: password, PUBLIC_ORIGIN: "https://frontend.test" });

test("password configuration accepts 8 and 256 characters, rejecting 7 and 257 without echoing input",()=>{
  for(const size of [8,256]) assert.equal(readConfig({ADMIN_PASSWORD:"p".repeat(size)}).adminPassword?.length,size);
  for(const size of [7,257]) {
    const invalid="p".repeat(size);
    assert.throws(()=>readConfig({ADMIN_PASSWORD:invalid}),error=>error instanceof Error && /8–256/.test(error.message) && !error.message.includes(invalid));
  }
});

test("eight-character bootstrap passwords work; invalid direct bootstrap cannot create an account",async t=>{
  const db=openDatabase(":memory:");t.after(()=>db.close());
  await assert.rejects(bootstrapAdmin(db,{...config,adminPassword:"short"}),/8–256/);
  assert.equal(db.prepare("SELECT count(*) AS count FROM users").get()?.count,0);
  const shortPassword=randomUUID().slice(0,8), shortConfig=readConfig({ADMIN_USERNAME:"owner",ADMIN_PASSWORD:shortPassword});
  await bootstrapAdmin(db,shortConfig);
  assert.match(String(db.prepare("SELECT password_hash FROM users").get()?.password_hash),/^scrypt:/);
  assert.equal((await new AuthService(db,shortConfig).login("owner",shortPassword,"203.0.113.30")).user.username,"owner");
});

test("Compose bootstrap creates a private random password and preserves the first owner", async t => {
  const directory = mkdtempSync(join(tmpdir(), "vip-bootstrap-"));
  const filename = join(directory, "bootstrap-password");
  const db = openDatabase(":memory:");
  t.after(() => { db.close(); rmSync(filename, { force: true }); rmdirSync(directory); });
  const generated = readConfig({ ADMIN_USERNAME: "owner", ADMIN_BOOTSTRAP_FILE: filename });
  await Promise.all([bootstrapAdmin(db, generated), bootstrapAdmin(db, generated)]);
  const password = readFileSync(filename, "utf8").trimEnd();
  assert.match(password, /^[A-Za-z0-9_-]{32}$/);
  if (process.platform !== "win32") assert.equal(statSync(filename).mode & 0o077, 0);
  assert.equal(db.prepare("SELECT count(*) AS count FROM users").get()?.count, 1);
  assert.equal((await new AuthService(db, generated).login("owner", password, "203.0.113.31")).user.username, "owner");
  rmSync(filename);
  await bootstrapAdmin(db, generated);
  assert.equal(existsSync(filename), false);
});

test("composite login buckets isolate usernames and client IPs and are hashed", async t => {
  const db=openDatabase(":memory:"); t.after(()=>db.close()); await bootstrapAdmin(db,config);
  const auth=new AuthService(db,config);
  for(let i=0;i<10;i++) await assert.rejects(auth.login("somebody-else","wrong","203.0.113.1"),{status:401});
  await assert.rejects(auth.login("somebody-else","wrong","203.0.113.1"),{status:429});
  assert.equal((await auth.login("owner",password,"203.0.113.1")).user.username,"owner");
  for(let i=0;i<10;i++) await assert.rejects(auth.login("owner","wrong","203.0.113.1"),{status:401});
  await assert.rejects(auth.login("owner",password,"203.0.113.1"),{status:429});
  assert.equal((await auth.login("owner",password,"203.0.113.2")).user.username,"owner");
  assert.match(String(db.prepare("SELECT key FROM login_attempts LIMIT 1").get()?.key),/^[a-f0-9]{64}$/);
  assert.equal(loginAttemptKey("::ffff:127.0.0.1","owner"),loginAttemptKey("127.0.0.1","owner"));
});

test("loopback recovers after 30 seconds, not a 15-minute lock; parallel scrypt is bounded", async t => {
  const db=openDatabase(":memory:"); t.after(()=>db.close()); await bootstrapAdmin(db,config);
  let now=Date.now(); const auth=new AuthService(db,config,()=>now);
  for(let i=0;i<10;i++) await assert.rejects(auth.login("owner","wrong","::1"),{status:401});
  await assert.rejects(auth.login("owner",password,"::1"),{status:429,retryAfterSeconds:30});
  now+=30_001;
  assert.equal((await auth.login("owner",password,"::1")).user.username,"owner");
  const pending=[auth.login("owner","wrong","203.0.113.20"),auth.login("owner","wrong","203.0.113.21")];
  await assert.rejects(auth.login("owner","wrong","203.0.113.22"),{status:429,code:"LOGIN_BUSY"});
  await Promise.all(pending.map(promise=>assert.rejects(promise,{status:401})));
  assert.equal((await auth.login("owner",password,"203.0.113.22")).user.username,"owner");
});

test("proxy CIDRs are explicit, insecure full-range trust is rejected and missing trust warns",()=>{
  assert.equal(configurationWarnings(config).length,1);
  assert.deepEqual(configurationWarnings({...config,trustProxy:true}),[]);
  assert.throws(()=>readConfig({TRUSTED_PROXY_RANGES:"0.0.0.0/0"}));
  assert.throws(()=>readConfig({TRUSTED_PROXY_RANGES:"::/0"}));
  assert.throws(()=>readConfig({TRUSTED_PROXY_RANGES:"invalid"}));
  assert.throws(()=>readConfig({TRUST_PROXY:"yes"}));
});

test("HTTP proxy chain ignores spoofed left-most addresses and ignores all forwarding when untrusted", async t => {
  for(const trustProxy of [false,true]) {
    const db=openDatabase(":memory:"); await bootstrapAdmin(db,config);
    const server=createApp(db,{...config,trustProxy}).listen(0,"127.0.0.1");
    await new Promise<void>((resolve,reject)=>{server.once("listening",resolve);server.once("error",reject);});
    t.after(async()=>{await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));db.close();});
    const address=server.address(); assert.ok(address&&typeof address!=="string");
    const response=await fetch(`http://127.0.0.1:${address.port}/api/auth/login`,{method:"POST",headers:{"Content-Type":"application/json","X-Requested-With":"membership-dashboard","X-Forwarded-For":"198.51.100.99, 203.0.113.7, 172.18.0.1"},body:JSON.stringify({username:"owner",password:"wrong"})});
    assert.equal(response.status,401);
    assert.ok(db.prepare("SELECT key FROM login_attempts WHERE key=?").get(loginAttemptKey(trustProxy?"203.0.113.7":"127.0.0.1","owner")));
    assert.equal(db.prepare("SELECT key FROM login_attempts WHERE key=?").get(loginAttemptKey("198.51.100.99","owner")),undefined);
  }
});
