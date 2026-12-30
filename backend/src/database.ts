import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { removeAllCanceledRenewals } from "./billing-facts.ts";
import { reclassifyOtherServices } from "./reclassify.ts";

/** Open persistent SQLite and apply each checked-in schema migration exactly once. */
export function openDatabase(filename: string): DatabaseSync {
  let db: DatabaseSync | undefined;
  try {
    if (filename !== ":memory:") mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
    db = new DatabaseSync(filename, { enableForeignKeyConstraints: true, timeout: 5000 });
    db.exec("PRAGMA journal_mode = WAL");
    db.exec("PRAGMA foreign_keys = ON");
    const version = Number(db.prepare("PRAGMA user_version").get()?.user_version);
    const migrations = ["001_initial.sql", "002_automatic_renewals.sql", "003_subscription_history.sql", "004_multi_currency.sql", "005_purchase_rate_snapshots.sql", "006_email_notifications.sql", "007_subscription_categories.sql", "008_payment_ledger.sql", "009_removed_payment_facts.sql", "010_bark_reminders.sql", "011_reclassify_other_services.sql", "012_subscription_alias.sql", "013_api_tokens.sql"];
    if (version > migrations.length) throw new Error("数据库版本高于当前程序，请勿降级运行。");
    for (let index = version; index < migrations.length; index++) {
      const sql = readFileSync(new URL("../migrations/" + migrations[index], import.meta.url), "utf8");
      const summary = transaction(db, () => {
        // 等待写锁期间另一个进程可能已经完成迁移。
        if (Number(db!.prepare("PRAGMA user_version").get()?.user_version) > index) return;
        db!.exec(sql);
        if(index === 8) removeAllCanceledRenewals(db!);
        const result = index === 10 ? reclassifyOtherServices(db!) : undefined;
        db!.exec("PRAGMA user_version = " + (index + 1));
        return result;
      });
      if (summary && filename !== ":memory:") console.log("011 其他服务归类", JSON.stringify(summary));
      db.exec("PRAGMA optimize");
    }
    return db;
  } catch (error) {
    try { db?.close(); } catch { /* Preserve the original open/migration error. */ }
    throw new Error("数据库打开或迁移失败，请检查文件权限与磁盘空间。", { cause: error });
  }
}

/** Execute related statements atomically. Rollback never masks the original failure. */
export function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    try { db.exec("ROLLBACK"); } catch { /* Original exception is reported by the request boundary. */ }
    throw error;
  }
}
