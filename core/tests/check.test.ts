import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { runCheck } from "../../server/check-tool";

const runtimeDir = resolve(import.meta.dirname, "../../dist/core/runtime");

describe("wayfinder_check diagnostics & dual viewport", () => {
  it("reports exact syntax error line/column", async () => {
    const html = `<!doctype html><body><script>\nconst broken = (\n</script></body>`;
    const res = await runCheck({ html }, runtimeDir);
    expect(res.ok).toBe(false);
    expect(res.problems).toContain("script-syntax-or-uncompiled-jsx");
    expect(res.diagnostics?.errors?.length).toBeGreaterThan(0);
    expect(res.diagnostics?.errors[0]?.line).toBeDefined();
  });

  it("captures failing selector, console.error, and dual-viewport 390px overflow", async () => {
    const html = `<!doctype html>
      <body>
        <div style="width: 600px; height: 40px;">Wide block</div>
        <button id="ok-btn" onclick="document.getElementById('out').textContent='done'">Go</button>
        <div id="out"></div>
        <script>console.error("demo console err");</script>
      </body>`;
    const res = await runCheck(
      {
        html,
        clicks: ["#missing-btn"],
        expectText: "done",
      },
      runtimeDir,
    );
    expect(res.ok).toBe(false);
    expect(res.problems).toContain("click-unavailable");
    expect(res.diagnostics?.failedSelector).toBe("#missing-btn");
    expect(res.diagnostics?.consoleErrors).toContain("demo console err");
    expect(res.diagnostics?.viewports).toHaveLength(2);
    expect(res.diagnostics?.viewports[0]?.width).toBe(1280);
    expect(res.diagnostics?.viewports[0]?.horizontalOverflow).toBe(false);
    expect(res.diagnostics?.viewports[1]?.width).toBe(390);
    expect(res.diagnostics?.viewports[1]?.horizontalOverflow).toBe(true);
    expect(res.warnings).toContain("horizontal-overflow");
  });

  it("supports window.wayfinder.remember, window.genui.remember, and opt-in screenshot", async () => {
    const html = `<!doctype html>
      <body>
        <button id="go" onclick="window.wayfinder.remember({n: 1}); document.getElementById('out').textContent = typeof window.genui.remember;">Go</button>
        <div id="out"></div>
      </body>`;
    const plain = await runCheck({ html, clicks: ["#go"], expectText: "function" }, runtimeDir);
    expect(plain.ok).toBe(true);
    expect(plain.diagnostics?.screenshotBase64).toBeUndefined();

    const withShot = await runCheck(
      { html, clicks: ["#go"], expectText: "function", screenshot: true },
      runtimeDir,
    );
    expect(withShot.ok).toBe(true);
    expect(withShot.diagnostics?.screenshotBase64?.startsWith("iVBORw0KGgo")).toBe(true);
  });
});
