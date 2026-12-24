// Checks share the machine with the owner's desktop: slots, low priority, a memory cap, untimed waiting.
// Real flock, timeout and (when the user manager offers it) systemd-run scopes on throwaway folders.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { checkFailure, checkOutput, GATE, runCheck, scopeAccounting } from "../server/core/checks.ts";
import { defaults, type Config } from "../server/core/config.ts";

const root = mkdtempSync(join(tmpdir(), "workshop-checks-"));
after(() => rmSync(root, { recursive: true, force: true }));
const scopes = spawnSync("systemd-run", ["--user", "--scope", "--quiet", "true"]).status === 0;

function config(slots: number, seconds: number): Config {
  return { ...defaults(root), reviewers: { default: "stand-in/reviewer" }, data: join(root, `data-${slots}-${seconds}`), checksTimeoutMinutes: seconds / 60,
    checkResources: { slots, memoryMax: "512M", memorySwapMax: "64M", nice: 10 } };
}

test("a check's exit code and output come back as before", async () => {
  const ok = await runCheck(config(2, 30), "echo fine; exit 0", root);
  assert.equal(ok.code, 0);
  assert.match(ok.out, /fine/);
  const failed = await runCheck(config(2, 30), "echo broken >&2; exit 3", root);
  assert.equal(failed.code, 3);
  assert.match(failed.out, /broken/);
  assert.equal(failed.timedOut, false);
});

test("no more checks run at once than there are slots, and waiting for one is not timed", async () => {
  const c = config(1, 3); // each check may run 3 s once it has the slot
  const log = join(root, "overlap.log");
  const one = (name: string) => `echo "start ${name} $(date +%s%N)" >> "${log}"; sleep 2; echo "end ${name} $(date +%s%N)" >> "${log}"`;
  const results = await Promise.all(["a", "b", "c"].map((name) => runCheck(c, one(name), root)));
  for (const result of results) assert.equal(result.code, 0, result.out);
  // with one slot, every start follows the previous end
  const events = readFileSync(log, "utf8").trim().split("\n").map((line) => line.split(" "));
  let running = 0;
  for (const [kind] of events.sort((x, y) => Number(x[2]) - Number(y[2]))) {
    running += kind === "start" ? 1 : -1;
    assert.ok(running <= 1, `two checks overlapped: ${JSON.stringify(events)}`);
  }
  assert.ok(results.some((result) => /waiting for one of 1 check slots/.test(result.out)), "a later check says it waits");
});

test("a check that runs past its own limit is stopped and reported as out of time", async () => {
  const done = await runCheck(config(1, 2), "sleep 20", root);
  assert.equal(done.timedOut, true);
  assert.equal(done.failure?.code, "check-timeout");
  assert.notEqual(done.code, 0);
});

test("a timeout that needs SIGKILL is still a timeout", async () => {
  const done = await runCheck(config(1, 1), "trap '' TERM; exec sleep 45", root);
  assert.equal(done.code, 137, done.out);
  assert.equal(done.timedOut, true);
  assert.equal(done.failure?.code, "check-timeout");
});

test("an unrelated SIGKILL and a command returning 124 are not classified as a resource limit", async () => {
  const killed = await runCheck(config(2, 15), "kill -KILL $$", root);
  assert.equal(killed.code, 137, killed.out);
  assert.equal(killed.failure?.code, "check-signal");
  const exited = await runCheck(config(2, 15), "exit 124", root);
  assert.equal(exited.timedOut, false);
  assert.equal(exited.failure?.code, "check-failed");
});

test("scope accounting reads the systemd journal fields for the exact unit", () => {
  const unit = "workshop-check-example.scope";
  const entry = (fields: object) => JSON.stringify({ USER_UNIT: unit, ...fields });
  const journal = [
    entry({ MESSAGE_ID: "39f53479d3a045ac8e11786248231fbf", __MONOTONIC_TIMESTAMP: "1000000" }),
    entry({ UNIT_RESULT: "timeout" }),
    entry({ MESSAGE_ID: "ae8f7b866b0347b9af31fe1c80b127c0", __MONOTONIC_TIMESTAMP: "1831000000", MEMORY_PEAK: "1073741824" }),
    entry({ USER_UNIT: "other.scope", UNIT_RESULT: "oom-kill" }),
  ].join("\n");
  assert.deepEqual(scopeAccounting(journal, unit), {
    result: "timeout", memoryBytes: 1073741824, elapsedSeconds: 1830,
  });
});

