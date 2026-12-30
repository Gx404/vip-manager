import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Info, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { apiRequest, ApiError } from "@/lib/api";
import { readRecentIds, recentBrands, rememberCreation } from "@/lib/brand-history";
import { remaining, type Subscription, type DashboardSnapshot } from "@/lib/subscriptions";
import { useRenewal } from "@/components/wallet/use-renewal";
import { downloadCalendar } from "@/lib/calendar";
import { appTimeZone } from "@/lib/app-settings";
import { accountLabel, matches, type Ledger, type LedgerState, type MembershipActions } from "@/lib/wallet";
import { money } from "../../../shared/currency.ts";
import { dateInTimeZone } from "../../../shared/billing.ts";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Toaster } from "@/components/ui/sonner";
import { LoginDialog } from "@/components/login-dialog";
import { SubscriptionEditor, type EditorInput } from "@/components/subscription-editor";
import { CompactDialogHeader } from "@/components/context-help";
import { HistoryDialog } from "@/components/history-dialog";
import { RenewalDialog } from "@/components/renewal-dialog";
import { BackupDialog } from "@/components/backup-dialog";
import { ApiTokensDialog } from "@/components/api-tokens-dialog";
import { ReminderSettings } from "@/components/reminder-settings";
import { ReportPage } from "@/components/report-page";
import { Header } from "@/components/wallet/header";
import { usePreferences } from "@/components/wallet/preferences";
import { Wallet } from "@/components/wallet/wallet";

type Snapshot = DashboardSnapshot & { ledger: LedgerState; userId?: number };
const guest: Snapshot = { items: [], canManage: false, publicDashboard: false, ledger: {} };

