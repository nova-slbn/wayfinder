// Run a local command and keep the end of what it printed.
import { spawn } from "node:child_process";

/**
 * The JSON a command printed, when it also printed notices. Output and errors
 * arrive mixed together, and a CLI with several logins says which one it used
 * before its answer. Text outside the outermost JSON value is ignored.
 */
export function printed<T>(out: string): T | undefined {
  const first = out.search(/[[{]/);
  if (first < 0) return undefined;
  const end = out[first] === "[" ? out.lastIndexOf("]") : out.lastIndexOf("}");
  if (end < first) return undefined;
  try {
    return JSON.parse(out.slice(first, end + 1)) as T;
  } catch {
    return undefined;
  }
}

export interface RunResult {
  code: number;
  out: string;
  timedOut: boolean;
}

export interface RunOptions {
  cwd?: string;
  env?: Record<string, string | undefined>;
  timeoutMs?: number;
  /** Characters of combined output to keep, from the end. */
  keep?: number;
  input?: string;
  onOutput?: (chunk: Buffer) => void;
}

export type CommandGuard = (command: string, args: string[], cwd?: string) => string | null;
let commandGuard: CommandGuard | null = null;

export function setCommandGuard(guard: CommandGuard | null): void {
  commandGuard = guard;
}

export function checkCommandGuard(command: string, args: string[], cwd?: string): string | null {
  return commandGuard ? commandGuard(command, args, cwd) : null;
}

export function run(command: string, args: string[], options: RunOptions = {}): Promise<RunResult> {
  const blocked = checkCommandGuard(command, args, options.cwd);
  if (blocked !== null) return Promise.resolve({ code: 126, out: blocked, timedOut: false });
  const keep = options.keep ?? 20000;
  return new Promise((resolve) => {
    let out = "";
    let timedOut = false;
    let child;
    try {
      child = spawn(command, args, {
        cwd: options.cwd,
        env: { ...process.env, ...(options.env ?? {}) },
        stdio: ["pipe", "pipe", "pipe"],
        detached: true,
      });
    } catch (error) {
      resolve({ code: 127, out: String(error), timedOut: false });
      return;
    }
    const add = (chunk: Buffer) => {
      options.onOutput?.(chunk);
      out += chunk.toString("utf8");
      if (out.length > keep * 2) out = out.slice(-keep);
    };
    child.stdout.on("data", add);
    child.stderr.on("data", add);
    const timer = options.timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          try {
            process.kill(-child.pid!, "SIGKILL");
          } catch {
            child.kill("SIGKILL");
          }
        }, options.timeoutMs)
      : null;
    child.on("error", (error) => {
      if (timer) clearTimeout(timer);
      resolve({ code: 127, out: `${out}${error.message}`, timedOut });
    });
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      resolve({ code: code ?? 1, out: out.slice(-keep), timedOut });
    });
    // Something the command left running (a daemon) can keep its output pipes open after it exits; "close"
    // would then never come. A few seconds after the exit, the result is what was read by then.
    child.on("exit", (code, signal) => {
      setTimeout(() => {
        if (timer) clearTimeout(timer);
        child.stdout.destroy();
        child.stderr.destroy();
        resolve({ code: code ?? (signal ? 128 : 1), out: out.slice(-keep), timedOut });
      }, 5000).unref();
    });
    // A command that exits without reading its input closes the pipe first; that is not a failure.
    child.stdin.on("error", () => undefined);
    child.stdin.end(options.input ?? "");
  });
}

export async function git(cwd: string, ...args: string[]): Promise<RunResult> {
  const done = await run("git", ["-C", cwd, ...args], { timeoutMs: 180000, keep: 400000 });
  return { ...done, out: done.out.trim() };
}

/** The output of a git command that must succeed. */
export async function gitOut(cwd: string, ...args: string[]): Promise<string> {
  const done = await git(cwd, ...args);
  if (done.code !== 0) throw new Error(`git ${args.slice(0, 2).join(" ")} failed: ${done.out.slice(-300)}`);
  return done.out;
}

export function tail(text: string, lines = 40): string {
  return text.trim().split("\n").slice(-lines).join("\n");
}
