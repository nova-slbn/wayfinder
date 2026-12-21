import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, readdir, mkdir, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";
import { randomUUID } from "node:crypto";
const json = async (path) => JSON.parse(await readFile(path, "utf8"));
const day = /^\d{4}-\d{2}-\d{2}$/;
const validRow = (r) =>
  r &&
  ["name", "id", "bundle", "evidence", "proposal", "check"].every((k) => typeof r[k] === "string") &&
  ["skill", "tool"].includes(r.kind) &&
  ["gap", "failed", "passed"].includes(r.result);
const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York" }).format(new Date());

// The connection and paths are operator configuration, never browser input.
// Keep the last readable scan available when the NAS is sleeping.
async function readReview(cfg) {
  if (cfg.file) return json(cfg.file);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9.-]*$/.test(cfg.host)) throw Error("host");
  const { stdout } = await promisify(execFile)(
    "ssh",
    ["-T", "-oBatchMode=yes", "-oConnectTimeout=4", cfg.host, "docker exec -u hermes sentai-gateway cat /opt/data/reviews/skills/review.json"],
    { timeout: 9000, maxBuffer: 2 ** 21 },
  );
  return JSON.parse(stdout);
}
async function snapshot(cfg) {
  const { last, latest, snapshot, sent } = await readReview(cfg);
  if (
    !day.test(last.date) ||
    !Number.isInteger(last.skills) ||
    last.skills < 1 ||
    last.skills !== Object.keys(snapshot).length ||
    !Number.isInteger(last.cases) ||
    !Number.isInteger(last.waiting) ||
    !Object.values(sent).every((x) => day.test(x))
  )
    throw Error("report");
  const cases = new Map();
  if (cfg.evaluations)
    for (const folder of (await readdir(cfg.evaluations)).filter((x) => day.test(x)).sort()) {
      const rows = await json(join(cfg.evaluations, folder, "reviews.json")).catch((e) => {
        if (e.code === "ENOENT") return [];
        throw e;
      });
      for (const r of rows) if (validRow(r) && snapshot[r.name] === r.bundle) cases.set(JSON.stringify([r.name, r.id]), { ...r, date: folder });
    }
  const current = latest?.proposal;
  return {
    date: last.date,
    skills: last.skills,
    count: last.cases,
    waiting: last.waiting,
    proposed: Object.values(sent).sort().reverse(),
    cases: [...cases.values()],
    latest:
      current && typeof current.name === "string" ? { ...current, date: latest.date, current: snapshot[current.name] === current.bundle } : null,
    names: snapshot,
    readAt: new Date().toISOString(),
  };
}
const measurement = (x) =>
  x &&
  ["corrections", "retries", "minutes"].every((k) => Number.isInteger(x[k]) && x[k] >= 0 && x[k] <= 100000) &&
  typeof x.passed === "boolean";
export async function reviews({ data, configPath = join(homedir(), ".config", "wayfinder", "review.json") }, input) {
  const dir = join(data, "wayfinder-reviews");
  const cache = join(dir, "report.json");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  let report,
    offline = false;
  if (input.op === "compare") {
    report = await json(cache);
    offline = true;
    const { name, task, before, after, bundle } = input;
    if (
      !Object.hasOwn(report.names, name) ||
      report.names[name] !== bundle ||
      typeof task !== "string" ||
      !task.trim() ||
      task.length > 180 ||
      !measurement(before) ||
      !measurement(after)
    )
      throw Error("comparison");
    const row = { name, task, before, after, bundle, date: today() };
    const tmp = join(dir, randomUUID());
    await writeFile(tmp, JSON.stringify(row), { mode: 0o600 });
    await rename(tmp, tmp + ".pair");
  } else {
    try {
      const cfg = await json(configPath);
      report = await snapshot(cfg);
      const tmp = join(dir, randomUUID());
      await writeFile(tmp, JSON.stringify(report), { mode: 0o600 });
      await rename(tmp, cache);
    } catch {
      offline = true;
      report = await json(cache).catch(() => null);
    }
  }
  const pairs = await Promise.all((await readdir(dir)).filter((f) => f.endsWith(".pair")).map((f) => json(join(dir, f))));
  return { report, pairs: pairs.sort((a, b) => b.date.localeCompare(a.date)), offline, today: today() };
}
