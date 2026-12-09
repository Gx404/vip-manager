import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { DEFAULT_APP_TITLE } from "../../shared/display-settings.ts";
import { DEFAULT_BARK_SERVER_URL, type BarkSettingsValue } from "../../shared/notifications.ts";
import { barkServerUrl, type Config } from "./config.ts";
import { MailDeliveryError } from "./email.ts";
import { ApiError } from "./errors.ts";

const level = "timeSensitive";
const deviceKey = z.string().trim().regex(/^[A-Za-z0-9_-]{3,128}$/);
const settingsInput = z.object({
  enabled: z.boolean(),
  serverUrl: z.string().trim().max(2048).optional(),
  deviceKey: z.union([deviceKey, z.literal("")]).optional(),
  iconUrl: z.string().trim().max(2048).optional(),
  group: z.string().trim().max(100).regex(/^[^\u0000-\u001f\u007f]*$/).optional(),
}).strict();

type Settings = BarkSettingsValue & { deviceKey?: string };
export type BarkDelivery = BarkSettingsValue & { deviceKey: string };
export type BarkMessage = { title: string; subtitle: string; body: string };

function iconUrl(value: string): string {
  if (!value) return "";
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("Bark 图标需要不含凭据的 HTTPS 地址。");
  }
  return url.href;
}

export class BarkSettings {
  private readonly path: string;
  private readonly defaults: BarkSettingsValue;

  constructor(config: Config) {
    this.path = join(dirname(config.emailSettings?.file ?? config.databasePath), "bark-settings.json");
    this.defaults = {
      enabled: false,
      serverUrl: config.barkDefaultServerUrl ?? DEFAULT_BARK_SERVER_URL,
      iconUrl: "",
      group: (config.appTitle ?? DEFAULT_APP_TITLE) + " · 续费提醒",
    };
  }

  read(): Settings {
    try {
      const stat = lstatSync(this.path);
      if (!stat.isFile() || stat.size > 16_384 || (process.platform !== "win32" && (stat.mode & 0o077))) throw new Error();
      const saved = settingsInput.parse(JSON.parse(readFileSync(this.path, "utf8")));
      return {
        enabled: saved.enabled,
        deviceKey: saved.deviceKey || undefined,
        serverUrl: barkServerUrl(saved.serverUrl || this.defaults.serverUrl),
        iconUrl: iconUrl(saved.iconUrl ?? ""),
        group: saved.group || this.defaults.group,
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return { ...this.defaults };
      throw new ApiError(503, "Bark 配置暂时无法读取，请检查文件格式和权限。", "BARK_SETTINGS_UNAVAILABLE");
    }
  }

  delivery(): BarkDelivery | undefined {
    const settings = this.read();
    return settings.deviceKey ? { ...settings, deviceKey: settings.deviceKey } : undefined;
  }

  status() {
    const { enabled, deviceKey, serverUrl, group, iconUrl } = this.read();
    return { enabled, configured: Boolean(deviceKey), serverUrl, group, iconUrl, level };
  }

  save(value: unknown) {
    const input = settingsInput.safeParse(value);
    if (!input.success) throw new ApiError(400, "请检查 Bark 设置和 Device Key 的格式。", "INVALID_BARK_SETTINGS");
    const current = this.read();
    let server: string;
    let icon: string;
    try {
      server = barkServerUrl(input.data.serverUrl ?? current.serverUrl);
      icon = iconUrl(input.data.iconUrl ?? current.iconUrl);
    } catch {
      throw new ApiError(400, "请填写有效的 HTTPS 服务器和图标地址。", "INVALID_BARK_URL");
    }
    if (current.deviceKey && server !== current.serverUrl && !input.data.deviceKey) {
      throw new ApiError(400, "更换 Bark 服务器时，请重新填写 Device Key。", "BARK_KEY_REQUIRED");
    }
    const settings: Settings = {
      enabled: input.data.enabled,
      serverUrl: server,
      deviceKey: input.data.deviceKey || current.deviceKey,
      group: input.data.group === undefined ? current.group : input.data.group || this.defaults.group,
      iconUrl: icon,
    };
    if (settings.enabled && !settings.deviceKey) throw new ApiError(400, "请填写 Bark Device Key。", "BARK_KEY_REQUIRED");
    const temporary = this.path + "." + randomUUID() + ".tmp";
    try {
      mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
      writeFileSync(temporary, JSON.stringify(settings), { encoding: "utf8", mode: 0o600, flag: "wx" });
      renameSync(temporary, this.path);
    } catch {
      try { unlinkSync(temporary); } catch { /* The temporary file may be absent. */ }
      throw new ApiError(503, "Bark 配置保存失败。", "BARK_SETTINGS_WRITE_FAILED");
    }
    return this.status();
  }
}

export async function sendBark(message: BarkMessage, settings: BarkDelivery, publicOrigin: string, request: typeof fetch = fetch): Promise<void> {
  const destination = barkServerUrl(settings.serverUrl) + "/push";
  const body = {
    device_key: settings.deviceKey, ...message, group: settings.group, level,
    ...(settings.iconUrl ? { icon: settings.iconUrl } : {}),
    isArchive: "1", url: publicOrigin,
  };
  let response: Response;
  try {
    response = await request(destination, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new MailDeliveryError("Bark 提交结果待核实，请查看设备通知。", true, false);
  }
  if (!response.ok) {
    const retryable = response.status === 429 || (response.status >= 500 && response.status <= 504);
    throw new MailDeliveryError(retryable ? "Bark 服务暂时不可用。" : "Bark 拒绝了推送，请检查服务器地址和 Device Key。", false, retryable);
  }
  let code: unknown;
  try { code = (await response.json() as { code?: unknown })?.code; } catch {
    throw new MailDeliveryError("Bark 提交结果待核实，请查看设备通知。", true, false);
  }
  if (code !== 200) {
    if (code === 429 || code === 503) throw new MailDeliveryError("Bark 服务暂时不可用。", false, true);
    throw new MailDeliveryError("Bark 未接受推送，请检查 Device Key。", false, false);
  }
}
