import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { test, type TestContext } from "node:test";
import { brands, inferCategory, matchBrand } from "../../shared/brands.ts";
import { spendingSummary } from "../../shared/payment-reports.ts";
import type { Subscription } from "../../shared/subscriptions.ts";
import { openDatabase, transaction } from "../src/database.ts";
import { PaymentService } from "../src/payments.ts";
import { reclassifyOtherServices } from "../src/reclassify.ts";
import { SubscriptionService } from "../src/subscriptions.ts";

test("66 个内置品牌的名称与全部别名使用各自的明确分类", () => {
  const groups = {
    "云存储": "icloud baidu-netdisk google-drive google-one dropbox onedrive",
    "AI 工具": "openai claude deepseek gemini cursor perplexity kimi qwen doubao grok midjourney minimax trae manus github-copilot",
    "购物电商": "taobao jd hema",
    "影音娱乐": "netease-music bilibili netflix spotify youtube youtube-music apple-music apple-tv",
    "设计与创作": "xingtu adobe figma capcut",
    "云服务与网络": "dmit vmiss tianyi-cloud shandun ppflight mobile-cloud-pc yunyoo isvoro alibaba-cloud tencent-cloud nordvpn surfshark vultr digitalocean cloudflare tailscale",
    "办公效率": "microsoft-office notion github bitwarden 1password slack zoom linear",
    "学习教育": "duolingo",
    "游戏会员": "playstation xbox nintendo steam",
    "生活服务": "qq-vip",
  };
  const expected = new Map(Object.entries(groups).flatMap(([category, keys]) =>
    keys.split(" ").map(key => [key, category] as const)));
  assert.equal(expected.size, 66);
  assert.equal(brands.length, 66);
  for (const brand of brands) {
    assert.equal(brand.category, expected.get(brand.key), brand.key);
    for (const name of [brand.label, ...brand.aliases]) {
      const category = name === "天翼云盘" ? "云存储" : expected.get(brand.key);
      assert.equal(inferCategory(name, "Plus"), category, name);
    }
  }
});

test("中英文关键词可来自名称或套餐，兼容全角、大小写和分隔符", () => {
  const groups = {
    "云服务与网络": ["香港_ＶＰＳ", "Ecs-2", "云主机", "节点", "代理", "域名", "VPN", "domain"],
    "AI 工具": ["ai", "GPT-4", "大模型", "LLM"],
    "云存储": ["网盘", "云盘", "cloud-storage"],
    "影音娱乐": ["音乐", "视频", "大会员", "music"],
    "购物电商": ["电商", "超市", "88 VIP", "山姆", "外卖", "e-commerce", "京东 PLUS"],
    "设计与创作": ["修图", "剪辑", "设计", "video_editor"],
    "游戏会员": ["游戏", "加速器", "Gaming"],
    "办公效率": ["笔记", "办公", "密码", "Password Manager", "Mail", "Proton Mail Plus", "邮箱"],
    "学习教育": ["课程", "英语", "English"],
  };
  for (const [category, terms] of Object.entries(groups)) for (const term of terms) {
    assert.equal(inferCategory("本地 · " + term), category, term);
    assert.equal(inferCategory("自定义", term), category, term);
  }
});

test("优先使用具体品牌和用途，弱套餐词不覆盖名称，未知或英文子串不猜测", () => {
  assert.equal(inferCategory("ChatGPT Plus", "网盘"), "AI 工具");
  assert.equal(inferCategory("网易云音乐", "PLUS"), "影音娱乐");
  assert.equal(inferCategory("盒马", "大会员"), "购物电商");
  assert.equal(inferCategory("VMISS", "GPT Pro"), "云服务与网络");
  assert.equal(inferCategory("GitHub Copilot"), "AI 工具");
  assert.equal(inferCategory("GitHub Pro"), "办公效率");
  assert.equal(inferCategory("视频剪辑", "Plus"), "设计与创作");
  assert.equal(inferCategory("自定义", "ChatGPT Plus"), "AI 工具");
  for (const name of ["", "xxx Plus", "Plus", "PAID", "Retail", "mailer", "mailboxx", "detail", "Domainology", "surplus", "gptastic", "specs", "未知会员", "普通月付"]) {
    assert.equal(inferCategory(name, "Plus"), "其他服务", name);
  }
});

test("云盘产品优先于云厂商品牌，保持图标匹配与通用云服务分类", () => {
  for (const name of ["天翼云盘", "阿里云盘", "腾讯云盘", "百度网盘", "天翼云 · 网盘"]) {
    assert.equal(inferCategory(name), "云存储", name);
  }
  assert.equal(matchBrand("天翼云盘")?.key, "tianyi-cloud");
  assert.equal(matchBrand("阿里云盘")?.key, "alibaba-cloud");
  assert.equal(inferCategory("天翼云"), "云服务与网络");
  assert.equal(inferCategory("天翼云", "云盘 2TB"), "云存储");
  assert.equal(inferCategory("阿里云 ECS"), "云服务与网络");
});

