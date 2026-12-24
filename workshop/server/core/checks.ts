// Run one project check without crowding out the owner's desktop: a machine-wide slot, low priority, a memory cap.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { Config } from "./config.ts";
import { constants } from "node:os";
import { notice } from "../../shared/notice.ts";
import { run, tail, type RunResult } from "./run.ts";

// $1 the check, $2 slots, $3 slot folder, $4 MemoryMax, $5 MemorySwapMax, $6 nice, $7 seconds allowed once running,
// $8 the scope's unit name, $9 a token file that exists while this run is still wanted, then the owner pid.
// No MemoryHigh: with swap capped, a throttle below MemoryMax would stall a growing check instead of stopping it.
// --expand-environment=no: systemd-run would otherwise replace $VAR and $$ in the check before sh sees it.
// CollectMode=inactive-or-failed: a scope that ended, even one stopped or killed, is forgotten, not kept as failed.
// The gate holds its slot's lock on fd 9 and closes it for the check, so nothing the check leaves behind keeps a
// slot. It gives up while waiting, and stops the check it started (timeout leads that process group), as soon as
// the token is gone (the run was superseded) or the process that asked for it has died. timeout starts only once
// a slot is held. Its private stderr distinguishes a deadline from the same exit code returned by a check.
export const GATE = String.raw`
check=$1 slots=$2 dir=$3 max=$4 swap=$5 level=$6 limit=$7 unit=$8 token=$9
shift 9; owner=$1  # the tenth argument; a brace form would be read by the JavaScript template
wanted() { [ -e "$token" ] && kill -0 "$owner" 2>/dev/null; }
waited=
while :; do
  wanted || exit 125
  i=1
  while [ "$i" -le "$slots" ]; do
    exec 9>"$dir/slot$i"
    if flock -n 9; then break 2; fi
    i=$((i + 1))
  done
  [ -n "$waited" ] || { echo "workshop: waiting for one of $slots check slots on this machine"; waited=1; }
  sleep 5
done
scoped=
if command -v systemd-run >/dev/null 2>&1 && systemd-run --user --scope --quiet true >/dev/null 2>&1; then
  scoped=1
  set -- systemd-run --user --scope --quiet --expand-environment=no --unit="$unit" \
    -p MemoryMax="$max" -p MemorySwapMax="$swap" -p MemoryZSwapMax=0 -p OOMPolicy=kill -p CollectMode=inactive-or-failed \
    -p CPUWeight=20 -p IOWeight=20 nice -n "$level" sh -c "$check"
else
  set -- nice -n "$level" sh -c "$check"
fi
# Everything the check started, even what left its process group, ends with it: the scope is stopped.
sweep() { [ -z "$scoped" ] || systemctl --user stop "$unit.scope" >/dev/null 2>&1 || true; }
date +%s%3N > "$token.started"
[ -z "$scoped" ] || touch "$token.scoped"
# Keep GNU timeout's own stderr apart from the command's. Only timeout uses the fixed diagnostic locale.
original_locale=$(printenv LC_ALL)
LC_ALL=C timeout --verbose --kill-after=30 "$limit" sh -c '
  exec 2>&8 8>&-
  if [ -n "$1" ]; then export LC_ALL="$1"; else unset LC_ALL; fi
  shift
  exec "$@"
' workshop-command "$original_locale" "$@" \
  9>&- 8>&2 2>"$token.timeout" </dev/null &
child=$!
stop() { kill -TERM -"$child" 2>/dev/null; kill -TERM "$child" 2>/dev/null; sweep; }
trap 'stop; wait "$child"; exit 143' TERM INT HUP
( while kill -0 "$child" 2>/dev/null; do wanted || { stop; exit 0; }; sleep 5; done ) 9>&- >/dev/null 2>&1 &
watch=$!
wait "$child"
code=$?
kill "$watch" 2>/dev/null
sweep
wanted || exit 125
exit "$code"
`;

export interface CheckProgress {
  startedAt: number | null;
  limitSeconds: number;
}

const STARTED = "39f53479d3a045ac8e11786248231fbf";
const RESOURCES = "ae8f7b866b0347b9af31fe1c80b127c0";

export function scopeAccounting(output: string, unit: string) {
  let result: string | undefined;
  let memoryBytes: number | undefined;
  let start: number | undefined;
  let end: number | undefined;
  for (const line of output.trim().split("\n")) {
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    if (entry?.USER_UNIT !== unit) continue;
    if (entry.UNIT_RESULT) result = entry.UNIT_RESULT;
    if (entry.MESSAGE_ID === STARTED) start = Number(entry.__MONOTONIC_TIMESTAMP);
    if (entry.MESSAGE_ID === RESOURCES) {
      end = Number(entry.__MONOTONIC_TIMESTAMP);
      if (/^\d+$/.test(entry.MEMORY_PEAK ?? "")) memoryBytes = Number(entry.MEMORY_PEAK);
    }
  }
  const elapsedSeconds = start !== undefined && end !== undefined && end >= start ? (end - start) / 1e6 : undefined;
  return { result, memoryBytes, elapsedSeconds };
}

