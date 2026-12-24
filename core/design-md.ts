import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { basename, join } from "node:path";

// Local copy keeps this module free of the store/renderer import cycle.
function scrubSecrets(text: string): string {
  return text
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [REDACTED]")
    .replace(/\b(sk-[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{20,})\b/g, "[REDACTED]")
    .replace(/-----BEGIN [A-Z ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+PRIVATE KEY-----/g, "[REDACTED_KEY]")
    .replace(/\b(api_key|token|secret|password)\s*[:=]\s*["']?[A-Za-z0-9._-]{8,}["']?/gi, "$1=[REDACTED]");
}

const HIDDEN_PATH_RE = /(?:^|[\\/])(?:mutator|faulty-copy|hidden-tests|\.sentai-hidden)(?:[\\/]|$)/i;
const SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  ".next",
  ".nuxt",
  ".venv",
  "venv",
  "__pycache__",
  "coverage",
  ".cache",
  "mutator",
  "faulty-copy",
  "hidden-tests",
  ".sentai-hidden",
]);
const SECRET_NAME_RE = /^\.env|secret|token|key|credential|auth\.json|core-token|\.pem$|\.key$|\.db$/i;
const CANDIDATE_RE =
  /^(?:DESIGN\.md|tailwind\.config\.(?:js|ts|mjs)|.*\.(?:css|scss|qml)|.*theme.*\.(?:ts|tsx|js)|.*tokens.*\.json)$/i;
const MAX_FILES = 80;
const MAX_FILE_BYTES = 256 * 1024;
const MAX_DEPTH = 6;

export interface DesignExtraction {
  ok: true;
  designMd: string;
  cssVariables: Record<string, string>;
  scannedFiles: string[];
}
export interface DesignFailure {
  ok: false;
  code: "design-forbidden-path" | "design-path-invalid";
  detail?: string;
}

const ALIASES: Array<[RegExp, string]> = [
  [/^--(?:bg|background|color-bg|color-background)$/i, "--wf-bg"],
  [/^--(?:surface|card|color-surface|color-card)$/i, "--wf-surface"],
  [/^--(?:fg|foreground|text|color-fg|color-text)$/i, "--wf-fg"],
  [/^--(?:muted|muted-foreground|text-muted|color-muted)$/i, "--wf-muted"],
  [/^--(?:accent|primary|color-accent|color-primary)$/i, "--wf-accent"],
  [/^--(?:border|color-border)$/i, "--wf-border"],
  [/^--(?:radius|border-radius)$/i, "--wf-radius"],
  [/^--(?:font-sans|font-body|font-family)$/i, "--wf-font-sans"],
  [/^--(?:font-mono|font-code)$/i, "--wf-font-mono"],
];

function cleanValue(v: string): string | null {
  const t = v.replace(/[<>{};\\`]/g, "").trim();
  if (!t || t.length > 160) return null;
  if (/url\s*\(|@import|expression\s*\(|javascript:/i.test(t)) return null;
  return t;
}

export function parseCssOverridesFromDesignMd(designMd: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /(--wf-[a-zA-Z0-9_-]+)\s*:\s*([^;}\n`]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(designMd))) {
    if (!/^--wf-[a-zA-Z0-9_-]{1,48}$/.test(m[1])) continue;
    const val = cleanValue(m[2]);
    if (val) out[m[1]] = val;
  }
  return out;
}

export function designTokensStyleTag(designMd?: string): string {
  if (!designMd) return "";
  const vars = Object.entries(parseCssOverridesFromDesignMd(designMd));
  if (!vars.length) return "";
  return `<style id="wf-design-tokens">:root{${vars.map(([k, v]) => `${k}:${v}`).join(";")}}</style>`;
}

async function walk(root: string, rootReal: string, files: string[], dir = root, depth = 0) {
  if (files.length >= MAX_FILES || depth > MAX_DEPTH) return;
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const e of entries) {
    if (files.length >= MAX_FILES) return;
    const full = join(dir, e.name);
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) continue;
      await walk(root, rootReal, files, full, depth + 1);
    } else if (e.isFile() || e.isSymbolicLink()) {
      if (SECRET_NAME_RE.test(e.name) || !CANDIDATE_RE.test(e.name)) continue;
      const real = await realpath(full).catch(() => null);
      if (!real || !real.startsWith(rootReal + "/")) continue;
      const st = await stat(real).catch(() => null);
      if (!st?.isFile() || st.size > MAX_FILE_BYTES) continue;
      files.push(real);
    }
  }
}