test("something a check leaves running does not keep its slot", async () => {
  const c = config(1, 10);
  const marker = join(root, "leftover");
  const first = await runCheck(c, `(sleep 15; touch "${marker}") >/dev/null 2>&1 & echo left`, root);
  assert.equal(first.code, 0);
  const started = Date.now();
  const second = await runCheck(c, "echo next", root);
  assert.equal(second.code, 0);
  assert.ok(Date.now() - started < 4000, "the next check got the slot at once");
  spawnSync("pkill", ["-f", `touch ${marker}`]);
});

test("a check runs in its own scope at low priority with the memory cap", { skip: !scopes && "no systemd user scopes here" }, async () => {
  const done = await runCheck(config(1, 30),
    'cg=$(sed -n "s/^0:://p" /proc/self/cgroup); echo "max=$(cat /sys/fs/cgroup$cg/memory.max) swap=$(cat /sys/fs/cgroup$cg/memory.swap.max) zswap=$(cat /sys/fs/cgroup$cg/memory.zswap.max) nice=$(cut -d" " -f19 /proc/self/stat)"', root);
  assert.equal(done.code, 0, done.out);
  assert.match(done.out, new RegExp(`max=${512 * 1024 * 1024} swap=${64 * 1024 * 1024} zswap=0`));
  assert.match(done.out, /nice=\s*1\d/);
});

test("a superseded run gives up its place while waiting, and stops its check while running", async () => {
  const c = config(1, 60);
  let wanted = true;
  const holder = runCheck(c, "sleep 8", root);              // holds the only slot
  await new Promise((resolve) => setTimeout(resolve, 500));
  const waiting = runCheck(c, "echo should not run", root, () => wanted, 300);
  const started = Date.now();
  setTimeout(() => { wanted = false; }, 1000);
  const gaveUp = await waiting;
  assert.equal(gaveUp.code, 125, gaveUp.out);
  assert.doesNotMatch(gaveUp.out, /should not run/);
  assert.ok(Date.now() - started < 8000, "it left the queue without waiting for the slot");
  await holder;
  wanted = true;
  const marker = join(root, "still-running");
  const running = runCheck(c, `sleep 20; touch "${marker}"`, root, () => wanted, 300);
  setTimeout(() => { wanted = false; }, 1500);
  const stopped = await running;
  assert.equal(stopped.code, 125);
  await new Promise((resolve) => setTimeout(resolve, 1000));
  assert.equal(existsSync(marker), false, "the check itself was stopped, not only the gate");
});

test("a check whose owner process dies is stopped, waiting or running", async () => {
  const folder = join(root, "owner-slots");
  mkdirSync(folder, { recursive: true });
  const token = join(root, "owner-token");
  writeFileSync(token, "x");
  // the owner: a process that exits in 2 s and is reaped by init, not by this (blocked) test process
  const owner = { pid: Number(spawnSync("sh", ["-c", "sleep 2 >/dev/null 2>&1 & echo $!"], { encoding: "utf8" }).stdout.trim()) };
  const started = Date.now();
  const gate = spawnSync("setsid", ["sh", "-c", GATE, "workshop-check", "sleep 30", "1", folder, "512M", "64M", "10", "60s", "workshop-check-owner-test", token, String(owner.pid)], { encoding: "utf8" });  // its own group, like run() gives it
  assert.equal(gate.status, 125, gate.stdout + gate.stderr);
  assert.ok(Date.now() - started < 15000, "stopped soon after its owner died");
});

