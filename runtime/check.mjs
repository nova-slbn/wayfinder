// Runs as a disposable process. Never give the sketch a host origin, client API or credentials.
import { parse } from "parse5";
import { parse as javascript } from "acorn";
import { transform } from "sucrase";
import { runtimePrefix } from "../shared/runtime";
import { resumeScript } from "../shared/logic/preview";
import { networkInterfaces } from "node:os";
import { createRequire } from "node:module";
import { resolve } from "node:path";

async function check({
  html,
  clicks = [],
  expectText,
  width = 390,
  reducedMotion = true,
}) {
  const problems = new Set(),
    warnings = new Set();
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
    } catch {
      issue(jsx ? "jsx-syntax" : "script-syntax-or-uncompiled-jsx");
    }
  }
  const result = (rendered, actions = 0) => ({
    ok: rendered && !problems.size,
    rendered,
    actions,
    problems: [...problems],
    warnings: [...warnings],
  });
  if (problems.size) return result(false);
  if (
    Object.values(networkInterfaces())
      .flat()
      .some((n) => !n.internal)
  )
    throw Error("isolation");
  const { chromium } = createRequire(import.meta.url)("./playwright-core");
  const browser = await chromium.launch({
    executablePath: process.argv[2],
    timeout: 5000,
  });
  try {
    const page = await browser.newPage({
      viewport: { width, height: 800 },
      reducedMotion: reducedMotion ? "reduce" : "no-preference",
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(1600);
    page.on("pageerror", (e) =>
      issue(
        /ReactDOM? is not defined|React is not defined/.test(e.message)
          ? "missing-react"
          : /is not defined/.test(e.message)
            ? "missing-global"
            : "script-exception",
      ),
    );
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
        await frame.locator("css=" + selector).click();
        actions++;
      }
      if (expectText)
        await frame
          .getByText(expectText, { exact: true })
          .first()
          .waitFor({ state: "visible" });
      await page.waitForTimeout(140);
    } catch {
      issue(
        actions < clicks.length
          ? "click-unavailable"
          : expectText
            ? "expected-text-missing"
            : "empty-preview",
      );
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
