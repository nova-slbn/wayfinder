// Heavy work shares this machine with the owner's desktop. A pool ("builds", "reviews") has a fixed number of
// slots on this machine, shared by the plugin and every command-line pipeline: each slot is a lock file, held
// by a small `flock` child for as long as the work runs. If this process dies the child's input closes, the
// child exits and the slot is free again, so a crash never keeps a slot.
// Nothing new starts while the machine's available memory is below the floor (minAvailableMemory).
// Work that is a command also runs in its own systemd user scope: low CPU and IO weight, stopped above
// memoryMax with swap capped (memorySwapMax, no zswap), so a runaway build is stopped in its own scope instead
// of pushing the desktop into swap. There is no MemoryHigh: with swap capped, a throttle below MemoryMax stalls
// a growing build instead of stopping it (as checks.ts found for checks). The scope is stopped when the build
// ends, so nothing it left behind (a Gradle daemon) keeps holding memory.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { Config } from "./config.ts";
import { run } from "./run.ts";

export type Pool = "builds" | "reviews";

export interface Held {
  release(): void;
}

/** "4G", "512M", "1.5G" or a plain number of bytes, as systemd reads them. */
export function bytes(size: string): number {
  const found = /^\s*(\d+(?:\.\d+)?)\s*([KMGT]?)\s*$/i.exec(size);
  if (!found) throw new Error(`not a size: ${size}`);
  const power = { "": 0, K: 1, M: 2, G: 3, T: 4 }[found[2].toUpperCase() as "" | "K" | "M" | "G" | "T"];
  return Math.round(Number(found[1]) * 1024 ** power);
}

/** MemAvailable from /proc/meminfo, in bytes; null where there is no such file. */
export function availableMemory(meminfo = "/proc/meminfo"): number | null {
  try {
    const found = /^MemAvailable:\s+(\d+)\s+kB/m.exec(readFileSync(meminfo, "utf8"));
    return found ? Number(found[1]) * 1024 : null;
  } catch {
    return null;
  }
}

