import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { Dialog } from "radix-ui";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, X } from "lucide-react";
import { clampDate, firstDate, lastDate, monthDays, moveDay, moveMonth, parseDateInput } from "@/lib/date-picker";
import "./date-picker.css";

type Props = {
  label: string;
  value: string;
  today: string;
  min?: string;
  max?: string;
  monthOnly?: boolean;
  onChange: (value: string) => void;
};

export function DatePicker(props: Props) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const { label, value, monthOnly } = props;
  return <Dialog.Root open={open} onOpenChange={setOpen}>
    <Dialog.Trigger type="button" ref={anchor} className="date-trigger" aria-label={label} aria-description={value}>
      {monthOnly ? value.slice(0, 4) + " 年 " + Number(value.slice(5)) + " 月" : value}
      <CalendarDays size={17} />
    </Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay className="date-shade" />
      <DatePanel {...props} anchor={anchor} onChange={date => {
        props.onChange(date);
        setOpen(false);
      }} />
    </Dialog.Portal>
  </Dialog.Root>;
}

type View = "day" | "month" | "year";

function DatePanel({ anchor, value, label, today, min = firstDate, max = lastDate, monthOnly = false, onChange }:
  Props & { anchor: RefObject<HTMLButtonElement | null> }) {
  const panel = useRef<HTMLDivElement>(null);
  const errorId = useId();
  const [view, setView] = useState<View>(monthOnly ? "month" : "day");
  const [cursor, setCursor] = useState(clampDate(monthOnly ? value + "-01" : value, min, max));
  const [input, setInput] = useState(value);
  const [error, setError] = useState("");
  const year = Number(cursor.slice(0, 4));
  const month = cursor.slice(0, 7);
  const yearBase = year - (year - 1900) % 12;
  const start = view === "day" ? month : view === "month" ? String(year) : String(yearBase);
  const end = view === "year" ? String(yearBase + 11) : start;
  const step = view === "day" ? 1 : view === "month" ? 12 : 144;
  const offset = (new Date(month + "-01").getUTCDay() + 6) % 7;
  const values = Array.from({ length: view === "day" ? monthDays(month) : 12 }, (_, i) =>
    view === "year" ? String(yearBase + i) : start + "-" + String(i + 1).padStart(2, "0"));

  // 面板挂在 body，下方不足时翻到上方，窄高视窗则靠在字段旁。
  useLayoutEffect(() => {
    const node = panel.current;
    const trigger = anchor.current;
    if (!node || !trigger) return;
    function position() {
      if (!node || !trigger) return;
      const rect = trigger.getBoundingClientRect();
      const { offsetHeight: h, offsetWidth: w } = node;
      const below = rect.bottom + h + 20 <= innerHeight;
      const above = rect.top >= h + 20;
      const x = !below && !above && rect.left >= w + 20 ? rect.left - w - 10 : rect.right - w;
      const y = below ? rect.bottom + 8 : above ? rect.top - h - 8 : rect.top - h / 2;
      node.style.setProperty("--date-x", Math.max(12, Math.min(x, innerWidth - w - 12)) + "px");
      node.style.setProperty("--date-y", Math.max(12, Math.min(y, innerHeight - h - 12)) + "px");
    }
    position();
    const observer = new ResizeObserver(position);
    observer.observe(node);
    window.addEventListener("resize", position);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", position);
    };
  }, [anchor]);

  const focusCell = () => panel.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus();
  function navigate(next: string, target = view, focus = true) {
    const date = clampDate(next, min, max);
    setCursor(date);
    setInput(monthOnly ? date.slice(0, 7) : date);
    setError("");
    setView(target);
    requestAnimationFrame(() => {
      if (focus || document.activeElement === document.body) focusCell();
    });
  }
  function apply(date: string | null) {
    if (!date) return setError(monthOnly ? "请输入有效年月，例如 2026-03" : "请输入有效日期，例如 2026-03-15");
    if (date < min || date > max) {
      return setError(max === today && date > today ? "付款日期不能晚于今天。" : "请选择 " + min + " 至 " + max + " 之间的日期。");
    }
    onChange(monthOnly ? date.slice(0, 7) : date);
  }
  function select(key: string) {
    if (view === "year") navigate(moveMonth(cursor, (Number(key) - year) * 12), "month");
    else if (view === "month" && !monthOnly) navigate(moveMonth(cursor, Number(key.slice(5)) - Number(month.slice(5))), "day");
    else apply(monthOnly ? key + "-01" : key);
  }
  function keydown(e: KeyboardEvent, index: number) {
    let next: string | null = null;
    if (view === "day") next = moveDay(cursor, e.key, e.shiftKey);
    else {
      const delta: Record<string, number> = {
        ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3,
        Home: -(index % 3), End: 2 - index % 3, PageUp: -12, PageDown: 12,
      };
      if (Object.hasOwn(delta, e.key)) next = moveMonth(cursor, delta[e.key] * (view === "year" ? 12 : 1));
    }
    if (next) {
      e.preventDefault();
      navigate(next);
    }
  }
  const unit = view === "day" ? "月" : view === "month" ? "年" : "组年份";
  return <Dialog.Content className="date-panel" ref={panel} aria-describedby={undefined}
    onOpenAutoFocus={e => { e.preventDefault(); focusCell(); }}>
    <div className="date-head">
      <Dialog.Title>{label}</Dialog.Title>
      <Dialog.Close aria-label="关闭日期面板"><X size={18} /></Dialog.Close>
    </div>
    <div className="date-nav">
      <button type="button" aria-label={"上一" + unit} disabled={start <= min.slice(0, start.length)}
        onClick={() => navigate(moveMonth(cursor, -step), view, false)}><ChevronLeft size={19} /></button>
      <div aria-live="polite">
        {view === "year" ? <strong>{yearBase} – {Math.min(yearBase + 11, Number(max.slice(0, 4)))}</strong> :
          <button type="button" aria-label="选择年份" onClick={() => navigate(cursor, "year")}>{year} 年<ChevronDown /></button>}
        {view === "day" && <button type="button" aria-label="选择月份" onClick={() => navigate(cursor, "month")}>
          {Number(month.slice(5))} 月<ChevronDown /></button>}
      </div>
      <button type="button" aria-label={"下一" + unit} disabled={end >= max.slice(0, end.length)}
        onClick={() => navigate(moveMonth(cursor, step), view, false)}><ChevronRight size={19} /></button>
    </div>
    <div className={"date-grid " + (view === "day" ? "date-days" : "date-periods")} role="group" aria-label={label + "选项"}>
      {view === "day" && Array.from("一二三四五六日", day => <small key={day}>{day}</small>)}
      {values.map((key, i) => <button type="button" key={key} aria-label={key}
        style={view === "day" && !i ? { gridColumnStart: offset + 1 } : undefined}
        aria-pressed={value.startsWith(key)} aria-current={today.startsWith(key) ? "date" : undefined}
        disabled={key < min.slice(0, key.length) || key > max.slice(0, key.length)}
        tabIndex={cursor.startsWith(key) ? 0 : -1} onKeyDown={e => keydown(e, i)} onClick={() => select(key)}>
        {view === "year" ? key : view === "month" ? i + 1 + " 月" : i + 1}
      </button>)}
    </div>
    <div className="date-actions">
      <button type="button" className="text-action" disabled={today < min || today > max}
        onClick={() => apply(today)}>{monthOnly ? "本月" : "今天"}</button>
      <input aria-label={"手动输入" + label} type="text" inputMode="numeric" autoComplete="off" maxLength={monthOnly ? 7 : 10}
        placeholder={monthOnly ? "YYYY-MM" : "YYYY-MM-DD"} value={input} onFocus={e => e.target.select()}
        aria-invalid={!!error} aria-describedby={error ? errorId : undefined}
        onChange={e => { setInput(e.target.value); setError(""); }}
        onKeyDown={e => {
          if (e.key === "Enter") { e.preventDefault(); apply(parseDateInput(input, monthOnly)); }
        }} />
      <button type="button" className="button primary" onClick={() => apply(parseDateInput(input, monthOnly))}>确定</button>
    </div>
    {error && <p className="date-error" id={errorId} role="alert">{error}</p>}
  </Dialog.Content>;
}
