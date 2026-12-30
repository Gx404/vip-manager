import { useMemo, useState, type ReactNode } from "react";
import { money } from "../../../shared/currency.ts";
import type { ReportEntry } from "../../../shared/report-entries.ts";
import { paymentTrend, type Totals } from "../../../shared/spending-analysis.ts";
import { Choice } from "./ui/choice";
import { ContextHelp } from "./context-help";

export type Inspect = (label: string, rows: ReportEntry[]) => void;
export const amount = (row: Totals) => row.count === row.missingRates ? "—" : money(row.amount);
export const count = (row: Totals) => row.count + " 笔";
export const percent = (row: Totals, total: number) =>
  !total || row.missingRates === row.count ? "—" : (100 * row.amount / total).toFixed(1) + "%";

const colors = ["#657c95", "#80a399", "#998ba9", "#c19e7c", "#b58590", "#729ca8",
  "#a0a47f", "#878b99", "#ac8777", "#98adc5", "#ac96a6"];

export function Ranking<T>({ rows, render }: { rows: T[]; render: (row: T, index: number) => ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  return <div>
    <div className="rank-list">{(expanded ? rows : rows.slice(0, 5)).map(render)}</div>
    {rows.length > 5 && <button className="rank-toggle" aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>{expanded ? "收起" : "展开全部"}</button>}
  </div>;
}

type Slice = Totals & { id: string };
export function Categories({ rows, summary, inspect }: { rows: Slice[]; summary: Totals; inspect: Inspect }) {
  const [hover, setHover] = useState("");
  const selected = rows.find(row => row.id === hover);
  function interaction(row: Slice) {
    return {
      onMouseEnter: () => setHover(row.id), onMouseLeave: () => setHover(""),
      onFocus: () => setHover(row.id), onBlur: () => setHover(""),
      onClick: () => inspect(row.id, row.rows),
    };
  }
  let offset = 0;
  return <section className="report-section">
    <h3>分类统计<ContextHelp label="分类统计说明">按付款时的分类统计。环图包含所有有折算金额的分类，占比按已折算总额计算。</ContextHelp></h3>
    <div className="breakdown">
      <div className="donut">
        <svg viewBox="0 0 120 120" aria-label="分类环形图">
          <circle cx="60" cy="60" r="50" stroke="var(--soft)" />
          {rows.map((row, i) => {
            if (!row.amount) return null;
            const share = row.amount * 100 / summary.amount;
            const start = offset;
            offset += share;
            return <circle key={row.id} cx="60" cy="60" r="50" transform="rotate(-90 60 60)"
              pathLength="100" stroke={colors[i % colors.length]} strokeDasharray={share + " 100"}
              strokeDashoffset={-start} opacity={!selected || selected === row ? 1 : .38}
              aria-label={row.id + " " + amount(row)} role="button" tabIndex={0}
              onKeyDown={e => {
                if (e.key === "Enter" || e.key === " ") { e.preventDefault(); inspect(row.id, row.rows); }
              }} {...interaction(row)} />;
          })}
        </svg>
        <div><small>{selected?.id ?? "实付合计"}</small><b>{amount(selected ?? summary)}</b>
          <small>{selected ? percent(selected, summary.amount) : summary.count + " 笔"}</small></div>
      </div>
      <Ranking rows={rows} render={(row, i) =>
        <button key={row.id} className={row === selected ? "highlight" : ""} {...interaction(row)}>
          <i style={{ background: colors[i % colors.length] }} />
          <span>{row.id}<small>{count(row)}</small></span>
          <b>{amount(row)}<small>{percent(row, summary.amount)}</small></b>
        </button>} />
    </div>
  </section>;
}

type TrendProps = { rows: ReportEntry[]; inspect: Inspect; years: string[]; range: string };
export function Trend({ rows, years, range, inspect }: TrendProps) {
  const [category, setCategory] = useState("");
  const [hover, setHover] = useState("");
  const categories = [...new Set(rows.map(r => r.category))].sort();
  const active = categories.includes(category) ? category : "";
  const buckets = useMemo(() => paymentTrend(rows, years, range, active), [rows, years, range, active]);
  const max = Math.max(...buckets.map(b => b.amount), 0.01);
  const current = buckets.find(b => b.key === hover) ?? buckets.filter(b => b.count).at(-1);
  const daily = range.length === 7;
  return <section className="report-section report-composition" aria-label="消费趋势">
    <div className="analysis-filter">
      <h3>消费趋势<ContextHelp label="消费趋势说明">按实际付款日汇总，默认高亮最近有付款的一期。选择柱子查看该期明细，分类筛选仅影响趋势。</ContextHelp></h3>
      <Choice label="趋势分类" value={active} onChange={value => { setCategory(value); setHover(""); }}
        options={[["", "全部分类"], ...categories.map((name): [string, string] => [name, name])]} />
    </div>
    <div className="trend-value" aria-live="polite">
      <span>{!range ? "历年对比" : daily ? range + " 逐日" : range + " 年逐月"}</span>
      {current ? <>{current.key}<strong>{amount(current)}</strong>{count(current)}</> : "暂无实付"}
    </div>
    <div className="chart-scroll">
      <div className={"payment-chart" + (daily ? " daily-chart" : "")}
        style={{ gridTemplateColumns: "repeat(" + buckets.length + ",minmax(0,1fr))",
          minWidth: !range ? buckets.length * 60 : undefined }}>
        {buckets.map((row, i) => {
          const label = row.key + " · " + amount(row) + " · " + count(row);
          const height = row.amount ? Math.max(1.5, row.amount * 100 / max) : 0;
          const tick = !range ? row.key : daily ? i + 1 : i + 1 + "月";
          return <button key={row.key} data-period={row.key} aria-label={label} title={label}
            className={"chart-column" + (row === current ? " selected" : "")}
            onFocus={() => setHover(row.key)} onBlur={() => setHover("")}
            onMouseEnter={() => setHover(row.key)} onMouseLeave={() => setHover("")}
            onClick={() => inspect([active, row.key].filter(Boolean).join(" · "), row.rows)}>
            <svg width="100%" height="100%" aria-hidden="true">
              {height > 0 && !daily && <text x="50%" y={100 - height + "%"} dy="-6" textAnchor="middle">
                {row.amount < 1 ? row.amount.toFixed(2) : Math.round(row.amount)}
              </text>}
              {height > 0 && <rect x={daily ? "18%" : "29%"} width={daily ? "64%" : "42%"} rx="4"
                y={100 - height + "%"} height={height + "%"} />}
            </svg>
            <small>{tick}</small>
          </button>;
        })}
      </div>
    </div>
  </section>;
}
