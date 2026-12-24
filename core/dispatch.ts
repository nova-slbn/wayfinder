import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type { StoredMark } from "./store";

export interface DispatchPayload {
  mark: StoredMark;
  operationId?: string;
}

export interface DispatchResult {
  ok: boolean;
  target: string;
  mode: "paseo" | "hermes" | "file";
  idempotent?: boolean;
  code?: string;
  detail?: string;
  summaryLine?: string;
}

export interface TargetAdapter {
  scheme: string;
  send(targetId: string, payload: DispatchPayload): Promise<DispatchResult>;
}

export type PaseoRunner = (agentId: string, message: string) => Promise<{ ok: boolean; detail?: string }>;

function defaultPaseoRunner(agentId: string, message: string): Promise<{ ok: boolean; detail?: string }> {
  return new Promise((done) => {
    execFile(
      "paseo",
      ["agent", "send", agentId, message],
      { timeout: 10000 },
      (err, stdout, stderr) => {
        if (err) {
          done({ ok: false, detail: (stderr || err.message || "paseo CLI failed").trim().slice(0, 300) });
          return;
        }
        done({ ok: true, detail: stdout.trim().slice(0, 200) });
      },
    );
  });
}

export class Dispatcher {
  private readonly adapters = new Map<string, TargetAdapter>();

  constructor(
    private readonly receiptsDir: string,
    paseoRunner: PaseoRunner = defaultPaseoRunner,
  ) {
    this.register({
      scheme: "paseo",
      send: async (agentId, { mark }) => {
        const msg = `${mark.summaryLine}${mark.screenshotPath ? `\nScreenshot: ${mark.screenshotPath}` : ""}`;
        const res = await paseoRunner(agentId, msg);
        return res.ok
          ? { ok: true, target: `paseo:${agentId}`, mode: "paseo", detail: res.detail, summaryLine: mark.summaryLine }
          : {
              ok: false,
              target: `paseo:${agentId}`,
              mode: "paseo",
              code: "paseo-dispatch-unavailable",
              detail: res.detail,
            };
      },
    });

    this.register({
      scheme: "hermes",
      send: async (sessionId, { mark }) => ({
        ok: true,
        target: `hermes:${sessionId}`,
        mode: "hermes",
        summaryLine: mark.summaryLine,
      }),
    });

    this.register({
      scheme: "file",
      send: async (filePath, { mark }) => {
        const abs = resolve(filePath);
        await mkdir(dirname(abs), { recursive: true });
        const block = [
          `## Wayfinder Mark [wf:${mark.id}]`,
          `- Intent: \`${mark.intent}\``,
          ...(mark.selector ? [`- Selector: \`${mark.selector}\``] : []),
          `- Note: ${mark.note || "(none)"}`,
          ...(mark.screenshotPath ? [`- Screenshot: \`${mark.screenshotPath}\``] : []),
          "",
        ].join("\n");
        await appendFile(abs, block, "utf8");
        return { ok: true, target: `file:${abs}`, mode: "file", summaryLine: mark.summaryLine };
      },
    });
  }

  register(adapter: TargetAdapter) {
    this.adapters.set(adapter.scheme, adapter);
  }

  async dispatch(target: string, payload: DispatchPayload): Promise<DispatchResult> {
    const colon = target.indexOf(":");
    if (colon <= 0) {
      return {
        ok: false,
        target,
        mode: "file",
        code: "invalid-target",
        detail: "Target must be <scheme>:<id> (paseo:, hermes:, or file:).",
      };
    }
    const scheme = target.slice(0, colon);
    const targetId = target.slice(colon + 1);
    const adapter = this.adapters.get(scheme);
    if (!adapter || !targetId) {
      return {
        ok: false,
        target,
        mode: "file",
        code: "unsupported-target",
        detail: `No adapter registered for ${scheme}`,
      };
    }

    const opKey = payload.operationId || `wf:${payload.mark.id}:${target}`;
    const receiptPath = join(
      this.receiptsDir,
      `${createHash("sha256").update(opKey).digest("hex")}.json`,
    );

    const existing = await readFile(receiptPath, "utf8").catch(() => null);
    if (existing) {
      try {
        const cached = JSON.parse(existing) as DispatchResult;
        return { ...cached, idempotent: true };
      } catch {
        // Re-run if corrupt.
      }
    }

    const result = await adapter.send(targetId, payload);
    if (result.ok) {
      await mkdir(this.receiptsDir, { recursive: true, mode: 0o700 });
      await writeFile(receiptPath, JSON.stringify(result, null, 2), { mode: 0o600 });
    }
    return result;
  }
}
