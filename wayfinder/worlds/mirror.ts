import { execFile, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

const execAsync = promisify(execFile);

export interface MirrorPaths {
  tsv: string;
  status: string;
  lastRun: string;
  script: string;
}

export interface MirrorEntry {
  slug: string;
  checkout: string;
  entireProject: string;
}

export interface MirrorStatus {
  eligible: boolean;
  enabled: boolean;
  slug?: string;
  entireProject?: string;
  state: "ok" | "waiting" | "off" | "error";
  detail: string;
  lastRun?: string;
}

export function defaultMirrorPaths(home = homedir(), script?: string): MirrorPaths {
  return {
    tsv: process.env.REPO_MIRROR_TSV || join(home, ".local/share/repo-mirror/repos.tsv"),
    status: join(process.env.REPO_MIRROR_STATE || join(home, ".local/state/repo-mirror"), "status.tsv"),
    lastRun: join(process.env.REPO_MIRROR_STATE || join(home, ".local/state/repo-mirror"), "last-run"),
    script: script || join(home, ".local/share/repo-mirror/mirror.sh"),
  };
}

export function parseEntireOrigin(origin: string): { entireProject: string; slug: string } | null {
  const match = /^entire:\/\/[^/\s]+\/et\/([a-z0-9][a-z0-9._-]*)\/([a-z0-9][a-z0-9._-]*)$/i.exec(origin.trim().replace(/\/+$/, "").replace(/\.git$/, ""));
  if (!match) return null;
  return { entireProject: match[1], slug: match[2] };
}

export function isMirrorForbidden(value: string): boolean {
  return /miraeproof/i.test(value);
}

export function readRegistry(tsvPath: string): MirrorEntry[] {
  if (!existsSync(tsvPath)) return [];
  const rows: MirrorEntry[] = [];
  for (const line of readFileSync(tsvPath, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const [slug, checkout, entireProject] = trimmed.split("\t");
    if (slug && checkout && entireProject) rows.push({ slug, checkout, entireProject });
  }
  return rows;
}

export function writeRegistry(tsvPath: string, entries: MirrorEntry[]): void {
  mkdirSync(dirname(tsvPath), { recursive: true, mode: 0o700 });
  const sorted = [...entries].sort((a, b) => a.slug.localeCompare(b.slug));
  const body = sorted.map((e) => `${e.slug}\t${e.checkout}\t${e.entireProject}\n`).join("");
  const tmp = `${tsvPath}.${randomUUID()}.tmp`;
  writeFileSync(tmp, body, { mode: 0o644 });
  renameSync(tmp, tsvPath);
}

export function readStatusMap(statusPath: string): Map<string, { code: string; detail: string }> {
  const map = new Map<string, { code: string; detail: string }>();
  if (!existsSync(statusPath)) return map;
  for (const line of readFileSync(statusPath, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const [slug, code, ...rest] = line.split("\t");
    if (slug && code) map.set(slug, { code, detail: rest.join("\t") });
  }
  return map;
}

function readLastRun(lastRunPath: string): string | undefined {
  if (!existsSync(lastRunPath)) return undefined;
  const text = readFileSync(lastRunPath, "utf8").trim();
  return text || undefined;
}

function gitOrigin(cwd: string): string | null {
  try {
    return execFileSync("git", ["-C", cwd, "--no-optional-locks", "remote", "get-url", "origin"], {
      encoding: "utf8",
      timeout: 3000,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim() || null;
  } catch {
    return null;
  }
}

export function lockGithubRemote(cwd: string, slug: string): void {
  const target = `https://github.com/nova-slbn/${slug}.git`;
  const remotes = execFileSync("git", ["-C", cwd, "remote"], { encoding: "utf8", timeout: 3000 }).split("\n").map((s) => s.trim()).filter(Boolean);
  if (!remotes.includes("github")) {
    execFileSync("git", ["-C", cwd, "remote", "add", "github", target], { timeout: 3000 });
  }
  execFileSync("git", ["-C", cwd, "remote", "set-url", "--push", "github", "no_push"], { timeout: 3000 });
}

function resolveTarget(project: string, checkout?: string, paths = defaultMirrorPaths()) {
  const entries = readRegistry(paths.tsv);
  let realCheckout: string | undefined;
  if (checkout && existsSync(checkout)) {
    try { realCheckout = realpathSync(checkout); } catch { realCheckout = checkout; }
  }
  const byCheckout = realCheckout
    ? entries.find((e) => {
        try { return existsSync(e.checkout) ? realpathSync(e.checkout) === realCheckout : e.checkout === realCheckout; }
        catch { return e.checkout === realCheckout; }
      })
    : undefined;
  const bySlug = entries.find((e) => e.slug === project);
  const entry = byCheckout ?? bySlug;
  const dir = realCheckout ?? entry?.checkout;
  const origin = dir ? gitOrigin(dir) : null;
  const parsed = origin ? parseEntireOrigin(origin) : null;
  return { entries, entry, dir, parsed };
}

export function mirrorStatus(project: string, checkout?: string, paths = defaultMirrorPaths()): MirrorStatus {
  const lastRun = readLastRun(paths.lastRun);
  if (isMirrorForbidden(project) || (checkout && isMirrorForbidden(checkout))) {
    return { eligible: false, enabled: false, state: "off", detail: "miraeproof repositories are never mirrored", lastRun };
  }
  const { entry, parsed } = resolveTarget(project, checkout, paths);
  const slug = parsed?.slug ?? entry?.slug;
  const entireProject = parsed?.entireProject ?? entry?.entireProject;
  if (!parsed && !entry) {
    return { eligible: false, enabled: false, state: "off", detail: "Not an Entire-backed repository", lastRun };
  }
  if (slug && isMirrorForbidden(slug)) {
    return { eligible: false, enabled: false, state: "off", detail: "miraeproof repositories are never mirrored", lastRun };
  }
  if (!entry) {
    return { eligible: true, enabled: false, slug, entireProject, state: "off", detail: "Not mirrored to github.com/nova-slbn", lastRun };
  }
  const status = readStatusMap(paths.status).get(entry.slug);
  if (!status) {
    return { eligible: true, enabled: true, slug: entry.slug, entireProject: entry.entireProject, state: "waiting", detail: "Scheduled for next mirror pass", lastRun };
  }
  const state: MirrorStatus["state"] = status.code === "ok" ? "ok" : status.code === "waiting" ? "waiting" : "error";
  return {
    eligible: true,
    enabled: true,
    slug: entry.slug,
    entireProject: entry.entireProject,
    state,
    detail: status.detail || status.code,
    lastRun,
  };
}

export async function runMirrorSync(slug?: string, bootstrap = false, paths = defaultMirrorPaths()): Promise<{ ok: boolean; output: string }> {
  if (!existsSync(paths.script)) return { ok: false, output: `Mirror script not found at ${paths.script}` };
  const args: string[] = [];
  if (bootstrap) args.push("--bootstrap");
  if (slug) args.push("--only", slug);
  try {
    const { stdout, stderr } = await execAsync(paths.script, args, {
      timeout: 120000,
      env: { ...process.env, REPO_MIRROR_TSV: paths.tsv, REPO_MIRROR_STATE: dirname(paths.status) },
    });
    return { ok: true, output: (stdout + stderr).trim() };
  } catch (error) {
    const err = error as { stdout?: string; stderr?: string; message?: string };
    return { ok: false, output: `${err.stdout ?? ""}${err.stderr ?? ""}`.trim() || String(err.message ?? error) };
  }
}

export async function setMirror(
  project: string,
  checkout: string | undefined,
  enabled: boolean,
  options: { syncNow?: boolean; bootstrap?: boolean; paths?: MirrorPaths } = {},
): Promise<MirrorStatus> {
  const paths = options.paths ?? defaultMirrorPaths();
  if (isMirrorForbidden(project) || (checkout && isMirrorForbidden(checkout))) {
    return { eligible: false, enabled: false, state: "off", detail: "miraeproof repositories are never mirrored", lastRun: readLastRun(paths.lastRun) };
  }
  const { entries, entry, dir, parsed } = resolveTarget(project, checkout, paths);
  if (!enabled) {
    if (entry) {
      writeRegistry(paths.tsv, entries.filter((e) => e.slug !== entry.slug));
    }
    return mirrorStatus(project, checkout, paths);
  }
  if (!dir || !parsed || isMirrorForbidden(parsed.slug)) {
    return { eligible: false, enabled: false, state: "error", detail: "Repository must have an Entire origin (entire://.../et/<project>/<slug>)", lastRun: readLastRun(paths.lastRun) };
  }
  lockGithubRemote(dir, parsed.slug);
  const next = entries.filter((e) => e.slug !== parsed.slug);
  next.push({ slug: parsed.slug, checkout: dir, entireProject: parsed.entireProject });
  writeRegistry(paths.tsv, next);
  if (options.syncNow) {
    await runMirrorSync(parsed.slug, options.bootstrap ?? true, paths);
  }
  return mirrorStatus(project, dir, paths);
}

export function listMirrors(paths = defaultMirrorPaths()): { slug: string; entireProject: string; checkout: string; state: MirrorStatus["state"]; detail: string }[] {
  const statuses = readStatusMap(paths.status);
  return readRegistry(paths.tsv).map((e) => {
    const st = statuses.get(e.slug);
    const state: MirrorStatus["state"] = !st ? "waiting" : st.code === "ok" ? "ok" : st.code === "waiting" ? "waiting" : "error";
    return { slug: e.slug, entireProject: e.entireProject, checkout: e.checkout, state, detail: st?.detail || st?.code || "pending" };
  });
}
