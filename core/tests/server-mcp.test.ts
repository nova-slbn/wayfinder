import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveCoreConfig } from "../config";
import { CoreServer } from "../server";

describe("Wayfinder Core HTTP + MCP server", () => {
  let root: string;
  let server: CoreServer;
  let baseUrl: string;
  const token = "a".repeat(64);

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "wf-core-test-"));
    const dataDir = join(root, "data");
    const workshopDir = join(root, "workshop");
    await mkdir(join(workshopDir, "candidates"), { recursive: true });
    await writeFile(
      join(workshopDir, "candidates", "sleight-1.json"),
      JSON.stringify({
        id: "cand-sleight-1",
        project: "sleight",
        title: "Sleight stereo presets",
        summary: "Adds mid-side preset",
        stage: "ready",
        branch: "feat/presets",
        commit: "abc1234",
        round: 1,
        agentId: "agent-1",
        agentProvider: "codex/gpt-5",
        updatedAt: "2026-12-23T00:00:00Z",
        feedback: [],
      }),
    );

    const config = resolveCoreConfig({
      dataDir,
      workshopDir,
      tokenFile: join(root, "core-token"),
      port: 0,
      host: "127.0.0.1",
    });

    server = new CoreServer({
      config,
      token,
      checkRunner: async ({ html }) => ({
        ok: !html.includes("FAIL"),
        rendered: !html.includes("FAIL"),
        actions: 0,
        problems: html.includes("FAIL") ? ["script-exception"] : [],
        warnings: [],
        diagnostics: {
          errors: [],
          consoleErrors: [],
          viewports: [
            { width: 1280, height: 800, horizontalOverflow: false, overflowPx: 0, zeroSizeInteractiveCount: 0, bodyHeight: 100 },
            { width: 390, height: 800, horizontalOverflow: false, overflowPx: 0, zeroSizeInteractiveCount: 0, bodyHeight: 120 },
          ],
        },
      }),
    });
    const bound = await server.start();
    baseUrl = `http://127.0.0.1:${bound.port}`;
  });

  afterEach(async () => {
    await server.stop();
    await rm(root, { recursive: true, force: true });
  });

  it("enforces bearer auth, origin rejection, content-type, and unauth /health", async () => {
    const health = await fetch(`${baseUrl}/health`);
    expect(health.status).toBe(200);
    expect((await health.json()).ok).toBe(true);

    const unauth = await fetch(`${baseUrl}/api/sketches`);
    expect(unauth.status).toBe(401);

    const wrongTok = await fetch(`${baseUrl}/api/sketches`, {
      headers: { Authorization: "Bearer wrong" },
    });
    expect(wrongTok.status).toBe(401);

    const withOrigin = await fetch(`${baseUrl}/api/sketches`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Origin: "https://evil.example",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ html: "<div>ok</div>" }),
    });
    expect(withOrigin.status).toBe(403);

    const badCtype = await fetch(`${baseUrl}/api/sketches`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "text/plain",
      },
      body: "hello",
    });
    expect(badCtype.status).toBe(415);
  });

  it("supports MCP initialize, tools/list, wayfinder_sketch, /view/:signedToken CSP, marks scrubbing, trials, and state delta", async () => {
    const mcpList = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(mcpList.status).toBe(200);
    const listJson = await mcpList.json();
    expect(listJson.result.tools.map((t: { name: string }) => t.name)).toEqual([
      "wayfinder_check",
      "wayfinder_sketch",
      "wayfinder_sketch_patch",
      "wayfinder_board_post",
      "wayfinder_board_read",
      "wayfinder_guide",
      "wayfinder_design_system",
      "wayfinder_capture",
      "wayfinder_trials",
      "wayfinder_mark_read",
      "wayfinder_mark_thread",
    ]);

    const mcpSketch = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "wayfinder_sketch",
          arguments: { html: "<title>Demo</title><div>hi</div>", caller: "homura" },
        },
      }),
    });
    const sketchPayload = JSON.parse((await mcpSketch.json()).result.content[0].text);
    expect(sketchPayload.ok).toBe(true);
    expect(sketchPayload.directive).toBe(`::wayfinder{id="${sketchPayload.id}"}`);

    const viewRes = await fetch(`${baseUrl}${sketchPayload.sharePath}`);
    expect(viewRes.status).toBe(200);
    expect(viewRes.headers.get("content-security-policy")).toContain("default-src 'none'");
    const viewHtml = await viewRes.text();
    expect(viewHtml).toContain("wf:inspect-point");

    const badView = await fetch(`${baseUrl}/view/invalid.token`);
    expect(badView.status).toBe(403);

    const markRes = await fetch(`${baseUrl}/api/marks`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sketchId: sketchPayload.id,
        intent: "refine",
        note: "Bearer supersecret123456789 fix spacing",
        selector: "#go",
      }),
    });
    expect(markRes.status).toBe(201);
    const markJson = await markRes.json();
    expect(markJson.summaryLine).toContain(`[wf:${markJson.mark.id}]`);
    expect(markJson.summaryLine).not.toContain("supersecret123456789");

    const readMark = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "wayfinder_mark_read", arguments: { id: `wf:${markJson.mark.id}` } },
      }),
    });
    const readJson = JSON.parse((await readMark.json()).result.content[0].text);
    expect(readJson.selector).toBe("#go");
    expect(readJson.note).toContain("Bearer [REDACTED]");

    const trialsRes = await fetch(`${baseUrl}/api/trials`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const trialsJson = await trialsRes.json();
    expect(trialsJson.trials).toHaveLength(1);
    expect(trialsJson.trials[0].project).toBe("sleight");

    const deltaRes = await fetch(`${baseUrl}/api/state?since=0`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const delta = await deltaRes.json();
    expect(delta.seq).toBeGreaterThanOrEqual(2);
    expect(delta.sketches).toHaveLength(1);
    expect(delta.marks).toHaveLength(1);

    const telRes = await fetch(`${baseUrl}/api/telemetry/summary`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const tel = await telRes.json();
    expect(tel.totalChecks).toBe(1);
    expect(tel.totalSketches).toBe(1);
    expect(tel.totalMarks).toBe(1);
  });
});
