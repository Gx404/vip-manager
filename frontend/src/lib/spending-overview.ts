import { paymentReport } from "../../../shared/payment-reports.ts";
import type { Subscription } from "../../../shared/subscriptions.ts";
import type { RenewalLog } from "../../../shared/renewals.ts";

export function reportRanges(month: string) {
  return [
    { label: "月度统计", value: month },
    { label: "年度统计", value: month.slice(0, 4) },
    { label: "全部记录", value: "" },
  ];
}

export function spendingOverview(logs: RenewalLog[], items: Subscription[], today: string) {
  // 从完整流水取付款快照，保留过期、已删除和后来改分类的订阅。
  const paid = logs.filter(log => log.payment);
  const month = today.slice(0, 7);
  const year = today.slice(0, 4);
  const yearly = paymentReport(paid, items, today, year, "cash");
  const monthly = paymentReport(paid.filter(log => log.payment!.paidOn.startsWith(month)), items, today, month, "cash");
  return { monthly, yearly };
}
