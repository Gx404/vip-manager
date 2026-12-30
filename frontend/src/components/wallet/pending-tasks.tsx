import { useEffect, useState } from "react";
import { ChevronDown, ListChecks } from "lucide-react";
import { apiRequest } from "@/lib/api";
import { matches, statusText, type LedgerState, type MembershipActions } from "@/lib/wallet";
import type { Subscription } from "@/lib/subscriptions";
import { pendingRenewals } from "../../../../shared/payment-reports.ts";
import type { ReconciliationPeriod } from "../../../../shared/payments.ts";
import { ReconciliationDialog } from "../reconciliation-dialog";

type Props = {
  today: string;
  due: Subscription[];
  pending: ReturnType<typeof usePendingPeriods>;
  actions: MembershipActions;
  detail: (item: Subscription) => void;
  refresh: () => void;
};

type Pending = { periods: ReconciliationPeriod[]; automatic: Set<string> };
const empty: Pending = { periods: [], automatic: new Set() };

export function usePendingPeriods(items: Subscription[], today: string, ledger: LedgerState, enabled: boolean) {
  const [pending, setPending] = useState(empty);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let stale = false;
    setFailed(false);
    async function load() {
      if (!ledger.data || !enabled) return setPending(empty);
      const active = new Set(items.filter((item) => matches(item, "使用中", today)).map((item) => item.id));
      if (!active.size) return setPending(empty);
      const { logs, billingFacts } = ledger.data;
      const pending = pendingRenewals(logs, today, billingFacts).filter((log) => active.has(log.subscriptionId));
      // 初始账期和自动顺延分别核对。跨期顺延以服务端拆分、排除已付与作废后的账期为准。
      const unique = new Map<string, ReconciliationPeriod>();
      const automatic = new Set<string>();
      async function collect(path: string, renewed = false) {
        const data = await apiRequest<{ periods: ReconciliationPeriod[] }>(path);
        for (const p of data.periods) {
          if (!active.has(p.subscriptionId) || p.startDate > today) continue;
          unique.set([p.subscriptionId, p.startDate, p.endDate].join(":"), p);
          if (renewed) automatic.add(p.subscriptionId);
        }
      }
      await collect("/payments/reconciliation");
      for (const log of pending) {
        if (stale) return;
        await collect("/payments/pending-periods?id=" + encodeURIComponent(log.id), log.kind === "automatic");
      }
      if (!stale) setPending({ periods: [...unique.values()], automatic });
    }
    void load().catch(() => {
      if (!stale) {
        setFailed(true);
        setPending(empty);
      }
    });
    return () => { stale = true; };
  }, [enabled, items, ledger, today]);
  return { ...(enabled && ledger.data ? pending : empty), failed };
}

export function PendingTasks({ today, due, actions, detail, refresh, pending }: Props) {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<ReconciliationPeriod>();
  const { periods, failed } = pending;

  const total = due.length + periods.length;
  return <>
    {failed && <div className="sync-banner" role="alert">待核对账期读取失败<button onClick={refresh}>重试</button></div>}
    {total > 0 && <section className="tasks">
      <button className="task-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ListChecks size={17} /><b>待处理 {total}</b>
        {due.length > 0 && <span>临期 {due.length} 项</span>}
        {periods.length > 0 && <span>待核对 {periods.length} 期</span>}
        <ChevronDown size={16} />
      </button>
      {open && <div className="task-list">
        {due.map((item) => <div key={item.id}>
          <button onClick={() => detail(item)}>{item.name}{item.alias && " · " + item.alias}<small>{statusText(item, today)} · {item.autoRenew ? "自动" : "手动"}续费</small></button>
          {item.autoRenew ? <button className="button" onClick={() => detail(item)}>查看详情</button> :
            <button className="button" disabled={actions.locked(item)} onClick={() => actions.renew(item)}>记续费</button>}
        </div>)}
        {periods.map((p) => <div key={[p.subscriptionId,p.startDate,p.endDate].join(":")}>
          <span>{p.subscriptionName}{p.alias && " · " + p.alias}<small>{p.startDate} 至 {p.endDate}</small></span>
          <button className="button" onClick={() => setTarget(p)}>核对付款</button>
        </div>)}
      </div>}
    </section>}
    {target && <ReconciliationDialog open initialPeriod={target} today={today} onClose={() => setTarget(undefined)} onChanged={refresh} />}
  </>;
}
