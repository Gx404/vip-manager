import { useEffect, useState, type FormEvent } from "react";
import { Copy, KeyRound, Plus } from "lucide-react";
import { apiRequest } from "@/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "./ui/dialog";
import { Choice } from "./ui/choice";
import "./api-tokens.css";

const permissions = { read: "只读", read_write: "读写", full: "全部" };
const options: [string, string][] = [["read", "只读"], ["read_write", "读写"], ["full", "全部权限"]];
const descriptions = {
  read: "可查看订阅、私人备注和付款记录。",
  read_write: "还可增删改订阅、续费和付款记录。请仅授予可信客户端。",
  full: "可读写业务数据，管理通知、备份和令牌。仅限可信客户端。",
};
type Item = {
  id: string;
  name: string;
  tokenPrefix: string;
  scopes: keyof typeof permissions;
  lastUsedAt: number | null;
};
const usedAt = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short" });

export function ApiTokensDialog({ onClose }: { onClose: () => void }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<keyof typeof permissions>("read");
  const [secret, setSecret] = useState("");
  const [copied, setCopied] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    setError("");
    apiRequest<{ items: Item[] }>("/tokens")
      .then(data => { if (active) setItems(data.items); })
      .catch(() => { if (active) setError("无法读取令牌列表。"); });
    return () => { active = false; };
  }, [reload]);

  async function create(event: FormEvent) {
    event.preventDefault();
    if (busy || !items || !name.trim()) return;
    setBusy(true);
    setError("");
    setConfirm("");
    try {
      const { item, token } = await apiRequest<{ item: Item; token: string }>("/tokens", { name, scopes });
      setItems([item, ...items]);
      setName("");
      setScopes("read");
      setCopied(false);
      setSecret(token);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "创建结果未确认，请重新打开列表核对。");
    } finally { setBusy(false); }
  }

  async function revoke(id: string) {
    if (busy || !items) return;
    setBusy(true);
    setError("");
    try {
      await apiRequest("/tokens/revoke", { id });
      setItems(items.filter(item => item.id !== id));
      setConfirm("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "吊销结果未确认，请重新打开列表核对。");
    } finally { setBusy(false); }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
      setError("");
    } catch { setError("无法访问剪贴板，请手动选中并复制令牌。"); }
  }

  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="membership-dialog api-tokens" showCloseButton={!busy}>
      <DialogHeader>
        <DialogTitle>API 令牌</DialogTitle>
        <DialogDescription>为每个客户端单独创建令牌，随时可吊销。</DialogDescription>
      </DialogHeader>
      {secret ? <section className="token-secret">
        <strong>请立即保存令牌</strong>
        <p>完整令牌只显示这一次。关闭后无法再次查看。</p>
        <code>{secret}</code>
        <div className="backup-actions">
          <button className="button primary" onClick={copy}><Copy size={15} />{copied ? "已复制" : "复制令牌"}</button>
          <button className="button" onClick={() => { setSecret(""); setError(""); }}>完成</button>
        </div>
      </section> : items && <form autoComplete="off" className="token-form" onSubmit={create}>
        <label className="form-field"><span>名称</span>
          <input required maxLength={60} value={name} onChange={e => setName(e.target.value)}
            placeholder="例如，桌面助手" disabled={busy} />
        </label>
        <div className="form-field"><span>权限</span>
          <Choice label="权限" value={scopes} options={options} onChange={value => setScopes(value as Item["scopes"])} disabled={busy} />
        </div>
        <p className="muted">{descriptions[scopes]}</p>
        <button className="button primary" disabled={busy || !name.trim()}><Plus size={16} />新建令牌</button>
      </form>}
      {error && <div className="inline-error" role="alert">{error}
        {!items && <button className="button" onClick={() => setReload(reload + 1)}>重新读取</button>}
      </div>}
      {!items && !error && <p role="status">正在读取令牌…</p>}
      {items && <section className="token-list">
        <h3>有效令牌 <span>{items.length}</span></h3>
        {!items.length && <p className="muted">尚未创建令牌</p>}
        {items.map(item => <div className="token-row" key={item.id}>
          <KeyRound size={17} />
          <div>
            <strong>{item.name}</strong> <span>{permissions[item.scopes]}</span>
            <code>{item.tokenPrefix}…</code>
            <small>最近使用　{item.lastUsedAt ? usedAt.format(item.lastUsedAt) : "从未使用"}</small>
          </div>
          {confirm === item.id ? <div className="token-confirm">
            <p>吊销后立即失效</p>
            <button disabled={busy} className="button" onClick={() => setConfirm("")}>取消</button>
            <button disabled={busy} className="button danger" onClick={() => revoke(item.id)}>确认吊销</button>
          </div> : <button className="button" disabled={busy || !!secret} onClick={() => setConfirm(item.id)}>吊销</button>}
        </div>)}
      </section>}
    </DialogContent>
  </Dialog>;
}