export function duration(seconds: number): string {
  const rounded = Math.round(seconds);
  return rounded < 60 ? `${rounded} s` : `${Math.floor(rounded / 60)} min ${rounded % 60} s`;
}

export function checkFailure(config: Config, code: number, limit: number, elapsed: number | undefined,
  deadline: boolean, scope: ReturnType<typeof scopeAccounting>) {
  const elapsedText = elapsed === undefined ? "" : ` Elapsed time was ${duration(elapsed)}.`;
  const peak = scope.memoryBytes === undefined ? "" : ` Peak memory was ${(scope.memoryBytes / 1024 ** 2).toFixed(1)} MiB.`;
  const signal = Object.entries(constants.signals).find(([, number]) => code === 128 + number)?.[0];
  if (deadline || scope.result === "timeout") {
    return { code: "check-timeout", cause: `The check reached its time limit of ${duration(limit)}.${elapsedText}${peak}` };
  }
  if (scope.result === "oom-kill") {
    const { memoryMax, memorySwapMax } = config.checkResources;
    return { code: "check-oom", cause: `Systemd recorded an out-of-memory kill. The scope allowed ${memoryMax} of memory and ${memorySwapMax} of swap.${elapsedText}${peak}` };
  }
  if (signal) return { code: "check-signal", cause: `The check ended with the shell status for ${signal} (${code}).${elapsedText}${peak}` };
  return { code: "check-failed", cause: `The check exited with status ${code}.${elapsedText}${peak}` };
}

/** The check reports its start separately from the time it spends waiting for a slot. */
export async function runCheck(config: Config, check: string, cwd: string,
  alive: (progress: CheckProgress) => boolean = () => true, everyMs = 10000, onOutput?: (chunk: Buffer) => void): Promise<RunResult & { failure?: { code: string; cause: string } }> {
  const { slots, memoryMax, memorySwapMax, nice } = config.checkResources;
  const folder = join(config.data, "check-slots");
  mkdirSync(join(folder, "runs"), { recursive: true });
  const id = randomUUID();
  const token = join(folder, "runs", id);
  const unit = `workshop-check-${id}`;
  const seconds = Math.max(1, Math.round(config.checksTimeoutMinutes * 60));
  const read = (suffix: string) => {
    try { return readFileSync(token + suffix, "utf8").trim(); } catch { return ""; }
  };
  writeFileSync(token, `${process.pid}\n`);
  const beat = setInterval(() => {
    try {
      if (!alive({ startedAt: Number(read(".started")) || null, limitSeconds: seconds })) rmSync(token, { force: true });
    } catch {
      // A refresh that failed (a busy store, a moment of disk trouble) is not a reason to stop the check.
    }
  }, everyMs);
  try {
    const done = await run("sh", ["-c", GATE, "workshop-check", check, String(Math.max(1, Math.floor(slots))), folder,
      memoryMax, memorySwapMax, String(nice), `${seconds}s`, unit, token, String(process.pid)], {
      cwd,
      // A backstop only: the check's own time limit is enforced inside, from when it has a slot.
      timeoutMs: 24 * 60 * 60000,
      onOutput,
      keep: 400000,
    });
    if (done.code === 0 || !existsSync(token)) return done;
    const start = Number(read(".started"));
    const elapsed = start ? (Date.now() - start) / 1000 : undefined;
    const timeoutOutput = read(".timeout");
    const deadline = /^timeout: sending signal /m.test(timeoutOutput);
    const scopeName = `${unit}.scope`;
    const journal = existsSync(token + ".scoped") ? await run("journalctl", ["--user", "--user-unit", scopeName,
      "--no-pager", "-o", "json", "--output-fields=USER_UNIT,UNIT_RESULT,MESSAGE_ID,MEMORY_PEAK"], { timeoutMs: 5000 }) : null;
    const scope = scopeAccounting(journal?.out ?? "", scopeName);
    const failure = checkFailure(config, done.code, seconds, scope.elapsedSeconds ?? elapsed, deadline, scope);
    const out = timeoutOutput && !deadline ? `${done.out}\n${timeoutOutput}` : done.out;
    return { ...done, out, timedOut: failure.code === "check-timeout", failure };
  } finally {
    clearInterval(beat);
    for (const suffix of ["", ".started", ".scoped", ".timeout"]) rmSync(token + suffix, { force: true });
  }
}

export function checkNotice(id: string, commit: string, failure: { code: string; cause: string }): string {
  return notice(failure.code, `A check failed on ${commit.slice(0, 7)}. I left the base branch as it was.`,
    failure.cause, `Read the check output with wayfinder show ${id}.`);
}

const FAILURE = /^(FAIL\b|FAILED\b|ERROR\b|Error:|Traceback |AssertionError|not ok\b|✖)/;

/**
 * What a failed check shows the agent and the card: every line that names a failure (a long suite's
 * failures can scroll far above its last lines), then the last lines of the output as before.
 */
export function checkOutput(out: string, lines = 60): string {
  const end = tail(out, lines);
  const shown = new Set(end.split("\n"));
  const failures = out.split("\n").filter((line) => FAILURE.test(line.trim()) && !shown.has(line)).slice(0, 40);
  return failures.length ? `Failures:\n${failures.join("\n")}\n...\n${end}` : end;
}
