// Heavy work under the machine's limits (server/core/slots.ts): slots shared across processes, given back
// when a holder dies, a memory floor, and builds that run out of memory in their own scope. Real flock,
// real systemd user scopes where this machine has them, real sandboxed builds through the line.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { defaults, ensureDirs, type Config } from "../server/core/config.ts";
import { Deck } from "../server/core/deck.ts";
import { Downloads } from "../server/core/downloads.ts";
import type { Entire } from "../server/core/entire.ts";
import { Line, type Agents } from "../server/core/line.ts";
import { run } from "../server/core/run.ts";
import { sandboxed } from "../server/core/sandbox.ts";
import { acquire, bytes, NotWanted, runCapped, scopesWork, withSlot } from "../server/core/slots.ts";
import { describe as describeCard } from "../server/core/describe.ts";
import { Store, type Candidate } from "../server/core/store.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = mkdtempSync(join(tmpdir(), "assembly-slots-"));
let config: Config;
let store: Store;
let downloads: Downloads;
const entire: Entire = {
  async ensureTrail() { return { ok: true, notes: "" }; },
  async approveAndMerge() { return { ok: true, notes: "" }; },
  async closeTrail() { return { ok: true, notes: "" }; },
  async login() { return { ok: true, notes: "" }; },
};
const pass = '```json\n{"verdict": "pass", "summary": "Fine.", "findings": []}\n```';

