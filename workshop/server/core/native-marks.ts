import { spawnSync } from "node:child_process";
import { closeSync, constants, fstatSync, openSync, existsSync, mkdtempSync, rmSync, statSync, mkdirSync, readFileSync, readdirSync, readSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { launchDetached } from "./artifact.ts";
import { run } from "./run.ts";
import { notice } from "../../shared/notice.ts";
import type { Config } from "./config.ts";
import { MAX_FEEDBACK_BYTES, MAX_FEEDBACK_FILES, type FeedbackFile } from "../../shared/feedback.ts";
import type { Candidate } from "./store.ts";

export function nativeMarksDir(data: string, id: string, revision: string, round: number): string {
  return join(data, "native-marks", id, revision, String(round));
}

// A trial submitted by an older CLI may already declare the hook in its committed recipe.
const checked = new Map<string, boolean>();
export function supportsNativeMarks(candidate: Candidate): boolean {
  if (candidate.trial?.nativeMarks !== undefined) return candidate.trial.nativeMarks === "qt";
  if (candidate.stage !== "ready" || !["artifact", "deck"].includes(candidate.build?.kind ?? "") ||
      !/^[0-9a-f]{40,64}$/.test(candidate.commit)) return false;
  const key = JSON.stringify([candidate.checkout, candidate.commit]);
  if (!checked.has(key)) {
    if (checked.size >= 256) checked.clear();
    let config = spawnSync("git", ["show", candidate.commit + ":workshop.json"], {
      cwd: candidate.checkout, encoding: "utf8", maxBuffer: 128 * 1024, timeout: 1000,
    });
    if (config.status !== 0) {
      config = spawnSync("git", ["show", candidate.commit + ":assembly.json"], {
        cwd: candidate.checkout, encoding: "utf8", maxBuffer: 128 * 1024, timeout: 1000,
      });
    }
    let supported = false;
    if (config.status === 0) {
      try { supported = JSON.parse(config.stdout).trial?.nativeMarks === "qt"; } catch { /* Invalid recipe. */ }
    }
    checked.set(key, supported);
  }
  return checked.get(key) === true;
}

/** A fresh receipt directory prevents one concurrent or previous window from satisfying this launch. */
export async function launchOnHost(config: Config, candidate: Candidate, cwd: string, command: string[], success: string) {
  const start = (args: string[]) => launchDetached(candidate.id, cwd, args);
  const failed = (cause: string) => ({ok:false, message:notice("native-marks-required",
    "I could not open this trial for marking.", cause, "Retry Open on host.")});
  if (candidate.stage !== "ready" || !supportsNativeMarks(candidate)) {
    const explicitNone = candidate.stage === "ready" && candidate.trial?.nativeMarks === "none";
    const result = await start(explicitNone ? ["env", "ASSEMBLY_NATIVE_MARKS=none", ...command] : command);
    return {ok:result.ok, message:result.ok ? success : notice("trial-launch-refused",
      "I left the desktop selection as it was.", "The host did not start the requested launch.", "Check the host log before trying again.")};
  }
  const hook = join(config.repo, "tools/native/qt_marks.py");
  if (!statSync(hook, {throwIfNoEntry:false})?.isFile()) return failed("The host is missing the Qt marking hook.");
  const folder = nativeMarksDir(config.data, candidate.id, candidate.commit, candidate.round);
  let attempt: string | undefined;
  let unit: string | undefined;
  try {
    mkdirSync(folder, {recursive:true, mode:0o700});
    attempt = mkdtempSync(join(folder, ".launch-"));
    const result = await start(["env", "ASSEMBLY_NATIVE_MARKS=qt", "ASSEMBLY_QT_MARKS_HOOK=" + hook,
      "ASSEMBLY_MARKS_ATTEMPT=" + attempt, "ASSEMBLY_QT_MARKS_DIR=" + folder, "ASSEMBLY_MARKS_PROJECT=" + candidate.project,
      "ASSEMBLY_MARKS_REVISION=" + candidate.commit, "ASSEMBLY_MARKS_ROUND=" + candidate.round, ...command]);
    if (!result.ok) return failed("The host could not start the trial process.");
    unit = result.notes;
    const end = Date.now() + 30_000;
    let nextCheck = Date.now() + 1000;
    while (Date.now() < end) {
      if (existsSync(join(attempt, "ready"))) {
        unit = undefined;
        return {ok:true, message:"Mark screen and Marks are ready."};
      }
      if (Date.now() >= nextCheck) {
        const active = await run("systemctl", ["--user", "is-active", unit], {timeoutMs:2000});
        if (active.code === 3 || active.code === 4) break;
        nextCheck = Date.now() + 1000;
      }
      await delay(80);
    }
    return failed("The trial window did not confirm its marking controls.");
  } catch {
    return failed("The host could not prepare the marking session.");
  } finally {
    if (unit) await run("systemctl", ["--user", "stop", unit], {timeoutMs:5000});
    if (attempt) rmSync(attempt, {recursive:true, force:true});
  }
}

export function readNativeMarks(folder?: string): { key: string; note: string; image: Buffer }[] {
  if (!folder) return [];
  const records = [];
  let bytes = 0;
  try {
    for (const file of readdirSync(folder).sort().reverse()) {
      if (records.length === MAX_FEEDBACK_FILES) break;
      if (!/^\d{8}-\d{6}-\d{3}-[a-f0-9]{8}\.json$/.test(file)) continue;
      const key = file.slice(0, -5);
      try {
        const path = join(folder, key + "-marked.png");
        const record = JSON.parse(captureFile(join(folder, file), 65536).toString());
        if (typeof record.note !== "string") continue;
        const image = captureFile(path, MAX_FEEDBACK_BYTES - bytes);
        records.push({ key, note: record.note.slice(0, 4000), image });
        bytes += image.length;
      } catch { /* A partially saved mark is unavailable until its capture and note both exist. */ }
    }
  } catch { /* An unopened trial has no marks directory yet. */ }
  return records;
}

const captureKey = /^\d{8}-\d{6}-\d{3}-[a-f0-9]{8}$/;

export function captureHistory(data: string, id: string) {
  const root = join(data, "native-marks", id);
  const directories = (path: string) => entries(path).filter(entry => entry.isDirectory()).map(entry => entry.name);
  function entries(path: string) {
    try { return readdirSync(path, { withFileTypes: true }); } catch { return []; }
  }
  return directories(root).filter(rev => /^[0-9a-f]{40,64}$/.test(rev)).flatMap(revision =>
    directories(join(root, revision)).filter(n => /^[1-9]\d*$/.test(n)).flatMap(n =>
      entries(join(root, revision, n)).filter(e => e.isFile() && e.name.endsWith(".json"))
        .map(e => e.name.slice(0, -5)).filter(key => captureKey.test(key))
        .map(key => ({ revision, round: Number(n), key })))).sort((a,b) => b.round-a.round || b.key.localeCompare(a.key));
}

function captureFile(path: string, limit: number) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.size > limit) throw Error("Invalid capture file");
    const bytes = Buffer.alloc(info.size);
    let offset = 0;
    while (offset < bytes.length) {
      const read = readSync(fd, bytes, offset, bytes.length - offset, offset);
      if (!read) throw Error("Incomplete capture file");
      offset += read;
    }
    return bytes;
  } finally { closeSync(fd); }
}

