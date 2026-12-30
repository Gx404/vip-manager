import { useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { PaymentCategories, PaymentDetails } from "./payment-details";
import { spendingOverview } from "@/lib/spending-overview";
import type { SpendingSummary } from "../../../shared/payment-reports.ts";
import type { Subscription } from "@/lib/subscriptions";
import { price, type LedgerState } from "@/lib/wallet";

type Props = {
  items: Subscription[];
  today: string;
  spending?: SpendingSummary;
  ledger: LedgerState;
  canManage: boolean;
  retry: () => void;
  report: (period: string) => void;
};

type Report = ReturnType<typeof spendingOverview>["yearly"];

function amount(total?: number, count?: number, missing?: number) {
  return total === undefined ? "—" : missing && missing === count ? "汇率待补" : price(total);
}

function CategoryChart({ current, period }: { current: Report; period: string }) {
  const [selection, select] = useState<string | null>(null);
  const [hover, setHover] = useState("");
  const [focus, setFocus] = useState("");
  const categories = current.categories;
  const selected = categories.find(c => c.id === selection);

  function interaction(c: Report["categories"][number], index: number) {
    return {
      className: "category tone" + (index % 5) + ((hover || focus) === c.id ? " preview" : ""),
      "aria-label": c.label + " " + amount(c.amount, c.count, c.missingRates) + " 实付明细",
      "aria-haspopup": "dialog" as const,
      onMouseEnter: () => setHover(c.id),
      onMouseLeave: () => setHover(""),
      onFocus: () => { setHover(""); setFocus(c.id); },
      onBlur: () => setFocus(""),
      onClick: () => { setHover(""); select(c.id); },
    };
  }

  return (
    <>
      <div className="segments">
        {categories.map((c, n) => c.amount > 0 && (
          <button key={c.id} style={{ flexGrow: c.amount / current.total * 100 }} {...interaction(c, n)}><i /></button>
        ))}
      </div>
      <div className="keyline">
        {categories.map((c, n) => (
          <button key={c.id} {...interaction(c, n)}>
            <span><i />{c.label}</span>
            <strong>{amount(c.amount, c.count, c.missingRates)}</strong>
          </button>
        ))}
      </div>
      <Dialog open={selection !== null} onOpenChange={(open) => { if (!open) select(null); }}>
        <DialogContent className="membership-dialog payment-dialog" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>{selected ? "实付明细" : period + " · 全部付款分类"}</DialogTitle>
          </DialogHeader>
          {selected ? (
            <div>
              <PaymentDetails report={current} category={selected} periodLabel={period} />
              <button className="text-action" onClick={() => select("")}>全部付款分类</button>
            </div>
          ) : <PaymentCategories report={current} select={select} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

export function DashboardOverview({ items, today, ledger, spending, report, canManage, retry }: Props) {
  const [selected, setSelected] = useState(0);
  const month = today.slice(0, 7);
  const year = today.slice(0, 4);
  const data = useMemo(() => {
    if (canManage && ledger.data) return spendingOverview(ledger.data.logs, items, today);
  }, [canManage, ledger.data, items, today]);
  const periods = [
    { label: "本月", key: month, current: data?.monthly,
      total: spending?.monthTotal, count: spending?.monthCount, missing: spending?.monthMissingRates },
    { label: "本年", key: year, current: data?.yearly,
      total: spending?.yearTotal, count: spending?.yearCount, missing: spending?.yearMissingRates },
  ];
  const Readout = canManage ? "button" : "div";

  return (
    <section className="metrics" aria-label="订阅总览">
      {periods.map(({ key, current, total, count, missing }, n) => {
        const payments = current?.selectedCount ?? count;
        const pending = current?.missingRates ?? missing;
        return (
          <Readout key={key} className="readout" inert={selected !== n}
            onClick={canManage ? () => report(key) : undefined} title={canManage ? "查看支出分析" : undefined}>
            <span className="ledgerTitle">已实付<small>CNY</small></span>
            <strong className="amount">{amount(current?.total ?? total, payments, pending)}</strong>
            <span className="subline">
              {payments !== undefined && <span>{payments} 笔</span>}
              {!!pending && <span className="missing">{pending} 笔缺汇率未计金额</span>}
            </span>
          </Readout>
        );
      })}
      <div className="switcher">
        {periods.map(({ label }, n) => (
          <button key={label} aria-pressed={selected === n} onClick={() => setSelected(n)}>{label}</button>
        ))}
      </div>
      {!data ? (
        <small className="composition">{!canManage ? (spending ? "公开汇总 · 登录后查看实付明细" : "登录后查看实付账本") :
          ledger.error ? <button onClick={retry}>实付明细读取失败，点击重试</button> : "正在读取实付明细…"}</small>
      ) : periods.map(({ label, key, current }, n) => (
        <div key={key} className="composition" inert={selected !== n}>
          {current?.categories.length ? <CategoryChart current={current} period={key} />
            : <small>{label}暂无实付记录</small>}
        </div>
      ))}
    </section>
  );
}