export async function extractDesignMdFromRepo(
  repoPath: string,
): Promise<DesignExtraction | DesignFailure> {
  if (HIDDEN_PATH_RE.test(repoPath)) return { ok: false, code: "design-forbidden-path" };
  let rootReal: string;
  try {
    rootReal = await realpath(repoPath);
    if (!(await stat(rootReal)).isDirectory()) throw new Error("not a directory");
  } catch (err) {
    return { ok: false, code: "design-path-invalid", detail: String((err as Error).message) };
  }
  if (HIDDEN_PATH_RE.test(rootReal)) return { ok: false, code: "design-forbidden-path" };

  const files: string[] = [];
  await walk(rootReal, rootReal, files);

  const customProps = new Map<string, string>();
  const colorCounts = new Map<string, number>();
  const fonts = new Map<string, number>();
  const geometry = new Map<string, number>();
  let existingDesign = "";
  const scanned: string[] = [];

  for (const f of files) {
    const text = await readFile(f, "utf8").catch(() => "");
    if (!text) continue;
    const rel = f.slice(rootReal.length + 1);
    scanned.push(rel);
    if (basename(f).toLowerCase() === "design.md" && !existingDesign) {
      existingDesign = scrubSecrets(text).slice(0, 1500);
    }
    for (const m of text.matchAll(/(--[a-zA-Z0-9_-]+)\s*:\s*([^;}\n]+)/g)) {
      const val = cleanValue(m[2]);
      if (val && !customProps.has(m[1]) && customProps.size < 120) customProps.set(m[1], val);
    }
    for (const m of text.matchAll(/#[0-9a-fA-F]{3,8}\b|(?:rgba?|hsla?|oklch)\([^)]{3,40}\)/g)) {
      colorCounts.set(m[0].toLowerCase(), (colorCounts.get(m[0].toLowerCase()) ?? 0) + 1);
    }
    for (const m of text.matchAll(/font-family\s*:\s*([^;}\n]+)/gi)) {
      const v = cleanValue(m[1]);
      if (v) fonts.set(v, (fonts.get(v) ?? 0) + 1);
    }
    for (const m of text.matchAll(/(?:border-radius|gap|padding)\s*:\s*([0-9.]+(?:px|rem|em))\b/gi)) {
      const key = m[0].replace(/\s+/g, " ").toLowerCase();
      geometry.set(key, (geometry.get(key) ?? 0) + 1);
    }
  }

  const wf: Record<string, string> = {};
  for (const [name, val] of customProps) {
    for (const [re, target] of ALIASES) {
      if (re.test(name) && !wf[target]) wf[target] = val;
    }
  }
  const top = <T,>(m: Map<T, number>, n: number) =>
    [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);

  const repoName = basename(rootReal);
  const lines: string[] = [`# Design System: ${repoName}`, "", "## Semantic Tokens", "", "```css", ":root {"];
  for (const [k, v] of Object.entries(wf)) lines.push(`  ${k}: ${v};`);
  lines.push("}", "```", "", "## Discovered Palette & Custom Properties", "");
  const palette = top(colorCounts, 16);
  lines.push(palette.length ? `Colors: ${palette.join(", ")}` : "Colors: none found");
  for (const [k, v] of [...customProps].slice(0, 30)) lines.push(`- ${k}: ${v}`);
  lines.push("", "## Typography & Geometry", "");
  const fam = top(fonts, 6);
  lines.push(fam.length ? `Fonts: ${fam.join(" | ")}` : "Fonts: none found");
  const geo = top(geometry, 8);
  lines.push(geo.length ? `Geometry: ${geo.join(", ")}` : "Geometry: none found");
  if (existingDesign) lines.push("", "## Existing DESIGN.md (excerpt)", "", existingDesign);
  const designMd = scrubSecrets(lines.join("\n")).slice(0, 32000);

  return { ok: true, designMd, cssVariables: wf, scannedFiles: scanned };
}
