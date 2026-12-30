import { useState } from "react";

type Preferences = {
  view: string;
  sort: string;
  stack: boolean;
  progress: boolean;
  pins: string[];
  order: string[];
};
const defaults: Preferences = { view: "grid", sort: "expiry", stack: true, progress: true, pins: [], order: [] };

function read(): Preferences {
  try {
    const data = JSON.parse(localStorage.getItem("membership-wallet") ?? "{}");
    const view = localStorage.getItem("membership-view");
    const ids = (v: unknown) => (Array.isArray(v) ? v.filter((id) => typeof id === "string") : []);
    return {
      view: view === "list" || view === "calendar" ? view : "grid",
      sort: ["expiry", "period", "price", "name", "custom"].includes(data.sort) ? data.sort : "expiry",
      stack: data.stack !== false,
      progress: data.progress !== false,
      pins: ids(data.pins),
      order: ids(data.order),
    };
  } catch {
    return defaults;
  }
}

export function usePreferences() {
  const [prefs, setPrefs] = useState(read);
  function change(patch: Partial<Preferences>) {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    const { view, ...personal } = next;
    try {
      // 仅保存展示偏好和排序所需 ID。账本、备注、搜索词不落盘。
      localStorage.setItem("membership-view", view);
      localStorage.setItem("membership-wallet", JSON.stringify({
        ...JSON.parse(localStorage.getItem("membership-wallet") ?? "{}"),
        ...personal,
      }));
    } catch {
      /* 禁用存储时只在本页生效。 */
    }
  }
  return { prefs, change };
}