const runMigration = (db: DatabaseSync) => transaction(db, () => reclassifyOtherServices(db));
const today = "2026-09-10";
const other = "其他服务";
function fixture(t: TestContext, db = openDatabase(":memory:")) {
  t.after(() => { if (db.isOpen) db.close(); });
  db.exec("INSERT INTO users VALUES(1,'owner','test',1),(2,'second','test',2)");
  const service = new SubscriptionService(db,"Asia/Taipei",() => new Date(today+"T00:00:00Z"));
  const payments = new PaymentService(db);
  const create = (name: string, plan = "", owner = 1, id: string = randomUUID()) => service.execute(owner, {
    action: "create", item: { id, name, plan, category: other, amount: 15.25, cycle: "monthly", customDays: 30,
      startDate: today, endDate: "2026-10-10", reminderDays: 3, autoRenew: false, note: "测试", color: "#269979" },
    payment: { amount: 15.25, currency: "CNY", paidOn: today, note: "其他服务" },
  }).item!;
  const update = (item: Subscription, category: string) => service.execute(1, {
    action: "update", id: item.id, version: item.version, item: { ...item, category },
  }).item!;
  const snapshot = () => ({
    items: db.prepare("SELECT * FROM subscriptions ORDER BY rowid").all(),
    logs: db.prepare("SELECT * FROM subscription_renewal_logs ORDER BY rowid").all(),
  });
  return { db, service, payments, create, update, snapshot };
}

test("启动对齐订阅与有效实付，尊重人工分类、已删除历史、同 ID 不同用户，二次运行不写入", t => {
  const { db, service, payments, create, update, snapshot } = fixture(t);
  const first = create("VMISS", "Plus");
  create("ChatGPT", "Plus", 2, first.id);
  create("xxx", "Plus");
  const removed = create("旧会员", "云盘");
  service.execute(1,{ action: "delete", id: removed.id, version: 0, deleteMode: "keep-payments" });
  const manual = create("盒马");
  const renamed = create("网易云音乐");
  const frozen = create("会员", "英语课程");
  db.prepare("UPDATE subscriptions SET category='生活服务' WHERE id=?").run(manual.id);
  db.prepare("UPDATE subscriptions SET name='新名称' WHERE id=?").run(renamed.id);
  db.prepare("UPDATE subscription_renewal_logs SET payment_json=json_set(payment_json,'$.category','办公效率') WHERE subscription_id=?").run(frozen.id);
  db.exec("UPDATE subscriptions SET updated_at=1");
  const before = snapshot();
  const summary = () => [1,2].map(owner => spendingSummary(payments.all(owner),today));
  const money = summary();
  assert.deepEqual(runMigration(db), {
    updatedSubscriptions: 3, updatedPayments: 5, remainingSubscriptions: 2, remainingPayments: 1,
  });
  const after = snapshot();
  assert.deepEqual(summary(), money);
  const expectedItems = ["云服务与网络","AI 工具",other,"生活服务",other,"学习教育"];
  assert.deepEqual(after.items.map(row=>row.category),expectedItems);
  after.items.forEach((row,i) => {
    const old = before.items[i];
    if (old.category === row.category) assert.deepEqual(row,old);
    else {
      assert.ok(Number(row.updated_at)>1);
      assert.deepEqual({...row},{...old,category:expectedItems[i],version:1,updated_at:row.updated_at});
    }
  });
  const expectedPayments = ["云服务与网络","AI 工具",other,"云存储","生活服务","影音娱乐","办公效率"];
  assert.equal(after.logs.length,before.logs.length);
  after.logs.forEach((row,i) => {
    const old = before.logs[i], payment = JSON.parse(String(old.payment_json));
    assert.deepEqual({...row,payment_json:JSON.parse(String(row.payment_json))},
      {...old,payment_json:{...payment,category:expectedPayments[i]}});
  });
  assert.throws(() => update(first,"办公效率"),{status:409});
  const changes = () => db.prepare("SELECT total_changes() AS n").get()!.n;
  const count = changes();
  assert.deepEqual(runMigration(db), {
    updatedSubscriptions: 0, updatedPayments: 0, remainingSubscriptions: 2, remainingPayments: 1,
  });
  assert.equal(changes(),count);
  assert.deepEqual(snapshot(),after);
});

