import { toast } from "sonner";
import { apiRequest } from "@/lib/api";
import { requestId } from "@/lib/dashboard-helpers";
import { money } from "../../../../shared/currency.ts";
import type { RenewalResult, RenewalMode } from "../../../../shared/renewals.ts";
import type { RenewalPaymentInput } from "../../../../shared/payments.ts";
import { useEffect, useRef, useState } from "react";
import type { Subscription } from "@/lib/subscriptions";

export function useRenewal(canManage: boolean, loadRecords: () => Promise<void>) {
  const [renewalItem, setRenewalItem] = useState<Subscription | null>(null);
  const [quickRenewing, setQuickRenewing] = useState<Set<string>>(() => new Set());
  const [undoReceipts, setUndoReceipts] = useState<Record<string, number>>({});
  const quickRenewTimers = useRef<Record<string, number>>({});
  const pendingRenewals = useRef(new Set<string>());
  const mutationEpoch = useRef(0);
  useEffect(
    () => () => {
      ++mutationEpoch.current;
      Object.values(quickRenewTimers.current).forEach((timer) => window.clearTimeout(timer));
    },
    [],
  );
  function locked(item: Subscription) {
    return quickRenewing.has(item.id) || Boolean(undoReceipts[item.id]);
  }
  function renew(item: Subscription) {
    if (locked(item)) {
      toast.info("刚记录的续费仍可撤销，请稍后再试。");
      return;
    }
    setRenewalItem(item);
  }
  async function quickRenew(item: Subscription, payment: RenewalPaymentInput, renewalMode: RenewalMode) {
    if (!canManage || item.autoRenew || pendingRenewals.current.has(item.id) || undoReceipts[item.id])
      throw new Error("暂时无法续费，请刷新后再试。");
    const epoch = mutationEpoch.current;
    pendingRenewals.current.add(item.id);
    setQuickRenewing((current) => new Set(current).add(item.id));
    try {
      const result = await apiRequest<RenewalResult>("/subscriptions", {
        action: "renew",
        id: item.id,
        version: item.version,
        requestId: requestId(),
        payment,
        renewalMode,
      });
      if (epoch !== mutationEpoch.current) return;
      const until = result.undoUntil ? new Date(result.undoUntil).getTime() : 0;
      if (until > Date.now()) {
        window.clearTimeout(quickRenewTimers.current[item.id]);
        setUndoReceipts((current) => ({ ...current, [item.id]: until }));
        quickRenewTimers.current[item.id] = window.setTimeout(
          () =>
            setUndoReceipts((current) => {
              const next = { ...current };
              delete next[item.id];
              return next;
            }),
          Math.max(100, until - Date.now() + 250),
        );
      }
      await loadRecords();
      if (epoch !== mutationEpoch.current) return;
      setRenewalItem(null);
      const undo = async () => {
        if (epoch !== mutationEpoch.current || pendingRenewals.current.has(item.id)) return;
        pendingRenewals.current.add(item.id);
        try {
          await apiRequest("/subscriptions", {
            action: "undoRenew",
            id: item.id,
            version: result.item.version,
            logId: result.renewal.id,
          });
          if (epoch !== mutationEpoch.current) return;
          setUndoReceipts((current) => {
            const next = { ...current };
            delete next[item.id];
            return next;
          });
          await loadRecords();
          if (epoch === mutationEpoch.current) toast.success("已撤销本次续费记录");
        } catch (reason) {
          if (epoch === mutationEpoch.current) {
            toast.error(reason instanceof Error ? reason.message : "撤销失败，请刷新确认。");
            void loadRecords();
          }
        } finally {
          pendingRenewals.current.delete(item.id);
        }
      };
      const canUndo = until > Date.now();
      toast.success("本次续费已保存", {
        description: `${money(payment.amount, payment.currency)} · ${result.item.endDate} 到期${result.renewal.payment?.rate === null ? " · 汇率稍后自动补齐" : ""}${canUndo ? " · 30 秒内可撤销" : ""}`,
        duration: canUndo ? until - Date.now() : 4000,
        action: canUndo ? { label: "撤销", onClick: () => void undo() } : undefined,
      });
      return result.item;
    } catch (reason) {
      if (epoch !== mutationEpoch.current) return;
      void loadRecords();
      throw reason;
    } finally {
      pendingRenewals.current.delete(item.id);
      setQuickRenewing((current) => {
        const next = new Set(current);
        next.delete(item.id);
        return next;
      });
    }
  }

  return { renewalItem, closeRenewal: () => setRenewalItem(null), locked, renew, quickRenew };
}
