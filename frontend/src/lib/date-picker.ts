import { shiftDate } from "../../../shared/subscriptions.ts";

export const firstDate = "1900-01-01";
export const lastDate = "2200-12-31";

export function parseDateInput(input: string, monthOnly = false) {
  const raw = input.trim();
  const match = monthOnly ? /^(\d{4})[-/]?(\d{2})$/.exec(raw) : /^(\d{4})([-/]?)(\d{2})\2(\d{2})$/.exec(raw);
  if (!match) return null;
  const iso = monthOnly ? match[1] + "-" + match[2] + "-01" : [match[1], match[3], match[4]].join("-");
  const date = new Date(iso + "T00:00:00Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== iso) return null;
  return iso;
}

export function clampDate(value: string, min: string, max: string) {
  return value < min ? min : value > max ? max : value;
}

export function monthDays(month: string) {
  return new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
}

export function moveMonth(value: string, delta: number) {
  const month = new Date(Date.UTC(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1 + delta, 1))
    .toISOString().slice(0, 7);
  return month + "-" + String(Math.min(Number(value.slice(8)), monthDays(month))).padStart(2, "0");
}

export function moveDay(value: string, key: string, shift: boolean) {
  const weekday = (new Date(value).getUTCDay() + 6) % 7;
  switch (key) {
    case "ArrowLeft": return shiftDate(value, -1);
    case "ArrowRight": return shiftDate(value, 1);
    case "ArrowUp": return shiftDate(value, -7);
    case "ArrowDown": return shiftDate(value, 7);
    case "Home": return shiftDate(value, -weekday);
    case "End": return shiftDate(value, 6 - weekday);
    case "PageUp": return moveMonth(value, shift ? -12 : -1);
    case "PageDown": return moveMonth(value, shift ? 12 : 1);
    default: return null;
  }
}
