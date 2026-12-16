/**
 * UI-TARS Bridge — MCP Tool Implementations
 * v0.4.0 — 真实 UI-TARS HTTP 调用（无 endpoint 才回退 mock）+ TSG 网关/组网查询
 */

import type {
  ScreenshotResult,
  ClickResult,
  TypeResult,
  ScrollResult,
  BrowserOpenResult,
  UITarsConfig,
  Point,
  HealthCheckResult,
  TSGRegistryEntryResult,
  ConfigValidateResult,
  TSGGatewayStatusResult,
  TSGMeshPeersResult,
} from "./types.js";

const DEFAULT_TIMEOUT = 30000;
const DEFAULT_TSG_ENDPOINT = "http://127.0.0.1:18889";
const VERSION = "0.4.0";
const START_TIME = Date.now();
const CAPABILITIES = [
  "screenshot", "click", "type", "scroll", "browser_open",
  "health_check", "tsg_registry_entry", "config_validate",
  "tsg_gateway_status", "tsg_mesh_peers",
];

interface ActionResponse {
  ok: boolean;
  mock: boolean;
  data?: Record<string, unknown>;
  error?: string;
}

function validateCoordinates(p: Point): string | null {
  if (typeof p.x !== "number" || typeof p.y !== "number" || !Number.isFinite(p.x) || !Number.isFinite(p.y)) {
    return "coordinates must be numbers";
  }
  if (p.x < 0 || p.y < 0) {
    return "coordinates must be non-negative";
  }
  if (p.x > 7680 || p.y > 4320) {
    return "coordinates exceed maximum display bounds (8K)";
  }
  return null;
}

function validateUrl(url: string): string | null {
  try {
    const u = new URL(url);
    if (!["http:", "https:"].includes(u.protocol)) {
      return "URL must use http or https protocol";
    }
    return null;
  } catch {
    return "invalid URL format";
  }
}

function mkErr<T>(msg: string): T {
  return { success: false, error: msg } as unknown as T;
}

function trimBase(endpoint: string): string {
  return endpoint.replace(/\/+$/, "");
}

async function fetchJSON(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<{ status: number; ok: boolean; json?: unknown; text: string; error?: string }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT);
  try {
    const resp = await fetch(url, { ...init, signal: ctrl.signal });
    const text = await resp.text();
    if (!resp.ok) {
      return { status: resp.status, ok: false, text, error: `HTTP ${resp.status}: ${text.slice(0, 300)}` };
    }
    try {
      return { status: resp.status, ok: true, json: JSON.parse(text), text };
    } catch {
      return { status: resp.status, ok: false, text, error: "UI-TARS 响应不是合法 JSON" };
    }
  } catch (e) {
    const msg = e instanceof Error ? (e.name === "AbortError" ? `请求超时（${timeoutMs}ms）` : e.message) : String(e);
    return { status: 0, ok: false, text: "", error: msg };
  } finally {
    clearTimeout(timer);
  }
}

/** 调用 UI-TARS 动作端点；未配置 endpoint 时返回 mock=true 由各工具返回兼容的确定性结果。 */
async function callUITars(
  config: UITarsConfig,
  action: string,
  args: Record<string, unknown>,
): Promise<ActionResponse> {
  if (!config.endpoint) return { ok: true, mock: true };
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (config.apiKey) headers["Authorization"] = `Bearer ${config.apiKey}`;
  const payload = {
    model: config.model || "ui-tars-1.5-7b",
    action,
    arguments: args,
    // 兼容以 OpenAI messages 为入口的 UI-TARS 模型服务
    messages: [{ role: "user", content: JSON.stringify({ action, ...args }) }],
  };
  const res = await fetchJSON(
    trimBase(config.endpoint),
    { method: "POST", headers, body: JSON.stringify(payload) },
    config.timeoutMs || DEFAULT_TIMEOUT,
  );
  if (!res.ok) return { ok: false, mock: false, error: `UI-TARS 请求失败: ${res.error || res.text.slice(0, 200)}` };
  let data: Record<string, unknown> = {};
  if (res.json && typeof res.json === "object" && !Array.isArray(res.json)) {
    const obj = res.json as Record<string, unknown>;
    if (obj.error) return { ok: false, mock: false, error: `UI-TARS 返回错误: ${String(obj.error)}` };
    if (obj.success === false) return { ok: false, mock: false, error: String(obj.error || "UI-TARS 执行失败") };
    if (obj.result && typeof obj.result === "object" && !Array.isArray(obj.result)) {
      data = obj.result as Record<string, unknown>;
    } else {
      data = obj;
    }
  } else if (res.json !== undefined) {
    data = { result: res.json };
  }
  return { ok: true, mock: false, data };
}

