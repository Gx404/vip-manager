import { createInterface } from "node:readline";
import { once } from "node:events";
import { callTool, tools, ToolError } from "./tools.mjs";

function configure() {
  const token = process.env.VIP_API_TOKEN;
  const url = new URL(process.env.VIP_API_URL);
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (!/^vip_[\w-]{43}$/.test(token ?? "") || url.username || url.password || url.search || url.hash ||
      !/^\/(api\/?)?$/.test(url.pathname) || !(url.protocol === "https:" || (local && url.protocol === "http:"))) {
    throw new Error();
  }
  return { base: url.origin + "/api/", token };
}

let config;
try { config = configure(); }
catch {
  console.error("请检查 VIP_API_URL 和 VIP_API_TOKEN。仅允许 HTTPS 服务或本机回环 HTTP。");
  process.exit(1);
}

const errors = {
  400: "请核对字段、日期、金额和账期。",
  401: "令牌无效或已吊销。",
  403: "权限不足，请检查令牌权限。",
  404: "接口或记录不存在。",
  409: "记录已变化或请求冲突，请重新查询核对。",
  413: "请求过大。",
};
async function api(path, body) {
  // path 仅来自固定工具定义。禁止跟随重定向或自动重试写请求。
  const url = new URL(path, config.base);
  if (url.origin !== new URL(config.base).origin) throw new ToolError(400, "目标地址无效。");
  const response = await fetch(url, {
    method: body ? "POST" : "GET", redirect: "error", credentials: "omit", signal: AbortSignal.timeout(20000),
    headers: { Authorization: "Bearer " + config.token, ...(body && { "Content-Type": "application/json" }) },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new ToolError(response.status, errors[response.status] ?? "接口异常，请先查询核对，勿重复记账。");
  }
  if (!response.headers.get("content-type")?.includes("application/json")) throw new Error();
  return response.json();
}

const protocols = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
let protocol;
const failure = (code, message) => ({ error: { code, message } });
function content(data, isError = false) {
  const result = { content: [{ type: "text", text: JSON.stringify(data) }], isError };
  if (protocol >= "2025-06-18") result.structuredContent = data;
  return { result };
}
async function dispatch({ method, params }) {
  if (method === "ping") return { result: {} };
  if (method === "initialize") {
    if (typeof params?.protocolVersion !== "string") return failure(-32602, "缺少协议版本");
    protocol = protocols.includes(params.protocolVersion) ? params.protocolVersion : protocols[0];
    return { result: { protocolVersion: protocol, capabilities: { tools: { listChanged: false } },
      serverInfo: { name: "vip-manager", version: "1.0.0" } } };
  }
  if (!protocol) return failure(-32002, "请先初始化");
  if (method === "tools/list") return { result: { tools } };
  if (method !== "tools/call") return failure(-32601, "未知方法");
  if (!tools.some(tool => tool.name === params?.name)) return failure(-32602, "未知工具");
  try {
    return content(await callTool(api, params.name, params.arguments));
  } catch (error) {
    return content(error instanceof ToolError ? { status: error.status, error: error.message }
      : { error: "无法确认操作结果，请先查询核对，勿自动重试。" }, true);
  }
}

async function processLine(line) {
  let request;
  try { request = JSON.parse(line); }
  catch { return { id: null, ...failure(-32700, "JSON 格式无效") }; }
  if (request?.jsonrpc !== "2.0" || typeof request.method !== "string") {
    return { id: null, ...failure(-32600, "请求格式无效") };
  }
  // 通知不能触发业务操作。
  if (!Object.hasOwn(request, "id")) return;
  const { id } = request;
  if (typeof id !== "string" && !Number.isSafeInteger(id)) return { id: null, ...failure(-32600, "请求标识无效") };
  return { id, ...await dispatch(request) };
}

const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of input) {
  const response = await processLine(line);
  if (!response) continue;
  const json = JSON.stringify({ jsonrpc: "2.0", ...response }).replace(/vip_[\w-]{43}/g, "[redacted]");
  if (!process.stdout.write(json + "\n")) await once(process.stdout, "drain");
}