export function nativeAttachments(folder: string, key: string): FeedbackFile[] {
  if (!captureKey.test(key)) throw Error("Invalid capture key");
  const {attachments = []} = JSON.parse(captureFile(join(folder, key + ".json"), 65536).toString());
  if (!Array.isArray(attachments) || attachments.length > MAX_FEEDBACK_FILES) throw Error("Invalid attachment count");
  let remaining = MAX_FEEDBACK_BYTES;
  return attachments.map(({name, mime}, index) => {
    if (typeof name !== "string" || !name || name.length > 255 || typeof mime !== "string" || mime.length > 160)
      throw Error("Invalid attachment metadata");
    const bytes = captureFile(join(folder, key + "-file-" + index), remaining);
    remaining -= bytes.length;
    return {name, mime, base64:bytes.toString("base64")};
  });
}

export function nativeCapture(folder: string, key: string, revision: string, round: number, project: string) {
  if (!captureKey.test(key)) return null;
  try {
    const record = JSON.parse(captureFile(join(folder, key + ".json"), 65536).toString());
    if (record.key !== key || record.revision !== revision || record.project !== project || record.round !== round ||
        typeof record.note !== "string" || ![record.x, record.y].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) return null;
    const image = captureFile(join(folder, key + ".png"), MAX_FEEDBACK_BYTES);
    if (!image.subarray(0,8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return null;
    return { image, x: Number(record.x), y: Number(record.y), note: record.note.slice(0, 240) as string,
      remainder: record.note.slice(240, 4240) as string };
  } catch { return null; }
}
