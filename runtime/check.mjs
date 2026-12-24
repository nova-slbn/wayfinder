// Runs as a disposable process. Never give the sketch a host origin, client API or credentials.
import { parse } from "parse5";
import { parse as javascript } from "acorn";
import { transform } from "sucrase";
import { runtimePrefix } from "../shared/runtime";
import { resumeScript } from "../shared/logic/preview";
import { networkInterfaces } from "node:os";
import { createRequire } from "node:module";

function loadPlaywright() {
  const req = createRequire(import.meta.url);
  try {
    return req("./playwright-core");
  } catch {
    return req("playwright-core");
  }
}

function parseErrorLocation(err) {
  const message = String(err?.message || err || "Unknown error").slice(0, 400);
  const stack = String(err?.stack || "");
  const m =
    /:(\d+):(\d+)\b/.exec(stack) ||
    /line\s+(\d+)(?:[^\d]+(\d+))?/i.exec(message);
  if (m) {
    return {
      message,
      line: Number(m[1]),
      ...(m[2] ? { column: Number(m[2]) } : {}),
    };
  }
  if (err?.loc && typeof err.loc.line === "number") {
    return {
      message,
      line: err.loc.line,
      ...(typeof err.loc.column === "number" ? { column: err.loc.column } : {}),
    };
  }
  return { message };
}

async function measureViewport(frame, width, height) {
  const metrics = await frame.evaluate(() => {
    const docEl = document.documentElement;
    const body = document.body;
    const clientWidth = docEl ? docEl.clientWidth : window.innerWidth;
    const scrollWidth = Math.max(
      docEl ? docEl.scrollWidth : 0,
      body ? body.scrollWidth : 0,
    );
    const overflowPx = Math.max(0, Math.round(scrollWidth - clientWidth));
    const horizontalOverflow = overflowPx > 1;
    const interactive = document.querySelectorAll(
      'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"]',
    );
    let zeroSizeInteractiveCount = 0;
    for (const el of interactive) {
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) zeroSizeInteractiveCount++;
    }
    const bodyHeight = Math.round(body ? body.scrollHeight : 0);
    return {
      horizontalOverflow,
      overflowPx,
      zeroSizeInteractiveCount,
      bodyHeight,
    };
  });
  return { width, height, ...metrics };
}

