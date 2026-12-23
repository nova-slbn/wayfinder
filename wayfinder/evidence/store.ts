import { z } from "zod";
import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join, resolve } from "node:path";
import {
  link,
  mkdir,
  readFile,
  readdir,
  rename,
  writeFile,
  unlink,
} from "node:fs/promises";
import { key, event, request, type Request, type Response } from "./contract";
import { card, identity } from "../paseo/record";
import template from "../map/template.html";
import palette from "../map/palette.json";

const run = promisify(execFile);
const git = async (cwd: string, ...args: string[]) =>
  (
    await run(
      "git",
      ["--no-optional-locks", "-c", "core.fsmonitor=false", ...args],
      {
        cwd,
        timeout: 5000,
        maxBuffer: 8 * 1024 * 1024,
        env: { ...process.env, GIT_NO_LAZY_FETCH: "1" },
      },
    )
  ).stdout;
const digest = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
const sha = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/);
const location = z
  .object({
    path: z
      .string()
      .min(1)
      .refine(
        (p) => !p.startsWith("/") && !p.includes("..") && !/[:\\\0]/.test(p),
      ),
    symbol: z.string().min(1),
    test: z.boolean().optional(),
    anchor: z.string().min(1).optional(),
    span: z
      .string()
      .regex(/^\d+-\d+$/)
      .optional(),
  })
  .strict()
  .refine((s) => !!s.anchor !== !!s.span);
const station = z
  .object({
    role: z.enum(["human", "work", "decision"]),
    label: z.string().min(1).max(80),
    method: z.string().min(1),
    question: z.string().min(1).optional(),
    gap: z.string().min(1).optional(),
    sources: z.array(location).min(1),
  })
  .strict();
