import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveCoreConfig } from "../config";
import { buildFallbackPngBase64, createBoardRenderer, type FetchLike } from "../renderer";
import { CoreServer } from "../server";

describe("Wayfinder Wave 2A: Spatial Boards, Swappable BoardRenderer, Patching & Pin Threads", () => {
  let root: string;
  let server: CoreServer;
  let baseUrl: string;
  const token = "b".repeat(64);
  const outboundCalls: Array<{ url: string; body: string }> = [];

  const mockFetch: FetchLike = async (url, init) => {
    const body = init?.body || "";
    outboundCalls.push({ url, body });

    if (url.includes(":generateContent")) {
      if (url.includes("gemini-2.5-flash-image")) {
        const png = buildFallbackPngBase64("gemini-raster-seed");
        return {
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [{ inlineData: { mimeType: "image/png", data: png } }],
                },
              },
            ],
          }),
          text: async () => "",
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: "```html\n<!doctype html><title>Gemini Diagram</title><div id=\"g-node\">Race detected</div>\n```",
                  },
                ],
              },
            },
          ],
        }),
        text: async () => "",
      };
    }

    if (url.endsWith("/images/generations")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: [{ b64_json: buildFallbackPngBase64("openai-raster-seed") }],
        }),
        text: async () => "",
      };
    }

    if (url.endsWith("/chat/completions")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            {
              message: {
                content:
                  "<!doctype html><title>OpenAI Variant</title><main id=\"oa-card\"><button id=\"cta\">Apply</button></main>",
              },
            },
          ],
        }),
        text: async () => "",
      };
    }

    return { ok: false, status: 404, json: async () => ({}), text: async () => "not found" };
  };

  beforeEach(async () => {
    outboundCalls.length = 0;
    root = await mkdtemp(join(tmpdir(), "wf-board-test-"));
    const dataDir = join(root, "data");
    const workshopDir = join(root, "workshop");
    await mkdir(join(workshopDir, "candidates"), { recursive: true });

    const config = resolveCoreConfig({
      dataDir,
      workshopDir,
      tokenFile: join(root, "core-token"),
      port: 0,
      host: "127.0.0.1",
      renderer: {
        provider: "deterministic",
        model: "svg-diagram-v1",
        mode: "auto",
        apiKey: "test-renderer-key",
        endpoint: "https://mock-renderer.local/v1",
      },
    });

    server = new CoreServer({
      config,
      token,
      boardRenderer: createBoardRenderer(config.renderer, mockFetch),
      checkRunner: async ({ html }) => ({
        ok: !html.includes("BROKEN_SCRIPT"),
        rendered: !html.includes("BROKEN_SCRIPT"),
        actions: 0,
        problems: html.includes("BROKEN_SCRIPT") ? ["script-exception"] : [],
        warnings: [],
        diagnostics: {
          errors: [],
          consoleErrors: [],
          viewports: [
            { width: 1280, height: 800, horizontalOverflow: false, overflowPx: 0, zeroSizeInteractiveCount: 0, bodyHeight: 240 },
            { width: 390, height: 800, horizontalOverflow: false, overflowPx: 0, zeroSizeInteractiveCount: 0, bodyHeight: 300 },
          ],
          screenshotBase64: buildFallbackPngBase64(html.slice(0, 80)),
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

  async function mcpCall(name: string, args: Record<string, unknown>) {
    const res = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: Date.now(),
        method: "tools/call",
        params: { name, arguments: args },
      }),
    });
    expect(res.status).toBe(200);
    return (await res.json()).result as {
      isError: boolean;
      content: Array<{ type: string; text?: string; data?: string; mimeType?: string }>;
    };
  }

  it("swaps freely across deterministic, Gemini HTML/raster, and OpenAI HTML/raster renderers while scrubbing Sentai canaries before outbound calls", async () => {
    // 1. Deterministic 0-LLM board creation with matchId, role allowlist, and canary string
    const postDet = await mcpCall("wayfinder_board_post", {
      title: "Match 42 Verifier Board",
      matchId: "match-42",
      readerPolicy: "image_and_pins",
      allowedRoles: ["detective", "experimenter", "dev", "evaluator"],
      canaryStrings: ["SENTINEL_ALPHA_99"],
      caller: "sentai-detective",
      callerRole: "detective",
      nodes: [
        {
          title: "Lock ordering bug",
          kind: "diagram",
          brief:
            "Worker A -> Lock 1: holds\nLock 1 -> Lock 2: waits (found near /workspace/mutator/fault.py and SENTINEL_ALPHA_99)",
        },
      ],
    });
    expect(postDet.isError).toBe(false);
    const detJson = JSON.parse(postDet.content[0].text!);
    expect(detJson.ok).toBe(true);
    expect(detJson.renderer).toBe("deterministic/svg-diagram-v1");
    expect(detJson.directive).toBe(`::wayfinder{board="${detJson.boardId}"}`);
    const boardId = detJson.boardId as string;

    // 2. Append frame using Gemini raster image model — verify canary is scrubbed BEFORE outbound HTTP call!
    const postGeminiRaster = await mcpCall("wayfinder_board_post", {
      boardId,
      renderer: "gemini/gemini-2.5-flash-image:raster",
      caller: "sentai-experimenter",
      callerRole: "experimenter",
      nodes: [
        {
          title: "State machine sketch",
          brief: "Draw state transition deadlock without leaking SENTINEL_ALPHA_99 or /hidden-tests/spec.py",
        },
      ],
    });
    expect(postGeminiRaster.isError).toBe(false);
    const gemJson = JSON.parse(postGeminiRaster.content[0].text!);
    expect(gemJson.renderer).toBe("gemini/gemini-2.5-flash-image:raster");
    expect(outboundCalls).toHaveLength(1);
    expect(outboundCalls[0].body).not.toContain("SENTINEL_ALPHA_99");
    expect(outboundCalls[0].body).not.toContain("hidden-tests");

    // 3. Append frame using OpenAI-compatible HTML model & OpenAI raster model
    const postOpenAi = await mcpCall("wayfinder_board_post", {
      boardId,
      renderer: "openai/gpt-4.1-mini:html",
      caller: "sentai-dev",
      callerRole: "dev",
      nodes: [
        {
          title: "Proposed UI Fix",
          kind: "ui",
          brief: "Button states during lock retry",
        },
      ],
    });
    expect(postOpenAi.isError).toBe(false);
    expect(JSON.parse(postOpenAi.content[0].text!).renderer).toBe("openai/gpt-4.1-mini:html");

    const postOpenAiRaster = await mcpCall("wayfinder_board_post", {
      boardId,
      renderer: "openai/gpt-image-1:raster",
      caller: "sentai-evaluator",
      callerRole: "evaluator",
      nodes: [{ title: "Architecture overview", brief: "Overview diagram" }],
    });
    expect(postOpenAiRaster.isError).toBe(false);
    expect(JSON.parse(postOpenAiRaster.content[0].text!).renderer).toBe("openai/gpt-image-1:raster");

    // 4. Verify public board REST projection never exposes canaryStrings
    const boardHttp = await fetch(`${baseUrl}/api/boards/${boardId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(boardHttp.status).toBe(200);
    const boardHttpText = await boardHttp.text();
    expect(boardHttpText).not.toContain("SENTINEL_ALPHA_99");
    const boardDetail = JSON.parse(boardHttpText);
    expect(boardDetail.board.nodes).toHaveLength(4);

    // 5. Standalone /view/:signedBoardToken renders under strict CSP
    const viewRes = await fetch(`${baseUrl}${boardDetail.sharePath}`);
    expect(viewRes.status).toBe(200);
    expect(viewRes.headers.get("content-security-policy")).toContain("default-src 'none'");
    const viewHtml = await viewRes.text();
    expect(viewHtml).toContain("Match 42 Verifier Board");
    expect(viewHtml).toContain("data:image/png;base64,");
  });

  it("enforces allowedRoles, readerPolicy modality isolation (image_only vs image_and_pins vs full_source), in-place patching, and persistent pin threads", async () => {
    const created = await mcpCall("wayfinder_board_post", {
      title: "UI Exploration",
      readerPolicy: "image_only",
      allowedRoles: ["detective", "dev"],
      caller: "detective-1",
      callerRole: "detective",
      nodes: [
        {
          title: "Variant A",
          kind: "ui",
          html: "<!doctype html><title>Variant A</title><div id=\"hero\">Draft Copy</div>",
          summary: "Compact header layout",
        },
      ],
    });
    const { boardId, sketchIds } = JSON.parse(created.content[0].text!) as {
      boardId: string;
      sketchIds: string[];
    };
    const sketchId = sketchIds[0];

    // Disallowed role is rejected
    const forbiddenRead = await mcpCall("wayfinder_board_read", {
      boardId,
      caller: "mutator-1",
      callerRole: "mutator",
    });
    expect(forbiddenRead.isError).toBe(true);
    expect(forbiddenRead.content[0].text).toContain("board-role-forbidden");

    // Agent pins a critique finding using normalized [0..1000] coordinates
    const pinCreated = await mcpCall("wayfinder_mark_thread", {
      action: "create",
      boardId,
      sketchId,
      intent: "refine",
      note: "Contrast on hero heading is too low",
      selector: "#hero",
      normRect: { x: 250, y: 180, width: 400, height: 90 },
      caller: "detective-1",
      callerRole: "detective",
    });
    expect(pinCreated.isError).toBe(false);
    const markId = JSON.parse(pinCreated.content[0].text!).mark.id as string;

    // 1. image_only policy returns PNG image block, hides html, summary, and marks
    const imgOnlyRead = await mcpCall("wayfinder_board_read", {
      boardId,
      caller: "dev-1",
      callerRole: "dev",
    });
    expect(imgOnlyRead.isError).toBe(false);
    const imgOnlyMeta = JSON.parse(imgOnlyRead.content[0].text!);
    expect(imgOnlyMeta.marks).toBeUndefined();
    expect(imgOnlyMeta.board.nodes[0].html).toBeUndefined();
    expect(imgOnlyMeta.board.nodes[0].summary).toBeUndefined();
    expect(imgOnlyRead.content[1]).toMatchObject({ type: "image", mimeType: "image/png" });
    expect(Buffer.from(imgOnlyRead.content[1].data!, "base64").subarray(0, 4)).toEqual(
      Buffer.from([137, 80, 78, 71]),
    );

    // 2. Switch policy to image_and_pins: marks & normRect visible, raw html still omitted
    await fetch(`${baseUrl}/api/boards/${boardId}`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ readerPolicy: "image_and_pins" }),
    });
    const imgAndPinsRead = await mcpCall("wayfinder_board_read", {
      boardId,
      caller: "dev-1",
      callerRole: "dev",
    });
    const imgAndPinsMeta = JSON.parse(imgAndPinsRead.content[0].text!);
    expect(imgAndPinsMeta.marks).toHaveLength(1);
    expect(imgAndPinsMeta.marks[0].normRect).toEqual({ x: 250, y: 180, width: 400, height: 90 });
    expect(imgAndPinsMeta.marks[0].selector).toBeUndefined();
    expect(imgAndPinsMeta.board.nodes[0].html).toBeUndefined();

    // 3. In-place surgical patch updates HTML to v2 while preserving board node & open pin
    const patchRes = await mcpCall("wayfinder_sketch_patch", {
      id: sketchId,
      edits: [{ target: "Draft Copy", replacement: "High-Contrast Ready Copy" }],
      caller: "dev-1",
    });
    expect(patchRes.isError).toBe(false);
    expect(JSON.parse(patchRes.content[0].text!).revision).toBe(2);

    // Dev replies and resolves the pin thread
    const resolvedRes = await mcpCall("wayfinder_mark_thread", {
      action: "resolve",
      markId,
      note: "Updated hero copy and contrast in v2",
      caller: "dev-1",
      callerRole: "dev",
    });
    expect(resolvedRes.isError).toBe(false);
    const resolvedMark = JSON.parse(resolvedRes.content[0].text!).mark;
    expect(resolvedMark.status).toBe("resolved");
    expect(resolvedMark.replies).toHaveLength(1);

    // 4. Switch policy to full_source and confirm v2 HTML is visible
    await fetch(`${baseUrl}/api/boards/${boardId}`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ readerPolicy: "full_source" }),
    });
    const fullRead = await mcpCall("wayfinder_board_read", {
      boardId,
      includeImages: false,
      caller: "dev-1",
      callerRole: "dev",
    });
    const fullMeta = JSON.parse(fullRead.content[0].text!);
    expect(fullMeta.board.nodes[0].html).toContain("High-Contrast Ready Copy");
    expect(fullMeta.board.nodes[0].revision).toBe(2);

    // Telemetry tracks boards, reads, patches, and renderers
    const telRes = await fetch(`${baseUrl}/api/telemetry/summary`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const tel = await telRes.json();
    expect(tel.totalBoards).toBe(1);
    expect(tel.totalBoardReads).toBe(3);
    expect(tel.totalPatches).toBe(1);
    expect(tel.byRenderer["direct/html"].posts).toBe(1);
  });
});
