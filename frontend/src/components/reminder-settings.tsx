import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, Mail } from "lucide-react";
import { toast } from "sonner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmailReminders } from "@/components/email-reminders";
import { BarkSettingsForm } from "@/components/bark-settings-form";
import { apiRequest } from "@/lib/api";
import type { BarkStatus, DeliveryHistory, EmailStatus } from "../../../shared/notifications.ts";
import "./reminder-settings.css";

type Channel = "email" | "bark";
const stateLabels = { pending: "发送中", sent: "已提交", failed: "发送失败", uncertain: "待核实" };

function EnabledBadge({ enabled, error }: { enabled?: boolean; error: boolean }) {
  return <span className="reminder-channel-status" data-enabled={enabled === true}>
    {enabled === undefined ? error ? "读取失败" : "读取中" : enabled ? "已启用" : "未启用"}
  </span>;
}

export function RecentDeliveries({ status, timeZone }: { status: DeliveryHistory; timeZone: string }) {
  if (!status.recent.length) return null;
  return <details className="email-results"><summary>最近发送记录</summary><ul>
    {status.recent.map((item, index) => <li key={item.kind + item.updatedAt + index}>
      <span>{item.name}{item.alias && ` · ${item.alias}`} · {stateLabels[item.status]}</span>
      <time dateTime={new Date(item.updatedAt).toISOString()}>{new Date(item.updatedAt).toLocaleString("zh-CN", { timeZone })}</time>
      {item.error && <small role="status">{item.error}</small>}
    </li>)}
  </ul></details>;
}

export function ReminderSettings({ onBusyChange }: { onBusyChange?: (busy: boolean) => void }) {
  const [channel, setChannel] = useState<Channel>("email");
  const [email, setEmail] = useState<EmailStatus | null>(null);
  const [bark, setBark] = useState<BarkStatus | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Channel, string>>>({});
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState<Channel | null>(null);
  const [now, setNow] = useState(Date.now());
  const alive = useRef(false);
  const inFlight = useRef(false);
  const busy = saving || sending !== null;

  const reload = useCallback(async (target: Channel) => {
    try {
      if (target === "email") {
        const status = await apiRequest<EmailStatus>("/notifications/status");
        if (alive.current) setEmail(status);
      } else {
        const status = await apiRequest<BarkStatus>("/notifications/bark");
        if (alive.current) setBark(status);
      }
      if (alive.current) setErrors(current => ({ ...current, [target]: undefined }));
    } catch (error) {
      if (alive.current) setErrors(current => ({
        ...current, [target]: error instanceof Error ? error.message : "读取提醒设置失败。",
      }));
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void reload("email");
    void reload("bark");
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => { alive.current = false; clearInterval(timer); };
  }, [reload]);

  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);

  async function sendTest(target: Channel) {
    if (inFlight.current || saving) return;
    inFlight.current = true;
    setSending(target);
    try {
      await apiRequest(target === "email" ? "/notifications/test" : "/notifications/bark/test", {});
      if (alive.current) toast.success(target === "bark" ? "测试 Bark 已提交" : "测试邮件已提交");
    } catch (error) {
      if (alive.current) toast.error(error instanceof Error ? error.message : "测试发送失败。");
    } finally {
      if (alive.current) {
        await reload(target);
        setSending(null);
      }
      inFlight.current = false;
    }
  }

  const cooldown = (status: DeliveryHistory | null) => Math.max(0, Math.ceil(((status?.testAvailableAt ?? 0) - now) / 1000));
  return <section className="reminder-settings" aria-label="提醒设置">
    <Tabs value={channel} onValueChange={value => { if (!busy && (value === "email" || value === "bark")) setChannel(value); }}>
      <TabsList className="reminder-channel-selector" aria-label="通知渠道">
        <TabsTrigger value="email" disabled={busy && channel !== "email"}>
          <Mail size={16} aria-hidden="true" /><span>Email (SMTP)</span><EnabledBadge enabled={email?.enabled} error={Boolean(errors.email)} />
        </TabsTrigger>
        <TabsTrigger value="bark" disabled={busy && channel !== "bark"}>
          <Bell size={16} aria-hidden="true" /><span>Bark</span><EnabledBadge enabled={bark?.enabled} error={Boolean(errors.bark)} />
        </TabsTrigger>
      </TabsList>
      <TabsContent value="email" forceMount hidden={channel !== "email"}>
        <EmailReminders status={email} error={errors.email} saving={saving} sending={sending === "email"} cooldown={cooldown(email)}
          onReload={() => void reload("email")} onTest={() => void sendTest("email")} onBusyChange={setSaving}>
          {email && <RecentDeliveries status={email} timeZone={email.timeZone} />}
        </EmailReminders>
      </TabsContent>
      <TabsContent value="bark" forceMount hidden={channel !== "bark"}>
        {errors.bark && <p role="alert" className="inline-error">{errors.bark}</p>}
        {bark ? <>
          <BarkSettingsForm status={bark} sending={sending === "bark"} cooldown={cooldown(bark)}
            onSaved={next => { setBark(next); setErrors(current => ({ ...current, bark: undefined })); }}
            onBusyChange={setSaving} onTest={() => void sendTest("bark")} />
          <RecentDeliveries status={bark} timeZone={bark.timeZone} />
        </> : errors.bark
          ? <button type="button" className="button light" onClick={() => void reload("bark")}>重新读取 Bark 设置</button>
          : <p role="status" className="reminder-description">正在读取 Bark 设置…</p>}
      </TabsContent>
    </Tabs>
  </section>;
}