test("a recorded scope OOM is reported with the check's limits and peak usage", () => {
  const unit = "workshop-check-example.scope";
  const journal = [
    { USER_UNIT: unit, MESSAGE_ID: "39f53479d3a045ac8e11786248231fbf", __MONOTONIC_TIMESTAMP: "1000000" },
    { USER_UNIT: unit, UNIT_RESULT: "oom-kill" },
    { USER_UNIT: unit, MESSAGE_ID: "ae8f7b866b0347b9af31fe1c80b127c0", __MONOTONIC_TIMESTAMP: "3000000", MEMORY_PEAK: "67108864" },
    { USER_UNIT: "other.scope", UNIT_RESULT: "timeout" },
  ].map((entry) => JSON.stringify(entry)).join("\n");
  const scope = scopeAccounting(journal, unit);
  const result = checkFailure(config(1, 60), 137, 60, scope.elapsedSeconds, false, scope);
  assert.equal(result.code, "check-oom");
  assert.match(result.cause, /512M of memory and 64M of swap/);
  assert.match(result.cause, /2 s/);
  assert.match(result.cause, /64\.0 MiB/);
});

test("a check that keeps growing is stopped at its memory limit at once, and says so", {
  skip: (process.env.WORKSHOP_TEST_KERNEL_OOM !== "1" && "requires explicit kernel OOM test opt-in")
    || (!scopes && "no systemd user scopes here"),
}, async () => {
  const c = { ...config(1, 60), checkResources: { slots: 1, memoryMax: "64M", memorySwapMax: "16M", nice: 10 } };
  const started = Date.now();
  const done = await runCheck(c, `python3 -c "
import time
grow = []
while True:
    grow.append(bytearray(1024 * 1024))
    time.sleep(0.002)
"`, root);
  assert.equal(done.code, 137, done.out);
  assert.equal(done.timedOut, false);
  assert.equal(done.failure?.code, "check-oom");
  assert.ok(Date.now() - started < 20000, "stopped well before its time limit");
});

test("what a check started in a session of its own is stopped with the check", { skip: !scopes && "no systemd user scopes here" }, async () => {
  const marker = join(root, "escaped");
  const done = await runCheck(config(1, 60), `setsid sh -c 'sleep 4; touch "${marker}"' >/dev/null 2>&1 & echo started`, root);
  assert.equal(done.code, 0, done.out);
  await new Promise((resolve) => setTimeout(resolve, 6000));
  assert.equal(existsSync(marker), false, "the escaped process went with the scope");
});

test("a waiting check is kept alive by its heartbeat", async () => {
  const c = config(1, 30);
  const holder = runCheck(c, "sleep 3", root);
  await new Promise((resolve) => setTimeout(resolve, 300));
  let beats = 0;
  const done = await runCheck(c, "echo after", root, () => { beats += 1; return true; }, 400);
  await holder;
  assert.equal(done.code, 0, done.out);
  assert.ok(beats >= 3, `beats: ${beats}`);
});

test("a check's $ reaches its own shell untouched", async () => {
  const done = await runCheck(config(2, 30), 'X=mine; echo "var=$X pid=$$ home=$HOME"', root);
  assert.equal(done.code, 0, done.out);
  assert.match(done.out, /var=mine pid=\d+ home=\//);
});

test("a check's scope is forgotten by systemd once it ends, even when it failed", { skip: !scopes && "no systemd user scopes here" }, async () => {
  const done = await runCheck(config(1, 30),
    'unit=$(sed -n "s|^0::.*/||p" /proc/self/cgroup); systemctl --user show -p CollectMode --value "$unit"', root);
  assert.equal(done.code, 0, done.out);
  assert.equal(done.out.trim(), "inactive-or-failed");
});

test("a failed check shows every failure line, even ones far above its last lines", () => {
  const out = ["PASS a", "FAIL early-check (3s): lost the skip", ...Array.from({ length: 100 }, (_, i) => `PASS filler-${i}`), "Traceback (most recent call last):", "66 of 69 checks passed"].join("\n");
  const shown = checkOutput(out);
  assert.match(shown, /FAIL early-check/);
  assert.match(shown, /66 of 69 checks passed/);
  assert.equal(checkOutput("PASS a\nPASS b"), "PASS a\nPASS b", "nothing changes when nothing failed");
});
