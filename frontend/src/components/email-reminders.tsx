import { useRef, useState, type ReactNode } from "react";
import { Mail, RotateCw, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { apiRequest } from "@/lib/api";
import { ContextHelp } from "@/components/context-help";
import { EmailSettingsForm } from "@/components/email-settings-form";
import type { EmailStatus, ReminderPreview } from "../../../shared/notifications.ts";

function EmailPreview() {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<ReminderPreview | null>(null);
  const [format, setFormat] = useState<"html" | "text">("html");
  const [error, setError] = useState("");
  const requestId = useRef(0);

  async function toggle() {
    const id = ++requestId.current;
    setOpen(!open);
    if (open) return;
    setPreview(null);
    setError("");
    try {
      const value = await apiRequest<ReminderPreview>("/notifications/preview");
      if (id === requestId.current) setPreview(value);
    } catch (error) {
      if (id === requestId.current) setError(error instanceof Error ? error.message : "读取邮件预览失败。");
    }
  }

  return <>
    <button type="button" className="button light" aria-expanded={open} aria-controls="email-reminder-preview" onClick={() => void toggle()}>
      {open ? "收起邮件预览" : "预览邮件模板"}
    </button>
    {open && <section id="email-reminder-preview" aria-label="邮件模板预览" className="reminder-email-preview">
      {error && <p className="inline-error" role="alert">{error}</p>}
      {!error && !preview && <p className="reminder-description" role="status">正在生成邮件预览…</p>}
      {preview && <>
        <strong>{preview.subject}</strong>
        {preview.sample && <p className="reminder-description">示例预览，日期为模拟数据。</p>}
        <div className="reminder-format-toggle" role="group" aria-label="预览格式">
          <button type="button" className="button light" aria-pressed={format === "html"} onClick={() => setFormat("html")}>HTML</button>
          <button type="button" className="button light" aria-pressed={format === "text"} onClick={() => setFormat("text")}>纯文本</button>
        </div>
        {format === "html"
          ? <iframe title="HTML 邮件预览" srcDoc={preview.html} sandbox="" referrerPolicy="no-referrer" />
          : <pre>{preview.text}</pre>}
      </>}
    </section>}
  </>;
}

type Props = {
  status: EmailStatus | null; error?: string; saving: boolean; sending: boolean; cooldown: number;
  onReload: () => void; onTest: () => void; onBusyChange: (busy: boolean) => void; children?: ReactNode;
};

/** SMTP settings and actions for the selected email channel. */
export function EmailReminders({ status, error, saving, sending, cooldown, onReload, onTest, onBusyChange, children }: Props) {
  const [configuring, setConfiguring] = useState(false);
  const schedule = status ? String(status.reminderHour).padStart(2, "0") + ":" + String(status.reminderMinute).padStart(2, "0") : "";
  return <section className="email-reminders" aria-label="邮件提醒">
    <div className="email-reminder-heading"><strong><Mail size={17} />邮件提醒</strong>
      <ContextHelp label="邮件提醒说明"><p>按订阅的提前天数发送，提前超过一天的订阅会在前一天和当天补提醒。同一账期的每个阶段只发送一次。</p>
        <p>已提交表示邮件服务已接受发送。结果待核实时请先查看收件箱。</p></ContextHelp>
      <button type="button" className="button light email-settings-toggle" aria-label={configuring ? "收起邮件配置" : "配置邮件提醒"}
        aria-expanded={configuring} disabled={sending || saving} onClick={() => setConfiguring(value => !value)}>
        <Settings2 size={14} />{configuring ? "收起" : "配置"}
      </button>
    </div>
    {error && <p className="inline-error" role="alert">{error}</p>}
    <div className="email-reminder-controls">
      <span>{status ? status.configured ? status.recipient + " · " + (status.enabled ? "每日 " + schedule : "自动提醒已暂停") : "尚未配置" : error ? "邮件设置暂不可用" : "正在读取设置…"}</span>
      <button type="button" className="icon-button" aria-label="刷新邮件状态" disabled={sending || saving} onClick={onReload}><RotateCw size={16} /></button>
      <button type="button" className="button secondary" disabled={!status?.configured || sending || saving || configuring || cooldown > 0} onClick={onTest}>
        {sending ? "发送中…" : cooldown ? cooldown + " 秒后可重试" : "发送测试邮件"}
      </button>
    </div>
    {configuring && <EmailSettingsForm onCancel={() => setConfiguring(false)} onSaved={() => {
      setConfiguring(false); onReload(); toast.success("邮件配置已保存");
    }} onBusyChange={onBusyChange} />}
    <div className="reminder-preview-action"><EmailPreview /></div>
    {children}
  </section>;
}
