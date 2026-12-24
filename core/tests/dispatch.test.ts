import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Dispatcher } from "../dispatch";
import type { StoredMark } from "../store";

describe("Wayfinder Core Dispatcher", () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "wf-dispatch-test-"));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  const sampleMark: StoredMark = {
    id: "m-1234567890",
    intent: "refine",
    note: "Tighten header padding",
    selector: "header",
    caller: "hermes-ui",
    summaryLine: "Pinned note on header · intent: refine — Tighten header padding [wf:m-1234567890]",
    createdAt: "2026-12-23T00:00:00Z",
    seq: 1,
  };

  it("enforces idempotent receipts and routes file:, hermes:, and paseo: targets", async () => {
    let paseoCalls = 0;
    const dispatcher = new Dispatcher(join(root, "receipts"), async (agentId, msg) => {
      paseoCalls++;
      if (agentId === "down") return { ok: false, detail: "offline" };
      expect(msg).toContain("[wf:m-1234567890]");
      return { ok: true, detail: "sent" };
    });

    const first = await dispatcher.dispatch("paseo:agent-1", { mark: sampleMark, operationId: "op-1" });
    expect(first.ok).toBe(true);
    expect(first.idempotent).toBeUndefined();

    const second = await dispatcher.dispatch("paseo:agent-1", { mark: sampleMark, operationId: "op-1" });
    expect(second.ok).toBe(true);
    expect(second.idempotent).toBe(true);
    expect(paseoCalls).toBe(1);

    const failed = await dispatcher.dispatch("paseo:down", { mark: sampleMark });
    expect(failed.ok).toBe(false);
    expect(failed.code).toBe("paseo-dispatch-unavailable");

    const handoffPath = join(root, "handoff.md");
    const fileRes = await dispatcher.dispatch(`file:${handoffPath}`, { mark: sampleMark });
    expect(fileRes.ok).toBe(true);
    const written = await readFile(handoffPath, "utf8");
    expect(written).toContain("Wayfinder Mark [wf:m-1234567890]");

    const hermesRes = await dispatcher.dispatch("hermes:sess-1", { mark: sampleMark });
    expect(hermesRes.ok).toBe(true);
    expect(hermesRes.mode).toBe("hermes");
  });
});
