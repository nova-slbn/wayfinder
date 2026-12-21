import { fingerprint } from "./focus";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { request, type Query } from "./rpc";
type Trial = {
  run?: number;
  id: string;
  project: string;
  title: string;
  summary: string;
  commit: string;
  round: number;
  branch: string;
  agentProvider: string;
  agentId: string;
  updatedAt: string;
  remote: string;
  stage: string;
  head?: string;
  worktree?: string;
  checkout?: string;
  event?: { code: string };
  build?: { leftover?: unknown; trialSetup?: unknown };
  pendingFeedback?: unknown;
  untold?: string;
  after?: { id: string; commit: string };
};
const final = new Set(["deployed", "rejected", "superseded", "abandoned"]);

type Observer = { status: string; updatedAt?: unknown; queued?: boolean };
type Activity = {
  agents: Map<string, Observer>;
  work: Map<string, string>;
  busy: (id: string) => boolean;
};
type Host = import("@getpaseo/plugin/server").PluginHandlerContext["paseo"];
export async function observe(
  records: Trial[],
  host: Host,
  line: { worldBusy(id: string): boolean },
  data?: string,
): Promise<Activity> {
  const agents = new Map<string, Observer>();
  const ids = new Set(records.map((t) => t.agentId).filter(Boolean));
  await Promise.all(
    [...ids].map(async (id) => {
      try {
        const handle = host.agents.ref(id);
        const a = (await handle.refresh())?.agent;
        const queue =
          a?.status === "idle"
            ? await handle.queue.list({ timeout: 3000 })
            : undefined;
        agents.set(
          id,
          a
            ? {
                status: a.status,
                updatedAt: a.updatedAt,
                queued: !!(
                  a.pendingPermissions?.length ||
                  a.nextTurnPending ||
                  a.activeTurn ||
                  a.waitingOn ||
                  a.backgroundWork?.runningCount ||
                  queue?.items.length
                ),
              }
            : { status: "missing" },
        );
      } catch {
        agents.set(id, { status: "unknown" });
      }
    }),
  );
  const work = new Map<string, string>();
  if (data) {
    const sessions = records
      .flatMap((t) =>
        ["Continue", "Repair preview"].map((task) => ({
          id: t.id,
          key: fingerprint([t.project, fingerprint(t), task]),
        })),
      )
      .filter((s) => existsSync(join(data, "world-sessions", s.key)));
    if (sessions.length) {
      const entries = await host.agents.list().then(
        (r) => r.entries,
        () => [],
      );
      for (const { key, id } of sessions) {
        const matches = entries.filter(
          (e) => e.agent.labels?.wayfinder === "world-" + key,
        );
        const a = matches.length === 1 ? matches[0].agent : undefined;
        if (
          !a ||
          !["idle", "closed"].includes(a.status) ||
          a.nextTurnPending ||
          a.activeTurn ||
          a.pendingPermissions?.length ||
          a.backgroundWork?.runningCount
        )
          work.set(id, "pending");
        else if (work.get(id) !== "pending")
          work.set(id, fingerprint([work.get(id), key, a.updatedAt]));
      }
    }
  }
  return { agents, work, busy: (id) => line.worldBusy(id) };
}
function markers(data: string, project: string) {
  if (!request.shape.project.safeParse(project).success)
    return new Set<string>();
  const file = join(data, "world-history", project + ".json");
  return new Set<string>(
    existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [],
  );
}
function facts(data: string, t: Trial, children: Trial[], activity?: Activity) {
  const pin = fingerprint(t);
  const decided = final.has(t.stage);
  const agent = activity?.agents.get(t.agentId);
  const idle =
    agent &&
    !agent.queued &&
    ["idle", "closed", "missing"].includes(agent.status);
  const busy =
    activity?.work.get(t.id) === "pending" ||
    activity?.busy(t.id) ||
    existsSync(join(data, "queue", t.id + ".json")) ||
    existsSync(join(data, "queue", "." + t.id + ".json.reading"));
  const missing = !!t.worktree && !existsSync(t.worktree);
  const checkoutMissing = !!t.checkout && !existsSync(t.checkout);
  const moved = !!t.head && t.head !== t.commit;
  const reasons = [
    moved && "Branch moved",
    missing && "Worktree missing",
    checkoutMissing && "Checkout missing",
    agent?.status === "closed" && "Agent closed",
    agent?.status === "missing" && "Agent missing",
    Date.now() - Date.parse(t.updatedAt) > 7 * 86400000 &&
      "No trial activity for seven days",
    t.stage === "working" &&
      t.event?.code === "feedback" &&
      idle &&
      "Feedback sent · agent inactive",
  ].filter(Boolean);
  const eligible = !!(
    (decided || ["working", "ready", "changes", "failed"].includes(t.stage)) &&
    (idle || (!activity && decided)) &&
    !busy &&
    !moved &&
    t.event?.code !== "merged-not-installed" &&
    !t.build?.leftover &&
    !t.build?.trialSetup &&
    !t.pendingFeedback &&
    !t.untold
  );
  const archivePin = activity
    ? fingerprint([
        pin,
        agent,
        activity.work.get(t.id),
        missing,
        checkoutMissing,
        children.map(fingerprint).sort(),
      ])
    : pin;
  return {
    pin,
    archivePin,
    decided,
    eligible,
    stale: !decided && reasons.length > 0,
    signals: reasons.join(" · "),
    dependents: children.map((c) => c.id + " (" + c.stage + ")").join(", "),
  };
}
function childrenOf(records: Trial[]) {
  const children = new Map<string, Trial[]>();
  for (const t of records)
    if (t.after) {
      const list = children.get(t.after.id) ?? [];
      list.push(t);
      children.set(t.after.id, list);
    }
  return children;
}
export async function workshopRecords(
  data: string,
  source: { list(): Trial[] },
  host: Host,
  line: { worldBusy(id: string): boolean },
  requested?: string,
) {
  const records = source.list();
  const projects = new Map<string, Set<string>>();
  for (const t of records)
    if (!projects.has(t.project))
      projects.set(t.project, markers(data, t.project));
  const check = records.filter((t) =>
    projects.get(t.project)?.has(fingerprint(t)),
  );
  if (!check.length) return records;
  const activity = await observe(check, host, line, data);
  projects.clear();
  const latest = source.list(),
    children = childrenOf(latest);
  return latest.filter((t) => {
    if (!projects.has(t.project))
      projects.set(t.project, markers(data, t.project));
    const set = projects.get(t.project);
    if (!set?.has(fingerprint(t)) || requested === t.id) return true;
    const r = facts(data, t, children.get(t.id) ?? [], activity);
    return !r.eligible || !set.has(r.pin + "." + r.archivePin);
  });
}
export function history(
  data: string,
  records: Trial[],
  input: Query,
  map = false,
  activity?: Activity,
) {
  const { project, query, filter, offset, change } = request.parse(input);
  const dir = join(data, "world-history"),
    file = join(dir, project + ".json");
  const archived = markers(data, project);
  const children = childrenOf(records);
  const landed = new Map(
    records
      .filter((t) => t.project === project && t.stage === "deployed")
      .map((t) => [t.commit, t.id]),
  );
  const rows = records
    .filter((t) => t.project === project)
    .map((t) => {
      const state = facts(data, t, children.get(t.id) ?? [], activity);
      if (!state.decided && landed.has(t.commit)) {
        state.signals = [
          state.signals,
          "Same revision deployed · " + landed.get(t.commit),
        ]
          .filter(Boolean)
          .join(" · ");
        state.stale = true;
      }
      return {
        id: t.id,
        title: t.title,
        stage: t.stage,
        revision: t.commit,
        round: t.round,
        branch: t.branch,
        agent: [t.agentProvider, t.agentId].join(" "),
        updated: t.updatedAt,
        remote: t.remote,
        dependency: t.after ? t.after.id + " @ " + t.after.commit : "",
        ...state,
        archived:
          state.eligible && archived.has(state.pin + "." + state.archivePin),
        summary: t.summary,
        attention:
          state.stale ||
          !!t.pendingFeedback ||
          !!t.untold ||
          ["ready", "failed"].includes(t.stage),
      };
    });
  // One synchronous transaction in the sole delivery daemon. A changed record
  // automatically reappears, even if a worker replaces it during this write.
  if (change) {
    const selected = rows.filter((r) => change.pins.includes(r.archivePin));
    if (
      selected.length !== change.pins.length ||
      selected.some((r) => r.archived === change.archive || !r.eligible)
    )
      throw Error("world-selection-changed");
    for (const row of selected) {
      row.archived = change.archive;
      if (change.archive) {
        archived.add(row.pin);
        archived.add(row.pin + "." + row.archivePin);
      } else {
        archived.delete(row.pin);
        archived.delete(row.pin + "." + row.archivePin);
      }
    }
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const temp = file + "." + randomUUID();
    writeFileSync(temp, JSON.stringify([...archived]), {
      mode: 0o600,
      flag: "wx",
    });
    renameSync(temp, file);
  }
  const needle = query.trim().toLowerCase();
  const matches = rows
    .filter(
      (r) =>
        ({
          current: !r.archived,
          active: !r.archived && !r.decided,
          attention: r.attention,
          "possibly stale": r.stale,
          decided: r.decided,
          superseded: r.stage === "superseded",
          archived: r.archived,
          all: true,
        })[filter] &&
        [
          r.id,
          r.title,
          r.summary,
          r.branch,
          r.agent,
          r.revision,
          r.dependency,
          r.stage,
        ]
          .join(" ")
          .toLowerCase()
          .includes(needle),
    )
    .sort(
      (a, b) => b.updated.localeCompare(a.updated) || a.id.localeCompare(b.id),
    );
  const start = Math.min(
    offset,
    Math.max(0, Math.floor((matches.length - 1) / 12) * 12),
  );
  return {
    map,
    total: matches.length,
    offset: start,
    rows: matches.slice(start, start + 12),
  };
}

