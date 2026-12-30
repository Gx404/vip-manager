import { matchBrand } from "../../../shared/brands.ts";
import { currencyMeta, type CurrencyCode } from "../../../shared/currency.ts";
import type { BillingFact, RenewalLog } from "../../../shared/renewals.ts";
import { dateNumber, remaining, type Subscription } from "./subscriptions";

export type Ledger = { logs: RenewalLog[]; billingFacts?: BillingFact[] };
export type LedgerState = { data?: Ledger; error?: string };
export type MembershipActions = {
  canManage: boolean;
  edit: (item: Subscription) => void;
  history: (item: Subscription) => void;
  renew: (item: Subscription) => void;
  locked: (item: Subscription) => boolean;
};

export function price(value: number, code: CurrencyCode = "CNY") {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  const symbol = code === "USD" ? "$" : currencyMeta(code).symbol;
  return (
    symbol +
    rounded.toLocaleString("zh-CN", { minimumFractionDigits: Number.isInteger(rounded) ? 0 : 2, maximumFractionDigits: 2 })
  );
}

export const shortCategory = {
  云服务与网络: "云服", "AI 工具": "AI", 购物电商: "购物", 影音娱乐: "影音", 云存储: "存储",
  设计与创作: "创作", 办公效率: "办公", 游戏会员: "游戏", 学习教育: "教育", 生活服务: "生活", 其他服务: "其他",
};
export function accountLabel({name, alias}: Pick<Subscription, "name" | "alias">) {
  return alias ? name + " · " + alias : name;
}
export function matches(item: Subscription, filter: string, today: string) {
  const days = remaining(item, today);
  if (days < 0) return false;
  const started = (item.coverageStartDate ?? item.startDate) <= today;
  switch (filter) {
    case "全部":
      return true;
    case "使用中":
      return started;
    case "待开始":
      return !started;
    case "临期":
      return started && days <= item.reminderDays;
    default:
      return item.category === filter;
  }
}

export function statusText(item: Subscription, today: string) {
  const days = remaining(item, today);
  const wait = dateNumber(item.coverageStartDate ?? item.startDate) - dateNumber(today);
  if (wait > 0) return wait + " 天后开始";
  if (days < 0) return "已过期 " + -days + " 天";
  return days === 1 ? "明日到期" : days ? days + " 天后到期" : "今日到期";
}

// 只定义卡面色。品牌识别和图标始终来自 shared/brands.ts。
const tones: Record<string, string> = {
  netflix: "#19191b",
  spotify: "#163729",
  "apple-music": "#a03953",
  icloud: "#deebfa",
  openai: "#232527",
  bilibili: "#f8e0e7",
  claude: "#f0e1d5",
  notion: "#ebeae6",
  dropbox: "#254574",
  "baidu-netdisk": "#e2e9f5",
  deepseek: "#dfe9f7",
  gemini: "#eae8f5",
  taobao: "#fae8da",
  jd: "#f6e3e1",
  hema: "#deeff2",
  "netease-music": "#f4e3e4",
  xingtu: "#2b3026",
  dmit: "#233452",
  vmiss: "#dbeaf8",
  "tianyi-cloud": "#f6e3d6",
  shandun: "#203c39",
  ppflight: "#e5e3f5",
  "mobile-cloud-pc": "#dcecef",
  yunyoo: "#e0e9f2",
  isvoro: "#e1e9ef",
  youtube: "#f6e3e1",
  "youtube-music": "#f3dfdf",
  "apple-tv": "#dadbde",
  "google-drive": "#e7eee7",
  "google-one": "#eeeae3",
  onedrive: "#dce9f6",
  "microsoft-office": "#e1e2f2",
  adobe: "#f3dedb",
  figma: "#27252a",
  duolingo: "#183d32",
  cursor: "#e2e1dd",
  perplexity: "#dcebea",
  kimi: "#e3e7eb",
  qwen: "#e8e5f5",
  doubao: "#e4ecf3",
  grok: "#28292c",
  midjourney: "#edece6",
  minimax: "#e0e9f2",
  trae: "#243733",
  manus: "#e9e7e0",
  "alibaba-cloud": "#f2e5d8",
  "tencent-cloud": "#e0e9f5",
  playstation: "#dce3f4",
  xbox: "#dee9dd",
  nintendo: "#f6e1e1",
  nordvpn: "#e0e6f3",
  surfshark: "#d9ecea",
  steam: "#dfe6ed",
  vultr: "#dfebf9",
  digitalocean: "#dceafa",
  cloudflare: "#302822",
  github: "#e5e5e7",
  "github-copilot": "#e4e5ed",
  bitwarden: "#e1e7f5",
  "1password": "#dfe8f6",
  "qq-vip": "#f4e7d8",
  slack: "#ede3eb",
  zoom: "#dce8fb",
  linear: "#e1e1ed",
  tailscale: "#e5e5e6",
  capcut: "#e4e5e6",
};
const fallbackTones = ["#e2e8ee", "#e8e4f0", "#e1eee8", "#f0e7de", "#eae9e4", "#283340"];
export function faceColor({name}: Subscription) {
  const brand = matchBrand(name);
  if (brand && tones[brand.key]) return tones[brand.key];
  let index = 0;
  for (const char of name.trim().toLowerCase()) index = (index * 31 + char.codePointAt(0)!) >>> 0;
  return fallbackTones[index % fallbackTones.length];
}

export function darkFace(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const n = parseInt(hex.slice(i, i + 2), 16) / 255;
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.179;
}
