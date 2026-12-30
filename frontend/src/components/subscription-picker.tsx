import { useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { Popover } from "radix-ui";
import type { Subscription } from "@/lib/subscriptions";
import { accountLabel } from "@/lib/wallet";
import { money } from "../../../shared/currency.ts";
import type { RenewalLog } from "../../../shared/renewals.ts";
import { ServiceLogo } from "./service-logo";
import { cycleName } from "./subscription-card";

type Props = {
  items: Subscription[];
  logs: RenewalLog[];
  value: string;
  onChange: (id: string) => void;
};
type Option = Pick<Subscription, "id" | "name" | "plan" | "alias" | "endDate"> & {
  cost: string;
  removed?: boolean;
  identifier?: string;
};

function optionsFor(items: Subscription[], logs: RenewalLog[]) {
  const choices = new Map<string, Option>();
  const firstByLabel = new Map<string, Option>();
  for (const item of items) {
    const option: Option = { ...item, cost: money(item.amount, item.currency) + " / " + cycleName(item) };
    const key = JSON.stringify([item.name, item.plan, item.alias ?? ""]);
    const first = firstByLabel.get(key);
    if (first) {
      first.identifier = "#" + first.id.slice(0, 6);
      option.identifier = "#" + item.id.slice(0, 6);
    } else firstByLabel.set(key, option);
    choices.set(item.id, option);
  }
  // 已删除订阅只能使用保留的最后一笔快照，不能猜测原续费周期。
  for (const log of logs) {
    const p = log.payment;
    const previous = choices.get(log.subscriptionId);
    const endDate = p?.endDate ?? log.newEndDate;
    if (previous && (!previous.removed || previous.endDate >= endDate)) continue;
    choices.set(log.subscriptionId, {
      id: log.subscriptionId, name: log.subscriptionName, plan: p?.plan ?? "", removed: true, endDate,
      identifier: "已删除 " + log.subscriptionId.slice(0, 6),
      cost: p ? money(p.amount, p.currency) + " / 期" : "金额未知",
    });
  }
  return choices;
}

export function SubscriptionPicker({ items, logs, value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const list = useId();
  const choices = useMemo(() => optionsFor(items, logs), [items, logs]);
  const selected = choices.get(value);
  const tokens = query.trim().toLowerCase().split(/\s+/);
  const results = [...choices.values()].filter(item => {
    const text = [item.name, item.alias, item.plan, item.identifier].filter(Boolean).join(" ").toLowerCase();
    return tokens.every(token => text.includes(token));
  });
  function choose(id: string) {
    onChange(id);
    setOpen(false);
  }
  return <Popover.Root modal open={open} onOpenChange={next => {setOpen(next); setQuery("");}}>
    <Popover.Trigger className="choice-trigger account-trigger" aria-label="筛选订阅">
      {selected && <ServiceLogo name={selected.name} />}
      <span>{selected ? accountLabel(selected) + (selected.identifier ? " · " + selected.identifier : "") : "全部订阅"}</span>
      <ChevronDown size={15} />
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content className="account-menu" align="start" sideOffset={6} collisionPadding={10}
        aria-label="选择订阅" onOpenAutoFocus={e => { e.preventDefault(); search.current?.focus(); }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          const buttons = [...event.currentTarget.querySelectorAll("button")];
          const index = buttons.indexOf(event.target as HTMLButtonElement);
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const next = index + (event.key === "ArrowDown" ? 1 : -1);
            (next < 0 ? search.current : buttons[Math.min(next, buttons.length - 1)])?.focus();
          } else if (index < 0 && event.key === "Enter" && results.length === 1) {
            event.preventDefault();
            choose(results[0].id);
          }
        }}>
        <div className="account-search"><Search size={16} />
          <input ref={search} type="search" aria-controls={list} autoComplete="off" value={query}
            onChange={e => setQuery(e.target.value)} placeholder="搜索名称、别名或套餐" aria-label="搜索名称、别名或套餐" />
        </div>
        <div id={list} className="account-options">
          {!query.trim() && <button aria-pressed={!value} onClick={() => choose("")}>
            全部订阅 <small>{choices.size} 项</small>{!value && <Check size={16} />}
          </button>}
          {results.map(item => <button key={item.id} aria-pressed={value === item.id} onClick={() => choose(item.id)}>
            <ServiceLogo name={item.name} />
            <span><strong>{item.name}</strong>
              <small>{[item.alias, item.plan, item.identifier].filter(Boolean).join(" · ")}</small>
            </span>
            <span><b>{item.cost}</b><small>{item.endDate} {item.removed ? "期末" : "到期"}</small></span>
            {value === item.id && <Check size={16} />}
          </button>)}
          {!results.length && <p className="muted" role="status">没有匹配的订阅</p>}
        </div>
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}
