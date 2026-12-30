import type { categories } from "./subscriptions.ts";

type Category = typeof categories[number];
type KnownCategory = Exclude<Category, "其他服务">;
export type Brand = { key: string; category: KnownCategory; label: string; icon: string; aliases: readonly string[] };

/** Curated local assets only. Never turn a user-supplied name into a URL or external lookup. */
export const brands: readonly Brand[] = [
  { key: "icloud", category: "云存储", label: "iCloud", icon: "/brands/icloud.svg", aliases: ["icloud", "苹果云盘"] },
  { key: "baidu-netdisk", category: "云存储", label: "百度网盘", icon: "/brands/baidu-netdisk-mark.png", aliases: ["百度网盘", "百度云网盘", "百度云盘", "百度云", "baidunetdisk", "baidupan"] },
  { key: "openai", category: "AI 工具", label: "OpenAI / ChatGPT", icon: "/brands/openai.svg", aliases: ["openai", "chatgpt", "gptplus", "gptpro", "gpt"] },
  { key: "claude", category: "AI 工具", label: "Claude", icon: "/brands/claude.svg", aliases: ["claude", "anthropic"] },
  { key: "deepseek", category: "AI 工具", label: "DeepSeek", icon: "/brands/deepseek.svg", aliases: ["deepseek", "深度求索"] },
  { key: "gemini", category: "AI 工具", label: "Gemini", icon: "/brands/gemini.svg", aliases: ["gemini", "googlegemini"] },
  { key: "taobao", category: "购物电商", label: "淘宝 / 88VIP", icon: "/brands/taobao.svg", aliases: ["淘宝", "88vip", "taobao"] },
  { key: "jd", category: "购物电商", label: "京东 / PLUS", icon: "/brands/jd.png", aliases: ["京东", "jdplus", "jdcom", "jingdong"] },
  { key: "hema", category: "购物电商", label: "盒马", icon: "/brands/hema.png", aliases: ["盒马", "hema", "freshippo"] },
  { key: "netease-music", category: "影音娱乐", label: "网易云音乐", icon: "/brands/neteasecloudmusic.svg", aliases: ["网易云音乐", "网易云黑胶", "网易云", "neteasemusic", "cloudmusic"] },
  { key: "bilibili", category: "影音娱乐", label: "哔哩哔哩", icon: "/brands/bilibili.svg", aliases: ["哔哩哔哩", "bilibili", "b站"] },
  { key: "xingtu", category: "设计与创作", label: "醒图", icon: "/brands/xingtu.png", aliases: ["醒图", "xingtu"] },
  { key: "dmit", category: "云服务与网络", label: "DMIT", icon: "/brands/dmit.svg", aliases: ["dmit"] },
  { key: "vmiss", category: "云服务与网络", label: "VMISS", icon: "/brands/vmiss-mark.png", aliases: ["vmiss"] },
  { key: "tianyi-cloud", category: "云服务与网络", label: "天翼云", icon: "/brands/tianyi-cloud.svg", aliases: ["天翼云", "中国电信天翼云", "天翼云盘", "ctyun", "tianyicloud"] },
  { key: "shandun", category: "云服务与网络", label: "ShanDun", icon: "/brands/shandun.svg", aliases: ["shandun", "闪盾"] },
  { key: "ppflight", category: "云服务与网络", label: "PPflight", icon: "/brands/ppflight.svg", aliases: ["ppflight"] },
  { key: "mobile-cloud-pc", category: "云服务与网络", label: "移动云电脑", icon: "/brands/mobile-cloud-pc-mark.png", aliases: ["移动云电脑", "中国移动云电脑"] },
  { key: "yunyoo", category: "云服务与网络", label: "YUNYOO / 云悠", icon: "/brands/yunyoo.ico", aliases: ["yunyoo", "云悠"] },
  { key: "isvoro", category: "云服务与网络", label: "ISVORO", icon: "/brands/isvoro.svg", aliases: ["isvoro"] },
  { key: "netflix", category: "影音娱乐", label: "Netflix", icon: "/brands/netflix.svg", aliases: ["netflix", "奈飞", "网飞"] },
  { key: "spotify", category: "影音娱乐", label: "Spotify", icon: "/brands/spotify.svg", aliases: ["spotify", "声田"] },
  { key: "youtube", category: "影音娱乐", label: "YouTube", icon: "/brands/youtube.svg", aliases: ["youtube", "油管"] },
  { key: "youtube-music", category: "影音娱乐", label: "YouTube Music", icon: "/brands/youtubemusic.svg", aliases: ["youtubemusic", "油管音乐"] },
  { key: "apple-music", category: "影音娱乐", label: "Apple Music", icon: "/brands/applemusic.svg", aliases: ["applemusic", "苹果音乐"] },
  { key: "apple-tv", category: "影音娱乐", label: "Apple TV+", icon: "/brands/appletv.svg", aliases: ["appletv", "苹果tv"] },
  { key: "google-drive", category: "云存储", label: "Google Drive", icon: "/brands/googledrive.svg", aliases: ["googledrive", "谷歌云盘", "谷歌网盘"] },
  { key: "google-one", category: "云存储", label: "Google One", icon: "/brands/google-one.svg", aliases: ["googleone", "谷歌one"] },
  { key: "dropbox", category: "云存储", label: "Dropbox", icon: "/brands/dropbox.svg", aliases: ["dropbox"] },
  { key: "onedrive", category: "云存储", label: "OneDrive", icon: "/brands/microsoft-onedrive.svg", aliases: ["onedrive", "微软云盘", "微软网盘", "microsoftonedrive"] },
  { key: "microsoft-office", category: "办公效率", label: "Microsoft 365", icon: "/brands/microsoft-365.svg", aliases: ["microsoft365", "office365", "m365", "微软365", "微软office"] },
  { key: "notion", category: "办公效率", label: "Notion", icon: "/brands/notion.svg", aliases: ["notion"] },
  { key: "adobe", category: "设计与创作", label: "Adobe", icon: "/brands/adobe-color.svg", aliases: ["adobe", "photoshop", "lightroom", "creativecloud"] },
  { key: "figma", category: "设计与创作", label: "Figma", icon: "/brands/figma-color.svg", aliases: ["figma"] },
  { key: "duolingo", category: "学习教育", label: "Duolingo", icon: "/brands/duolingo.svg", aliases: ["duolingo", "多邻国"] },
  { key: "cursor", category: "AI 工具", label: "Cursor", icon: "/brands/cursor.svg", aliases: ["cursor"] },
  { key: "perplexity", category: "AI 工具", label: "Perplexity", icon: "/brands/perplexity-color.svg", aliases: ["perplexity", "pplx"] },
  { key: "kimi", category: "AI 工具", label: "Kimi", icon: "/brands/kimi-color.svg", aliases: ["kimi", "月之暗面"] },
  { key: "qwen", category: "AI 工具", label: "千问", icon: "/brands/qwen-color.svg", aliases: ["qwen", "通义千问", "千问"] },
  { key: "doubao", category: "AI 工具", label: "豆包", icon: "/brands/doubao-color.svg", aliases: ["doubao", "豆包"] },
  { key: "grok", category: "AI 工具", label: "Grok", icon: "/brands/grok.svg", aliases: ["grok", "supergrok", "xai"] },
  { key: "midjourney", category: "AI 工具", label: "Midjourney", icon: "/brands/midjourney.svg", aliases: ["midjourney"] },
  { key: "minimax", category: "AI 工具", label: "MiniMax", icon: "/brands/minimax-color.svg", aliases: ["minimax", "海螺ai", "海螺视频"] },
  { key: "trae", category: "AI 工具", label: "Trae", icon: "/brands/trae-color.svg", aliases: ["trae"] },
  { key: "manus", category: "AI 工具", label: "Manus", icon: "/brands/manus.svg", aliases: ["manus"] },
  { key: "alibaba-cloud", category: "云服务与网络", label: "阿里云", icon: "/brands/alibabacloud-color.svg", aliases: ["阿里云", "aliyun", "alibabacloud", "alicloud"] },
  { key: "tencent-cloud", category: "云服务与网络", label: "腾讯云", icon: "/brands/tencentcloud-color.svg", aliases: ["腾讯云", "tencentcloud"] },
  { key: "playstation", category: "游戏会员", label: "PlayStation Plus", icon: "/brands/playstation.svg", aliases: ["playstation", "psplus", "psn", "索尼会员"] },
  { key: "xbox", category: "游戏会员", label: "Xbox Game Pass", icon: "/brands/xbox-game-pass.svg", aliases: ["xbox", "xgp", "xgpu", "gamepass"] },
  { key: "nintendo", category: "游戏会员", label: "Nintendo Switch Online", icon: "/brands/nintendo-switch.svg", aliases: ["nintendo", "任天堂", "switchonline", "switch会员"] },
  { key: "nordvpn", category: "云服务与网络", label: "NordVPN", icon: "/brands/nordvpn.svg", aliases: ["nordvpn"] },
  { key: "surfshark", category: "云服务与网络", label: "Surfshark", icon: "/brands/surfshark.svg", aliases: ["surfshark"] },
  { key: "steam", category: "游戏会员", label: "Steam", icon: "/brands/steam.svg", aliases: ["steam", "蒸汽平台"] },
  { key: "vultr", category: "云服务与网络", label: "Vultr", icon: "/brands/vultr.svg", aliases: ["vultr"] },
  { key: "digitalocean", category: "云服务与网络", label: "DigitalOcean", icon: "/brands/digital-ocean.svg", aliases: ["digitalocean"] },
  { key: "cloudflare", category: "云服务与网络", label: "Cloudflare", icon: "/brands/cloudflare.svg", aliases: ["cloudflare"] },
  { key: "github", category: "办公效率", label: "GitHub", icon: "/brands/github.svg", aliases: ["github"] },
  { key: "github-copilot", category: "AI 工具", label: "GitHub Copilot", icon: "/brands/github-copilot.svg", aliases: ["githubcopilot"] },
  { key: "bitwarden", category: "办公效率", label: "Bitwarden", icon: "/brands/bitwarden.svg", aliases: ["bitwarden"] },
  { key: "1password", category: "办公效率", label: "1Password", icon: "/brands/1password.svg", aliases: ["1password"] },
  { key: "qq-vip", category: "生活服务", label: "QQ 会员", icon: "/brands/qq.svg", aliases: ["qq会员", "qq超级会员", "qqvip", "qqsvip"] },
  { key: "slack", category: "办公效率", label: "Slack", icon: "/brands/slack.svg", aliases: ["slack"] },
  { key: "zoom", category: "办公效率", label: "Zoom", icon: "/brands/zoom.svg", aliases: ["zoom"] },
  { key: "linear", category: "办公效率", label: "Linear", icon: "/brands/linear.svg", aliases: ["linear"] },
  { key: "tailscale", category: "云服务与网络", label: "Tailscale", icon: "/brands/tailscale.svg", aliases: ["tailscale"] },
  { key: "capcut", category: "设计与创作", label: "CapCut / 剪映", icon: "/brands/capcut.svg", aliases: ["capcut", "剪映"] },
];

