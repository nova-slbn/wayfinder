import { defineAgentTool } from "@getpaseo/plugin/server";
import { z } from "zod";
import { execFile } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync } from "node:fs";
import { packagePath } from "./data-source";
import { previewLimits } from "../shared/preview-limits";

const input = z.object({
  html: z.string().min(1).max(previewLimits.html),
  clicks: z.array(z.string().min(1).max(200)).max(5).optional(),
  expectText: z.string().min(1).max(200).optional(),
  width: z.number().int().min(280).max(1920).optional(),
  reducedMotion: z.boolean().optional(),
  screenshot: z.boolean().optional(),
  dualViewport: z.boolean().optional(),
});
export interface CheckViewportReport {
  width: number;
  height: number;
  horizontalOverflow: boolean;
  overflowPx: number;
  zeroSizeInteractiveCount: number;
  bodyHeight: number;
}
export interface CheckDiagnostics {
  errors: { message: string; line?: number; column?: number }[];
  consoleErrors: string[];
  failedSelector?: string;
  viewports: CheckViewportReport[];
  screenshotBase64?: string;
}
export interface CheckReport {
  ok: boolean;
  rendered: boolean;
  actions?: number;
  problems: string[];
  warnings?: string[];
  diagnostics?: CheckDiagnostics;
}
export async function runCheck(
  request: z.infer<typeof input>,
  root = packagePath("runtime"),
): Promise<CheckReport> {
  const unavailable: CheckReport = {
    ok: false,
    rendered: false,
    problems: ["isolated-browser-unavailable"],
  };
  if (Buffer.byteLength(request.html) > previewLimits.html)
    return { ...unavailable, problems: ["size"] };
  const cache = join(homedir(), ".cache/ms-playwright");
  const chrome = [
    process.env.WAYFINDER_CHROME,
    ...(await readdir(cache).catch(() => []))
      .sort()
      .reverse()
      .map((dir) => join(cache, dir, "chrome-linux64/chrome")),
    "/usr/bin/chromium",
  ].find((x) => x && existsSync(x));
  if (!chrome || process.platform !== "linux") return unavailable;
  const home = await mkdtemp(join(tmpdir(), "wayfinder-check-"));
  try {
    return await new Promise<CheckReport>((done) => {
      const child = execFile(
        "unshare",
        [
          "-Urnpf",
          "--kill-child",
          process.execPath,
          join(root, "check.mjs"),
          chrome,
        ],
        {
          cwd: home,
          env: { HOME: home, PATH: "/usr/bin:/bin", TMPDIR: home },
          timeout: 19000,
          killSignal: "SIGKILL",
          maxBuffer: request.screenshot ? 2 * 1024 * 1024 : 65536,
        },
        (err, out) => {
          if (err) return done(unavailable);
          try {
            done(JSON.parse(out));
          } catch {
            done(unavailable);
          }
        },
      );
      child.stdin?.on("error", () => {});
      child.stdin?.end(JSON.stringify(request));
    });
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}
export const checkTool = defineAgentTool({
  name: "wayfinder_check",
  title: "Check a sketch",
  description:
    "Privately test complete offline app HTML in isolated Chromium before showing it. Optional CSS clicks in order and exact visible expectText. No messages sent.",
  input,
  async execute(request) {
    const report = await runCheck(request);
    return { text: JSON.stringify(report), isError: !report.ok };
  },
});