function sh(cwd: string, command: string): string {
  return execFileSync("sh", ["-c", command], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(what: () => boolean, ms = 20000): Promise<void> {
  const end = Date.now() + ms;
  while (!what()) {
    if (Date.now() > end) throw new Error("timed out waiting");
    await sleep(50);
  }
}

before(async () => {
  config = { ...defaults(root), reviewers: { default: "stand-in/reviewer" } };
  config.repo = join(root, "assembly");
  config.data = join(root, "data");
  config.deck = join(root, "deck");
  config.notifyThroughAgent = false;
  config.desktopNotify = false;
  config.heavyWork = { builds: { slots: 1, memoryMax: "2G", memorySwapMax: "0", nice: 10 }, reviews: { slots: 1 }, minAvailableMemory: "1M" };
  mkdirSync(join(config.repo, "deck/tools"), { recursive: true });
  writeFileSync(join(config.repo, "deck/tools/commands.json"), "{}\n");
  ensureDirs(config);
  store = new Store(config.data);
  downloads = new Downloads(config.data, "127.0.0.1", 50000 + Math.floor(Math.random() * 1000));
  await downloads.start();
});

after(async () => {
  await downloads.stop();
  rmSync(root, { recursive: true, force: true });
});

test("sizes read as systemd reads them", () => {
  assert.equal(bytes("4G"), 4 * 1024 ** 3);
  assert.equal(bytes("512M"), 512 * 1024 ** 2);
  assert.equal(bytes("1.5g"), 1.5 * 1024 ** 3);
  assert.equal(bytes("100"), 100);
  assert.throws(() => bytes("lots"));
});

test("a pool's slots are taken in turn: the next holder waits until one is given back", async () => {
  const first = await acquire(config, "builds");
  let second: { release(): void } | null = null;
  const notes: string[] = [];
  const waiting = acquire(config, "builds", { onWait: (note) => notes.push(note.reason), pollMs: 50 }).then((held) => { second = held; });
  await sleep(400);
  assert.equal(second, null, "the only slot is taken");
  assert.deepEqual(notes, ["slots"]);
  first.release();
  await waiting;
  assert.notEqual(second, null);
  second!.release();
});

test("a slot held by a process that dies is free again", async () => {
  // Another process (as a command-line pipeline would be) takes the only slot and is killed without releasing it.
  const script = `import { acquire } from ${JSON.stringify(join(here, "../server/core/slots.ts"))};\n` +
    `const config = JSON.parse(process.argv[1]); await acquire(config, "builds"); console.log("held"); setInterval(() => {}, 1000);`;
  const other = spawn(process.execPath, ["--input-type=module", "-e", script, JSON.stringify(config)], { stdio: ["ignore", "pipe", "inherit"] });
  await new Promise<void>((resolve) => other.stdout!.on("data", (chunk: Buffer) => { if (chunk.toString().includes("held")) resolve(); }));
  let mine: { release(): void } | null = null;
  const waiting = acquire(config, "builds", { pollMs: 50 }).then((held) => { mine = held; });
  await sleep(300);
  assert.equal(mine, null, "the other process holds it");
  other.kill("SIGKILL");
  await waiting;
  assert.notEqual(mine, null, "taken over once the holder died");
  mine!.release();
});

test("whatever a build leaves running in its scope is stopped when the build ends", { skip: !(await scopesWork()) && "no systemd user scopes here" }, async () => {
  // a "daemon" that leaves the build's process group, as a Gradle daemon does: once with its output detached,
  // once still holding the build's output pipe (the line must not wait for that pipe to close)
  for (const [name, holds] of [["detached", ">/dev/null 2>&1"], ["holding", ""]] as const) {
    const marker = join(root, `lingering-${name}.pid`);
    const started = Date.now();
    const done = await runCapped(config, ["sh", "-c", `setsid sh -c 'echo $$ > "${marker}"; exec sleep 600' ${holds} & sleep 1; echo built`], { timeoutMs: 60000 });
    assert.match(done.out, /built/);
    assert.ok(Date.now() - started < 20000, `${name}: the build's result came back without waiting for the daemon`);
    const pid = Number(execFileSync("cat", [marker], { encoding: "utf8" }).trim());
    await until(() => { try { process.kill(pid, 0); return false; } catch { return true; } }, 10000);
  }
});

test("a build's command reaches its shell unchanged: $ is not expanded on the way", async () => {
  const done = await runCapped(config, ["sh", "-c", 'echo "pid=$$ commit=$ASSEMBLY_COMMIT"'], { timeoutMs: 60000, env: { ASSEMBLY_COMMIT: "abc1234" } });
  assert.match(done.out, /pid=\d+ commit=abc1234/, done.out);
});

test("a wait that is no longer wanted gives its place up", async () => {
  const held = await acquire(config, "builds");
  let wanted = true;
  const pending = withSlot(config, "builds", async () => "ran", { wanted: () => wanted });
  await sleep(300);
  wanted = false;
  await assert.rejects(pending, NotWanted);
  held.release();
  // and the slot it never took is free for the next one
  assert.equal(await withSlot(config, "builds", async () => "next"), "next");
});

test("the accepted merge's build goes ahead of waiting trial builds, but never runs beside them", async () => {
  const running = await acquire(config, "builds");
  const order: string[] = [];
  let at = 0;
  let most = 0;
  const job = (name: string) => async () => {
    at += 1;
    most = Math.max(most, at);
    order.push(name);
    await sleep(100);
    at -= 1;
  };
  // the trial build polls far more often, so without priority it would win the free slot
  const trial = withSlot(config, "builds", job("trial"), { pollMs: 20 });
  await sleep(100);
  const accepted = withSlot(config, "builds", job("accepted"), { first: true });
  await sleep(300);
  assert.deepEqual(order, [], "neither runs while the slot is taken: the accept adds no build");
  running.release();
  await Promise.all([trial, accepted]);
  assert.deepEqual(order, ["accepted", "trial"]);
  assert.equal(most, 1);
  // and it waits for memory like everything else
  const short: Config = { ...config, heavyWork: { ...config.heavyWork, minAvailableMemory: "1000T" } };
  const notes: string[] = [];
  let ran = false;
  const pending = withSlot(short, "builds", async () => { ran = true; }, { first: true, onWait: (note) => notes.push(note.reason) });
  await sleep(300);
  assert.equal(ran, false);
  assert.deepEqual(notes, ["memory"]);
  short.heavyWork.minAvailableMemory = "1M";
  await pending;
});

test("a leftover marker or record that nobody holds blocks nothing, whatever its name says", async () => {
  // as after a crash or a reboot: the owner is gone, and a process id in a name could belong to anyone by now
  const first = join(config.data, "slots", "builds", "first");
  const units = join(config.data, "slots", "units");
  mkdirSync(first, { recursive: true });
  mkdirSync(units, { recursive: true });
  const old = new Date(Date.now() - 60000);
  for (const file of [join(first, "1-deadbeef"), join(units, "assembly-build-11111111-1111-1111-1111-111111111111")]) {
    writeFileSync(file, "1\n");
    utimesSync(file, old, old);
  }
  const started = Date.now();
  assert.equal(await withSlot(config, "builds", async () => "trial build", { pollMs: 50 }), "trial build");
  assert.ok(Date.now() - started < 3000, "the left-over marker did not hold the trial build back");
  assert.deepEqual(readdirSync(first), [], "the left-over marker is removed");
  assert.deepEqual(readdirSync(units), [], "the left-over record is removed");
});

test("a record the sweep cannot handle never keeps it from the others", { skip: !(await scopesWork()) && "no systemd user scopes here" }, async () => {
  const units = join(config.data, "slots", "units");
  mkdirSync(units, { recursive: true });
  // a record that is not a file, listed before a real orphan's record
  mkdirSync(join(units, "assembly-build-00000000-0000-0000-0000-000000000000"), { recursive: true });
  const unit = "assembly-build-ffffffff-ffff-ffff-ffff-ffffffffffff";
  const sleeper = spawn("systemd-run", ["--user", "--scope", "--quiet", "--collect", `--unit=${unit}`, "sleep", "600"], { stdio: "ignore", detached: true });
  await until(() => spawnSync("systemctl", ["--user", "is-active", `${unit}.scope`]).status === 0);
  writeFileSync(join(units, unit), ""); // its line process is gone: nobody holds the record
  const { sweepOrphans } = await import("../server/core/slots.ts");
  const stopped = await sweepOrphans(config);
  assert.ok(stopped.includes(unit), JSON.stringify(stopped));
  await until(() => spawnSync("systemctl", ["--user", "is-active", `${unit}.scope`]).status !== 0);
  sleeper.unref();
  assert.equal(await withSlot(config, "builds", async () => "ran"), "ran");
  rmSync(units, { recursive: true, force: true });
});

test("a build that stops being wanted while it runs is stopped, and gives its slot back", { skip: !(await scopesWork()) && "no systemd user scopes here" }, async () => {
  let wanted = true;
  const started = Date.now();
  const pending = withSlot(config, "builds", () => runCapped(config, ["sleep", "600"], { timeoutMs: 700000 }), { wanted: () => wanted, noteEveryMs: 200 });
  await sleep(800);
  wanted = false; // superseded, or the owner decided
  const done = await pending;
  assert.notEqual(done.code, 0);
  assert.ok(Date.now() - started < 30000, "stopped, not left to its time limit");
  assert.equal(await withSlot(config, "builds", async () => "next"), "next");
});

test("a build whose line process died is stopped before its slot is handed out again", { skip: !(await scopesWork()) && "no systemd user scopes here" }, async () => {
  const marker = join(root, "orphan.pid");
  const script = `import { withSlot, runCapped } from ${JSON.stringify(join(here, "../server/core/slots.ts"))};\n` +
    `const config = JSON.parse(process.argv[1]); await withSlot(config, "builds", () => runCapped(config, ["sh", "-c", 'echo $$ > ${marker}; echo started; exec sleep 600'], { timeoutMs: 700000 }));`;
  const other = spawn(process.execPath, ["--input-type=module", "-e", script, JSON.stringify(config)], { stdio: ["ignore", "pipe", "inherit"] });
  await until(() => { try { return Number(execFileSync("cat", [marker], { encoding: "utf8" }).trim()) > 0; } catch { return false; } });
  const pid = Number(execFileSync("cat", [marker], { encoding: "utf8" }).trim());
  other.kill("SIGKILL"); // the line process dies mid-build; its build would keep running in its scope
  await sleep(500);
  assert.doesNotThrow(() => process.kill(pid, 0), "the orphaned build is still running before anyone looks");
  const held = await acquire(config, "builds", { pollMs: 100 });
  await until(() => { try { process.kill(pid, 0); return false; } catch { return true; } }, 15000);
  held.release();
});

test("nothing heavy starts while the machine is short of memory", async () => {
  const short: Config = { ...config, heavyWork: { ...config.heavyWork, minAvailableMemory: "1000T" } };
  const notes: string[] = [];
  let started = false;
  const pending = withSlot(short, "builds", async () => { started = true; }, { onWait: (note) => notes.push(note.reason) });
  await sleep(300);
  assert.equal(started, false);
  assert.deepEqual(notes, ["memory"]);
  short.heavyWork.minAvailableMemory = "1M"; // memory frees up
  await pending;
  assert.equal(started, true);
});

test("a build scope has the configured memory and swap limits", {
  skip: !(await scopesWork()) && "no systemd user scopes here",
}, async () => {
  const limited: Config = { ...config, heavyWork: { ...config.heavyWork, builds: {
    ...config.heavyWork.builds, memoryMax: "512M", memorySwapMax: "32M",
  } } };
  const readLimits = ["sh", "-c", `
    group=$(sed -n 's/^0:://p' /proc/self/cgroup)
    case "$group" in
      */assembly-build-*.scope) ;;
      *) exit 1 ;;
    esac
    cat "/sys/fs/cgroup$group/memory.max" "/sys/fs/cgroup$group/memory.swap.max"
  `];
  const expected = `${512 * 1024 ** 2}\n${32 * 1024 ** 2}`;
  const done = await runCapped(limited, readLimits);
  assert.equal(done.code, 0, done.out);
  assert.equal(done.out.trim(), expected);
});

test("a build that runs out of memory is stopped in its own scope, and the line carries on", {
  skip: (process.env.ASSEMBLY_TEST_KERNEL_OOM !== "1" && "requires explicit kernel OOM test opt-in")
    || (!(await scopesWork()) && "no systemd user scopes here"),
}, async () => {
  const small: Config = { ...config, heavyWork: { ...config.heavyWork, builds: { ...config.heavyWork.builds, memoryMax: "64M", memorySwapMax: "0" } } };
  const hungry = ["python3", "-c", "b = bytes([1]) * (300 * 1024 * 1024); print('survived')"];
  const started = Date.now();
  const done = await runCapped(small, hungry, { timeoutMs: 60000 });
  assert.notEqual(done.code, 0, done.out);
  assert.equal(done.timedOut, false, "stopped by its memory limit, not by the time limit");
  assert.ok(Date.now() - started < 30000);
  assert.doesNotMatch(done.out, /survived/);
  // a build within its limits runs normally under the same prefix
  assert.match((await runCapped(small, ["python3", "-c", "b = bytes([1]) * (8 * 1024 * 1024); print('fine')"], { timeoutMs: 60000 })).out, /fine/);
  // and the sandbox takes the same prefix in front of bwrap
  const work = join(root, "sandbox-work");
  mkdirSync(join(work, "home"), { recursive: true });
  const boxed = await sandboxed({ work, cwd: work, command: hungry, timeoutMs: 60000, config: small });
  assert.notEqual(boxed.code, 0, boxed.out);
  assert.equal(boxed.timedOut, false, "the sandboxed build is stopped by its memory limit too");
});

/** A project whose artifact build leaves one file. */
function project(name: string, review = false): string {
  const repo = join(root, name);
  mkdirSync(repo);
  writeFileSync(join(repo, "assembly.json"), JSON.stringify({
    id: name, checks: ["true"], ...(review ? {} : { review: false }),
    build: { command: ["sh", "-c", "mkdir -p out && echo built > out/build.txt"], outputs: [{ path: "out/build.txt", label: "Build" }] },
  }));
  sh(repo, "git init -q -b main && git add -A && git -c user.name=t -c user.email=t@t commit -q -m first");
  const tree = join(root, `${name}-feat`);
  sh(repo, `git worktree add -q -b feat "${tree}" main`);
  sh(tree, "git config user.name t && git config user.email t@t && echo x > x.txt && git add -A && git commit -q -m change");
  return tree;
}

async function heldOut(pool: "builds" | "reviews", tree: string, l: Line, waitingFor: RegExp): Promise<Candidate> {
  const slots = [];
  for (let i = 0; i < config.heavyWork[pool].slots; i += 1) slots.push(await acquire(config, pool));
  const outcome = await l.submit({ agentId: "a1", agentProvider: "claude", cwd: tree, title: "Change", summary: "A change for the tests." });
  assert.equal(outcome.ok, true, outcome.message);
  const id = store.list().find((c) => c.worktree === tree)!.id;
  await until(() => waitingFor.test(store.get(id)?.event.detail ?? ""));
  const waiting = store.get(id)!;
  const before = waiting.updatedAt;
  for (const slot of slots) slot.release();
  await l.running.get(id);
  const done = store.get(id)!;
  assert.equal(done.stage, "ready", JSON.stringify(done.event));
  assert.equal(done.event.detail, undefined, "the waiting line is gone once it ran");
  assert.ok(done.updatedAt >= before);
  return waiting;
}

test("a build waits for the build slot and says so on its card, then runs", async () => {
  const agents: Agents = { async send() {}, async review() { return { text: null }; } };
  const l = new Line({ config, store, deck: new Deck(config), entire, downloads, agents });
  const waiting = await heldOut("builds", project("waits-to-build"), l, /waiting for a free build slot/);
  assert.equal(waiting.stage, "building");
  assert.match(describeCard(waiting, { deckCurrent: () => null }), /Waiting for a free build slot on this machine/, "the card says why");
});

test("a review waits for a reviewer slot and says so on its card, then runs", async () => {
  let reviewing = 0;
  let most = 0;
  const agents: Agents = {
    async send() {},
    async review() {
      reviewing += 1;
      most = Math.max(most, reviewing);
      await sleep(200);
      reviewing -= 1;
      return { text: pass };
    },
  };
  const l = new Line({ config, store, deck: new Deck(config), entire, downloads, agents });
  const waiting = await heldOut("reviews", project("waits-to-review", true), l, /waiting for a free review slot/);
  assert.equal(waiting.stage, "reviewing");
  // two candidates at once with one reviewer slot: never two reviewers at the same time
  const a = project("review-a", true);
  const b = project("review-b", true);
  await Promise.all([a, b].map((tree) => l.submit({ agentId: "a1", agentProvider: "claude", cwd: tree, title: "Change", summary: "A change." })));
  for (const tree of [a, b]) await l.running.get(store.list().find((c) => c.worktree === tree)!.id);
  assert.equal(most, 1);
});

test("a waiting candidate is kept alive against its stage limit; it is still stopped once nothing keeps it alive", async () => {
  const agents: Agents = { async send() {}, async review() { return { text: null }; } };
  const l = new Line({ config, store, deck: new Deck(config), entire, downloads, agents });
  l.keepAliveMs = 150;
  const held = await acquire(config, "builds");
  const tree = project("waits-long");
  await l.submit({ agentId: "a1", agentProvider: "claude", cwd: tree, title: "Change", summary: "A change." });
  const id = store.list().find((c) => c.worktree === tree)!.id;
  await until(() => /waiting for a free build slot/.test(store.get(id)?.event.detail ?? ""));
  // another line process (as the command line is) enforces a building limit of 0.6 s
  const strict = { ...config, stageLimitsMinutes: { ...config.stageLimitsMinutes, building: 0.01 } };
  const other = new Line({ config: strict, store, deck: new Deck(config), entire, downloads, agents });
  for (let i = 0; i < 4; i += 1) {
    await sleep(500);
    await other.reconcile();
    assert.equal(store.get(id)!.stage, "building", "kept alive while it waits");
  }
  held.release();
  await l.running.get(id);
  assert.equal(store.get(id)!.stage, "ready");
  // a candidate left in "building" with nobody saving it is stopped as before
  const stale = store.get(id)!;
  store.move(stale, "building", "building");
  await sleep(800);
  await other.reconcile();
  assert.equal(store.get(id)!.stage, "failed");
});