/** Normalize both configured aliases and user names without treating either as a URL. */
export function normalizeName(name: string): string {
  return name.normalize("NFKC").trim().toLowerCase().replace(/[\s._+\-]/g, "");
}

const brandPrefixes = brands.flatMap(brand => brand.aliases.map(alias => ({ brand, prefix: normalizeName(alias) })))
  .sort((a, b) => b.prefix.length - a.prefix.length);

/** Prefer the most specific prefix, e.g. YouTube Music over YouTube, independent of list order. */
export function matchBrand(name: string): Brand | undefined {
  const text = name.normalize("NFKC").trim().toLowerCase();
  const normalized = normalizeName(text);
  return brandPrefixes.find(({ prefix }) => {
    if (!normalized.startsWith(prefix)) return false;
    // 英文别名不能截取其他单词的开头。保留分隔符、中文、数字和常用连写套餐。
    if (!/[a-z]$/.test(prefix) || !/^[a-z]/.test(normalized.slice(prefix.length))) return true;
    let offset = 0, used = 0;
    while (used < prefix.length && offset < text.length) {
      if (!/[\s._+\-]/.test(text[offset++])) used++;
    }
    return !/^[a-z]/.test(text.slice(offset)) ||
      /^(plus|pro|max|premium|vip|tri|vps|ultra|family|team|music|copilot|online)(?![a-z])/.test(text.slice(offset));
  })?.brand;
}

