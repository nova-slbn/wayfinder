import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, networkInterfaces } from "node:os";
import { dirname, join } from "node:path";

export type BoardRendererProvider = "deterministic" | "gemini" | "openai";
export type BoardRendererMode = "auto" | "html" | "raster";

export interface BoardRendererConfig {
  provider: BoardRendererProvider;
  model: string;
  mode: BoardRendererMode;
  endpoint?: string;
  apiKey?: string;
}

export interface CoreConfig {
  dataDir: string;
  tokenFile: string;
  workshopDir: string;
  runtimeDir: string;
  port: number;
  host: string;
  tailscaleHost?: string;
  allowedHosts: Set<string>;
  renderer: BoardRendererConfig;
}

export function detectTailscaleIpv4(): string | undefined {
  const ifaces = networkInterfaces();
  const ordered = [ifaces["tailscale0"], ...Object.entries(ifaces).filter(([k]) => k !== "tailscale0").map(([, v]) => v)];
  for (const list of ordered) {
    for (const a of list ?? []) {
      if (a.family !== "IPv4" || a.internal) continue;
      const [x, y] = a.address.split(".").map(Number);
      if (x === 100 && y >= 64 && y <= 127) return a.address;
    }
  }
  return undefined;
}

export function resolveRendererConfig(
  overrides: Partial<BoardRendererConfig> = {},
): BoardRendererConfig {
  const rawProvider = (
    overrides.provider ||
    process.env.WAYFINDER_BOARD_PROVIDER ||
    "deterministic"
  )
    .toLowerCase()
    .trim();
  const provider: BoardRendererProvider =
    rawProvider === "gemini" || rawProvider === "openai"
      ? rawProvider
      : "deterministic";
  const defaultModel =
    provider === "gemini"
      ? "gemini-2.5-flash"
      : provider === "openai"
        ? "gpt-4.1-mini"
        : "svg-diagram-v1";
  const model = (
    overrides.model ||
    process.env.WAYFINDER_BOARD_MODEL ||
    defaultModel
  ).trim();
  const rawMode = (
    overrides.mode ||
    process.env.WAYFINDER_BOARD_MODE ||
    "auto"
  )
    .toLowerCase()
    .trim();
  const mode: BoardRendererMode =
    rawMode === "html" || rawMode === "raster" ? rawMode : "auto";
  const endpoint =
    overrides.endpoint ??
    (process.env.WAYFINDER_BOARD_ENDPOINT?.trim() || undefined);
  const apiKey =
    overrides.apiKey ??
    (process.env.WAYFINDER_BOARD_API_KEY?.trim() ||
      (provider === "gemini"
        ? process.env.GEMINI_API_KEY?.trim()
        : provider === "openai"
          ? process.env.OPENAI_API_KEY?.trim()
          : undefined));
  return {
    provider,
    model,
    mode,
    ...(endpoint ? { endpoint } : {}),
    ...(apiKey ? { apiKey } : {}),
  };
}

export function resolveCoreConfig(overrides: Partial<CoreConfig> = {}): CoreConfig {
  const port = overrides.port ?? Number(process.env.WAYFINDER_CORE_PORT || 47390);
  const host = overrides.host ?? "127.0.0.1";
  const bindTailscale =
    overrides.tailscaleHost !== undefined || process.env.WAYFINDER_BIND_TAILSCALE === "1";
  const tailscaleHost = bindTailscale
    ? overrides.tailscaleHost || process.env.WAYFINDER_TAILSCALE_HOST || detectTailscaleIpv4()
    : undefined;

  const allowedHosts = new Set<string>([
    "127.0.0.1",
    `127.0.0.1:${port}`,
    "localhost",
    `localhost:${port}`,
    "[::1]",
    `[::1]:${port}`,
  ]);
  if (tailscaleHost) {
    allowedHosts.add(tailscaleHost);
    allowedHosts.add(`${tailscaleHost}:${port}`);
  }
  if (overrides.allowedHosts) {
    for (const h of overrides.allowedHosts) allowedHosts.add(h);
  }

  return {
    dataDir:
      overrides.dataDir ??
      (process.env.WAYFINDER_DATA_DIR || join(homedir(), ".local/share/wayfinder/v2")),
    tokenFile:
      overrides.tokenFile ??
      (process.env.WAYFINDER_TOKEN_FILE || join(homedir(), ".config/wayfinder/core-token")),
    workshopDir:
      overrides.workshopDir ??
      (process.env.WAYFINDER_WORKSHOP_DIR || join(homedir(), ".local/share/workshop")),
    runtimeDir:
      overrides.runtimeDir ??
      (process.env.WAYFINDER_RUNTIME_DIR || join(import.meta.dirname, "runtime")),
    port,
    host,
    tailscaleHost,
    allowedHosts,
    renderer: resolveRendererConfig(overrides.renderer),
  };
}

export function ensureCoreToken(tokenFile: string): string {
  mkdirSync(dirname(tokenFile), { recursive: true, mode: 0o700 });
  try {
    const existing = readFileSync(tokenFile, "utf8").trim();
    if (existing.length >= 32) return existing;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  const token = randomBytes(32).toString("hex");
  try {
    writeFileSync(tokenFile, token + "\n", { mode: 0o600, flag: "wx" });
    return token;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") {
      return readFileSync(tokenFile, "utf8").trim();
    }
    throw err;
  }
}

export function signViewToken(sketchId: string, secret: string, ttlSeconds = 86400): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = Buffer.from(JSON.stringify({ id: sketchId, exp })).toString("base64url");
  const sig = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyViewToken(
  token: string,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000),
): string | null {
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!payload || !sig) return null;
  const expected = createHmac("sha256", secret).update(payload).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      id?: string;
      exp?: number;
    };
    if (!parsed.id || typeof parsed.exp !== "number" || parsed.exp < nowSec) return null;
    return parsed.id;
  } catch {
    return null;
  }
}
