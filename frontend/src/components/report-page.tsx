import { useMemo, useState } from "react";
import { Popover } from "radix-ui";
import { ArrowLeft, ArrowUpRight, CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { cycles, type Subscription } from "@/lib/subscriptions";
import type { LedgerState } from "@/lib/wallet";
import { reportRanges } from "@/lib/spending-overview";
import { money } from "../../../shared/currency.ts";
import { pendingRenewals } from "../../../shared/payment-reports.ts";
import { reportEntries, type ReportEntry } from "../../../shared/report-entries.ts";
import { distributions, memberRanking, paymentCycle, paymentOverview, priceChanges, totals, type Totals } from "../../../shared/spending-analysis.ts";
import { amount, Categories, count, percent, Ranking, Trend, type Inspect } from "./spending-charts";
import { ContextHelp } from "./context-help";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { PaymentDetails } from "./payment-details";
import { ServiceLogo } from "./service-logo";
import { Choice } from "./ui/choice";

function comparison(label: string, current: Totals, previous: Totals) {
  if (!current.count || current.missingRates || previous.missingRates || !previous.amount) return label + " —";
  const change = (current.amount / previous.amount - 1) * 100;
  return label + " " + (change > 0 ? "↑ " : change < 0 ? "↓ " : "") + Math.abs(change).toFixed(1) + "%";
}

type OverviewData = ReturnType<typeof paymentOverview>;
function Overview({ data, label, inspect }: { data: OverviewData; label: string; inspect: Inspect }) {
  const { summary, average, perPayment, elapsed, previousMonth, previousYear } = data;
  const accounts = new Set(summary.rows.map(r => r.subscriptionId)).size;
  const cards = [
    { title: label + "实付", value: amount(summary), note: previousYear
      ? [previousMonth && comparison("环比", summary, previousMonth), comparison("同比", summary, previousYear)].filter(Boolean).join(" · ")
      : "按付款日累计" },
    { title: previousMonth ? "日均实付" : "月均实付", value: average === null ? "—" : money(average),
      note: elapsed + (previousMonth ? " 个自然日" : " 个自然月") },
    { title: "单笔均额", value: perPayment === null ? "—" : money(perPayment), rows: summary.rows.filter(r => r.amount !== null),
      note: "按已折算的 " + (summary.count - summary.missingRates) + " 笔计算" },
    { title: "付款笔数", value: count(summary), note: accounts + " 个会员账号" },
  ];
  return <div className="report-kpis">
    {cards.map(({ title, value, note, rows = summary.rows }) =>
      <button key={title} onClick={() => inspect(title, rows)}>
        <span>{title}</span><strong>{value}</strong><small>{note}</small>
      </button>)}
  </div>;
}

function Members({ rows, range, inspect }: { rows: ReportEntry[]; range: string; inspect: Inspect }) {
  const [merged, setMerged] = useState(true);
  const ranking = useMemo(() => memberRanking(rows, merged), [rows, merged]);
  return <section className="report-section">
    <div className="analysis-filter">
      <h3>会员消费排行<ContextHelp label="会员消费排行说明">按实付金额排序。累计天数取所选付款对应的完整账期，含预付天数，同组重叠日期只计一次。</ContextHelp></h3>
      <div className="viewbar">
        <button aria-pressed={merged} onClick={() => setMerged(true)}>按品牌</button>
        <button aria-pressed={!merged} onClick={() => setMerged(false)}>独立账号</button>
      </div>
    </div>
    <Ranking key={range + merged} rows={ranking} render={(r, index) =>
      <button key={r.id} onClick={() => inspect(r.label, r.rows)}>
        <small>{index + 1}</small><ServiceLogo name={r.name} />
        <span>{r.label}<small>{merged && r.accounts > 1 && r.accounts + " 个账号 · "}{count(r)}</small></span>
        <b>{amount(r)}<small>累计 {r.days} 天</small></b>
      </button>} />
  </section>;
}

const dimensions = {
  币种分布: "按付款币种合计原币金额，右侧按每笔付款保存的历史汇率折合人民币。",
  周期分布: "按实际账期推断月、季、年，其余归自定义。与自然周期重合的自定义账期无法区分。",
  价格变化: "按后一笔付款日筛选。比较同账号、同名套餐、同币种的连续同周期原币实付，自定义须等天数。差异可能来自优惠。范围外的前价仅供对照。",
};
function Breakdown({ rows, summary, groups, inspect }: {
  rows: ReportEntry[]; summary: Totals; groups: ReturnType<typeof distributions>; inspect: Inspect;
}) {
  const [dimension, setDimension] = useState<keyof typeof dimensions>("币种分布");
  const { currencies, cycles: periods } = groups;
  const changes = useMemo(() => {
    if (dimension !== "价格变化") return [];
    const ids = new Set(summary.rows.map(r => r.id));
    return priceChanges(rows).filter(c => ids.has(c.after.id));
  }, [rows, summary, dimension]);
  return <section className="report-section report-composition" aria-label="支出构成">
    <div className="analysis-filter">
      <h3>支出构成<ContextHelp label={dimension + "说明"}>{dimensions[dimension]}</ContextHelp></h3>
      <div className="viewbar" role="group" aria-label="分析维度">
        {(Object.keys(dimensions) as (keyof typeof dimensions)[]).map(name =>
          <button key={name} aria-pressed={dimension === name} onClick={() => setDimension(name)}>{name}</button>)}
      </div>
    </div>
    <div className="rank-list">
      {dimension === "币种分布" && currencies.map(r => <button key={r.id} onClick={() => inspect(r.id, r.rows)}>
        <span>{r.id === "CNY" ? "CNY · " : ""}{money(r.original, r.id)}<small>{count(r)}</small></span>
        <b>{amount(r)}</b>
      </button>)}
      {dimension === "周期分布" && periods.map(r => <button key={r.id} onClick={() => inspect(cycles[r.id], r.rows)}>
        <span>{cycles[r.id]}<small>{count(r)}</small></span>
        <b>{amount(r)}<small>{percent(r, summary.amount)}</small></b>
      </button>)}
      {dimension === "价格变化" && changes.map(({ before, after }) =>
        <button key={after.id} onClick={() => inspect("价格变化", [after, before])}>
          <ServiceLogo name={after.label} />
          <span>{[after.label, after.alias, after.plan].filter(Boolean).join(" · ")}
            <small>{after.paidOn} · {cycles[paymentCycle(after)]}</small>
          </span>
          <b>{money(before.originalAmount, before.currency)} → {money(after.originalAmount, after.currency)}</b>
        </button>)}
    </div>
    {dimension === "价格变化" && !changes.length && <p className="muted">暂无可确认的价格变化</p>}
  </section>;
}

type Selection = { label: string; ids: Set<string> };
function Receipts({ rows, selection, period, close }: {
  rows: ReportEntry[]; selection: Selection; period: string; close: () => void;
}) {
  const [account, setAccount] = useState("");
  const selected = rows.filter(r => selection.ids.has(r.id));
  const accounts = memberRanking(selected, false);
  const filtered = accounts.find(r => r.id === account) ?? totals(selected);
  const details = filtered.rows.map(row => ({ ...row, allocated: row.amount })).sort((a, b) => b.paidOn.localeCompare(a.paidOn));
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="membership-dialog payment-dialog" aria-describedby={undefined}>
      <DialogHeader><DialogTitle>{selection.label}</DialogTitle></DialogHeader>
      {accounts.length > 1 && <Choice label="明细会员" value={account} onChange={setAccount}
        options={[["", "全部会员"], ...accounts.map((a): [string, string] => [a.id, a.label + " · " + amount(a)])]} />}
      <PaymentDetails report={{ details, total: filtered.amount, missingRates: filtered.missingRates }} periodLabel={period + " · 实际付款"} />
    </DialogContent>
  </Dialog>;
}

type Props = {
  items: Subscription[]; today: string; ledger: LedgerState; retry: () => void;
  period: string; onBack: () => void; onHistory: () => void;
};
export function ReportPage({ items, today, ledger, retry, period, onBack, onHistory }: Props) {
  const [range, setRange] = useState(period);
  const [selection, setSelection] = useState<Selection | null>(null);
  const inspect: Inspect = (label, entries) => setSelection({ label, ids: new Set(entries.map(r => r.id)) });
  const rows = useMemo(() => reportEntries(ledger.data?.logs ?? [], items, today).confirmed, [ledger.data, items, today]);
  const pending = useMemo(() => ledger.data ? pendingRenewals(ledger.data.logs, today, ledger.data.billingFacts).length : 0,
    [ledger.data, today]);
  const month = today.slice(0, 7);
  const years = useMemo(() => {
    const end = Number(today.slice(0, 4));
    const start = rows.reduce((first, r) => Math.min(first, Number(r.paidOn.slice(0, 4))), end);
    return Array.from({ length: end - start + 1 }, (_, i) => String(start + i));
  }, [rows, today]);
  const overview = useMemo(() => paymentOverview(rows, today, range), [rows, today, range]);
  const { summary } = overview;
  const groups = useMemo(() => distributions(summary.rows), [summary]);
  const year = range.slice(0, 4);
  const label = !range ? "全部" : range.length === 4 ? year + " 年" : range;
  const ready = ledger.data && !ledger.error;
  function changeRange(value: string) {
    setSelection(null);
    setRange(value);
  }
  return <section className="report-page" aria-label="支出分析">
    <div className="report-heading">
      <div className="title-with-help">
        <h2>支出分析</h2>
        <ContextHelp label="支出分析说明">
          按实际付款日和历史汇率折合人民币，含已过期和已保留的账单。月均从首笔付款所在月或所选年初算起，当年、当月只计至今天。
          环比对照完整上月，同比对照上年或上年同月。数据不完整或基数为零时不显示涨跌幅。
        </ContextHelp>
      </div>
      <div className="report-links">
        <button className="text-action" onClick={onHistory}>管理流水{pending > 0 && " · " + pending + " 笔待确认"}<ArrowUpRight size={14} /></button>
        <button className="button light" onClick={onBack}><ArrowLeft size={16} />返回订阅</button>
      </div>
    </div>
    <ReportTimebar range={range} years={years} current={month} change={changeRange} />
    {!ready ? ledger.error ? <div role="alert" className="sync-banner">{ledger.error}<button onClick={retry}>重新读取</button></div>
      : <p className="muted">正在读取付款…</p> : <>
      {!!summary.missingRates && <div className="sync-banner" role="status">
        {summary.missingRates} 笔缺汇率，保留原币和笔数，人民币金额和占比仅计已折算部分。
        <button onClick={() => inspect("缺汇率", summary.rows.filter(r => r.amount === null))}>查看待补明细</button>
      </div>}
      <Overview data={overview} label={label} inspect={inspect} />
      {summary.count ? <div className="report-columns">
        <Categories key={range} rows={groups.categories} summary={summary} inspect={inspect} />
        <Members range={range} rows={summary.rows} inspect={inspect} />
      </div> : <div className="ledger-empty">所选范围暂无实付记录</div>}
      <Trend key={range} rows={summary.rows} years={years} range={range} inspect={inspect} />
      {!!summary.count && <Breakdown rows={rows} summary={summary} groups={groups} inspect={inspect} />}
      {selection && <Receipts rows={summary.rows} selection={selection} period={label} close={() => setSelection(null)} />}
    </>}
  </section>;
}

function ReportTimebar({ range, years, current, change }: {
  range: string; years: string[]; current: string; change: (range: string) => void;
}) {
  const [lastMonth, setLastMonth] = useState(range.length === 7 ? range : (range || current.slice(0, 4)) + current.slice(4));
  const [open, setOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState("");
  const monthly = range.length === 7;
  const year = lastMonth.slice(0, 4);
  const month = Number(lastMonth.slice(5));
  const ranges = reportRanges(lastMonth);
  const first = years[0]!;
  const last = years[years.length - 1]!;
  const options = monthly ? Array.from({ length: 12 }, (_, i) => pickerYear + "-" + String(i + 1).padStart(2, "0"))
    : [...years].reverse();
  function choose(value: string) {
    if (value) setLastMonth(value.length === 4 ? value + lastMonth.slice(4) : value);
    setOpen(false);
    change(value);
  }
  function step(delta: number) {
    choose(monthly ? new Date(Date.UTC(Number(year), month - 1 + delta, 1)).toISOString().slice(0, 7)
      : String(Number(year) + delta));
  }
  return <div className="analysis-controls" role="group" aria-label="全局统计范围">
    <div className="time-tabs" role="group" aria-label="统计周期">
      {ranges.map(({ label, value }, index) => (
        <button key={label} aria-pressed={range === value} onClick={() => choose(value)}
          onKeyDown={event => {
            const count = ranges.length;
            const target = event.key === "ArrowRight" ? (index + 1) % count
              : event.key === "ArrowLeft" ? (index + count - 1) % count
              : event.key === "Home" ? 0 : event.key === "End" ? count - 1 : null;
            if (target === null) return;
            event.preventDefault();
            event.currentTarget.parentElement?.querySelectorAll("button")[target]?.focus();
            choose(ranges[target].value);
          }}>{label}</button>
      ))}
    </div>
    <div className="range-date">
      {!range ? <span>{first} 年 1 月 – {last} 年 12 月</span> : <>
        <button aria-label={monthly ? "上个月" : "上一年"} disabled={year <= first && (!monthly || month === 1)}
          onClick={() => step(-1)}><ChevronLeft /></button>
        <Popover.Root open={open} onOpenChange={value => { setPickerYear(year); setOpen(value); }}>
          <Popover.Trigger><CalendarDays />{year} 年 {monthly && month + " 月"}<ChevronDown /></Popover.Trigger>
          <Popover.Portal>
            <Popover.Content className="range-pop" sideOffset={10} collisionPadding={14} aria-label="选择统计时间">
              {monthly && <div className="range-date">
                <button aria-label="上一年" disabled={pickerYear <= first}
                  onClick={() => setPickerYear(String(Number(pickerYear) - 1))}><ChevronLeft /></button>
                <b>{pickerYear} 年</b>
                <button aria-label="下一年" disabled={pickerYear >= last}
                  onClick={() => setPickerYear(String(Number(pickerYear) + 1))}><ChevronRight /></button>
              </div>}
              <div className="range-options">
                {options.map((value, i) => <button key={value} aria-pressed={range === value} onClick={() => choose(value)}>
                  {monthly ? i + 1 + " 月" : value + " 年"}
                </button>)}
              </div>
              <button onClick={() => choose(monthly ? current : current.slice(0, 4))}>{monthly ? "回到本月" : "回到今年"}</button>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
        <button aria-label={monthly ? "下个月" : "下一年"} disabled={year >= last && (!monthly || month === 12)}
          onClick={() => step(1)}><ChevronRight /></button>
      </>}
    </div>
  </div>;
}