// 先匹配具体用途，再匹配宽泛词。例如“视频剪辑”属于创作，“游戏加速器”属于游戏。
const cloudStorage = /[云网] ?盘|云存储|\b(?:cloud (?:storage|drive|disk)|netdisk)\b/;
const categoryKeywords: readonly [KnownCategory, RegExp][] = [
  ["云存储", cloudStorage],
  ["云服务与网络", /云主机|云服务器|云服务|节点|代理|域名|虚拟主机|\b(?:vps|ecs|vpn|proxy|proxies|domains?|hosting|cloud (?:server|hosting)|server|node)\b/],
  ["学习教育", /课程|英语|网课|教育|\b(?:courses?|english|learning|education)\b/],
  ["设计与创作", /修图|剪辑|设计|绘图|\b(?:design|photo editing|video editing|photo editor|video editor)\b/],
  ["游戏会员", /游戏|加速器|\b(?:games?|gaming|accelerator)\b/],
  ["办公效率", /笔记|办公|密码|邮箱|邮件|\b(?:notes?|office|passwords?|productivity|mail|e ?mail|protonmail|gmail)\b/],
  ["AI 工具", /大模型|人工智能|\b(?:ai|gpt|chatgpt|llm|artificial intelligence)\b/],
  ["影音娱乐", /音乐|视频|大会员|影视|\b(?:music|videos?|movies?|streaming)\b/],
  ["购物电商", /电商|超市|购物|山姆|外卖|饿了么|京东|淘宝|盒马|\b(?:88 ?vip|shopping|supermarket|e ?commerce|food delivery|sam ?s club)\b/],
];

function keywordText(text: string) {
  return text.normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, " ").trim();
}

/** 仅使用本地品牌和关键词。分开处理名称和套餐，避免跨字段拼词或把 mail 里的 ai 当作独立词。 */
export function inferCategory(name: string, plan = ""): Category {
  const brand = matchBrand(name) ?? matchBrand(plan);
  const fields = [keywordText(name), keywordText(plan)];
  // 云厂商也提供个人云盘。保留原有图标匹配，只在归类时区分具体产品。
  if (brand?.category === "云服务与网络" && fields.some(text => cloudStorage.test(text))) return "云存储";
  if (brand) return brand.category;
  for (const text of fields) {
    const match = categoryKeywords.find(([, pattern]) => pattern.test(text));
    if (match) return match[0];
  }
  return "其他服务";
}
