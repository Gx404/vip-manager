import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import {
  ArrowUpDown,
  CalendarDays,
  GripVertical,
  LayoutGrid,
  Layers,
  List,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { DropdownMenu as Menu } from "radix-ui";
import { comparePeriodExpiry } from "@/lib/dashboard-helpers";
import { occupiedCategories, monthlyCostCny, type DashboardSnapshot, type Subscription } from "@/lib/subscriptions";
import {
  faceColor,
  price,
  shortCategory,
  accountLabel,
  statusText,
  type LedgerState,
  type MembershipActions,
} from "@/lib/wallet";
import { PendingTasks, usePendingPeriods } from "./pending-tasks";
import { DashboardOverview } from "../dashboard-overview";
import { Choice } from "../ui/choice";
import { ExpiryDate, SubscriptionCard, AutoRenewIcon, cycleName, renewalStatus } from "../subscription-card";
import { ServiceLogo } from "../service-logo";
import type { usePreferences } from "./preferences";
import { DetailDrawer } from "./details";
import { SubscriptionCalendar } from "./calendar";

const views = [
  ["grid", "卡片", LayoutGrid],
  ["calendar", "订阅日历", CalendarDays],
  ["list", "清单", List],
] as const;
type Props = Pick<DashboardSnapshot, "items" | "spending"> & {
  payment: (id: string, account: string) => void;
  preferences: ReturnType<typeof usePreferences>;
  actions: MembershipActions;
  archive: boolean;
  setArchive: (archive: boolean) => void;
  due: Subscription[];
  today: string;
  ledger: LedgerState;
  retry: () => void;
  report: (key: string) => void;
  add: () => void;
};

export function Wallet({ preferences, items: all, today, actions, add, archive, setArchive, due, ...props }: Props) {
  const { prefs, change } = preferences;
  const { view, sort, pins, stack, progress } = prefs;
  const calendar = view === "calendar";
  const [filter, setFilter] = useState("");
  const pending = usePendingPeriods(all, today, props.ledger, actions.canManage);
  const [cardQuery, setCardQuery] = useState<string | null>(null);
  const [calendarQuery, setCalendarQuery] = useState<string | null>(null);
  const query = calendar ? calendarQuery : cardQuery;
  const setQuery = calendar ? setCalendarQuery : setCardQuery;
  const [drawer, setDrawer] = useState("");
  const dragging = useRef("");
  const [over, setOver] = useState("");
  // 待处理入口在两种状态下都能打开当前订阅。
  const detailItem = all.find((i) => i.id === drawer);
  const order = new Map(prefs.order.map((id, n) => [id, n]));
  const sorted = [...all].sort((a, b) => {
    const pin = Number(pins.includes(b.id)) - Number(pins.includes(a.id));
    if (pin) return pin;
    if (sort === "custom") return (order.get(a.id) ?? all.length) - (order.get(b.id) ?? all.length);
    if (sort === "period") return comparePeriodExpiry(a, b, today);
    if (sort === "name") return a.name.localeCompare(b.name, "zh-CN");
    if (sort === "price") return monthlyCostCny(b) - monthlyCostCny(a);
    // 默认按距离今天最近的到期日排列，保留过期组由近到远的顺序。
    if (a.endDate < today && b.endDate < today) return b.endDate.localeCompare(a.endDate);
    return Number(a.endDate < today) - Number(b.endDate < today) || a.endDate.localeCompare(b.endDate);
  });
  const current = sorted.filter((item) => item.endDate >= today);
  const expired = sorted.filter((item) => item.endDate < today);
  const items = archive ? expired : current;
  const categories = archive ? [] : occupiedCategories(items).sort((a, b) => b.count - a.count);
  const activeCategory = categories.some((c) => c.category === filter) ? filter : "";
  const keyword = query?.trim().toLowerCase() ?? "";
  const visible = calendar ? [] : items.filter(
    (i) =>
      (!activeCategory || i.category === activeCategory) &&
      [i.name, i.alias, i.plan, i.note].join(" ").toLowerCase().includes(keyword),
  );

  useEffect(() => {
    if (filter && !activeCategory) setFilter("");
    if (drawer && !detailItem) setDrawer("");
  }, [filter, activeCategory, drawer, detailItem]);
  const track = useRef<HTMLDivElement>(null);
  const categoryOrder = categories.map(c => c.category).join("|");
  useLayoutEffect(() => {
    const bar = track.current;
    const active = bar?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    if (!bar || !active) return;
    const move = () => {
      bar.style.setProperty("--offset", active.offsetLeft + "px");
      bar.style.setProperty("--width", active.offsetWidth + "px");
    };
    move();
    const observer = new ResizeObserver(move);
    observer.observe(bar);
    observer.observe(active);
    return () => observer.disconnect();
  }, [activeCategory, categoryOrder, calendar]);

  useEffect(() => setDrawer(""), [archive]);

  function detail(item: Subscription) {
    if (actions.canManage) actions.edit(item);
    else setDrawer(item.id);
  }
  function card(item: Subscription) {
    const pinned = pins.includes(item.id);
    return {
      item,
      today,
      pinned,
      pending: pending.automatic.has(item.id),
      color: faceColor(item),
      progress,
    };
  }
  function finish(target: string) {
    const source = dragging.current;
    dragging.current = "";
    setOver("");
    if (!target || source === target || !source) return;
    if (pins.includes(source) !== pins.includes(target)) return;
    const ids = sorted.map((i) => i.id);
    const from = ids.indexOf(source),
      to = ids.indexOf(target);
    if (from < 0 || to < 0) return;
    ids.splice(from, 1);
    ids.splice(to, 0, source);
    change({ order: ids, sort: "custom" });
  }
  function hit(event: PointerEvent) {
    return document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-pass]")?.dataset.pass ?? "";
  }
  const layoutLabel = stack ? "切换平铺" : "切换叠卡";
  return (
    <>
      {(view !== "calendar" || actions.canManage) && <DashboardOverview
        {...props}
        canManage={actions.canManage}
        items={all}
        today={today}
      />}
      {actions.canManage && <PendingTasks pending={pending} today={today} due={due}
        actions={actions} detail={detail} refresh={props.retry} />}
      <div className="wallet-tools">
        <div className="viewbar">
          {views.map(([key, label, Icon]) => (
            <button
              key={key}
              aria-pressed={view === key}
              onClick={() => {
                if (key !== "calendar") setCalendarQuery(null);
                change({ view: key });
              }}
            >
              <Icon />
              {label}
            </button>
          ))}
        </div>
        <div className="modes">
          <button
            className="icon-button"
            aria-label="搜索"
            aria-expanded={query !== null}
            onClick={() => setQuery(query === null ? "" : null)}
          >
            <Search />
          </button>
          {!calendar && <>
            <Choice label="排序方式" value={sort} onChange={(sort) => change({ sort })} icon={<ArrowUpDown />}
              options={[["expiry", "实际到期时间"], ["period", "本期结束时间"], ["price", "月均费用从高到低"],
                ["name", "名称排序"], ["custom", "自定义顺序"]]} />
            <Menu.Root>
              <Menu.Trigger className="icon-button display-menu" aria-label="显示设置">
                <SlidersHorizontal />
              </Menu.Trigger>
              <Menu.Portal>
                <Menu.Content className="wallet-menu" align="end" sideOffset={6}>
                  <Menu.CheckboxItem checked={progress} onCheckedChange={() => change({ progress: !progress })}>
                    {progress ? "隐藏" : "显示"}周期线
                  </Menu.CheckboxItem>
                  <Menu.Item onSelect={() => change({ stack: !stack })}>手机端{layoutLabel}</Menu.Item>
                </Menu.Content>
              </Menu.Portal>
            </Menu.Root>
            <button className="icon-button phone-layout" aria-label={layoutLabel} onClick={() => change({ stack: !stack })}>
              {stack ? <LayoutGrid /> : <Layers />}
            </button>
          </>}
        </div>
      </div>
      {query !== null && (
        <div className="wallet-search">
          <Search size={16} />
          <input
            autoFocus
            aria-label="搜索订阅"
            placeholder="搜索订阅…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button
            aria-label="关闭搜索"
            onClick={() => setQuery(null)}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {!calendar && <div className="filters" role="group" aria-label="筛选订阅">
        <div className="state-tabs">
          <button aria-pressed={!archive} onClick={() => setArchive(false)}>
            当前订阅 <span>{current.length}</span>
          </button>
          <button aria-pressed={archive} onClick={() => setArchive(true)}>已过期 <span>{expired.length}</span></button>
        </div>
        {!!categories.length && <div ref={track} className="category-tabs">
          {categories.map(({ category, count }) => (
            <button key={category} aria-pressed={activeCategory === category}
              onClick={() => setFilter(activeCategory === category ? "" : category)}>
              {shortCategory[category]} <span>{count}</span>
            </button>
          ))}
        </div>}
      </div>}
      {calendar ? (
        <SubscriptionCalendar today={today} items={all} detail={detail} keyword={keyword}
          ledger={actions.canManage ? props.ledger.data : undefined} payment={props.payment} />
      ) : !visible.length ? (
        <div className="empty-state">
          {items.length ? "没有符合条件的订阅" : archive ? "暂无已过期订阅" : expired.length ? "暂无未过期订阅" : "还没有订阅"}
          {items.length ? (
            <button className="text-action" onClick={() => { setFilter(""); setQuery(null); }}>
              清除筛选
            </button>
          ) : (
            actions.canManage && (
              <button className="button primary" onClick={add}>
                添加订阅
              </button>
            )
          )}
        </div>
      ) : view === "list" ? (
        <section className="subscription-list" aria-label="会员清单">
          {visible.map((item) => (
            <button key={item.id} className="list-row" onClick={() => detail(item)}>
              <ServiceLogo name={item.name} />
              <div>
                <b>{accountLabel(item)}</b>
                <small>{item.plan || item.category}</small>
              </div>
              <span>
                <ExpiryDate item={item} today={today} /><small>{statusText(item, today)}</small>
              </span>
              <small className="renewal-status">{renewalStatus(item, today, pending.automatic.has(item.id))}</small>
              <strong>
                {item.autoRenew && <AutoRenewIcon />}{price(item.amount, item.currency)} / {cycleName(item)}
              </strong>
            </button>
          ))}
        </section>
      ) : (
        <section key={archive ? "expired" : activeCategory} className={"deck" + (stack ? " stack" : "")} aria-label="会员列表">
          {visible.map((item) => {
            const info = card(item);
            return (
              <article
                key={item.id}
                aria-label={accountLabel(item)}
                data-pass={item.id}
                className={"pass" + (over === item.id ? " over" : "")}
                onDragOver={(e) => {
                  if (dragging.current) {
                    e.preventDefault();
                    setOver(item.id);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  finish(item.id);
                }}
              >
                <SubscriptionCard {...info} />
                <button
                  className="surface"
                  aria-label={accountLabel(item) + " 订阅详情"}
                  draggable={actions.canManage}
                  onDragStart={(e) => {
                    if (!actions.canManage) {
                      e.preventDefault();
                      return;
                    }
                    dragging.current = item.id;
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setDragImage(e.currentTarget.parentElement!, 40, 30);
                  }}
                  onDragEnd={() => finish("")}
                  onClick={() => detail(item)}
                />
                {actions.canManage && (
                  <span
                    className="grip"
                    aria-label="拖动排序"
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      dragging.current = item.id;
                    }}
                    onPointerMove={(e) => {
                      if (dragging.current && e.currentTarget.hasPointerCapture(e.pointerId)) setOver(hit(e));
                    }}
                    onPointerUp={(e) => finish(hit(e))}
                    onPointerCancel={() => finish("")}
                  >
                    <GripVertical size={17} />
                  </span>
                )}
              </article>
            );
          })}
        </section>
      )}
      {detailItem && <DetailDrawer {...card(detailItem)} close={() => setDrawer("")} />}
    </>
  );
}