/* ── 1. screenshot ── */
export async function screenshot(config: UITarsConfig, args: Record<string, unknown>): Promise<ScreenshotResult> {
  const fmt = (args.format as string) || "png";
  if (!["png", "jpeg"].includes(fmt)) return mkErr("format must be 'png' or 'jpeg'");
  const res = await callUITars(config, "screenshot", { format: fmt });
  if (!res.ok) return mkErr(res.error || "screenshot failed");
  if (res.mock) {
    const mockPng = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    return { success: true, imageBase64: mockPng, format: fmt as "png" | "jpeg", width: 1920, height: 1080, mock: true };
  }
  const d = res.data || {};
  const imageBase64 =
    (d.imageBase64 as string) || (d.image_base64 as string) || (d.base64 as string) ||
    (Array.isArray(d.images) && d.images[0] && ((d.images[0] as Record<string, unknown>).base64 as string)) || undefined;
  if (!imageBase64) return mkErr("UI-TARS 未返回 screenshot.imageBase64");
  return {
    success: true,
    imageBase64,
    format: ((d.format as string) === "jpeg" ? "jpeg" : "png"),
    width: typeof d.width === "number" ? d.width : undefined,
    height: typeof d.height === "number" ? d.height : undefined,
    mock: false,
  };
}

/* ── 2. click ── */
export async function click(config: UITarsConfig, args: Record<string, unknown>): Promise<ClickResult> {
  const p: Point = { x: args.x as number, y: args.y as number };
  const err = validateCoordinates(p);
  if (err) return mkErr(err);
  const res = await callUITars(config, "click", { x: p.x, y: p.y, button: args.button || "left" });
  if (!res.ok) return mkErr(res.error || "click failed");
  return { success: true, coordinates: p, mock: res.mock };
}

/* ── 3. type ── */
export async function typeText(config: UITarsConfig, args: Record<string, unknown>): Promise<TypeResult> {
  const text = args.text as string;
  if (typeof text !== "string") return mkErr("text must be a string");
  if (text.length === 0) return mkErr("text must not be empty");
  if (text.length > 10000) return mkErr("text exceeds 10000 character limit");
  const res = await callUITars(config, "type", { text });
  if (!res.ok) return mkErr(res.error || "type failed");
  return { success: true, text, mock: res.mock };
}

/* ── 4. scroll ── */
export async function scroll(config: UITarsConfig, args: Record<string, unknown>): Promise<ScrollResult> {
  const dir = args.direction as string;
  if (!["up", "down", "left", "right"].includes(dir)) {
    return mkErr("direction must be one of: up, down, left, right");
  }
  const amount = typeof args.amount === "number" ? args.amount : 300;
  if (amount <= 0 || amount > 10000) return mkErr("amount must be between 1 and 10000");
  const res = await callUITars(config, "scroll", { direction: dir, amount });
  if (!res.ok) return mkErr(res.error || "scroll failed");
  return { success: true, direction: dir as "up" | "down" | "left" | "right", amount, mock: res.mock };
}

/* ── 5. browser_open ── */
export async function browserOpen(config: UITarsConfig, args: Record<string, unknown>): Promise<BrowserOpenResult> {
  const url = args.url as string;
  if (typeof url !== "string") return mkErr("url must be a string");
  const err = validateUrl(url);
  if (err) return mkErr(err);
  const res = await callUITars(config, "browser_open", { url });
  if (!res.ok) return mkErr(res.error || "browser_open failed");
  return { success: true, url, mock: res.mock };
}

/* ── 6. health_check ── */
export async function healthCheck(config: UITarsConfig, _args: Record<string, unknown>): Promise<HealthCheckResult> {
  const mode = config.endpoint ? "real" : "mock";
  return {
    success: true,
    version: VERSION,
    transport: "stdio",
    mode,
    endpointConfigured: !!config.endpoint,
    tsgEndpointConfigured: !!config.tsgEndpoint,
    tsgTokenConfigured: !!config.tsgToken,
    timestamp: new Date().toISOString(),
    uptimeMs: Date.now() - START_TIME,
  };
}

