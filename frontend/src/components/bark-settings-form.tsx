import { useDialogDraft } from "./ui/dialog";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { apiRequest } from "@/lib/api";
import type { BarkSettingsValue, BarkStatus } from "../../../shared/notifications.ts";

type Props = {
  status: BarkStatus; sending: boolean; cooldown: number;
  onSaved: (status: BarkStatus) => void; onBusyChange: (busy: boolean) => void; onTest: () => void;
};

function values({ enabled, serverUrl, iconUrl, group }: BarkStatus): BarkSettingsValue {
  return { enabled, serverUrl, iconUrl, group };
}

export function BarkSettingsForm({ status, sending, cooldown, onSaved, onBusyChange, onTest }: Props) {
  const [draft, setDraft] = useState(() => values(status));
  const [key, setKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const addressChanged = draft.serverUrl.trim().replace(/\/+$/, "") !== status.serverUrl;
  const dirty = draft.enabled !== status.enabled || addressChanged || draft.iconUrl !== status.iconUrl || draft.group !== status.group || Boolean(key);
  useDialogDraft(dirty && !saving);
  const schedule = String(status.reminderHour).padStart(2, "0") + ":" + String(status.reminderMinute).padStart(2, "0");

  async function save() {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    onBusyChange(true);
    setError("");
    try {
      const next = await apiRequest<BarkStatus>("/notifications/bark", { ...draft, ...(key ? { deviceKey: key } : {}) });
      setDraft(values(next));
      onSaved(next);
      toast.success("Bark 设置已保存");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Bark 设置保存失败。");
    } finally {
      setKey("");
      setSaving(false);
      onBusyChange(false);
      inFlight.current = false;
    }
  }
  return <form className="bark-settings-form email-settings-form" aria-label="Bark 设置" autoComplete="off" onSubmit={event => {
    event.preventDefault();
    void save();
  }}>
    <fieldset disabled={saving || sending}>
      <label className="email-settings-enabled">
        <input type="checkbox" checked={draft.enabled} onChange={event => setDraft({ ...draft, enabled: event.target.checked })} />
        <span><strong>启用 Bark 到期提醒</strong><small>每日 {schedule} · {status.timeZone}</small></span>
      </label>
      <div className="email-settings-grid">
        <label className="form-field email-settings-wide"><span>Bark 服务器 URL</span>
          <input type="url" required maxLength={2048} placeholder="https://api.day.app" value={draft.serverUrl}
            onChange={event => setDraft({ ...draft, serverUrl: event.target.value })} />
          <small className="email-settings-field-note">支持自托管 HTTPS 地址，如 https://bark.example.com。</small>
        </label>
        <label className="form-field email-settings-wide"><span>Device Key{status.configured && <small className="email-settings-existing">已设置</small>}</span>
          <input type="password" autoComplete="new-password" spellCheck={false} maxLength={128}
            required={(draft.enabled && !status.configured) || (addressChanged && status.configured)}
            placeholder={status.configured && !addressChanged ? "留空保留已有 Device Key" : "填写 Device Key"}
            value={key} onChange={event => setKey(event.target.value)} />
          {addressChanged && status.configured && <small className="email-settings-field-note">更换服务器时请重新填写 Device Key。</small>}
        </label>
        <label className="form-field"><span>图标 URL（选填）</span>
          <input type="url" maxLength={2048} placeholder="https://bark.example.com/icon.png" value={draft.iconUrl}
            onChange={event => setDraft({ ...draft, iconUrl: event.target.value })} />
        </label>
        <label className="form-field"><span>分组（选填）</span>
          <input maxLength={100} value={draft.group} onChange={event => setDraft({ ...draft, group: event.target.value })} />
        </label>
      </div>
    </fieldset>
    {error && <p className="inline-error" role="alert">{error}</p>}
    <div className="email-settings-actions">
      <button type="button" className="button secondary" disabled={!status.configured || saving || sending || dirty || cooldown > 0} onClick={onTest}>
        {sending ? "发送中…" : cooldown ? cooldown + " 秒后可重试" : "发送测试 Bark"}
      </button>
      <button type="submit" className="button primary" disabled={saving || sending || !dirty}>{saving ? "保存中…" : "保存 Bark 设置"}</button>
    </div>
  </form>;
}
