import { ChevronDown } from "lucide-react";
import { money } from "../../../shared/currency.ts";
import type { paymentReport } from "../../../shared/payment-reports.ts";
import { ServiceLogo } from "./service-logo";

type Report = ReturnType<typeof paymentReport>;
type Category = Report["categories"][number];

export function PaymentCategories({ report, select }: { report: Report; select?: (id: string) => void }) {
  return (
    <ul className="payment-categories">
      {report.categories.map((c) => {
        const row = (
          <>
            <span>{c.label}<small>{c.count} 笔{!!c.missingRates && ` · ${c.missingRates} 笔汇率待补`}</small></span>
            <b>{c.count === c.missingRates ? "汇率待补" : money(c.amount)}</b>
            {!select && <span>{report.total && c.count !== c.missingRates
              ? (100 * c.amount / report.total).toFixed(1) + "%" : "—"}</span>}
          </>
        );
        return <li key={c.id}>{select ? <button onClick={() => select(c.id)}>{row}</button> : <div>{row}</div>}</li>;
      })}
    </ul>
  );
}

export function PaymentDetails({ report, periodLabel, category }: {
  report: Pick<Report, "details" | "total" | "missingRates">;
  periodLabel: string;
  category?: Category;
}) {
  // 分类与实付金额都取自同一份付款快照。
  const rows = category ? report.details.filter((row) => row.category === category.id) : report.details;
  const total = category?.amount ?? report.total;
  const missing = category?.missingRates ?? report.missingRates;
  return (
    <>
      <div className="report-details-heading">
        <div>
          <h3>{category?.label ?? "费用明细"}</h3>
          <small>{periodLabel} · {rows.length} 笔{!!missing && ` · ${missing} 笔缺汇率未计金额`}</small>
        </div>
        <b className="report-period-total">{missing && missing === rows.length ? "汇率待补" : money(total)}</b>
      </div>
      <ul className="report-list">
        {rows.map(r => (
          <li key={r.id} data-source={r.source}>
            <details>
              <summary>
                <ServiceLogo name={r.label} />
                <span>
                  <strong>{r.label}{r.alias && " · " + r.alias}</strong>
                  {(r.plan || r.deleted) && <small>{[r.plan, r.deleted && "已删除 " + r.subscriptionId.slice(0,6)].filter(Boolean).join(" · ")}</small>}
                  <small>{r.paidOn} 付款{!category && " · " + r.category}</small>
                </span>
                <b>{r.allocated === null ? (
                  <>{money(r.originalAmount, r.currency)}<small className="report-fx-pending">汇率待补</small></>
                ) : money(r.allocated)}</b>
                <ChevronDown size={15} />
              </summary>
              <dl>
                <div><dt>账期</dt><dd>{r.startDate} 至 {r.endDate}</dd></div>
                <div><dt>原币实付</dt><dd>{money(r.originalAmount, r.currency)}</dd></div>
                <div><dt>汇率</dt><dd>{r.rate === null ? "汇率待补，暂未计入合计" :
                  r.currency === "CNY" ? "1（人民币）" : "1 " + r.currency + " = ¥" + r.rate + (r.rateDate ? " · " + r.rateDate : "")}</dd></div>
              </dl>
            </details>
          </li>
        ))}
      </ul>
      {!rows.length && <p className="ledger-empty">这段时间暂无已付款记录。</p>}
    </>
  );
}
