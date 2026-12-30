import { initialPaymentNote } from "../../../shared/subscription-calendar.ts";
import { Choice } from "./ui/choice";
import { DatePicker } from "./ui/date-picker";
import { firstDate, lastDate, parseDateInput } from "@/lib/date-picker";
import { ServiceLogo } from "./service-logo";
import { accountLabel, faceColor, price, type LedgerState } from "@/lib/wallet";
import { useMemo, useState } from "react";
import { DropdownMenu as Menu } from "radix-ui";
import { SubscriptionCard } from "./subscription-card";
import { AccountReceipts, PeriodDetails, subscriptionSummary } from "./wallet/details";
import type { usePreferences } from "./wallet/preferences";
import { Download, Ellipsis, Pin, Plus, Search, Trash2, X } from "lucide-react";
import { aliasError, categories, cycles, normalizeAlias, shiftDate, validAlias, type Subscription } from "@/lib/subscriptions";
import { linkedEndDate, updateDraftPeriod } from "@/lib/dashboard-helpers";
import { searchBrands } from "@/lib/brand-history";
import { applyTemplate, blankDraft, hasDraftChanges, type Draft, type ManualFields } from "@/lib/subscription-draft";
import { downloadCalendar } from "@/lib/calendar";
import { CurrencyFields } from "./currency-fields";
import { ContextHelp } from "./context-help";
import { inferCategory } from "../../../shared/brands.ts";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
type ConfirmAction = { kind: "delete"; item: Subscription } | null;
function toDraft(item: Subscription): Draft {
  return {
    ...item,
    amount: String(item.amount),
    customDays: String(item.customDays),
    reminderDays: String(item.reminderDays),
    currency: item.currency ?? "CNY",
    purchaseDate: item.purchaseDate ?? item.startDate,
    fxRateToCny: String(item.fxRateToCny ?? 1),
    fxRateDate: item.fxRateDate ?? item.purchaseDate ?? item.startDate,
    fxRateSource: item.fxRateSource ?? "manual",
  };
}