import type { Preference } from "./rpc";
export function routes(
  data: string,
  input: { project: string; save?: Preference; previous?: Preference },
) {
  const project = request.shape.project.parse(input.project);
  const dir = join(data, "world-routes"),
    file = join(dir, project + ".json");
  const settings: Preference = existsSync(file)
    ? JSON.parse(readFileSync(file, "utf8"))
    : { first: "Auto", fallback: "Auto" };
  if (!input.save) return { settings, conflict: false };
  if (
    input.previous?.first !== settings.first ||
    input.previous?.fallback !== settings.fallback
  )
    return { settings, conflict: true };
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const temp = file + "." + randomUUID();
  writeFileSync(temp, JSON.stringify(input.save), { mode: 0o600, flag: "wx" });
  renameSync(temp, file);
  return { settings: input.save, conflict: false };
}

type RecordTrial = Trial & {
  history?: Array<{
    at: string;
    stage: string;
    code: string;
    submission?: { revision: string; round: number };
  }>;
  feedback?: Array<{ at: string; round: number; commit: string; text: string }>;
  deployed?: { commit: string; version?: string };
  build?: { command?: string; version?: string };
};
export function record(
  records: RecordTrial[],
  input: { project: string; pin: string },
  current: (command: string) => string | null,
) {
  const t = records.find(
    (item) => item.project === input.project && fingerprint(item) === input.pin,
  );
  if (!t) return { lines: [] };
  const lines = [t.id + " · " + t.commit, t.summary];
  if (t.head && t.head !== t.commit)
    lines.push("Last observed branch tip · " + t.head);
  if (t.build?.version) lines.push("Built · " + t.build.version);
  if (t.deployed)
    lines.push("Deployed · " + (t.deployed.version ?? t.deployed.commit));
  if (t.build?.command)
    lines.push(
      "Current deck version · " + (current(t.build.command) ?? "unknown"),
    );
  for (const h of t.history ?? [])
    lines.push(
      h.at +
        " · " +
        h.stage +
        " · " +
        h.code +
        (h.submission
          ? " · round " + h.submission.round + " · " + h.submission.revision
          : ""),
    );
  for (const f of t.feedback ?? [])
    lines.push(
      f.at +
        " · feedback · round " +
        f.round +
        " · " +
        f.commit +
        "\n" +
        f.text,
    );
  return { lines };
}

