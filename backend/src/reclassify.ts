import type { DatabaseSync } from "node:sqlite";
import { inferCategory } from "../../shared/brands.ts";
import { categories } from "../../shared/subscriptions.ts";
import { ApiError } from "./errors.ts";

const otherPayment = `undone_at IS NULL AND payment_json IS NOT NULL
  AND json_extract(payment_json,'$.voidedAt') IS NULL
  AND json_extract(payment_json,'$.category')='其他服务'`;

/** 由订阅更新事务调用。只替换快照中的分类，保留原始金额、汇率和更正记录。 */
export function syncOtherPayments(db: DatabaseSync, owner: number, id: string, category: string) {
  db.prepare(`UPDATE subscription_renewal_logs SET payment_json=json_set(payment_json,'$.category',?)
    WHERE user_id=? AND subscription_id=? AND ${otherPayment}`).run(category,owner,id);
}

/** 仅在 011 迁移事务中执行。先确定订阅的最新分类，再处理有效实付。 */
export function reclassifyOtherServices(db: DatabaseSync) {
  if (!db.isTransaction) throw new Error("分类迁移必须在事务中执行。");
  const subscriptions = db.prepare(`SELECT user_id,id,name,plan,version FROM subscriptions
    WHERE category='其他服务'`).all();
  const updateSubscription = db.prepare(`UPDATE subscriptions SET category=?,version=version+1,updated_at=?
    WHERE user_id=? AND id=? AND version=? AND category='其他服务'`);
  const now = Date.now();
  let updatedSubscriptions = 0;
  for (const row of subscriptions) {
    const category = inferCategory(String(row.name),String(row.plan));
    if (category === "其他服务") continue;
    const result = updateSubscription.run(category,now,row.user_id,row.id,row.version);
    if (result.changes !== 1) throw new ApiError(409,"订阅已变化，分类更新已回滚。","VERSION_CONFLICT");
    updatedSubscriptions++;
  }

  const payments = db.prepare(`SELECT l.user_id,l.id,l.subscription_name,
    json_extract(l.payment_json,'$.plan') AS plan,s.category
    FROM subscription_renewal_logs l
    LEFT JOIN subscriptions s ON s.user_id=l.user_id AND s.id=l.subscription_id
    WHERE ${otherPayment}`).all();
  const updatePayment = db.prepare(`UPDATE subscription_renewal_logs SET payment_json=json_set(payment_json,'$.category',?)
    WHERE user_id=? AND id=? AND ${otherPayment}`);
  let updatedPayments = 0;
  for (const row of payments) {
    const linked = categories.find(category => category === row.category);
    const category = linked && linked !== "其他服务" ? linked :
      inferCategory(String(row.subscription_name),typeof row.plan === "string" ? row.plan : "");
    if (category === "其他服务") continue;
    const result = updatePayment.run(category,row.user_id,row.id);
    if (result.changes !== 1) throw new ApiError(409,"付款已变化，分类更新已回滚。","VERSION_CONFLICT");
    updatedPayments++;
  }
  return {
    updatedSubscriptions, updatedPayments,
    remainingSubscriptions: subscriptions.length - updatedSubscriptions,
    remainingPayments: payments.length - updatedPayments,
  };
}
