// Candidate code the owner has not accepted is built here: no home folder, no keys, nothing kept for
// the next build, the network available. Only the work folder is writable.
import { homedir } from "node:os";
import { join } from "node:path";
import type { Config } from "./config.ts";
import { run, type RunResult } from "./run.ts";
import { runCapped } from "./slots.ts";

export interface SandboxRequest {
  /** The one writable folder; `home` inside it becomes HOME. */
  work: string;
  /** Where the command runs; inside `work`. */
  cwd: string;
  command: string[];
  /** Folders under the home folder to show read-only (toolchains). */
  readOnly?: string[];
  env?: Record<string, string>;
  timeoutMs: number;
  /** Run under the build limits (slots.ts): in a capped user scope, stopped when the build ends. */
  config?: Config;
}

export function sandboxed(request: SandboxRequest): Promise<RunResult> {
  const env = { HOME: join(request.work, "home"), ...(request.env ?? {}) };
  const argv = ["bwrap",
    "--unshare-all", "--share-net", "--die-with-parent",
    "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--tmpfs", "/tmp",
    "--tmpfs", homedir(),
    ...(request.readOnly ?? []).flatMap((path) => ["--ro-bind", path, path]),
    "--bind", request.work, request.work,
    ...Object.keys(process.env).filter(name => name.startsWith("WORKSHOP_INPUT_")).flatMap(name => ["--unsetenv", name]),
    ...Object.entries(env).flatMap(([name, value]) => ["--setenv", name, value]),
    "--chdir", request.cwd, "--", ...request.command,
  ];
  return request.config
    ? runCapped(request.config, argv, { timeoutMs: request.timeoutMs })
    : run(argv[0], argv.slice(1), { timeoutMs: request.timeoutMs });
}
