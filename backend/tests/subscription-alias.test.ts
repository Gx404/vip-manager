import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { paymentReport } from "../../shared/payment-reports.ts";
import { BackupService } from "../src/backups.ts";
import { openDatabase } from "../src/database.ts";
import { PaymentService } from "../src/payments.ts";
import { barkReminder, renderReminder } from "../src/reminder-content.ts";
import { SubscriptionService } from "../src/subscriptions.ts";

const now = () => new Date("2026-09-10T00:00:00Z");
const zone = "Asia/Taipei";
const draft = () => ({
  id: randomUUID(), name: "Open Ai", plan: "Plus", category: "其他服务", amount: 15,
  cycle: "monthly", customDays: 30, startDate: "2026-09-01", endDate: "2026-10-01",
  reminderDays: 3, autoRenew: false, note: "", color: "#269979",
});
const users = "INSERT INTO users VALUES(1,'first','test',1),(2,'second','test',2)";
function fixture(t: TestContext) {
  const db = openDatabase(":memory:");
  t.after(() => db.close());
  db.exec(users);
  return { db, service: new SubscriptionService(db,zone,now), backup: new BackupService(db,{clock:now}) };
}

test("v11 文件升级仅添加别名，不重复归类，重启无写入", t => {
  const directory = mkdtempSync(join(tmpdir(),"vip-alias-"));
  const file = join(directory,"v11.sqlite");
  let db = new DatabaseSync(file);
  t.after(() => {
    if (db.isOpen) db.close();
    rmSync(directory,{recursive:true,force:true,maxRetries:3});
  });
  const base = new URL("../migrations/",import.meta.url);
  for (const sql of readdirSync(base).filter(name => /^0(?:0[1-9]|1[01])_.*\.sql$/.test(name)).sort()) {
    db.exec(readFileSync(new URL(sql,base),"utf8"));
  }
  db.exec(users + "; PRAGMA user_version=11");
  const service = () => new SubscriptionService(db,zone,now);
  service().execute(1,{action:"create",item:draft(),payment:{paidOn:"2026-09-01",amount:15,currency:"CNY"}});
  const logs = () => new PaymentService(db).all(1);
  const before = logs();
  db.close();
  db = openDatabase(file);
  assert.equal(db.prepare("PRAGMA user_version").get()!.user_version,13);
  const item = service().list(1).items[0];
  assert.equal(item.alias,"");
  assert.equal(item.category,"其他服务");
  service().execute(1,{action:"update",id:item.id,version:0,item:{...item,alias:"主号"}});
  db.close();
  db = openDatabase(file);
  assert.equal(db.prepare("SELECT total_changes() n").get()!.n,0);
  assert.equal(service().list(1).items[0].alias,"主号");
  assert.deepEqual(logs(),before);
});

test("别名清理、校验、旧客户端编辑、清空及创建幂等", t => {
  const {service} = fixture(t);
  const input = {action:"create",item:{...draft(),alias:"  香港 \t 节点\n"}};
  const saved = service.execute(1,input).item!;
  assert.equal(saved.alias,"香港 节点");
  assert.deepEqual(service.execute(1,input).item,saved);
  assert.throws(() => service.execute(1,{...input,item:{...input.item,alias:"新号"}}),/记录已存在/);
  for (const alias of [null,23,"号".repeat(25),"a\0b","\u202e"]) {
    assert.throws(() => service.execute(1,{action:"create",item:{...draft(),alias}}));
  }
  const {alias,...legacy} = saved;
  const update = (version:number,item:unknown) => service.execute(1,{action:"update",id:saved.id,version,item}).item!;
  assert.equal(update(0,legacy).alias,alias);
  assert.equal(update(1,{...legacy,alias:"  "}).alias,"");
});