const spec = z
  .object({
    id: key,
    title: z.string().min(1),
    scope: z.string().min(1),
    revision: sha,
    github: z
      .string()
      .regex(/^[a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+$/)
      .refine((x) => !x.endsWith("/.") && !x.endsWith("/.."))
      .optional(),
    stations: z.record(key, station),
    routes: z.array(
      z.tuple([
        key,
        key,
        z.enum(["main", "branch", "retry", "handoff"]),
        z.string().min(1),
      ]),
    ),
    positions: z
      .record(
        key,
        z.tuple([
          z.union([z.literal(0), z.literal(1)]),
          z.number().min(0).max(500),
        ]),
      )
      .optional(),
  })
  .strict();
const trial = card.extend({
  pendingFeedback: z.unknown().optional(),
  trail: z
    .object({
      binding: z
        .object({ id: z.string(), change: z.string(), commit: sha })
        .optional(),
    })
    .optional(),
});
type Target = ReturnType<typeof identity> & {
  agentId: string;
  stage: string;
  awaitingReceipt: boolean;
  entire?: { id: string; change: string; commit: string };
};
type Snapshot = {
  id: string;
  title: string;
  revision: string;
  scope: string;
  target?: Target;
  stations: Record<
    string,
    { label: string; method: string; role: string; sources: unknown[] }
  >;
  routes: string[][];
  positions: Record<string, number[]>;
  captions: unknown[];
};
type Stored = { root?: string; map: Snapshot; basis: string };
type Reader = { get: (id: string) => unknown };
function current(records: Reader, id: string): Target | undefined {
  if (!card.shape.id.safeParse(id).success) return;
  const c = trial.safeParse(records.get(id));
  if (!c.success || c.data.id !== id) return;
  const binding = c.data.trail?.binding;
  return {
    ...identity(c.data),
    agentId: c.data.agentId,
    stage: c.data.stage,
    awaitingReceipt: !!c.data.pendingFeedback,
    entire: binding?.commit === c.data.commit ? binding : undefined,
  };
}
async function atomic(path: string, value: unknown) {
  const tmp = path + "." + randomUUID() + ".tmp";
  await writeFile(tmp, JSON.stringify(value), { flag: "wx", mode: 0o600 });
  await rename(tmp, path);
}
async function atomicSnapshot(dir: string, stored: Stored) {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await atomic(join(dir, stored.basis + ".json"), stored.map);
}
async function names(dir: string) {
  try {
    return await readdir(dir);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw e;
  }
}
const read = async (p: string) => JSON.parse(await readFile(p, "utf8"));
export function page(map: Snapshot, freshness: string) {
  const colors = { ground: palette.background, ...palette.colors };
  const { target, ...data } = map;
  // No private journal, checkout paths or agent identifiers in portable snapshots.
  const content = {
    ...data,
    freshness,
    round: target?.round,
    candidate: target?.id,
  };
  return template
    .replace(
      "/*palette*/",
      Object.entries(colors)
        .map(([k, v]) => "--" + k + ":" + v)
        .join(";"),
    )
    .replace("/*content*/", () =>
      JSON.stringify(content).replaceAll("<", "\\u003c"),
    );
}

export class Atlas {
  dir: string;
  records: Reader;
  builtins = new Map<string, Stored>();
  daily: Stored;
  build: string;
  constructor(
    data: string,
    records: Reader,
    examples: Snapshot[],
    build: string,
  ) {
    this.dir = join(data, "wayfinder-maps");
    this.records = records;
    this.build = build;
    const map: Snapshot = {
      id: "daily",
      title: "journal",
      revision: build,
      scope: "wayfinder",
      routes: [],
      positions: {},
      captions: [],
      stations: Object.fromEntries(
        [
          "conversation",
          "sketches",
          "maps",
          "trials",
          "feedback",
          "delivery",
          "other",
        ].map((label) => [
          label,
          { label, role: "work", method: "", sources: [] },
        ]),
      ),
    };
    this.daily = { map, basis: digest(map) };
    for (const map of examples)
      this.builtins.set(map.id, { map, basis: digest(map) });
  }
  folder(id: string) {
    return join(this.dir, key.parse(id));
  }
  async load(id: string): Promise<Stored> {
    if (id === "daily") return this.daily;
    const builtin = this.builtins.get(id);
    if (builtin) return builtin;
    const stored: Stored = await read(join(this.folder(id), "active.json"));
    if (stored.map.id !== id || stored.basis !== digest(stored.map))
      throw Error("snapshot");
    return stored;
  }
  async snapshot(id: string, basis: string): Promise<Snapshot> {
    if (id === "daily" && basis === this.daily.basis) return this.daily.map;
    const builtin = this.builtins.get(id);
    if (builtin && basis === builtin.basis) return builtin.map;
    const map = await read(join(this.folder(id), sha.parse(basis) + ".json"));
    if (map.id !== id || digest(map) !== basis) throw Error("snapshot");
    return map;
  }
  async createWorld(id: string, root: string) {
    key.parse(id);
    const revision = (await git(root, "rev-parse", "--verify", "HEAD")).trim();
    let recipeFile = "workshop.json";
    let raw: string;
    try {
      raw = await git(root, "show", revision + ":workshop.json");
    } catch {
      recipeFile = "assembly.json";
      raw = await git(root, "show", revision + ":assembly.json");
    }
    const recipe = JSON.parse(raw);
    if (recipe.id !== id || raw.length > 65536) throw Error("world-recipe");
    const lines = raw.trimEnd().split("\n");
    const stations: Record<string, unknown> = {};
    const routes: string[][] = [];
    let previous = "";
    for (const [field, label, method] of [
      [
        "id",
        "World",
        "Match the world identifier before submitting a revision.",
      ],
      ["base", "Base branch", "Compare a proposed change with this branch."],
      [
        "checks",
        "Checks",
        "Inspect the commands the recipe declares for a submission.",
      ],
      ["build", "Build", "Check what the recipe can deliver for review."],
      [
        "trial",
        "Trial",
        "Compare the default destinations with the submission overrides.",
      ],
    ]) {
      if (!Object.hasOwn(recipe, field)) continue;
      const start = lines.findIndex((l) => l.includes('"' + field + '"'));
      if (start < 0) continue;
      const span = start + 1 + "-" + Math.min(start + 8, lines.length);
      stations[field] = {
        label,
        method,
        role: field === "id" ? "human" : "work",
        sources: [{ path: recipeFile, symbol: field, span }],
      };
      if (previous) routes.push([previous, field, "main", label]);
      previous = field;
    }
    return this.materialize(
      {
        id,
        title: id + " · submission recipe",
        scope: "Declared world setup only",
        revision,
        stations,
        routes,
      },
      root,
      undefined,
      true,
    );
  }
  async materialize(
    input: unknown,
    root: string,
    candidate?: string,
    createOnly = false,
  ) {
    const s = spec.parse(input);
    if (s.id === "daily" || this.builtins.has(s.id)) throw Error("reserved");
    root = resolve(root);
    const target = candidate ? current(this.records, candidate) : undefined;
    if (candidate && (!target || target.revision !== s.revision))
      throw Error("trial");
    if ((await git(root, "cat-file", "-t", s.revision)).trim() !== "commit")
      throw Error("snapshot");
    const keys = Object.keys(s.stations);
    if (
      !keys.length ||
      s.routes.some(([a, b]) => !keys.includes(a) || !keys.includes(b))
    )
      throw Error("route");
    const positions =
      s.positions ?? Object.fromEntries(keys.map((k, i) => [k, [0, i]]));
    if (
      keys.length !== Object.keys(positions).length ||
      keys.some((k) => !positions[k])
    )
      throw Error("layout");
    const files = new Map<string, string>();
    const stations: Snapshot["stations"] = {};
    for (const [id, node] of Object.entries(s.stations)) {
      const sources = [];
      for (const ref of node.sources) {
        let raw = files.get(ref.path);
        if (raw === undefined) {
          raw = await git(root, "show", s.revision + ":" + ref.path);
          files.set(ref.path, raw);
        }
        const lines = raw.split("\n");
        if (raw.endsWith("\n")) lines.pop();
        let first: number, last: number;
        if (ref.anchor) {
          const offset = raw.indexOf(ref.anchor);
          if (offset < 0 || raw.lastIndexOf(ref.anchor) !== offset)
            throw Error("anchor");
          first = raw.slice(0, offset).split("\n").length;
          last = first + ref.anchor.split("\n").length - 1;
        } else [first, last] = ref.span!.split("-").map(Number);
        if (first < 1 || last < first || last > lines.length)
          throw Error("span");
        sources.push({
          repository: s.id,
          permalink: s.github
            ? `https://github.com/${s.github}/blob/${s.revision}/${ref.path.split("/").map(encodeURIComponent).join("/")}#L${first}-L${last}`
            : undefined,
          revision: s.revision,
          path: ref.path,
          symbol: ref.symbol,
          test: ref.test,
          span: first + "-" + last,
          text: lines.slice(first - 1, last).join("\n"),
        });
      }
      stations[id] = { ...node, sources };
    }
    const map: Snapshot = { ...s, positions, stations, captions: [], target };
    const basis = digest(map);
    const dir = this.folder(s.id);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await atomic(join(dir, basis + ".json"), map);
    const active = join(dir, "active.json");
    if (createOnly) {
      const tmp = active + "." + randomUUID() + ".tmp";
      await writeFile(tmp, JSON.stringify({ root, map, basis }), {
        mode: 0o600,
        flag: "wx",
      });
      try {
        await link(tmp, active);
      } finally {
        await unlink(tmp);
      }
    } else
      await this.withWriter(s.id, () => atomic(active, { root, map, basis }));
    return { id: s.id, basis, revision: s.revision };
  }
  // The CLI importer and owner corrections serialize only the active-pointer swap.
  private async withWriter<T>(id: string, action: () => Promise<T>) {
    const path = join(this.folder(id), "active.lock");
    await writeFile(path, "", { flag: "wx", mode: 0o600 });
    try {
      return await action();
    } finally {
      await unlink(path);
    }
  }
  async correct(
    id: string,
    basis: string,
    finding: { station: string; evidence: string; method: string },
    apply: boolean,
  ) {
    const { station, evidence, method } = finding;
    const stored = await this.load(id);
    if (
      stored.basis !== basis ||
      !Object.hasOwn(stored.map.stations, station) ||
      id === "daily"
    )
      return false;
    if (!apply) {
      const result = await this.handle({
        op: "record",
        id,
        basis,
        station,
        entry: {
          kind: "challenge",
          text: evidence + "\nProposed explanation · " + method,
        },
      });
      return result.kind === "map";
    }
    if (!stored.root || (await this.freshness(stored)) === "trial changed")
      return false;
    return this.withWriter(id, async () => {
      const current = await this.load(id);
      if (current.basis !== basis) return false;
      const map = structuredClone(current.map);
      map.stations[station].method = method;
      const updated = { ...current, map, basis: digest(map) };
      await atomicSnapshot(this.folder(id), updated);
      await atomic(join(this.folder(id), "active.json"), updated);
      return true;
    });
  }
  async freshness({ root, map }: Stored) {
    if (
      map.target &&
      digest(current(this.records, map.target.id) ?? null) !==
        digest(map.target)
    )
      return "trial changed";
    if (!root)
      return map.id === "daily" || map.id === "wayfinder-daily"
        ? "installed package"
        : "archived";
    try {
      await git(root, "cat-file", "-e", map.revision + "^{commit}");
      if ((await git(root, "rev-parse", "HEAD")).trim() !== map.revision)
        return "different revision";
      return (await git(
        root,
        "status",
        "--porcelain",
        "--untracked-files=normal",
      ))
        ? "dirty"
        : "current";
    } catch {
      return "unknown";
    }
  }
  async handle(input: Request): Promise<Response> {
    const op = request.parse(input);
    if (op.op === "list") {
      const ids = new Set([
        ...this.builtins.keys(),
        ...(await names(this.dir)),
      ]);
      const maps = [];
      for (const id of ids) {
        if (id === "daily" || !key.safeParse(id).success) continue;
        if (
          !this.builtins.has(id) &&
          !(await names(this.folder(id))).includes("active.json")
        )
          continue;
        const { map } = await this.load(id);
        maps.push({ id, title: map.title, candidate: map.target?.id });
      }
      return { kind: "list", maps };
    }
    const stored = await this.load(op.id);
    const { map, basis } = stored;
    const freshness = await this.freshness(stored);
    let recorded: string | undefined;
    const folder = join(this.folder(op.id), "journal");
    if (op.op === "record") {
      if (
        op.basis !== basis ||
        !map.stations[op.station] ||
        freshness === "trial changed"
      )
        return { kind: "changed" };
      if (op.entry.follows) {
        const previous = await names(folder);
        if (
          !previous.some((file) =>
            file.endsWith("-" + op.entry.follows + ".json"),
          )
        )
          throw Error("unknown entry");
      }
      if (!stored.root) await atomicSnapshot(this.folder(op.id), stored);
      const uid = randomUUID();
      const files: string[] = [];
      await mkdir(folder, { recursive: true, mode: 0o700 });
      try {
        if (op.media?.length) {
          if (op.id !== "daily") throw Error("unexpected mark");
          const dir = join(this.folder(op.id), "media");
          await mkdir(dir, { recursive: true, mode: 0o700 });
          for (const { type, base64 } of op.media) {
            const bytes = Buffer.from(base64, "base64");
            const ext = type.split("/")[1];
            const magic =
              ext === "png"
                ? "89504e470d0a1a0a"
                : ext === "webm"
                  ? "1a45dfa3"
                  : "4f676753";
            const valid =
              ext === "mp4"
                ? bytes.toString("ascii", 4, 8) === "ftyp"
                : bytes.subarray(0, magic.length / 2).toString("hex") === magic;
            if (!valid || bytes.toString("base64") !== base64)
              throw Error("invalid mark");
            const path = join(dir, uid + "-" + (files.length + 1) + "." + ext);
            await writeFile(path, bytes, { flag: "wx", mode: 0o600 });
            files.push(path);
          }
        }
        // Keep the strict on-disk event compatible with the preceding CLI.
        // Attachments have generated names under this event's UUID only.
        const note = event.parse({
          ...op.entry,
          uid,
          build: this.build,
          basis,
          station: op.station,
          label: map.stations[op.station].label,
          revision: map.revision,
          at: new Date().toISOString(),
        });
        // Append to the exact snapshot even if an import races this write.
        await atomic(join(folder, note.at + "-" + note.uid + ".json"), note);
        recorded = note.uid;
      } catch (error) {
        await Promise.all(files.map((path) => unlink(path).catch(() => {})));
        throw error;
      }
    }
    const entries = [];
    const byId = new Map<string, string[]>();
    if (op.id === "daily") {
      const mediaDir = join(this.folder(op.id), "media");
      for (const name of (await names(mediaDir)).sort()) {
        const match = /^([a-f0-9-]{36})-[1-8]\.(?:png|webm|mp4|ogg)$/.exec(
          name,
        );
        if (match)
          byId.set(match[1], [
            ...(byId.get(match[1]) ?? []),
            join(mediaDir, name),
          ]);
      }
    }
    for (const file of (await names(folder)).sort()) {
      if (!file.endsWith(".json")) continue;
      const note = event.parse(await read(join(folder, file)));
      const files = byId.get(note.uid);
      entries.push(files ? { ...note, files } : note);
    }
    return {
      kind: "map",
      id: map.id,
      title: map.title,
      basis,
      freshness,
      revision: map.revision,
      candidate: map.target?.id,
      round: map.target?.round,
      agentId: map.target?.agentId,
      stage: map.target?.stage,
      awaitingReceipt: map.target?.awaitingReceipt,
      entire: map.target?.entire,
      page: op.id === "daily" ? "" : page(map, freshness),
      labels: Object.fromEntries(
        Object.entries(map.stations).map(([k, v]) => [k, v.label]),
      ),
      entries,
      recorded,
    };
  }
}