/* ── 7. tsg_registry_entry ── */
export async function tsgRegistryEntry(
  config: UITarsConfig,
  _args: Record<string, unknown>,
): Promise<TSGRegistryEntryResult> {
  const entry = {
    name: "tars-ui-tars-bridge",
    version: VERSION,
    type: "mcp-bridge",
    kind: "browser",
    transport: "stdio",
    autoInclude: true,
    executable: "npx tars-ui-tars-bridge",
    env: {
      UI_TARS_ENDPOINT: config.endpoint || "",
      UI_TARS_API_KEY: config.apiKey || "",
      UI_TARS_MODEL: config.model || "ui-tars-1.5-7b",
      UI_TARS_TIMEOUT_MS: String(config.timeoutMs || DEFAULT_TIMEOUT),
      TSG_ENDPOINT: config.tsgEndpoint || DEFAULT_TSG_ENDPOINT,
      TSG_TOKEN: config.tsgToken ? "[configured]" : "",
    },
    capabilities: CAPABILITIES,
    meshRoles: ["browser-automation", "desktop-automation", "multi-device"],
    tools: CAPABILITIES,
    healthCheck: { tool: "health_check", intervalSeconds: 60 },
  };
  const yaml = `name: ${entry.name}
version: ${entry.version}
type: ${entry.type}
kind: ${entry.kind}
transport: ${entry.transport}
autoInclude: ${entry.autoInclude}
executable: ${entry.executable}
env:
  UI_TARS_ENDPOINT: "${entry.env.UI_TARS_ENDPOINT}"
  UI_TARS_MODEL: "${entry.env.UI_TARS_MODEL}"
  UI_TARS_TIMEOUT_MS: "${entry.env.UI_TARS_TIMEOUT_MS}"
  TSG_ENDPOINT: "${entry.env.TSG_ENDPOINT}"
capabilities:
${entry.capabilities.map((c) => `  - ${c}`).join("\n")}
meshRoles:
${entry.meshRoles.map((r) => `  - ${r}`).join("\n")}
healthCheck:
  tool: ${entry.healthCheck.tool}
  intervalSeconds: ${entry.healthCheck.intervalSeconds}
`;
  return { success: true, registryJson: JSON.stringify(entry, null, 2), registryYaml: yaml };
}

/* ── 8. config_validate ── */
export async function configValidate(config: UITarsConfig, _args: Record<string, unknown>): Promise<ConfigValidateResult> {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (config.endpoint) {
    const err = validateUrl(config.endpoint);
    if (err) errors.push(`endpoint: ${err}`);
  } else {
    warnings.push("endpoint not set — running in mock mode");
  }
  if (config.tsgEndpoint) {
    const err = validateUrl(config.tsgEndpoint);
    if (err) errors.push(`tsgEndpoint: ${err}`);
  }
  if (config.apiKey && config.apiKey.length < 8) warnings.push("apiKey looks short (< 8 chars)");
  if (config.timeoutMs !== undefined) {
    if (config.timeoutMs < 1000) warnings.push("timeoutMs < 1000ms may be too aggressive");
    if (config.timeoutMs > 300000) warnings.push("timeoutMs > 300000ms (5min) may be excessive");
  }
  if (config.model !== undefined && config.model.length === 0) errors.push("model must not be empty");
  return { success: true, valid: errors.length === 0, errors, warnings };
}

/* ── 9. tsg_gateway_status ── */
export async function tsgGatewayStatus(
  config: UITarsConfig,
  _args: Record<string, unknown>,
): Promise<TSGGatewayStatusResult> {
  const tsgEndpoint = trimBase(config.tsgEndpoint || DEFAULT_TSG_ENDPOINT);
  const headers: Record<string, string> = {};
  if (config.tsgToken) {
    headers["Authorization"] = `Bearer ${config.tsgToken}`;
    headers["X-API-Key"] = config.tsgToken;
  }
  const res = await fetchJSON(`${tsgEndpoint}/health`, { method: "GET", headers }, config.timeoutMs || 5000);
  if (!res.ok) return { success: false, tsgEndpoint, reachable: false, error: res.error || res.text.slice(0, 200) };
  const data = res.json as Record<string, unknown> | undefined;
  return {
    success: true,
    tsgEndpoint,
    reachable: true,
    status: typeof data?.status === "string" ? data.status : "unknown",
    version: typeof data?.version === "string" ? data.version : undefined,
    data: res.json,
  };
}

/* ── 10. tsg_mesh_peers ── */
export async function tsgMeshPeers(
  config: UITarsConfig,
  _args: Record<string, unknown>,
): Promise<TSGMeshPeersResult> {
  const tsgEndpoint = trimBase(config.tsgEndpoint || DEFAULT_TSG_ENDPOINT);
  const headers: Record<string, string> = {};
  if (config.tsgToken) {
    headers["Authorization"] = `Bearer ${config.tsgToken}`;
    headers["X-API-Key"] = config.tsgToken;
  }
  const res = await fetchJSON(`${tsgEndpoint}/api/mesh/members`, { method: "GET", headers }, config.timeoutMs || 5000);
  if (!res.ok) {
    const msg = res.status === 404 ? "TSG 未启用 mesh（config.mesh.enabled=false）或端点不可用" : (res.error || res.text.slice(0, 200));
    return { success: false, tsgEndpoint, members: [], error: msg };
  }
  const obj = res.json as Record<string, unknown> | unknown[] | undefined;
  const members = Array.isArray(obj) ? obj : (Array.isArray((obj as Record<string, unknown>)?.members) ? ((obj as Record<string, unknown>).members as unknown[]) : (Array.isArray((obj as Record<string, unknown>)?.peers) ? ((obj as Record<string, unknown>).peers as unknown[]) : []));
  return { success: true, tsgEndpoint, members };
}