test("同名同套餐按 ID 隔离，用户隔离，公开响应无别名字段或内容", t => {
  const {service} = fixture(t);
  const one = draft();
  for (const [owner,id,alias] of [[1,one.id,"主号"],[1,randomUUID(),"副号"],[2,one.id,"其他用户"]] as const) {
    service.execute(owner,{action:"create",item:{...one,id,alias}});
  }
  assert.deepEqual(service.list(1).items.map(i => i.alias).sort(),["主号","副号"]);
  assert.equal(service.list(2).items[0].alias,"其他用户");
  const visible = service.listPublic();
  assert.equal(visible.length,2);
  assert.ok(visible.every(i => !("alias" in i) && i.name === one.name));
  assert.doesNotMatch(JSON.stringify(visible),/主号|副号|其他用户/);
});

test("手动续费、撤销和自动推进保留别名，不写入历史名称或付款快照", t => {
  const {service,db} = fixture(t);
  const item = service.execute(1,{action:"create",item:{...draft(),alias:"主号",autoRenew:true}}).item!;
  const renewed = service.execute(1,{action:"renew",id:item.id,version:0});
  assert.equal(renewed.item!.alias,item.alias);
  assert.doesNotMatch(JSON.stringify(renewed.renewal),/主号/);
  assert.equal(service.execute(1,{action:"undoRenew",id:item.id,version:1,logId:renewed.renewal!.id}).item!.alias,item.alias);
  assert.equal(service.advanceAutomaticRenewals(new Date("2026-10-01T00:00:00Z")),1);
  assert.equal(service.list(1).items[0].alias,item.alias);
  assert.equal(new PaymentService(db).all(1)[0].subscriptionName,item.name);
});

test("更名时实付明细只更新别名，保留原始名称、分类、套餐及汇率", t => {
  const {service,db} = fixture(t);
  const item = service.execute(1,{
    action:"create", item:{...draft(),alias:"旧账号",category:"AI 工具"},
    payment:{amount:15,currency:"CNY",paidOn:"2026-09-01"},
  }).item!;
  const payments = new PaymentService(db);
  const logs = payments.all(1);
  const report = () => paymentReport(payments.all(1),service.list(1).items,"2026-09-10");
  service.execute(1,{action:"update",id:item.id,version:item.version,
    item:{...item,alias:"主号",name:"VMISS",category:"云服务与网络",plan:"TRI"}});
  const row = report().details[0];
  assert.deepEqual([row.alias,row.label,row.category,row.plan,row.rate],["主号","Open Ai","AI 工具","Plus",1]);
  assert.deepEqual(payments.all(1),logs);
  service.execute(1,{action:"delete",id:item.id,version:1,deleteMode:"keep-payments"});
  assert.equal(report().details[0].deleted,true);
  assert.equal(report().details[0].alias,undefined);
  assert.equal(report().total,15);
});

test("管理员新旧备份恢复分别保留别名和使用空串", t => {
  const {service,backup} = fixture(t);
  service.execute(1,{action:"create",item:{...draft(),alias:"主号"}});
  const doc = backup.export(1);
  for (const alias of ["主号",""]) {
    if (!alias) delete doc.subscriptions[0].alias;
    backup.import(2,{mode:"replace",backup:doc,expectedRevision:backup.preview(2,doc).revision,confirmReplace:true});
    assert.equal(service.list(2).items[0].alias,alias);
  }
});

test("邮件标题及正文、Bark 提醒展示别名，保留 HTML 转义与链接清理", t => {
  const {service} = fixture(t);
  const item = service.execute(1,{action:"create",item:{...draft(),alias:"主号 <a> \n https://a.co"}}).item!;
  const reminders = [{item,days:1}];
  const email = renderReminder(reminders,"2026-09-30",zone,"http://localhost");
  assert.match(email.subject,/Open Ai · 主号/);
  assert.doesNotMatch(email.subject,/[\r\n]/);
  assert.match(email.text,/主号 <a>/);
  assert.match(email.html,/主号 &lt;a&gt;/);
  assert.match(barkReminder(reminders).title,/主号/);
  assert.doesNotMatch(barkReminder(reminders).title,/https/);
  assert.match(barkReminder([...reminders,...reminders]).body,/主号/);
});