async function check({
  html,
  clicks = [],
  expectText,
  width,
  reducedMotion = true,
  screenshot = false,
  dualViewport,
}) {
  const problems = new Set(),
    warnings = new Set();
  const diagnostics = {
    errors: [],
    consoleErrors: [],
    viewports: [],
  };
  const issue = (x) => problems.add(x);
  const pending = [parse(html)];
  while (pending.length) {
    const n = pending.pop();
    if (n.childNodes) pending.push(...n.childNodes);
    if (!n.tagName) continue;
    const attrs = Object.fromEntries(n.attrs.map((a) => [a.name, a.value]));
    if (n.tagName === "iframe" && attrs.src && attrs.src !== "about:blank")
      issue("external-frame");
    if (n.tagName === "link" && attrs.rel === "stylesheet" && attrs.href)
      issue("external-style");
    if (n.tagName !== "script") continue;
    const type = (attrs.type || "").toLowerCase().trim();
    const jsx = /^(text\/(jsx|babel)|application\/jsx)$/.test(type);
    if (
      !jsx &&
      type &&
      !["module", "text/javascript", "application/javascript"].includes(type)
    )
      continue;
    if (attrs.src !== undefined) {
      issue("external-script");
      continue;
    }
    const body = n.childNodes.map((c) => c.value).join("");
    if (/\.contentDocument\b|\.contentWindow\.document\b/.test(body))
      warnings.add("child-dom-use-postMessage");
    try {
      const code = jsx
        ? transform(body, { transforms: ["jsx", "imports"], production: true })
            .code
        : body;
      const nodes = [
        javascript(code, {
          ecmaVersion: "latest",
          sourceType: type === "module" ? "module" : "script",
        }),
      ];
      while (nodes.length) {
        const x = nodes.pop();
        if (!x || typeof x !== "object") continue;
        if (
          x.type === "ImportDeclaration" ||
          x.type === "ImportExpression" ||
          (x.type === "CallExpression" && x.callee.name === "require")
        ) {
          const id = x.source?.value ?? x.arguments?.[0]?.value;
          if (!jsx || !["react", "react-dom", "react-dom/client"].includes(id))
            issue("unsupported-import");
        }
        for (const y of Object.values(x))
          if (y && typeof y === "object") nodes.push(y);
      }
    } catch (err) {
      issue(jsx ? "jsx-syntax" : "script-syntax-or-uncompiled-jsx");
      diagnostics.errors.push(parseErrorLocation(err));
    }
  }
  const result = (rendered, actions = 0) => ({
    ok: rendered && !problems.size,
    rendered,
    actions,
    problems: [...problems],
    warnings: [...warnings],
    diagnostics,
  });
  if (problems.size) return result(false);
  if (
    Object.values(networkInterfaces())
      .flat()
      .some((n) => !n.internal)
  )
    throw Error("isolation");
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch({
    executablePath: process.argv[2],
    timeout: 5000,
  });
  try {
    const useDual = dualViewport ?? width === undefined;
    const initialWidth = width ?? (useDual ? 1280 : 390);
    const page = await browser.newPage({
      viewport: { width: initialWidth, height: 800 },
      reducedMotion: reducedMotion ? "reduce" : "no-preference",
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(1600);
    page.on("pageerror", (e) => {
      issue(
        /ReactDOM? is not defined|React is not defined/.test(e.message)
          ? "missing-react"
          : /is not defined/.test(e.message)
            ? "missing-global"
            : "script-exception",
      );
      diagnostics.errors.push(parseErrorLocation(e));
    });
    page.on("console", (msg) => {
      if (msg.type() === "error" && diagnostics.consoleErrors.length < 20) {
        diagnostics.consoleErrors.push(msg.text().slice(0, 300));
      }
    });
    await page.route("**/*", (route) => {
      issue("network-request");
      return route.abort();
    });
    await page.setContent(
      '<iframe sandbox="allow-scripts" style="width:100%;height:780px;border:0"></iframe>',
    );
    const csp =
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'";
    const doc =
      '<!doctype html><meta http-equiv="Content-Security-Policy" content="' +
      csp +
      '">' +
      resumeScript("check") +
      runtimePrefix(html) +
      html;
    await page.evaluate(
      (doc) =>
        new Promise((done) => {
          const f = document.querySelector("iframe");
          f.onload = () => done();
          f.srcdoc = doc;
        }),
      doc,
    );
    const frame = page.frames()[1];
    if (!frame) {
      issue("missing-frame");
      return result(false);
    }
    let actions = 0;
    let activeSelector;
    try {
      await frame.waitForFunction(
        () =>
          (!!document.body &&
            [...document.body.children].some(
              (c) =>
                c.getClientRects().length &&
                c.getBoundingClientRect().height > 0,
            )) ||
          !!document.body?.innerText.trim(),
      );
      for (const selector of clicks) {
        activeSelector = selector;
        await frame.locator("css=" + selector).click();
        actions++;
      }
      activeSelector = undefined;
      if (expectText)
        await frame
          .getByText(expectText, { exact: true })
          .first()
          .waitFor({ state: "visible" });
      await page.waitForTimeout(140);
    } catch {
      if (actions < clicks.length) {
        issue("click-unavailable");
        if (activeSelector) diagnostics.failedSelector = activeSelector;
      } else {
        issue(expectText ? "expected-text-missing" : "empty-preview");
      }
    }
    try {
      const desktopOrSingle = await measureViewport(frame, initialWidth, 800);
      diagnostics.viewports.push(desktopOrSingle);
      if (desktopOrSingle.horizontalOverflow) warnings.add("horizontal-overflow");
      if (useDual && initialWidth !== 390) {
        await page.setViewportSize({ width: 390, height: 800 });
        await page.waitForTimeout(80);
        const mobile = await measureViewport(frame, 390, 800);
        diagnostics.viewports.push(mobile);
        if (mobile.horizontalOverflow) warnings.add("horizontal-overflow");
        await page.setViewportSize({ width: initialWidth, height: 800 });
        await page.waitForTimeout(40);
      }
    } catch {
      // Viewport measurement is best-effort if the frame crashed mid-render.
    }
    if (screenshot && !problems.size) {
      try {
        const png = await page.screenshot({ type: "png" });
        diagnostics.screenshotBase64 = png.toString("base64");
      } catch {
        // Ignore screenshot capture failure.
      }
    }
    if (!expectText) warnings.add("no-outcome-assertion");
    return result(true, actions);
  } finally {
    await browser.close();
  }
}
let input = "";
for await (const data of process.stdin.setEncoding("utf8")) input += data;
try {
  console.log(JSON.stringify(await check(JSON.parse(input))));
} catch {
  console.log(
    JSON.stringify({
      ok: false,
      rendered: false,
      problems: ["checker-unavailable"],
    }),
  );
}