test("编辑只同步本用户本订阅原为其他的实付，启动和编辑均跳过撤销、作废和旧审计", t => {
  const { db, create, service, update, snapshot } = fixture(t);
  let item = create("本地");
  create("未知", "", 2, item.id);
  create("待定");
  for (const patch of ["undone_at=1", "payment_json=json_set(payment_json,'$.voidedAt','2026-09-10T01:00:00Z')",
    "payment_json=NULL,amount_cents=NULL", "payment_json=json_set(payment_json,'$.category','游戏会员')"]) {
    const renewed = service.execute(1,{action:"renew",id:item.id,version:item.version});
    item = renewed.item!;
    db.prepare(`UPDATE subscription_renewal_logs SET ${patch} WHERE user_id=1 AND id=?`).run(renewed.renewal!.id);
  }
  const before = snapshot();
  assert.throws(() => update({...item,version:0},"购物电商"),{status:409});
  assert.deepEqual(snapshot(),before);
  item = update(item,"购物电商");
  const saved = snapshot();
  assert.equal(JSON.parse(String(saved.logs[0].payment_json)).category,"购物电商");
  assert.deepEqual(saved.logs.slice(1),before.logs.slice(1));
  item = update(item,"学习教育");
  assert.deepEqual(runMigration(db), {
    updatedSubscriptions: 0, updatedPayments: 0, remainingSubscriptions: 2, remainingPayments: 2,
  });
  assert.deepEqual(snapshot().logs,saved.logs);
});

test("付款写入失败时启动和手动编辑均回滚订阅分类、版本和付款", t => {
  const { db, create, update, snapshot } = fixture(t);
  const item = create("盒马");
  create("VMISS");
  const before = snapshot();
  db.exec(`CREATE TRIGGER fail_category BEFORE UPDATE OF payment_json ON subscription_renewal_logs
    BEGIN SELECT RAISE(ABORT,'test rollback'); END`);
  assert.throws(() => runMigration(db), /test rollback/);
  assert.deepEqual(snapshot(), before);
  assert.throws(() => update(item,"办公效率"), /test rollback/);
  assert.deepEqual(snapshot(), before);
});

test("v10 升级失败保留旧版本，重试成功后 v13 重启跳过归类并保留手选其他的订阅和付款", t => {
  const dir = mkdtempSync(join(tmpdir(),"vip-011-"));
  const path = join(dir,"test.sqlite");
  const legacy = new DatabaseSync(path);
  let db = legacy;
  t.after(() => {
    if (db.isOpen) db.close();
    rmSync(dir,{recursive:true,force:true,maxRetries:3});
  });
  const migrations = new URL("../migrations/",import.meta.url);
  for (const file of readdirSync(migrations).filter(f => /^0(?:0[1-9]|10)_.*\.sql$/.test(f)).sort()) {
    legacy.exec(readFileSync(new URL(file,migrations),"utf8"));
  }
  legacy.exec("PRAGMA user_version=10");
  const {create} = fixture(t,legacy);
  const original = create("Proton Mail","Plus");
  create("未知","Plus");
  legacy.exec(`CREATE TRIGGER fail_once BEFORE UPDATE OF payment_json ON subscription_renewal_logs
    BEGIN SELECT RAISE(ABORT,'test migration'); END`);
  legacy.close();
  assert.throws(() => openDatabase(path), /迁移失败/);
  db = new DatabaseSync(path);
  const version = () => db.prepare("PRAGMA user_version").get()!.user_version;
  const saved = () => new SubscriptionService(db,"Asia/Taipei").list(1).items;
  const receipts = () => new PaymentService(db).all(1);
  assert.equal(version(),10);
  assert.ok(saved().every(item => item.version === 0 && item.category === other));
  assert.ok(receipts().every(log => log.payment?.category === other));
  db.exec("DROP TRIGGER fail_once");
  db.close();
  db = openDatabase(path);
  assert.equal(version(),13);
  assert.equal(saved().find(item=>item.id===original.id)?.category,"办公效率");
  assert.equal(receipts().find(log=>log.subscriptionId===original.id)?.payment?.category,"办公效率");
  const manual = new SubscriptionService(db,"Asia/Taipei").execute(1,{
    action:"create",item:{...original,id:randomUUID(),name:"ChatGPT Plus",category:other},
    payment:{amount:12,currency:"CNY",paidOn:today,note:""},
  }).item!;
  const items = saved(), logs = receipts();
  assert.equal(items.find(item=>item.id===manual.id)?.category,other);
  assert.equal(logs.find(log=>log.subscriptionId===manual.id)?.payment?.category,other);
  db.close();
  db = openDatabase(path);
  assert.equal(version(),13);
  assert.deepEqual(saved(),items);
  assert.deepEqual(receipts(),logs);
  assert.equal(db.prepare("SELECT total_changes() AS n").get()!.n,0);
});