/** Try one slot file: the `flock` child that holds it, or null when another holder has it. */
function tryLock(file: string): Promise<ChildProcess | null> {
  return new Promise((resolve) => {
    let settled = false;
    const child = spawn("flock", ["-n", file, "-c", "echo held; exec cat >/dev/null"], { stdio: ["pipe", "pipe", "ignore"] });
    const settle = (value: ChildProcess | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    child.stdout!.on("data", (chunk: Buffer) => {
      if (chunk.toString().includes("held")) settle(child);
    });
    child.on("error", () => settle(null));
    child.on("exit", () => settle(null));
    child.stdin!.on("error", () => undefined);
  });
}

/** Hold `file`'s lock for as long as this process wants it (the holder ends when this process dies). */
function holder(child: ChildProcess): Held {
  let released = false;
  return {
    release() {
      if (released) return;
      released = true;
      child.stdin!.end();
      setTimeout(() => child.kill(), 2000).unref();
    },
  };
}

/** Hold one named lock across the plugin and terminal, releasing it when the process exits. */
export async function claimLock(file: string): Promise<(Held & { close(): Promise<void> }) | null> {
  const child = await tryLock(file);
  if (!child) return null;
  const exited = new Promise<void>(resolve => child.once("exit", () => resolve()));
  const lock = holder(child);
  return { ...lock, async close() { lock.release(); await exited; } };
}

/**
 * Whether a live process holds `file`'s lock. Markers and records are held this way rather than named by
 * process id, because a process id can be reused after its owner died; a lock ends with its owner.
 */
function held(file: string): boolean {
  return spawnSync("flock", ["-n", file, "true"], { stdio: "ignore", timeout: 10000 }).status !== 0;
}

/**
 * Create `file` already locked by this process: locked under a hidden name, then renamed into place, so nobody
 * listing the folder ever sees it before it is held (the lock stays with the file across the rename).
 */
async function createHeld(file: string): Promise<Held | null> {
  const hidden = join(dirname(file), `.${basename(file)}.new`);
  const locked = await tryLock(hidden);
  if (!locked) return null;
  renameSync(hidden, file);
  return holder(locked);
}

export interface WaitNote {
  /** Why it waits: every slot is taken, or the machine is short of memory. */
  reason: "slots" | "memory";
  waitedMs: number;
}

/** Thrown when the work stopped being wanted (its run was superseded or decided) while it waited. */
export class NotWanted extends Error {}

export interface AcquireOptions {
  /** Called when waiting starts and then every `noteEveryMs`: to keep the caller's candidate alive and say why. */
  onWait?: (note: WaitNote) => void;
  pollMs?: number;
  noteEveryMs?: number;
  /** False ends the wait (NotWanted), and stops the work's builds if it has started (withSlot). */
  wanted?: () => boolean;
  /**
   * Work the owner already decided (the build of an accepted merge) goes first: while it waits, others leave a
   * free slot to it. It takes one of the same slots and respects the memory floor, so it never adds to what runs.
   */
  first?: boolean;
}

/** Take a slot in `pool`, waiting as long as it takes, unless `wanted` turns false (then NotWanted is thrown). */
export async function acquire(config: Config, pool: Pool, options: AcquireOptions = {}): Promise<Held> {
  const { onWait, pollMs = 5000, noteEveryMs = 60000, wanted = () => true, first = false } = options;
  const { slots } = config.heavyWork[pool];
  const folder = join(config.data, "slots", pool);
  const queue = join(folder, "first");
  mkdirSync(queue, { recursive: true });
  const names = Array.from({ length: Math.max(1, Math.floor(slots)) }, (_, i) => `slot${i + 1}`);
  // While it waits, work that goes first holds a marker's lock; a marker nobody holds is left over and removed.
  const marker = join(queue, randomUUID());
  const marked = first ? await createHeld(marker) : null;
  const started = Date.now();
  let told = -Infinity;
  try {
  for (;;) {
    if (!wanted()) throw new NotWanted(`no longer wanted while waiting for a ${pool} slot`);
    // A build whose line process died keeps running in its scope; stop it before its slot is reused.
    if (pool === "builds") await sweepOrphans(config).catch(() => undefined);
    const available = availableMemory();
    const short = available !== null && available < bytes(config.heavyWork.minAvailableMemory);
    const yielding = !first && waitingFirst(queue);
    if (!short && !yielding) {
      for (const name of names) {
        const locked = await tryLock(join(folder, name));
        if (locked) return holder(locked);
      }
    }
    if (Date.now() - told >= noteEveryMs) {
      told = Date.now();
      onWait?.({ reason: short ? "memory" : "slots", waitedMs: Date.now() - started });
    }
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
  } finally {
    if (marked) {
      marked.release();
      rmSync(marker, { force: true });
    }
  }
}

/** Whether live work that goes first is waiting in this pool (markers nobody holds are removed). */
function waitingFirst(queue: string): boolean {
  let waiting = false;
  for (const name of existsSync(queue) ? readdirSync(queue) : []) {
    if (name.startsWith(".")) continue; // being created
    if (held(join(queue, name))) waiting = true;
    else rmSync(join(queue, name), { force: true });
  }
  return waiting;
}

/** The scopes the work in hand has started (runCapped adds to it), so they can be stopped if it stops being wanted. */
const work = new AsyncLocalStorage<{ units: Set<string>; stopped: boolean }>();

/**
 * Run `act` holding a slot in `pool`; the slot is given back however `act` ends. While it runs, `wanted` is asked
 * every `noteEveryMs`: once false, the builds it started are stopped, so a superseded or decided candidate's
 * build does not keep the slot until its own time limit.
 */
export async function withSlot<T>(config: Config, pool: Pool, act: () => Promise<T>, options: AcquireOptions = {}): Promise<T> {
  const { noteEveryMs = 60000, wanted = () => true } = options;
  const held = await acquire(config, pool, { pollMs: Math.min(5000, noteEveryMs), ...options });
  const context = { units: new Set<string>(), stopped: false };
  const watch = setInterval(() => {
    let still = true;
    try {
      still = wanted();
    } catch {
      // a refresh that failed is not a reason to stop a build
    }
    if (!still && !context.stopped) {
      context.stopped = true;
      for (const unit of context.units) void stopUnit(unit);
    }
  }, noteEveryMs);
  try {
    if (!wanted()) throw new NotWanted(`no longer wanted once its ${pool} slot was free`);
    return await work.run(context, act);
  } finally {
    clearInterval(watch);
    held.release();
  }
}

function stopUnit(unit: string): Promise<unknown> {
  return run("systemctl", ["--user", "stop", `${unit}.scope`], { timeoutMs: 60000 }).catch(() => undefined);
}


/**
 * Stop every build scope whose line process has died. runCapped records each running scope as
 * <data>/slots/units/<unit>, holding the record's lock while the build runs, and removes it when the build ends.
 */
export async function sweepOrphans(config: Config): Promise<string[]> {
  const folder = join(config.data, "slots", "units");
  if (!existsSync(folder)) return [];
  const stopped: string[] = [];
  for (const unit of readdirSync(folder)) {
    if (!/^workshop-build-[0-9a-f-]+$/.test(unit)) continue;
    try { // one record that cannot be handled never keeps the sweep from the others
      if (held(join(folder, unit))) continue;
      await stopUnit(unit);
      rmSync(join(folder, unit), { force: true, recursive: true });
      stopped.push(unit);
    } catch {
      // gone meanwhile, or not removable: the next sweep looks again
    }
  }
  return stopped;
}
let scopes: Promise<boolean> | null = null;

/** Whether this process can start systemd user scopes (checked once). */
export function scopesWork(): Promise<boolean> {
  scopes ??= run("systemd-run", ["--user", "--scope", "--quiet", "-p", "MemoryMax=64M", "true"], { timeoutMs: 20000 })
    .then((done) => done.code === 0)
    .catch(() => false);
  return scopes;
}

/** For tests: forget the answer of scopesWork. */
export function resetScopes(): void {
  scopes = null;
}

export interface Capped {
  /** The command to run instead: inside its own user scope with the build limits, or only at a lower priority. */
  argv: string[];
  /** Stop the scope and whatever is left in it; call it when the command has ended. */
  sweep(): Promise<void>;
}

/**
 * `timeoutMs`: also the scope's own RuntimeMaxSec (plus a minute), so a build whose line process died
 * cannot run on past it.
 */
export async function capped(config: Config, command: string[], timeoutMs?: number): Promise<Capped> {
  const { memoryMax, memorySwapMax, nice } = config.heavyWork.builds;
  const lower = ["nice", "-n", String(nice), ...command];
  if (!(await scopesWork())) return { argv: lower, sweep: async () => undefined };
  const unit = `workshop-build-${randomUUID()}`;
  const units = join(config.data, "slots", "units");
  mkdirSync(units, { recursive: true });
  // The record is held by this process for as long as the build runs: a record nobody holds is an orphan.
  const record = await createHeld(join(units, unit));
  work.getStore()?.units.add(unit);
  return {
    argv: [
      // --expand-environment=no: systemd-run would otherwise replace $VAR and $$ in the command itself.
      "systemd-run", "--user", "--scope", "--quiet", "--collect", "--expand-environment=no", `--unit=${unit}`,
      "-p", `MemoryMax=${memoryMax}`, "-p", `MemorySwapMax=${memorySwapMax}`, "-p", "MemoryZSwapMax=0",
      "-p", "CPUWeight=20", "-p", "IOWeight=20",
      ...(timeoutMs ? ["-p", `RuntimeMaxSec=${Math.ceil(timeoutMs / 1000) + 60}`] : []),
      ...lower,
    ],
    async sweep() {
      await stopUnit(unit);
      rmSync(join(units, unit), { force: true });
      record?.release();
      work.getStore()?.units.delete(unit);
    },
  };
}

/** Run `command` under the build limits, and stop its scope when it ends. */
export async function runCapped(config: Config, command: string[], options: Parameters<typeof run>[2] = {}) {
  const limited = await capped(config, command, options?.timeoutMs);
  try {
    return await run(limited.argv[0], limited.argv.slice(1), options);
  } finally {
    await limited.sweep();
  }
}

/** A line for a card: why this candidate waits. */
export function waitLine(pool: Pool, note: WaitNote): string {
  const minutes = Math.round(note.waitedMs / 60000);
  const what = pool === "builds" ? "build" : "review";
  return note.reason === "memory"
    ? `waiting for memory to free up before the ${what} starts${minutes ? ` (${minutes} min)` : ""}`
    : `waiting for a free ${what} slot on this machine${minutes ? ` (${minutes} min)` : ""}`;
}
