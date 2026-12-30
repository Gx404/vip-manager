import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { shiftDate, type Subscription } from "@/lib/subscriptions";
import { accountLabel, type Ledger } from "@/lib/wallet";
import { subscriptionEvents, type CalendarEvent } from "../../../../shared/subscription-calendar.ts";
import { money } from "../../../../shared/currency.ts";
import { ServiceLogo } from "../service-logo";
import { DatePicker } from "../ui/date-picker";

type Props = {
  today: string; items: Subscription[]; ledger?: Ledger; keyword: string;
  detail: (item: Subscription) => void; payment: (id: string, account: string) => void;
};
const labels = { all: "全部", opening: "开通", renewal: "续费", expiry: "到期" };

export function SubscriptionCalendar({ items, today, ledger, keyword, detail, payment }: Props) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [day, setDay] = useState("");
  const [filter, setFilter] = useState("all");
  const first = month + "-01";
  const offset = (new Date(first).getUTCDay() + 6) % 7;
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
  const accounts = new Map(items.map(item => [item.id, item]));
  const all = useMemo(() => subscriptionEvents(items, today, ledger), [items, today, ledger]);
  const events = all.filter(event => {
    if (!event.date.startsWith(month) || (ledger && filter !== "all" && event.kind !== filter)) return false;
    if (!keyword) return true;
    const item = accounts.get(event.subscriptionId);
    return [event.name, event.alias, item?.name, item?.plan, item?.note, event.kind !== "expiry" ? event.payment.plan : ""]
      .join(" ").toLowerCase().includes(keyword);
  });
  const byDay = new Map<string, CalendarEvent[]>();
  for (const event of events) {
    if (!byDay.has(event.date)) byDay.set(event.date, []);
    byDay.get(event.date)!.push(event);
  }
  const rows = day ? byDay.get(day) ?? [] : events;
  function go(key: string) {
    setMonth(key.slice(0, 7));
    setDay("");
  }
  return (
    <section className="calendar" aria-label="订阅日历">
      <div>
        <div className="calbar">
          <button className="icon-button" aria-label="上月" disabled={month === "1900-01"} onClick={() => go(shiftDate(first, -1))}>
            <ChevronLeft />
          </button>
          <DatePicker label="日历月份" value={month} today={today} monthOnly onChange={go} />
          <button className="icon-button" aria-label="下月" disabled={month === "2200-12"} onClick={() => go(shiftDate(first, last))}>
            <ChevronRight />
          </button>
          <button className="text-action" onClick={() => go(today)}>回到本月</button>
        </div>
        {ledger && <div className="event-filters" role="group" aria-label="事件类型">
          {(["all", "opening", "renewal", "expiry"] as const).map(kind =>
            <button key={kind} aria-pressed={filter === kind} data-kind={kind}
              onClick={() => { setFilter(kind); setDay(""); }}>{labels[kind]}</button>)}
        </div>}
        <div className="dates">
          {Array.from("一二三四五六日", s => <small key={s}>{s}</small>)}
          {Array.from({ length: last }, (_, n) => {
            const date = shiftDate(first, n);
            const due = byDay.get(date) ?? [];
            const summary = due.map(e => labels[e.kind] + " " + accountLabel(e)).join("、");
            return (
              <button key={date} className="cell" aria-current={date === today ? "date" : undefined}
                aria-pressed={date === day} aria-label={date + " " + due.length + " 项 " + summary}
                title={summary} style={{ gridColumnStart: n === 0 ? offset + 1 : undefined }}
                onClick={() => setDay(day === date ? "" : date)}>
                <b>{n + 1}</b>
                <div className="cal-icons">
                  {due.slice(0, due.length > 3 ? 2 : 3).map((e, i) => <div key={i} data-kind={e.kind}><ServiceLogo name={e.name} /></div>)}
                  {due.length > 1 && <em className="compact-count">+{due.length - 1}</em>}
                  {due.length > 3 && <em className="wide-count">+{due.length - 2}</em>}
                </div>
              </button>
            );
          })}
        </div>
      </div>
      <aside>
        <div className="calbar" aria-live="polite">
          <h2>{day || "当月事件"} · {rows.length} 项</h2>
          {day && <button className="text-action" onClick={() => setDay("")}>整月</button>}
        </div>
        <div className="agenda" key={day + month + filter}>
          {rows.map(event => {
            const due = event.kind === "expiry";
            const p = !due && event.payment;
            return <button className="receipt" data-kind={event.kind}
              key={due ? "due-" + event.subscriptionId : event.logId}
              onClick={() => due ? detail(accounts.get(event.subscriptionId)!) : payment(event.logId, event.subscriptionId)}>
              <ServiceLogo name={event.name} />
              <div>
                <strong>{accountLabel(event)}</strong>
                <small>{event.date} · <span>{labels[event.kind]}</span>
                  {!due && !accounts.has(event.subscriptionId) && " · 已删除"}</small>
                {p && <small>{event.kind === "opening" && p.paidOn !== event.date ? p.paidOn + " 付款 · " : ""}
                  {p.startDate} 至 {p.endDate}</small>}
              </div>
              {due ? <b>{event.expired ? "已过期" : event.autoRenew ? "自动续期" : "待续费"}</b>
                : <b>{money(event.payment.amount, event.payment.currency)}<small>已实付</small></b>}
            </button>;
          })}
          {!rows.length && <small>{day ? "当日" : "当月"}没有符合条件的事件</small>}
        </div>
      </aside>
    </section>
  );
}