// Acquire assembly's decision and pipeline leases in a stable order. The final
// read and marker swap are synchronous so another RPC cannot slip between them.
export async function guardedHistory(
  data: string,
  source: { list(): Trial[] },
  input: Query,
  map: boolean,
  host: Host,
  line: {
    worldBusy(id: string): boolean;
    worldLease(id: string, run: number): Promise<null | (() => Promise<void>)>;
  },
) {
  const read = () => source.list().filter((t) => t.project === input.project);
  const initial = read();
  const activity = await observe(initial, host, line, data);
  if (!input.change) return history(data, read(), input, map, activity);
  const children = childrenOf(initial);
  const chosen = initial.filter((t) =>
    input.change!.pins.includes(
      facts(data, t, children.get(t.id) ?? [], activity).archivePin,
    ),
  );
  if (chosen.length !== input.change.pins.length)
    throw Error("world-selection-changed");
  const leases: Array<() => Promise<void>> = [];
  try {
    for (const trial of chosen.sort((a, b) => a.id.localeCompare(b.id))) {
      const release = await line.worldLease(trial.id, trial.run!);
      if (!release) throw Error("world-trial-busy");
      leases.push(release);
    }
    const fresh = await observe(chosen, host, line, data);
    for (const t of chosen) activity.work.delete(t.id);
    for (const [id, state] of fresh.work) activity.work.set(id, state);
    for (const [id, state] of fresh.agents) activity.agents.set(id, state);
    return history(data, read(), input, map, activity);
  } finally {
    await Promise.all(leases.reverse().map((release) => release()));
  }
}
