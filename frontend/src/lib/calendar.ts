import { shiftDate, type Subscription } from "@/lib/subscriptions";
import { money } from "../../../shared/currency.ts";
import { toast } from "sonner";
function escapeIcs(value: string) {
  return value.replaceAll("\\", "\\\\").replaceAll(";", "\\;").replaceAll(",", "\\,").replaceAll("\n", "\\n");
}

export function downloadCalendar(item: Subscription) {
  const start = item.endDate.replaceAll("-", "");
  const nextDay = shiftDate(item.endDate, 1).replaceAll("-", "");
  const trigger = item.reminderDays > 0 ? `-P${item.reminderDays}D` : "-PT0M";
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//VIP Manager//Memberships//CN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${item.id}@vip-manager.local`,
    `DTSTAMP:${new Date()
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}Z$/, "Z")}`,
    `DTSTART;VALUE=DATE:${start}`,
    `DTEND;VALUE=DATE:${nextDay}`,
    `SUMMARY:${escapeIcs(`${item.name} 到期`)}`,
    `DESCRIPTION:${escapeIcs(`${item.plan || "会员订阅"} · ${money(item.amount, item.currency)} · 续费方式：${item.autoRenew ? "自动续费" : "手动续费"}`)}`,
    "BEGIN:VALARM",
    `TRIGGER:${trigger}`,
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcs(`${item.name} 即将到期`)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${item.name}-到期提醒.ics`;
  link.click();
  URL.revokeObjectURL(url);
  toast.success("日历文件已生成", { description: "导入日历后由系统负责提醒；续费后请重新导出一次。" });
}