export type EditorInput = { item: Subscription | null; name?: string; plan?: string };
type Props = {
  input: EditorInput;
  recent: string[];
  preferences: ReturnType<typeof usePreferences>;
  ledger: LedgerState;
  today: string;
  locked: boolean;
  close: () => void;
  renew: (item: Subscription) => void;
  history: (item: Subscription) => void;
  submit: (action: string, body: Record<string, unknown>) => Promise<Subscription | undefined>;
};
export function SubscriptionEditor({ input, recent, ledger, preferences, today, locked, close, renew, history, submit }: Props) {
  const selected = input.item;
  const { pins, progress } = preferences.prefs;
  const pinned = !!selected && pins.includes(selected.id);
  const summary = useMemo(() => selected && subscriptionSummary(selected, today, ledger), [selected, today, ledger]);
  const [suggesting, setSuggesting] = useState(false);
  const [initialDraft] = useState<Draft>(() =>
    selected ? toDraft(selected) : { ...blankDraft(today), name: input.name ?? "", plan: input.plan ?? "" },
  );
  const [draft, setDraft] = useState(initialDraft);
  const [manual, setManual] = useState<ManualFields>({ plan: !!input.plan });
  const alias = normalizeAlias(draft.alias ?? "");
  const aliasValid = validAlias(alias);
  const inferred = inferCategory(draft.name, draft.plan);
  const autoCategory = !selected && !manual.category;
  const category = autoCategory ? inferred : draft.category;
  const suggestCategory = selected?.category === "其他服务" && !manual.category && inferred !== "其他服务";
  const [dateLinked, setDateLinked] = useState(
    !selected || linkedEndDate(selected.startDate, selected.cycle, selected.customDays) === selected.endDate,
  );
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);
  const [saving, setSaving] = useState(false);
  const [createPaid, setCreatePaid] = useState(true);
  const [deleteMode, setDeleteMode] = useState<"keep-payments" | "purge">("keep-payments");
  const [purgeConfirmed, setPurgeConfirmed] = useState(false);
  const [periodPrompt, setPeriodPrompt] = useState<string | null>(null);
  function reset() {
    setDraft(initialDraft);
    setManual({});
    setDateLinked(linkedEndDate(initialDraft.startDate, initialDraft.cycle, Number(initialDraft.customDays)) === initialDraft.endDate);
    setPeriodPrompt(null);
    setSuggesting(false);
  }

  function changeName(name: string) {
    const next = selected ? { ...draft, name } : applyTemplate(draft, name, manual, dateLinked);
    setDraft(next);
    if (!dateLinked && (next.cycle !== draft.cycle || next.customDays !== draft.customDays)) {
      setPeriodPrompt(linkedEndDate(next.startDate, next.cycle, Number(next.customDays)));
    }
  }

  function changeDraft(field: keyof Draft, value: string | boolean) {
    if (field === "category" || field === "plan" || field === "amount" || field === "cycle" || field === "customDays") {
      setManual(current => ({ ...current, [field]: true }));
    }
    const next = updateDraftPeriod(draft, { [field]: value } as Partial<Draft>, dateLinked);
    setDraft(next);
    if (field === "endDate") {
      setDateLinked(false);
      setPeriodPrompt(null);
    } else if (["startDate", "cycle", "customDays"].includes(field) && !dateLinked) {
      setPeriodPrompt(linkedEndDate(next.startDate, next.cycle, Number(next.customDays)));
    }
  }

  function draftPayload() {
    if (!aliasValid) throw new Error(aliasError);
    const amount = Number(draft.amount);
    const days = Number(draft.customDays);
    const customDays = Number.isInteger(days) && days >= 1 && days <= 3650 ? days : Number(initialDraft.customDays);
    const reminderDays = Number(draft.reminderDays);
    if (dateLinked && !linkedEndDate(draft.startDate, draft.cycle, customDays)) {
      throw new Error("计算的到期日超出范围，请手动选择有效日期。");
    }
    if (!draft.name.trim()) throw new Error("请填写会员名称。");
    if (!Number.isFinite(amount) || amount < 0) throw new Error("费用需要是有效的数字。");
    if (!parseDateInput(draft.startDate) || draft.startDate < firstDate || !parseDateInput(draft.endDate) || draft.endDate > lastDate) {
      throw new Error("请检查账期日期。");
    }
    if (draft.endDate <= draft.startDate) throw new Error("到期日期必须晚于开始日期。");
    if (!selected && createPaid && (!parseDateInput(draft.purchaseDate) || draft.purchaseDate < firstDate || draft.purchaseDate > today)) {
      throw new Error("请选择实际付款日期，不能晚于今天。");
    }
    const currencyCode = draft.currency;
    const purchaseDate = draft.purchaseDate;
    const rate = currencyCode === "CNY" || draft.ratePending ? 1 : Number(draft.fxRateToCny);
    if (!Number.isFinite(rate) || rate <= 0) throw new Error("请输入有效的购买期汇率。");
    return {
      ...draft,
      alias,
      category,
      id: draft.id,
      amount,
      customDays,
      reminderDays,
      currency: currencyCode,
      purchaseDate,
      fxRateToCny: rate,
      fxRateDate: draft.fxRateDate ?? purchaseDate,
      fxRateSource: draft.fxRateSource ?? "manual",
      version: selected?.version ?? 0,
    };
  }

  async function saveDraft() {
    if (saving || (selected && !draftChanged)) return;
    setSaving(true);
    try {
      const payload = draftPayload();
      const payment = createPaid
        ? { amount: payload.amount, currency: payload.currency, paidOn: payload.purchaseDate, note: initialPaymentNote }
        : undefined;
      if (selected) await submit("update", { id: selected.id, version: selected.version, item: payload });
      else await submit("create", { item: payload, ...(payment ? { payment } : {}) });
      close();
      toast.success(selected ? "订阅已更新" : "订阅已保存");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }
  /** Explicitly reset a custom due date and re-enable linking for the open form. */
  function suggestEndDate() {
    const endDate = linkedEndDate(draft.startDate, draft.cycle, Number(draft.customDays));
    if (!endDate) {
      toast.error("请填写有效的开始日期和周期，到期日不能超过 2200 年。");
      return;
    }
    setDraft((current) => ({ ...current, endDate }));
    setDateLinked(true);
    setPeriodPrompt(null);
  }

  async function confirmChange() {
    if (!confirmAction || saving || (deleteMode === "purge" && !purgeConfirmed)) return;
    setSaving(true);
    try {
      await submit("delete", { id: confirmAction.item.id, version: confirmAction.item.version, deleteMode });
      toast.success("订阅已删除");
      close();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "操作失败");
    } finally {
      setSaving(false);
      setConfirmAction(null);
    }
  }

  const draftChanged = !createPaid || hasDraftChanges(draft, initialDraft);
  const renewalHint = draftChanged && selected && !selected.autoRenew ? "保存或取消修改后再续费" : undefined;
  const preview: Subscription = {
    ...draft, name: draft.name.trim() || "会员名称", category, amount: Number(draft.amount) || 0,
    startDate: draft.startDate || initialDraft.startDate, endDate: draft.endDate || initialDraft.endDate,
    customDays: Number(draft.customDays) || 30, reminderDays: Number(draft.reminderDays),
    fxRateToCny: Number(draft.fxRateToCny) || 1,
  };
  const query = draft.name.trim();
  const suggestions = query ? searchBrands(query) : recent;
  const showSuggestions = suggesting && suggestions.length > 0;
  const nameField = <div className="name-search" onKeyDown={e => {
    if (showSuggestions && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>(".brand-suggestions button"));
      const index = buttons.indexOf(e.target as HTMLButtonElement);
      const next = e.key === "ArrowDown" ? index + 1 : index - 1;
      (buttons[next] ?? e.currentTarget.querySelector("input"))?.focus();
    }
  }} onBlur={e => {
    if (!e.currentTarget.contains(e.relatedTarget)) setSuggesting(false);
  }}>
    <Search size={18} />
    <input aria-label="会员名称" required maxLength={60} value={draft.name} autoComplete="off"
      placeholder="搜索品牌或输入会员名称" onFocus={() => setSuggesting(true)}
      onChange={e => { changeName(e.target.value); setSuggesting(true); }} />
    {draft.name && <button type="button" aria-label="清空名称" onClick={e => { changeName(""); e.currentTarget.parentElement?.querySelector("input")?.focus(); }}><X size={16} /></button>}
    {showSuggestions &&
      <div className="brand-suggestions" role="group" aria-label={query ? "搜索结果" : "推荐品牌"} onMouseDown={e => e.preventDefault()}>
        {suggestions.map(name => <button type="button" key={name} onClick={() => {
          changeName(name);
          setSuggesting(false);
        }}><ServiceLogo name={name} />{name}</button>)}
      </div>}
  </div>;
  return (
    <>
      <Dialog
        open dirty={draftChanged && !saving}
        onOpenChange={(open) => {
          if (!open && !saving) close();
        }}
      >
        <DialogContent
          className="membership-dialog subscription-sheet" showCloseButton={!saving}
          aria-describedby={undefined}
          onEscapeKeyDown={e => {
            if (saving || showSuggestions) {
              e.preventDefault();
              setSuggesting(false);
            }
          }}
          onOpenAutoFocus={e => {
            e.preventDefault();
            if (e.currentTarget instanceof HTMLElement) e.currentTarget.focus({ preventScroll: true });
          }}
        >
          <DialogHeader>
            <div className="editor-heading">
              <DialogTitle>{selected ? "订阅详情" : "添加订阅"}</DialogTitle>
              {selected && <Menu.Root>
                <Menu.Trigger className="icon-button" aria-label="更多操作" disabled={saving}><Ellipsis size={19} /></Menu.Trigger>
                <Menu.Portal>
                  <Menu.Content className="wallet-menu account-actions" align="end" sideOffset={6}>
                    <Menu.Item onSelect={() => preferences.change({
                      pins: pinned ? pins.filter(id => id !== selected.id) : [...pins, selected.id],
                    })}><Pin />{pinned ? "取消置顶" : "置顶"}</Menu.Item>
                    <Menu.Item onSelect={() => void downloadCalendar(selected)}><Download />导出日历</Menu.Item>
                    <Menu.Item className="red" disabled={draftChanged} onSelect={() => {
                      setDeleteMode("keep-payments");
                      setPurgeConfirmed(false);
                      setConfirmAction({ kind: "delete", item: selected });
                    }}><Trash2 />删除</Menu.Item>
                  </Menu.Content>
                </Menu.Portal>
              </Menu.Root>}
            </div>
          </DialogHeader>
          <form className="editor-form" onSubmit={e => { e.preventDefault(); void saveDraft(); }}>
            <fieldset disabled={saving}>
              <SubscriptionCard item={preview} today={today} color={faceColor(preview)}
                progress={progress} pinned={pinned} pending={false} detail />
              {selected && summary ? <div className="editor-summary">
                <div><small>累计实付 · CNY</small><b>{!summary.report ? "—" :
                  summary.report.missingRates && summary.report.missingRates === summary.rows.length
                    ? "汇率待补" : price(summary.report.total)}</b></div>
                <div><small>已知时长</small><b>{summary.duration} 天</b></div>
                <button type="button" className="button primary" disabled={draftChanged || (!selected.autoRenew && locked)}
                  title={renewalHint} aria-describedby={renewalHint ? "renewal-hint" : undefined}
                  onClick={() => { close(); if (selected.autoRenew) history(selected); else renew(selected); }}>
                  {!selected.autoRenew && <Plus size={16} />}
                  {selected.autoRenew ? "核对付款" : selected.endDate < today ? "重新续费" : "记录续费"}
                </button>
                {renewalHint && <small className="wide" id="renewal-hint" role="status">{renewalHint}</small>}
                {ledger.error && <small className="wide">付款记录读取失败</small>}
                {!!summary.report?.missingRates && <small className="wide">{summary.report.missingRates} 笔缺汇率，未计入累计金额</small>}
              </div> : nameField}
              <div className="setting-row amount-row">
                <label htmlFor="subscription-amount">订阅费用</label>
                <input id="subscription-amount" type="number" inputMode="decimal" min="0" step="0.01" required
                  value={draft.amount} onFocus={e => e.target.select()} onChange={e => changeDraft("amount", e.target.value)} />
                <CurrencyFields compact value={draft} onChange={patch => {
                  if (patch.currency) setManual(current => ({ ...current, currency: true }));
                  setDraft(current => ({ ...current, ...patch }));
                }} />
                {selected && (draft.amount !== initialDraft.amount || draft.currency !== initialDraft.currency) &&
                  <small className="wide">仅修改订阅价格，历史账单不变</small>}
              </div>
              <div className="setting-row">
                续费周期
                <div className="cycle-options" role="group" aria-label="续费周期">
                  {Object.entries(cycles).map(([key, text]) =>
                    <button type="button" key={key} aria-pressed={draft.cycle === key}
                      onClick={() => changeDraft("cycle", key)}>{text}</button>)}
                </div>
              </div>
              {draft.cycle === "custom" && <label className="setting-row">自定义天数
                <input type="number" min={1} max={3650} required value={draft.customDays}
                  onChange={e => changeDraft("customDays", e.target.value)} />
              </label>}
              <div className="setting-row">{selected ? "账期开始" : "开通日期"}
                <DatePicker label={selected ? "账期开始" : "开通日期"} today={today} max="2200-12-30"
                  value={draft.startDate} onChange={date => changeDraft("startDate", date)} />
              </div>
              <div className="setting-row">到期日期
                <DatePicker label="到期日期" today={today} min={shiftDate(draft.startDate, 1)}
                  value={draft.endDate} onChange={date => changeDraft("endDate", date)} />
              </div>
              {periodPrompt && <div className="period-prompt" role="status">
                到期日曾手动调整，改为 {periodPrompt}？
                <button type="button" className="text-action" onClick={suggestEndDate}>重新计算</button>
                <button type="button" className="text-action" onClick={() => setPeriodPrompt(null)}>保留原日期</button>
              </div>}
              {selected && preview.coverageStartDate && preview.coverageStartDate < preview.startDate &&
                <PeriodDetails item={preview} today={today} />}
              <label className="setting-row">提前提醒
                <span>提前 <input aria-label="提前提醒天数" inputMode="numeric" onFocus={e => e.target.select()} type="number" required min="0" max="365"
                  value={draft.reminderDays} onChange={e => changeDraft("reminderDays", e.target.value)} /> 天</span>
              </label>
              <div className="setting-row">
                <span><label htmlFor="auto-renew-toggle">自动续费</label>
                  <ContextHelp label="自动续费说明">到期自动更新看板账期，不会向服务商付款。停订或扣款失败时请关闭。</ContextHelp></span>
                <Switch id="auto-renew-toggle" checked={draft.autoRenew} onCheckedChange={v => changeDraft("autoRenew", v)} />
              </div>
              {!selected && <>
                <div className="setting-row">
                  <span><label htmlFor="create-paid">本期已付款</label>
                    <ContextHelp label="首付说明">保存时按付款日期登记开通首付。关闭后可在待核对付款中补录。</ContextHelp></span>
                  <Switch id="create-paid" checked={createPaid} onCheckedChange={setCreatePaid} />
                </div>
                {createPaid && <div className="setting-row paid-date">首次付款日期
                  <DatePicker label="首次付款日期" today={today} max={today} value={draft.purchaseDate}
                    onChange={purchaseDate => {
                      setDraft(current => ({ ...current, purchaseDate, fxRateDate: purchaseDate, fxRateSource: "manual",
                        fxRateToCny: current.currency === "CNY" ? "1" : "", ratePending: current.currency !== "CNY" }));
                    }} />
                </div>}
              </>}
              {selected && summary && <AccountReceipts summary={summary} alias={selected.alias} disabled={draftChanged}
                history={() => { close(); history(selected); }} />}
              <details className="more-settings">
                <summary>更多设置</summary>
                {selected && nameField}
                <label className="setting-row">套餐名称
                  <input maxLength={80} value={draft.plan} placeholder="可选" onChange={e => changeDraft("plan", e.target.value)} />
                </label>
                <label className="setting-row">别名
                  <input value={draft.alias ?? ""} autoComplete="off" placeholder="例如主号、香港节点"
                    aria-invalid={!aliasValid} onChange={e => changeDraft("alias", e.target.value)} />
                </label>
                {!aliasValid && <small role="alert" className="red">{aliasError}</small>}
                <div className="setting-row">
                  <span>分类{autoCategory && inferred !== "其他服务" && <small>已自动识别</small>}</span>
                  <Choice label="分类" value={category} onChange={value => changeDraft("category", value)}
                    options={categories.map(v => [v, v])} />
                </div>
                {suggestCategory && <button type="button" className="text-action"
                  onClick={() => changeDraft("category", inferred)}>应用建议「{inferred}」</button>}
                <label className="form-field">私人备注
                  <textarea maxLength={500} value={draft.note} onChange={e => changeDraft("note", e.target.value)}
                    placeholder="仅登录后可见，请勿保存密码" />
                </label>
              </details>
            </fieldset>
            {(!selected || draftChanged) && <div className="editor-save">
              {selected ? <button type="button" className="button" disabled={saving} onClick={reset}>取消</button> :
                <DialogClose asChild><button type="button" className="button" disabled={saving}>取消</button></DialogClose>}
              <button type="submit" className="button primary" disabled={saving}>
                {saving ? "保存中…" : selected ? "保存更改" : "添加订阅"}
              </button>
            </div>}
          </form>
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={Boolean(confirmAction)}
        onOpenChange={(open) => {
          if (!open && !saving) setConfirmAction(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除“{confirmAction && accountLabel(confirmAction.item)}”？</AlertDialogTitle>
            <AlertDialogDescription>
              请选择是否保留已付款历史。删除后不能在页面内撤销；到期不续费也可留在“已过期”。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <fieldset disabled={saving} className="delete-options">
            <label>
              <input
                type="radio"
                name="delete-mode"
                checked={deleteMode === "keep-payments"}
                onChange={() => {
                  setDeleteMode("keep-payments");
                  setPurgeConfirmed(false);
                }}
              />
              保留已付款记录
            </label>
            <p className="muted">移除会员，真实付款继续计入历史支出。</p>
            <label>
              <input
                type="radio"
                name="delete-mode"
                checked={deleteMode === "purge"}
                onChange={() => setDeleteMode("purge")}
              />
              彻底删除
            </label>
            <p className="muted">移除该会员及其全部付款、历史和提醒记录，不影响其他会员。</p>
            {deleteMode === "purge" && (
              <label className="red">
                <input
                  type="checkbox"
                  checked={purgeConfirmed}
                  onChange={(event) => setPurgeConfirmed(event.target.checked)}
                />
                确认同时删除这条会员的全部历史
              </label>
            )}
          </fieldset>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={saving || (deleteMode === "purge" && !purgeConfirmed)}
              onClick={(event) => {
                event.preventDefault();
                void confirmChange();
              }}
            >
              {saving ? "处理中…" : deleteMode === "purge" ? "彻底删除" : "删除并保留付款"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