export default function Dashboard() {
  const [snapshot, setSnapshot] = useState(guest);
  const [loading, setLoading] = useState(true);
  const [syncError, setSyncError] = useState("");
  const sequence = useRef(0);
  const signingOut = useRef(false);
  const channel = useRef<BroadcastChannel | null>(null);

  const reset = useCallback(() => {
    ++sequence.current;
    setSnapshot(guest);
    setSyncError("");
    toast.dismiss();
  }, []);

  // 每次刷新先核对权限。旧请求不得在退出、切换会话或写入后覆盖新快照。
  const refresh = useCallback(async () => {
    if (signingOut.current) return;
    const request = ++sequence.current;
    try {
      const dashboard = await apiRequest<DashboardSnapshot>("/dashboard");
      if (request !== sequence.current) return;
      setSyncError("");
      if (!dashboard.canManage) {
        toast.dismiss();
        setSnapshot({ ...dashboard, ledger: {} });
        return;
      }
      const [session, ledger] = await Promise.all([
        apiRequest<{ user: { id: number } }>("/auth/session"),
        apiRequest<Ledger>("/payments").then(data => ({ data })).catch(error => {
          if (error instanceof ApiError && error.status === 401) throw error;
          return { error: error instanceof Error ? error.message : "付款明细读取失败" };
        }),
      ]);
      if (request === sequence.current) setSnapshot({ ...dashboard, ledger, userId: session.user.id });
    } catch (error) {
      if (request !== sequence.current) return;
      if (error instanceof ApiError && error.status === 401) {
        setSnapshot(guest);
        toast.dismiss();
      } else setSyncError(error instanceof Error ? error.message : "读取订阅失败");
    } finally {
      if (request === sequence.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    function check() {
      if (document.visibilityState === "visible") void refresh();
    }
    function revoke() {
      reset();
      void refresh();
    }
    function restore(e: PageTransitionEvent) {
      if (e.persisted) revoke();
    }
    if (typeof BroadcastChannel !== "undefined") {
      channel.current = new BroadcastChannel("membership-session");
      channel.current.onmessage = revoke;
    }
    const timer = window.setInterval(check, 60000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", restore);
    window.addEventListener("membership-expired", revoke);
    return () => {
      ++sequence.current;
      window.clearInterval(timer);
      channel.current?.close();
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("membership-expired", revoke);
    };
  }, [refresh, reset]);

  async function signOut() {
    signingOut.current = true;
    reset();
    setLoading(true);
    try {
      await apiRequest("/auth/logout", {});
      channel.current?.postMessage("logout");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "退出失败");
    } finally {
      signingOut.current = false;
      await refresh();
    }
  }
  return (
    <>
      {loading ? (
        <p className="empty-state">正在读取会员清单…</p>
      ) : (
        <Session key={snapshot.userId ?? "guest"} snapshot={snapshot} refresh={refresh} syncError={syncError} logout={signOut} />
      )}
      <Toaster position="bottom-right" mobileOffset={{ bottom: 78 }} />
    </>
  );
}

type Props = { snapshot: Snapshot; refresh: () => Promise<void>; syncError: string; logout: () => void };
function Session({ snapshot, refresh: loadRecords, syncError, logout }: Props) {
  const { canManage, publicDashboard, items, spending, ledger, userId } = snapshot;
  const [recentIds, setRecentIds] = useState(() => readRecentIds(userId));

  const preferences = usePreferences();
  const [clock, setClock] = useState(() => new Date());
  const today = snapshot.today ?? dateInTimeZone(clock, snapshot.timeZone ?? appTimeZone);
  const [loginOpen, setLoginOpen] = useState(false);
  const [editor, setEditor] = useState<EditorInput | null>(null);
  const [archive, setArchive] = useState(false);
  const [report, setReport] = useState("");
  const [showReminders, setShowReminders] = useState(false);
  const [emailSettingsBusy, setEmailSettingsBusy] = useState(false);
  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [paymentId, setPaymentId] = useState<string>();
  const [historyItem, setHistoryItem] = useState<Subscription | null>(null);
  const { renewalItem, closeRenewal, locked, renew, quickRenew } = useRenewal(canManage, loadRecords);
  const [backupOpen, setBackupOpen] = useState(false);
  const [tokensOpen, setTokensOpen] = useState(false);
  useEffect(() => {
    type Tool = {
      name: string;
      title: string;
      description: string;
      inputSchema: object;
      annotations: { readOnlyHint: boolean; untrustedContentHint: boolean };
      execute: (input: unknown) => unknown;
    };
    const context = (
      document as Document & {
        modelContext?: { registerTool: (tool: Tool, options?: { signal: AbortSignal }) => void | Promise<void> };
      }
    ).modelContext;
    if (!context?.registerTool) return;
    const lifecycle = new AbortController();
    const register = (tool: Tool) => {
      try {
        void Promise.resolve(context.registerTool(tool, { signal: lifecycle.signal })).catch(() => {
          console.warn("WebMCP tool registration unavailable.");
        });
      } catch {
        console.warn("WebMCP tool registration unavailable.");
      }
    };
    register({
      name: "list_memberships",
      title: "读取会员清单",
      description: "读取当前可见的真实会员到期清单，不包含私人备注。",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: (input) => {
        if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).length)
          throw new Error("请传入空对象。");
        return {
          items: items.map(({ id, name, plan, endDate, amount, currency, cycle, autoRenew }) => ({
            id,
            name,
            plan,
            endDate,
            amount,
            currency: currency ?? "CNY",
            cycle,
            autoRenew,
          })),
        };
      },
    });
    register({
      name: "start_membership_creation",
      title: "打开新增会员表单",
      description: "打开新增表单并预填名称；由用户检查并点击保存，不会扣款。",
      inputSchema: {
        type: "object",
        properties: { name: { type: "string", maxLength: 60 }, plan: { type: "string", maxLength: 80 } },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, untrustedContentHint: true },
      execute: (input) => {
        if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("输入必须是对象。");
        const values = input as Record<string, unknown>;
        if (Object.keys(values).some((key) => !["name", "plan"].includes(key))) throw new Error("存在不支持的字段。");
        if (
          (values.name !== undefined && (typeof values.name !== "string" || values.name.length > 60)) ||
          (values.plan !== undefined && (typeof values.plan !== "string" || values.plan.length > 80))
        )
          throw new Error("名称或套餐格式不正确。");
        if (!canManage) {
          setLoginOpen(true);
          return { opened: false, loginRequired: true };
        }
        if (editor || renewalItem) return { opened: false, busy: true };
        setEditor({ item: null, name: String(values.name ?? ""), plan: String(values.plan ?? "") });
        return new Promise((resolve) => requestAnimationFrame(() => resolve({ opened: true })));
      },
    });
    return () => lifecycle.abort();
  }, [canManage, items, editor, renewalItem]);
  const due = items.filter((i) => matches(i, "临期", today)).sort((a, b) => a.endDate.localeCompare(b.endDate));
  async function submit(action: string, body: Record<string, unknown>) {
    if (!canManage) throw new Error("请先登录");
    let result;
    try {
      result = await apiRequest<{ item?: Subscription }>("/subscriptions", { action, ...body });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) void loadRecords();
      throw error;
    }
    if (action === "create" && result.item) {
      setRecentIds(rememberCreation(userId, result.item, items, recentIds));
    }
    await loadRecords();
    return result.item;
  }
  function edit(item: Subscription | null = null) {
    setEditor({ item });
  }
  function history(item: Subscription | null = null, id?: string) {
    setPaymentId(id);
    setHistoryItem(item);
    setHistoryOpen(true);
  }
  const actions: MembershipActions = {
    canManage,
    edit,
    history,
    renew,
    locked,
  };
  const footerTime = clock
    .toLocaleString("zh-CN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    })
    .replaceAll("/", ".");
  return (
    <div className="app-shell">
      <Header
        progress={preferences.prefs.progress}
        toggleProgress={() => preferences.change({ progress: !preferences.prefs.progress })}
        canManage={canManage}
        login={() => setLoginOpen(true)}
        logout={logout}
        due={due.length}
        reminders={() => setShowReminders(true)}
        backup={() => setBackupOpen(true)}
        tokens={() => setTokensOpen(true)}
        history={() => history()}
        add={() => edit()}
        reporting={!!report}
        navigate={(show) => {
          setArchive(false);
          setReport(show ? today.slice(0, 7) : "");
        }}
      />
      <main className="wrap">
        {syncError && (
          <div className="sync-banner" role="alert">
            <Info size={16} />
            {syncError}
            <button onClick={() => void loadRecords()}>重新读取</button>
          </div>
        )}
        {!canManage && !publicDashboard && !syncError && (
          <div className="auth-banner">
            <ShieldCheck size={18} />
            请登录查看订阅。<button onClick={() => setLoginOpen(true)}>登录后管理</button>
          </div>
        )}
        {canManage && report ? (
          <ReportPage
            key={report}
            items={items}
            today={today}
            ledger={ledger}
            period={report === "all" ? "" : report}
            retry={loadRecords}
            onHistory={() => history()}
            onBack={() => setReport("")}
          />
        ) : (
          (canManage || publicDashboard) && (
            <Wallet
              payment={(id, account) => history(items.find(item => item.id === account), id)}
              archive={archive}
              setArchive={setArchive}
              due={due}
              preferences={preferences}
              items={items}
              spending={spending}
              today={today}
              actions={actions}
              ledger={ledger}
              retry={loadRecords}
              report={setReport}
              add={() => edit()}
            />
          )
        )}
        <footer className="page-footer">
          <span>字体由 Noto Sans SC 和 Inter 提供</span>
          <time dateTime={clock.toISOString()}>{footerTime}</time>
        </footer>
      </main>
      {canManage && editor && (
        <SubscriptionEditor
          input={editor}
          recent={editor.item ? [] : recentBrands(items, recentIds, ledger.data?.logs ?? [])}
          ledger={ledger}
          preferences={preferences}
          today={today}
          locked={!!editor.item && locked(editor.item)}
          close={() => setEditor(null)}
          submit={submit}
          history={history}
          renew={renew}
        />
      )}
      <Dialog
        open={canManage && showReminders}
        onOpenChange={(open) => {
          if (!emailSettingsBusy) setShowReminders(open);
        }}
      >
        <DialogContent
          className="membership-dialog"
          showCloseButton={!emailSettingsBusy}
          onEscapeKeyDown={(event) => {
            if (emailSettingsBusy) event.preventDefault();
          }}
          onPointerDownOutside={(event) => {
            if (emailSettingsBusy) event.preventDefault();
          }}
        >
          <CompactDialogHeader
            title="到期提醒"
            helpLabel="到期提醒说明"
            help={
              <>
                <p>只按未过期订阅的提前提醒设置展示。已过期订阅保留在分类栏的「已过期」中，不再催续。</p>
                <p>网页内提醒只在打开页面时显示。导出 .ics 并导入日历后，可由日历应用通知；续费后需重新导出。</p>
              </>
            }
          />
          {canManage && showReminders && <ReminderSettings onBusyChange={setEmailSettingsBusy} />}
          <div className="reminder-list">
            {due.length ? (
              due.map((item) => (
                <div key={item.id}>
                  <span>
                    <strong>{accountLabel(item)}</strong>
                    <small>
                      {item.endDate} · {money(item.amount, item.currency)}
                    </small>
                  </span>
                  <b className="amber">{remaining(item, today) === 0 ? "今日到期" : `${remaining(item, today)} 天后到期`}</b>
                  <button
                    className="button light"
                    disabled={emailSettingsBusy}
                    aria-label={`管理${accountLabel(item)}`}
                    onClick={() => edit(item)}
                  >
                    管理
                  </button>
                  <button
                    aria-label={`导出${item.name}日历`}
                    className="icon-button"
                    onClick={() => void downloadCalendar(item)}
                  >
                    <Download size={16} />
                  </button>
                </div>
              ))
            ) : (
              <p className="muted">暂无到期提醒。已过期订阅可在分类栏的「已过期」中查看。</p>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {canManage && renewalItem && (
        <RenewalDialog
          key={renewalItem.id}
          item={renewalItem}
          today={today}
          onClose={closeRenewal}
          onSave={async (payment, mode) => {
            const renewed = await quickRenew(renewalItem, payment, mode);
            if (renewed && renewalItem.endDate < today && renewed.endDate >= today) {
              setArchive(false);
              setReport("");
            }
          }}
        />
      )}
      {canManage && historyOpen && (
        <HistoryDialog
          ledger={ledger}
          paymentId={paymentId}
          key={historyItem?.id || "all"}
          open={historyOpen}
          onOpenChange={setHistoryOpen}
          subscriptionId={historyItem?.id}
          today={today}
          items={items}
          onChanged={() => void loadRecords()}
          onRenew={(item) => {
            if (!locked(item)) setHistoryOpen(false);
            renew(item);
          }}
        />
      )}
      {canManage && backupOpen && <BackupDialog open={backupOpen} onOpenChange={setBackupOpen} onImported={loadRecords} />}
      {canManage && tokensOpen && <ApiTokensDialog onClose={() => setTokensOpen(false)} />}
      {loginOpen && <LoginDialog open={loginOpen} onOpenChange={setLoginOpen} onSuccess={loadRecords} />}
    </div>
  );
}
