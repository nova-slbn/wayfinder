import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { captureLocalRoute, isAllowedLoopbackUrl } from "../capture";
import { resolveCoreConfig } from "../config";
import { extractDesignMdFromRepo, designTokensStyleTag } from "../design-md";
import { buildFallbackPngBase64 } from "../renderer";
import { CoreServer } from "../server";
import { runCheck } from "../../server/check-tool";
import { runtimePrefix } from "../../shared/runtime";

const runtimeDir = resolve(import.meta.dirname, "../../dist/core/runtime");

describe("Wayfinder Wave 2B: ui-css runtime, DESIGN.md grounding, localhost capture", () => {
  let root: string;
  let server: CoreServer;
  let baseUrl: string;
  let corePort = 0;
  let app: Server;
  let appPort = 0;
  const token = "c".repeat(64);

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "wf-wave2b-"));
    const workshopDir = join(root, "workshop");
    await mkdir(join(workshopDir, "candidates"), { recursive: true });
    const config = resolveCoreConfig({
      dataDir: join(root, "data"),
      workshopDir,
      tokenFile: join(root, "core-token"),
      port: 0,
      host: "127.0.0.1",
      runtimeDir,
    });
    server = new CoreServer({ config, token });
    const bound = await server.start();
    corePort = bound.port;
    baseUrl = `http://127.0.0.1:${bound.port}`;

    const pixel = Buffer.from(buildFallbackPngBase64("pixel"), "base64");
    app = createServer((req, res) => {
      if (req.url === "/redirect") {
        res.writeHead(302, { Location: "http://169.254.169.254/latest/meta-data/" });
        res.end();
        return;
      }
      if (req.url === "/pixel.png") {
        res.writeHead(200, { "Content-Type": "image/png" });
        res.end(pixel);
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<!doctype html><html><head><title>Dev App</title>
        <link rel="stylesheet" href="https://cdn.example.invalid/x.css">
        <style>@import url("https://cdn.example.invalid/y.css");
          body{font-family:system-ui;background:#fafafa;margin:0;padding:16px}
          .hero{background:#112233 url(https://cdn.example.invalid/bg.png);color:#fff;padding:20px}
        </style>
        <script src="https://cdn.example.invalid/app.js"></script></head>
        <body><div class="hero"><h1>Pricing</h1><p id="dyn">pending</p><p>Contact CANARY_PAGE_77 now</p></div>
        <img src="/pixel.png" width="32" height="32" alt="px">
        <img src="https://cdn.example.invalid/logo.png" width="40" height="20" alt="logo">
        <input id="email" value="a@b.c">
        <script>document.getElementById('dyn').textContent='hydrated';</script></body></html>`);
    });
    await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
    appPort = (app.address() as { port: number }).port;
  });

  afterEach(async () => {
    await server.stop();
    await new Promise<void>((r) => app.close(() => r()));
    await rm(root, { recursive: true, force: true });
  });

  async function mcpCall(name: string, args: Record<string, unknown>) {
    const res = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: Date.now(),
        method: "tools/call",
        params: { name, arguments: args },
      }),
    });
    expect(res.status).toBe(200);
    const result = (await res.json()).result as { isError: boolean; content: Array<{ text?: string }> };
    return { isError: result.isError, json: JSON.parse(result.content[0].text!) };
  }

  it("injects the ui-css stylesheet only on request and renders without overflow at 1280 and 390", async () => {
    expect(runtimePrefix("<div>plain</div>")).toBe("");
    for (const content of ["ui-css", "react,ui-css", "ui-css, react"]) {
      expect(runtimePrefix(`<meta name="wayfinder-runtime" content="${content}">`)).toContain(
        '<style id="wf-ui-css">',
      );
    }
    expect(runtimePrefix('<meta name="wayfinder-runtime" content="react">')).not.toContain("wf-ui-css");

    const html = `<!doctype html><meta name="wayfinder-runtime" content="ui-css"><title>Dash</title>
      <div class="wf-shell"><div class="wf-between"><h1>Overview</h1><span class="wf-badge wf-badge-good">live</span></div>
      <div class="wf-grid-3">
        <div class="wf-card wf-kpi"><span>Users</span><span>1,204</span></div>
        <div class="wf-card wf-kpi"><span>Errors</span><span>3</span></div>
        <div class="wf-card wf-kpi"><span>Latency</span><span>14 ms</span></div></div>
      <div class="wf-card wf-table-wrap"><table class="wf-table"><tr><th>Name</th><th>Status</th></tr><tr><td>api</td><td>ok</td></tr></table></div></div>`;
    const report = await runCheck({ html }, runtimeDir);
    expect(report.ok).toBe(true);
    expect(report.diagnostics?.viewports.map((v) => v.width)).toEqual([1280, 390]);
    expect(report.diagnostics?.viewports.every((v) => !v.horizontalOverflow)).toBe(true);
  });

  it("extracts DESIGN.md read-only, skips secrets/symlinks/hidden paths, and grounds board renders", async () => {
    const repo = join(root, "app");
    await mkdir(join(repo, "src"), { recursive: true });
    await mkdir(join(repo, "node_modules/x"), { recursive: true });
    await writeFile(
      join(repo, "src/theme.css"),
      ':root{--bg:#101820;--accent:#ff5500;--radius:6px;--font-sans:"Inter",sans-serif}\n.a{padding:12px;border-radius:6px}',
    );
    await writeFile(join(repo, "src/secret.css"), ":root{--accent:#deadbe}");
    await writeFile(join(repo, ".env"), "TOKEN=abc");
    await writeFile(join(repo, "node_modules/x/leak.css"), ":root{--accent:#bad000}");
    const outside = join(root, "outside.css");
    await writeFile(outside, ":root{--fg:#123456}");
    await symlink(outside, join(repo, "src/link.css"));

    const extracted = await extractDesignMdFromRepo(repo);
    expect(extracted.ok).toBe(true);
    if (!extracted.ok) return;
    expect(extracted.cssVariables["--wf-accent"]).toBe("#ff5500");
    expect(extracted.cssVariables["--wf-bg"]).toBe("#101820");
    expect(extracted.designMd).toContain("# Design System: app");
    for (const leak of ["deadbe", "123456", "bad000", "abc"]) {
      expect(extracted.designMd).not.toContain(leak);
    }
    expect(extracted.scannedFiles).toEqual(["src/theme.css"]);

    const hidden = await extractDesignMdFromRepo(join(root, "mutator/repo"));
    expect(hidden).toMatchObject({ ok: false, code: "design-forbidden-path" });

    expect(designTokensStyleTag("--wf-accent: url(https://x.invalid/a);\n--wf-bg: #111;")).toBe(
      '<style id="wf-design-tokens">:root{--wf-bg:#111}</style>',
    );

    const first = await mcpCall("wayfinder_board_post", {
      title: "Themed",
      caller: "tester",
      nodes: [{ title: "One", brief: "A -> B: go" }],
    });
    const boardId = first.json.boardId as string;
    const set = await mcpCall("wayfinder_design_system", {
      action: "extract",
      repoPath: repo,
      boardId,
      caller: "tester",
    });
    expect(set.json.ok).toBe(true);
    const get = await mcpCall("wayfinder_design_system", { action: "get", boardId });
    expect(get.json.designMd).toContain("--wf-accent: #ff5500");

    const second = await mcpCall("wayfinder_board_post", {
      boardId,
      caller: "tester",
      nodes: [{ title: "Two", brief: "C -> D: ship" }],
    });
    expect(second.json.ok).toBe(true);
    const detail = await (
      await fetch(`${baseUrl}/api/boards/${boardId}`, { headers: { Authorization: `Bearer ${token}` } })
    ).json();
    const newest = detail.sketches[second.json.sketchIds[0]];
    expect(newest.html).toContain('<style id="wf-design-tokens">');
    expect(newest.html).toContain("--wf-accent:#ff5500");
    expect(detail.board.designMd).toContain("Design System: app");

    const cleared = await mcpCall("wayfinder_design_system", { action: "set", boardId, designMd: "" });
    expect(cleared.json.hasDesignMd).toBe(false);
  });

  it("captures a live localhost route as script-free offline HTML that passes the isolated check", async () => {
    const cap = await captureLocalRoute({
      url: `http://127.0.0.1:${appPort}/`,
      disallowedPorts: new Set([corePort]),
    });
    expect(cap.ok).toBe(true);
    if (!cap.ok) return;
    expect(cap.html).toContain("hydrated");
    expect(cap.html).not.toMatch(/<script/i);
    expect(cap.html).not.toMatch(/<link/i);
    expect(cap.html).not.toContain("cdn.example.invalid");
    expect(cap.html).toContain('value="a@b.c"');
    expect(cap.html).toContain("data:image/png;base64,");

    const viaCore = server;
    expect(viaCore).toBeDefined();
    const result = await mcpCall("wayfinder_capture", {
      url: `http://127.0.0.1:${appPort}/`,
      title: "Pricing page",
      canaryStrings: ["CANARY_PAGE_77"],
      matchId: "match-capture",
      readerPolicy: "image_only",
      caller: "tester",
    });
    expect(result.isError).toBe(false);
    expect(result.json.directive).toMatch(/^::wayfinder\{board="bd-[a-f0-9]+"\}$/);

    const detail = await (
      await fetch(`${baseUrl}/api/boards/${result.json.boardId}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).json();
    const sk = detail.sketches[result.json.sketchIds[0]];
    expect(sk.html).not.toContain("CANARY_PAGE_77");
    expect(sk.html).toContain("[REDACTED_CANARY]");
    expect(sk.renderer).toBe("capture/playwright");
    expect(sk.revision).toBe(1);
    expect(sk.pngBase64?.startsWith("iVBORw0KGgo")).toBe(true);
    expect(sk.check.ok).toBe(true);
    expect(detail.board.canaryStrings).toBeUndefined();

    const summary = await (
      await fetch(`${baseUrl}/api/telemetry/summary`, { headers: { Authorization: `Bearer ${token}` } })
    ).json();
    expect(summary.totalCaptures).toBe(1);
    expect(summary.byRenderer["capture/playwright"].posts).toBe(1);
  });

  it("refuses non-loopback, file, credentialed, self-port, and redirected capture targets", async () => {
    const ports = new Set([corePort]);
    for (const url of [
      "file:///etc/passwd",
      "http://169.254.169.254/latest/meta-data/",
      `http://${[10, 0, 0, 1].join(".")}:8080/`,
      `http://${[100, 64, 0, 1].join(".")}/`,
      "http://user:pw@127.0.0.1/",
      "http://0.0.0.0:80/",
      "javascript:alert(1)",
    ]) {
      expect(isAllowedLoopbackUrl(url, ports).ok, url).toBe(false);
      const res = await captureLocalRoute({ url, disallowedPorts: ports });
      expect(res.ok, url).toBe(false);
    }
    const self = await captureLocalRoute({ url: `http://127.0.0.1:${corePort}/health`, disallowedPorts: ports });
    expect(self).toMatchObject({ ok: false, code: "capture-forbidden-port" });

    const redirected = await captureLocalRoute({
      url: `http://127.0.0.1:${appPort}/redirect`,
      disallowedPorts: ports,
    });
    expect(redirected).toMatchObject({ ok: false, code: "capture-forbidden-redirect" });

    const viaMcp = await mcpCall("wayfinder_capture", { url: `http://127.0.0.1:${corePort}/health` });
    expect(viaMcp.isError).toBe(true);
    expect(viaMcp.json.code).toBe("capture-forbidden-port");
    const viaFile = await mcpCall("wayfinder_capture", { url: "file:///etc/passwd" });
    expect(viaFile.json.code).toBe("capture-forbidden-url");
  });
});
