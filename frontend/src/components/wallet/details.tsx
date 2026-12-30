import { useState } from "react";
import { Dialog } from "radix-ui";
import { Dialog as Drawer } from "../ui/dialog";
import { X } from "lucide-react";
import { billingProgress, dateNumber } from "@/lib/subscriptions";
import { price, type LedgerState } from "@/lib/wallet";
import { paymentReport } from "../../../../shared/payment-reports.ts";
import { SubscriptionCard, type CardProps } from "../subscription-card";
import { ServiceLogo } from "../service-logo";

// 合并已知服务区间，重叠、尚未开始和中断期间不会重复记天数。
function elapsed(intervals: { startDate: string; endDate: string }[], today: string) {
  let last = "",
    days = 0;
  for (const interval of intervals.sort((a, b) => a.startDate.localeCompare(b.startDate))) {
    const start = last > interval.startDate ? last : interval.startDate;
    const end = interval.endDate > today ? today : interval.endDate;
    if (start < end) {
      days += dateNumber(end) - dateNumber(start);
      last = end;
    }
  }
  return days;
}

export function subscriptionSummary(item: CardProps["item"], today: string, ledger: LedgerState) {
  const report =
    ledger.data &&
    paymentReport(
      ledger.data.logs.filter((log) => log.subscriptionId === item.id),
      [item],
      today,
      "",
    );
  const rows = report?.details.slice().sort((a, b) => b.paidOn.localeCompare(a.paidOn)) ?? [];
  const schedules =
    ledger.data?.logs.filter(
      (log) => log.subscriptionId === item.id && !log.undoneAt && log.payment?.source !== "backfill",
    ) ?? [];
  const coverage = schedules.flatMap((log) => [
    { startDate: log.previousStartDate, endDate: log.previousEndDate },
    { startDate: log.newStartDate, endDate: log.newEndDate },
  ]);
  const duration = elapsed(
    [...rows, ...coverage, { startDate: item.coverageStartDate ?? item.startDate, endDate: item.endDate }],
    today,
  );

  return { report, rows, duration };
}

export function AccountReceipts({ summary, alias, disabled, history }: {
  summary: ReturnType<typeof subscriptionSummary>; alias?: string; disabled: boolean; history: () => void;
}) {
  return <details>
    <summary>续费记录 <span>{summary.report ? summary.rows.length + " 笔" : "—"}</span></summary>
    {summary.rows.map(row => (
      <div key={row.id} className="receipt">
        <ServiceLogo name={row.label} />
        <div>{row.label}{alias && " · " + alias}<small>{row.paidOn} · 实付</small></div>
        <div>
          {price(row.originalAmount, row.currency)}
          {row.currency !== "CNY" && <small>{row.amount === null ? "缺汇率" : "≈ " + price(row.amount)}</small>}
        </div>
      </div>
    ))}
    <button type="button" className="text-action" disabled={disabled} onClick={history}>管理流水与待核对付款</button>
  </details>;
}

export function PeriodDetails({ item, today }: Pick<CardProps, "item" | "today">) {
  const { current, next } = billingProgress(item, today);
  const period = current ?? next ?? item;
  return (
    <div className="panel">
      <div className="pair">
        实际到期<b>{item.endDate}</b>
      </div>
      <div className="pair">
        {period.startDate > today ? "下期区间" : item.endDate < today ? "末期区间" : "本期区间"}
        <b>
          {period.startDate} 至 {period.endDate}
        </b>
      </div>
      {current && next && (
        <div className="pair">
          下期区间
          <b>
            {next.startDate} 至 {next.endDate}
          </b>
        </div>
      )}
    </div>
  );
}

export function DetailDrawer({ close, ...props }: CardProps & { close: () => void }) {
  const [open, setOpen] = useState(true);
  const [trigger] = useState(() => document.activeElement);
  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="sheet-shade" />
        <Dialog.Content className="sheet" aria-describedby={undefined} onCloseAutoFocus={() => {
          if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
          close();
        }}>
          <div className="sheetbar">
            <Dialog.Title>订阅详情</Dialog.Title>
            <Dialog.Close className="icon-button" aria-label="关闭详情">
              <X size={19} />
            </Dialog.Close>
          </div>
          <div className="sheetbody">
            <SubscriptionCard {...props} detail />
            <PeriodDetails {...props} />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Drawer>
  );
}
