// Mount what wayfinder registers inside a conversation, from the built entry,
// and walk it: a reply with a ui block and a sketch, the strip under it, the
// file panel, the reply queue, the library panel and the settings screen.
// node wayfinder/star/check-conversation.mjs [star preview, unused] [shots dir]
// WF_PACKAGE=<built package> walks the packaged client instead of the checkout.
import { chromium } from "playwright-core";
import { build } from "esbuild";
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { scripts } from "../../runtime/build.mjs";

const root = resolve(import.meta.dirname, "../..");
const shots = resolve(process.argv[3] ?? "dist/star");
const file = resolve(shots, "conversation.html");
const packaged = process.env.WF_PACKAGE && resolve(process.env.WF_PACKAGE);
mkdirSync(shots, { recursive: true });

// What the owner ordered deleted. Nothing the conversation loads may be among it.
export const DELETED =
  /^(client\/(folio|wing|index-entry|destinations|stock|canvas|sketch|library|settings|live-ui)\.tsx|client\/crease\.ts|client\/accordion\.|wayfinder\/paseo\/(client|navigation|samples)\.tsx|wayfinder\/review\/(sheet\.tsx|sheet\.html|mark\.tsx|drawing\.tsx|preview\.mjs|check\.mjs)|wayfinder\/evidence\/(panel\.tsx|frame\.mjs)|wayfinder\/worlds\/(page|routes|permissions)\.tsx)/;

let standIn = false;
const { outputFiles, metafile } = await build({
  stdin: {
    contents: `
      import React, { useReducer } from "react";
      import { createRoot } from "react-dom/client";
      import contribute from ${JSON.stringify(packaged ? resolve(packaged, "index.client.ts") : "./index.client.tsx")};
      import { trial, usePaseo } from "./trial/host.jsx";
      const kinds = {}, got = { screens: {} };
      let transform, pill = null, redraw = () => {};
      contribute(new Proxy({
        paseo: usePaseo(),
        addTimelineTransformer: (c) => { transform = c; },
        addTimelineRenderer: (c) => { kinds[c.kind] = c; },
        addFilePanel: (c) => { got.file = c; },
        addWorkspacePanel: (c) => { got.panel = c; },
        addSettingsScreen: (c) => { got.settings = c; },
        addScreen: (c) => { got.screens[c.id] = c; },
        addComposerPill: (c) => {
          pill = c.button; redraw();
          return { update: (v) => { Object.assign(pill, v); redraw(); }, remove: () => { pill = null; redraw(); } };
        },
      }, { get: (t, k) => t[k] ?? (() => () => {}) }));
      const dark = { surface0: "#13151c", surface1: "#1c202a", surface2: "#282d39", foreground: "#f2ede7", foregroundMuted: "#adb2c2", accent: "#89d7cd", accentForeground: "#101519", border: "#404351", statusSuccess: "#a2d795", statusWarning: "#f4c482", statusDanger: "#ff9799" };
      const light = { surface0: "#fffdf9", surface1: "#f7f3ed", surface2: "#ece8e2", foreground: "#201e29", foregroundMuted: "#655d68", accent: "#006c67", accentForeground: "#ffffff", border: "#c4bbb4", statusSuccess: "#226c40", statusWarning: "#965100", statusDanger: "#ab2740" };
      window.trial = trial;
      window.registered = { kinds: Object.keys(kinds), file: got.file && [got.file.id, got.file.title, got.file.files.extensions.join()], panel: got.panel && [got.panel.id, got.panel.title], settings: got.settings && [got.settings.id, got.settings.title], screens: Object.keys(got.screens) };
      function Page() {
        const [, draw] = useReducer((n) => n + 1, 0);
        const [open, toggle] = React.useState(false);
        redraw = draw;
        const asked = new URLSearchParams(location.search);
        const view = asked.get("view") || "reply";
        const colors = asked.get("light") ? light : dark;
        document.body.style.background = colors.surface0;
        document.body.style.color = colors.foreground;
        const props = { theme: { colors }, layout: { compact: innerWidth < 650, platform: "web" }, host: { id: "host", label: "host" }, agentId: "fixture", timestamp: new Date(0), params: {}, context: "agent" };
        if (view === "file") {
          const f = window.wfFile;
          const Panel = got.file.Component;
          return <Panel {...props} context="workspace" workspaceId="w" file={{ path: f.path, size: f.size, readText: async () => { if (trial.fail) throw Error("offline"); return f.text; } }} />;
        }
        if (view === "library") {
          const Panel = got.panel.Component;
          return <div style={{ display: "flex", flexDirection: "column", height: "100dvh" }}><Panel {...props} context="workspace" workspaceId="w" params={{}} /></div>;
        }
        if (view === "settings") {
          const Screen = got.settings.Component;
          return <div style={{ display: "flex", flexDirection: "column", height: "100dvh" }}><Screen {...props} /></div>;
        }
        const rows = (window.wfMessages ?? []).flatMap((m) => transform.transform({ item: { type: "assistant_message", messageId: m.id, text: m.text }, phase: m.phase })?.items ?? []);
        const Pop = pill?.behavior.Content;
        return (
          <div style={{ maxWidth: 760, margin: "0 auto", padding: "12px 16px 80px" }}>
            {rows.map((item, i) => { const { Component, schema } = kinds[item.kind]; return <div key={i} data-row={i} style={{ marginBottom: 28 }}><Component {...props} item={{ ...item, data: schema.parse(item.data) }} /></div>; })}
            {pill && <button id="pill" onClick={() => toggle(!open)}>{pill.label}</button>}
            {open && Pop && <div id="popover"><Pop {...props} close={() => toggle(false)} /></div>}
            <textarea id="draft" aria-label="composer" style={{ display: "block", width: "100%", background: "none", color: "inherit", border: 0 }} />
          </div>
        );
      }
      createRoot(document.querySelector("main")).render(<Page />);`,
    loader: "jsx",
    resolveDir: root,
  },
  bundle: true,
  write: false,
  metafile: true,
  minify: true,
  absWorkingDir: root,
  // A package built outside the checkout still finds the host's own modules here.
  nodePaths: [resolve(root, "node_modules")],
  tsconfigRaw: { compilerOptions: { jsx: "react-jsx" } },
  loader: { ".html": "text", ".svg": "text" },
  alias: { product: root, "react-native": "react-native-web", "react-i18next": resolve(root, "trial/lang.js") },
  define: {
    ...(await scripts()),
    EXAMPLES: "{}",
    FIXTURES: "{}",
    TRIAL_VIDEO: "{}",
    WAYFINDER_PACKAGE: "true",
    "process.env.NODE_ENV": '"production"',
    WAYFINDER_FONTS: JSON.stringify(readFileSync(resolve(root, "wayfinder/review/fonts.css"), "utf8")),
  },
  plugins: [{
    name: "mock-host",
    setup(b) {
      b.onResolve({ filter: /^@getpaseo\/plugin\/client/ }, () => ({ path: resolve(root, "trial/host.jsx") }));
      b.onResolve({ filter: /^frame$/ }, () => ({ path: "frame", namespace: "stub" }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export const HtmlFrame = undefined;" }));
      // Paseo's own frame hands every message of a sketch to wayfinder. The stand-in
      // frame for hosts without one (client/web.ts, used here) passes on only
      // "genui.view.1", so a sketch's picture of itself never arrives. Until that
      // file lets "wayfinder.pictured" through, this journey lets it through in
      // its own bundle, and says so.
      // The same line stands in a built package's one client file.
      b.onLoad({ filter: /(client\/web|index\.client)\.ts$/ }, (args) => {
        const text = readFileSync(args.path, "utf8");
        const narrow = 'if (data.type === "genui.view.1") options.onMessage?.(data);';
        if (!text.includes(narrow)) {
          if (/web\.ts$/.test(args.path) && !text.includes("wayfinder.pictured")) throw new Error("client/web.ts no longer reads as this journey expects");
          return { contents: text, loader: "ts" };
        }
        standIn = true;
        return { contents: text.replace(narrow, 'if (data.type === "genui.view.1" || data.type === "wayfinder.pictured") options.onMessage?.(data);'), loader: "ts" };
      });
    },
  }],
});
const old = Object.keys(metafile.inputs).filter((f) => DELETED.test(f));
if (old.length) throw new Error("the conversation still loads the earlier interface: " + old.join(", "));
writeFileSync(file, `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8"><title>wayfinder · conversation</title>
<body style="margin:0;font:15px/1.5 system-ui"><main></main><output style="position:fixed;bottom:4px;left:8px;font-size:12px;opacity:.7"></output><script>${outputFiles[0].text.replaceAll(/<\/script/gi, "<\\/script")}</script>`);
if (standIn) console.log("note: the stand-in frame in client/web.ts drops a sketch's picture; this journey passed it on in its own bundle");
console.log(file, "·", packaged ? "packaged client" : Object.keys(metafile.inputs).filter((f) => !f.includes("node_modules")).length + " source files, none from the earlier interface");

const find = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = d + "/" + e.name; if (e.isDirectory()) { const r = find(p); if (r) return r; } else if (/^(headless_shell|chrome-headless-shell)$/.test(e.name)) return p; } };
const fence = (lang, code, close = true) => "```" + lang + "\n" + code + (close ? "\n```" : "");
const counter = (title, word) => `<title>${title}</title><button id="go">${word}</button><script>
  const go=document.getElementById("go");let n=(window.genui&&genui.state&&genui.state.n)||0;
  const draw=()=>{go.textContent=n?"${word} "+n:"${word}"};draw();
  go.onclick=()=>{n++;draw();genui.remember({n})};</script>`;
const BOARD = counter("Board", "Move"), OLDER = counter("Older", "Step");
// A later reply carries a sketch of the same name. Its paper is red, so a picture of it is known at sight.
const REDBOARD = "<style>html,body{background:#c80000;margin:0;min-height:120px}</style>" + counter("Board", "Jump");
const ROOM = ['$seats = 12', 'Card("Listening room", [', ' Metric("Monthly", "$" + fmt(29 * $seats)),', ' Stepper($seats, 1, 50, 1, label:"Seats"),', ' Sparkline([1, 2, 3]),', ' Button("include equipment", Queue("Include equipment")),', ' Button("send estimate", Send($seats + " listeners"), variant:"primary")', "])"].join("\n");
const REPLY = ["Pick a room.", fence("ui", ROOM), "Then try the board.", fence("app", BOARD)].join("\n");
const messages = [
  { id: "m1", phase: "complete", text: REPLY },
  { id: "m2", phase: "complete", text: ["It stopped here.", fence("ui", 'Card("Half", ['), "and here.", fence("app", "<title>Half</title><p>", false)].join("\n") },
  { id: "m5", phase: "complete", text: "And this one never closed.\n" + fence("ui", 'Card("Unclosed", [Text("kept as text")', false) },
  { id: "m3", phase: "streaming", text: "Still arriving.\n" + fence("ui", 'Card("Arriving", [Text("first part")', false) },
  { id: "m6", phase: "complete", text: "The same board, on red.\n" + fence("app", REDBOARD) },
];
const PAGE = '<title>Page</title><button onclick="this.textContent=\'pressed\'">press</button>';

const browser = await chromium.launch({ executablePath: process.env.CHROME || find(process.env.HOME + "/.cache/ms-playwright") });
for (const [tag, width, height, reducedMotion] of [["wide", 1280, 850, "no-preference"], ["phone", 384, 832, "reduce"]]) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion, deviceScaleFactor: tag === "phone" ? 2 : 1, acceptDownloads: true, permissions: ["clipboard-read", "clipboard-write"] });
  const p = await context.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const shot = (name) => p.screenshot({ path: `${shots}/conversation-${tag}-${name}.png` });
  const verb = (name) => p.getByRole("button", { name, exact: true });
  const row = (i) => p.locator(`[data-row="${i}"]`);
  // The last reply carries a second "Board"; the first on the page is the one the journey follows.
  const inner = (title, within = p) => within.frameLocator(`iframe[title="${title}"]`).first();
  const stored = (key) => p.evaluate((k) => localStorage.getItem(k), key);
  const calls = (action) => p.evaluate((a) => window.canvasCalls.filter((c) => c.action === a), action);
  const narrow = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  // A narrow strip shows its verbs a few at a time.
  const press = async (name, within = p) => {
    const it = within.getByRole("button", { name, exact: true });
    for (let i = 0; i < 3 && !(await it.isVisible()); i++) await within.getByRole("button", { name: /^more, / }).click();
    await it.click();
  };
  const open = async (view, extra = "") => {
    await p.goto("file://" + file + "?view=" + view + extra);
    await p.evaluate(() => { window.sent = []; window.trial.onReply = (t) => window.sent.push(t); window.trial.fail = false; });
    await p.evaluate(() => document.fonts.ready);
  };
  await p.addInitScript(([m, page]) => {
    window.wfMessages = m;
    window.wfFile ??= { path: "/work/page.html", size: page.length, text: page };
  }, [messages, PAGE]);

  // ── What is registered ────────────────────────────────────────────────
  await open("reply");
  await p.evaluate(() => localStorage.clear());
  await open("reply");
  assert.deepEqual(await p.evaluate(() => window.registered), {
    kinds: ["genui-block", "genui-text"], file: ["sketch", "preview HTML", "html,htm"], panel: ["gallery", "personal library"], settings: ["preferences", "settings"], screens: packaged ? ["wayfinder", "line", "gallery"] : [],
  });

  // ── A reply: its ui block keeps its values, queues and sends ──────────
  const reply = row(0);
  await reply.getByText("Pick a room.").waitFor();
  await reply.getByText("$348", { exact: true }).waitFor();
  await inner("Board").getByRole("button", { name: "Move" }).waitFor();
  await shot("1-reply");
  await reply.getByRole("button", { name: "increase Seats" }).click();
  await reply.getByText("$377", { exact: true }).waitFor();
  assert.deepEqual(JSON.parse(await stored("paseo.genui:fixture:m1:0")), { seats: 13 });
  // A send that cannot be confirmed keeps the queue and records no answer.
  await reply.getByRole("button", { name: "include equipment" }).click();
  await p.locator("#pill").getByText("1 queued").waitFor();
  await p.evaluate(() => { window.trial.fail = true; });
  await reply.getByRole("button", { name: "send estimate" }).click();
  await reply.getByText("genui-reply", { exact: true }).waitFor();
  await reply.getByText("I could not confirm delivery.").waitFor();
  assert.equal(await stored("paseo.genui:fixture:m1:0:answer"), null);
  await p.locator("#pill").getByText("1 queued").waitFor();
  await shot("2-send-failed");
  // The pill shows what is queued; nothing in it is boxed.
  await p.locator("#pill").click();
  const pop = p.locator("#popover");
  await pop.getByText("Include equipment", { exact: true }).waitFor();
  await pop.getByRole("button", { name: "send now" }).click();
  await pop.getByText("genui-reply", { exact: true }).waitFor();
  await shot("3-queue");
  assert.equal(await pop.evaluate((n) => [...n.querySelectorAll("*")].filter((e) => { const s = getComputedStyle(e); return parseFloat(s.borderTopWidth) > 0 || s.boxShadow !== "none" || parseFloat(s.borderTopLeftRadius) > 0; }).length), 0, "the queue has no boxes");
  await p.evaluate(() => { window.trial.fail = false; });
  await p.locator("#pill").click();
  await reply.getByRole("button", { name: "send estimate" }).click();
  await p.waitForFunction(() => window.sent.length === 1);
  assert.deepEqual(await p.evaluate(() => window.sent), ["Include equipment\n\n13 listeners"]);
  await p.waitForFunction(() => localStorage.getItem("paseo.genui:fixture:m1:0:answer") === "13 listeners");
  assert.equal(await p.locator("#pill").count(), 0, "what was delivered left the queue");
  assert.equal(await reply.getByText("genui-reply", { exact: true }).count(), 0);
  // The values and the answer are still there after a reload.
  await open("reply");
  await row(0).getByText("$377", { exact: true }).waitFor();
  assert.equal(await stored("paseo.genui:fixture:m1:0:answer"), "13 listeners");
  // Every part is drawn; the source is one press away and copies exactly.
  assert.equal(await row(0).getByText("Sparkline(", { exact: false }).count(), 0);
  await row(0).getByRole("button", { name: "source", exact: true }).first().click();
  await row(0).getByText('Stepper($seats, 1, 50, 1, label:"Seats")', { exact: false }).waitFor();
  await row(0).getByRole("button", { name: "copy", exact: true }).click();
  await p.waitForFunction(() => document.querySelector("output").textContent === "copied");
  assert.equal(await p.evaluate(() => navigator.clipboard.readText()), ROOM);
  await row(0).getByRole("button", { name: "hide source", exact: true }).click();

  // ── What stopped or is still arriving ─────────────────────────────────
  await row(1).getByText("genui-spec", { exact: true }).waitFor();
  await row(1).getByText("1:15 expected an expression, found end of input").waitFor();
  await row(1).getByText("WF-PREVIEW-INCOMPLETE", { exact: true }).waitFor();
  await row(1).getByText("wayfinder did not run this sketch. Its closing fence is missing.").waitFor();
  assert.equal(await row(1).getByRole("button", { name: "expand" }).count(), 0, "a sketch that stopped is never run");
  assert.equal(await row(1).locator("iframe").count(), 0);
  await row(1).getByRole("button", { name: "source", exact: true }).last().click();
  await row(1).getByText("<title>Half</title><p>", { exact: true }).waitFor();
  await row(2).getByText("genui-spec-incomplete", { exact: true }).waitFor();
  await row(2).getByText("I kept the answer as text.").waitFor();
  assert.equal(await row(2).getByText("kept as text", { exact: true }).count(), 0, "an answer that stopped is never drawn");
  await row(4).getByLabel("receiving answer").waitFor();
  await row(4).getByText("Arriving", { exact: true }).waitFor();
  assert.equal(await row(3).getByRole("button", { name: "wayfinder" }).count() + (await row(4).getByRole("button", { name: "wayfinder" }).count()), 0, "nothing is offered on a reply still arriving");
  await row(1).scrollIntoViewIfNeeded();
  await shot("4-stopped");

  // ── Under the reply: the strip, the part a note is about, the canvas ──
  await p.locator("#draft").fill("my own draft");
  const box = (l) => l.boundingBox();
  const ink = (l) => l.evaluate((n) => getComputedStyle(n.querySelectorAll('[dir="auto"]')[1]).color);
  const settle = () => p.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 60)))));
  const front = (l) => l.evaluate((n) => { const r = n.getBoundingClientRect(); return n.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); });
  const same = (a, b, what) => { for (const k of ["x", "y", "width", "height"]) assert.ok(Math.abs(a[k] - b[k]) < 1.5, `${what}: ${k} ${a[k]} / ${b[k]}`); };
  await row(0).getByRole("button", { name: "wayfinder", exact: true }).scrollIntoViewIfNeeded();
  const [scrolled, tall] = [await p.evaluate(() => scrollY), (await box(row(0))).height];
  await row(0).getByRole("button", { name: "wayfinder", exact: true }).click();
  const strip = row(0).getByTestId("wayfinder-reply-strip");
  await strip.getByRole("button", { name: /^4 \/ 4 sections · app · Board/ }).waitFor();
  // The verbs are plain words on the host's own page: its ink, no band, no boxes, no room kept beneath.
  assert.equal(await strip.evaluate((n) => [n, ...n.querySelectorAll("*")].filter((e) => { const s = getComputedStyle(e); return s.backgroundColor !== "rgba(0, 0, 0, 0)" || parseFloat(s.borderTopWidth) > 0 || s.boxShadow !== "none" || parseFloat(s.borderTopLeftRadius) > 0; }).length), 0, "the words under a reply stand on the host's page");
  assert.equal(await ink(strip.getByRole("button", { name: "canvas", exact: true })), "rgb(173, 178, 194)", "a verb takes the host's quiet ink");
  assert.equal(await ink(strip.getByRole("button", { name: "previous", exact: true })), "rgb(173, 178, 194)");
  // One row of words on a desk, two on a phone, and no room kept under them.
  assert.ok((await box(row(0))).height - tall <= (tag === "wide" ? 48 : 100), "unfolding adds only its words");
  assert.equal(await p.evaluate(() => scrollY), scrolled, "unfolding leaves the page where it was");
  await strip.getByRole("button", { name: "canvas", exact: true }).click();
  const slip = p.getByRole("dialog", { name: "canvas" });
  await slip.getByLabel("canvas note").fill("the board moves well");
  await settle();
  assert.equal(await p.evaluate(() => scrollY), scrolled, "a slip leaves the page where it was");
  assert.equal(await ink(strip.getByRole("button", { name: "resume canvas", exact: true })), "rgb(137, 215, 205)", "the open verb takes the host's accent");
  // The slip is a dark sheet of its own, hung from its verb, inside the window and over everything on the page.
  const [hung, from] = [await box(slip), await box(strip.getByRole("button", { name: "resume canvas", exact: true }))];
  assert.equal(await slip.evaluate((n) => getComputedStyle(n).backgroundColor), "rgb(34, 42, 60)");
  assert.ok(hung.y >= from.y + from.height || hung.y + hung.height <= from.y, "the sheet hangs from its verb, not over it");
  assert.ok(Math.min(Math.abs(hung.y - from.y - from.height), Math.abs(hung.y + hung.height - from.y)) <= 12, "the sheet touches its verb");
  assert.ok(hung.x >= 0 && hung.y >= 0 && hung.x + hung.width <= width + 1 && hung.y + hung.height <= height + 1, "the sheet is inside the window");
  await p.evaluate(() => { const lid = document.createElement("footer"); lid.id = "lid"; lid.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:#400"; document.body.append(lid); });
  assert.ok(await front(slip.getByLabel("canvas note")), "the sheet lies over a box of the highest z-index");
  await p.evaluate(() => document.getElementById("lid").remove());
  await shot("5-canvas");
  // It follows its verb when the conversation scrolls, with nothing telling it to.
  await p.evaluate(() => scrollBy(0, -60));
  await settle();
  const [after, verbAfter] = [await box(slip), await box(strip.getByRole("button", { name: "resume canvas", exact: true }))];
  assert.equal(Math.round(verbAfter.y - from.y), 60);
  assert.equal(Math.round(after.y + (hung.y < from.y ? after.height : 0) - hung.y - (hung.y < from.y ? hung.height : 0)), 60, "the sheet moved with its verb");
  await p.evaluate(() => scrollBy(0, 60));
  await settle();
  // A line is drawn on the chosen part itself, whatever its shape and wherever it has scrolled to.
  await slip.getByRole("button", { name: "draw", exact: true }).click();
  const part = row(0).getByTestId("wayfinder-reply-work").locator("> div").nth(3);
  same(await box(p.getByTestId("trace")), await box(part), "the trace lies on the sketch");
  assert.ok(Math.abs((await box(part)).width / (await box(part)).height - 16 / 9) > 0.2, "a part of a reply is not 16:9");
  assert.ok(await front(slip.getByRole("button", { name: "draw", exact: true })), "the slip stays over the trace");
  await p.evaluate(() => scrollBy(0, -40));
  await settle();
  same(await box(p.getByTestId("trace")), await box(part), "the trace follows the sketch");
  const paper = await box(p.getByTestId("trace"));
  await p.mouse.move(paper.x + paper.width * 0.5, paper.y + 6);
  await p.mouse.down();
  await p.mouse.move(paper.x + paper.width * 0.7, paper.y + 16, { steps: 4 });
  await p.mouse.up();
  await slip.getByText("1 line", { exact: true }).waitFor();
  await shot("5b-trace");
  await slip.getByRole("button", { name: "undo", exact: true }).click();
  await slip.getByRole("button", { name: "draw", exact: true }).click();
  assert.equal(await p.getByTestId("trace").count(), 0);
  await p.evaluate(() => scrollBy(0, 40));
  // The window is resized: the sheet stays in it, with its verb.
  if (tag === "wide") {
    await p.setViewportSize({ width: 900, height: 600 });
    await strip.getByRole("button", { name: "resume canvas", exact: true }).scrollIntoViewIfNeeded();
    await settle();
    const [small, verbNow] = [await box(slip), await box(strip.getByRole("button", { name: "resume canvas", exact: true }))];
    assert.ok(small.x >= 0 && small.y >= 0 && small.x + small.width <= 901 && small.y + small.height <= 601, "the sheet is inside the smaller window");
    assert.ok(small.y >= verbNow.y + verbNow.height || small.y + small.height <= verbNow.y, "the sheet still hangs from its verb");
    await p.setViewportSize({ width, height });
    await settle();
  }
  await slip.getByRole("button", { name: "close", exact: true }).click();
  await strip.getByRole("button", { name: "resume canvas", exact: true }).waitFor();
  // Another part has its own note; coming back finds the first one waiting.
  await strip.getByRole("button", { name: "previous", exact: true }).click();
  await strip.getByRole("button", { name: /^3 \/ 4 sections · text/ }).waitFor();
  await strip.getByRole("button", { name: "canvas", exact: true }).click();
  assert.equal(await slip.getByLabel("canvas note").inputValue(), "");
  await slip.getByRole("button", { name: "close", exact: true }).click();
  await strip.getByRole("button", { name: /^3 \/ 4 sections/ }).click();
  await shot("6-sections");
  await strip.getByRole("button", { name: /^2 · Slider|^2 · interactive|^2 · / }).waitFor();
  await strip.getByRole("button", { name: "whole reply", exact: true }).click();
  await strip.getByRole("button", { name: "whole reply", exact: true }).waitFor();
  await strip.getByRole("button", { name: "next", exact: true }).click();
  await strip.getByRole("button", { name: /^1 \/ 4 sections · text · Pick a room/ }).waitFor();
  await strip.getByRole("button", { name: "previous", exact: true }).click();
  await strip.getByRole("button", { name: "previous", exact: true }).click();
  await strip.getByRole("button", { name: "resume canvas", exact: true }).click();
  assert.equal(await slip.getByLabel("canvas note").inputValue(), "the board moves well");
  assert.equal((await p.evaluate(() => window.canvasCalls.filter((c) => c.action !== "capabilities"))).length, 0, "a note is not sent by being written");
  await slip.getByRole("button", { name: "send to chat", exact: true }).click();
  await p.waitForFunction(() => window.canvasCalls.some((c) => c.action === "send"));
  const [sent] = await calls("send");
  assert.equal(sent.agentId, "fixture");
  assert.equal(sent.mark.source, "reply m1 · 4 · app · Board");
  assert.equal(sent.mark.selection, BOARD);
  assert.equal(sent.mark.text, "the board moves well");
  assert.equal(await p.locator("#draft").inputValue(), "my own draft", "the composer was left alone");
  // The mark is a separate, private thing.
  if (await slip.count()) await slip.getByRole("button", { name: "close", exact: true }).click();
  await strip.getByRole("button", { name: "mark", exact: true }).click();
  const mark = p.getByRole("dialog", { name: "mark" });
  await mark.getByText("conversation · private", { exact: false }).waitFor();
  await p.waitForTimeout(250);
  await shot("7-mark");
  await p.keyboard.press("Escape");
  await mark.waitFor({ state: "hidden" });
  // "draw" under a reply pictures that reply's own sketch: not the screen, and not another reply's sketch of the same name.
  const pictured = async (i) => {
    const under = row(i).getByTestId("wayfinder-reply-strip");
    if (!(await under.count())) await row(i).getByRole("button", { name: "wayfinder", exact: true }).click();
    await under.getByRole("button", { name: "mark", exact: true }).click();
    await mark.waitFor();
    assert.equal(await mark.getByRole("button", { name: "draw", exact: true }).count(), 1, "one sketch, one picture");
    assert.equal(await mark.getByRole("button", { name: /^draw · / }).count(), 0, "no other reply's sketch is offered");
    await mark.getByRole("button", { name: "draw", exact: true }).click();
    await p.waitForFunction(() => document.querySelector('canvas[aria-label="Draw on this view"]')?.dataset.ready === "true");
    const got = await p.evaluate(() => { const c = document.querySelector('canvas[aria-label="Draw on this view"]'); return { w: c.width, h: c.height, ink: [...c.getContext("2d").getImageData(c.width - 4, c.height - 4, 1, 1).data].slice(0, 3) }; });
    const frame = await box(row(i).locator('iframe[title="Board"]'));
    assert.ok(Math.abs(got.w - frame.width) <= 2 && Math.abs(got.h - frame.height) <= 2, `the picture is the sketch's own size, ${got.w} x ${got.h} for ${frame.width} x ${frame.height}`);
    if (i === 5) await shot("7b-drawing");
    await p.keyboard.press("Escape");
    await p.getByRole("dialog", { name: "drawing" }).waitFor({ state: "hidden" });
    await mark.getByRole("button", { name: "discard mark", exact: true }).click();
    await mark.waitFor({ state: "hidden" });
    return got.ink;
  };
  const [plain, red] = [await pictured(0), await pictured(5)];
  assert.deepEqual(red, [200, 0, 0], "the red board's mark draws on the red board");
  assert.notDeepEqual(plain, [200, 0, 0], "the first board's mark draws on the first board");
  // A block that is not a sketch has no picture of its own, so its "draw" is the screen's.
  assert.equal(await row(0).getByTestId("wayfinder-reply-strip").getByRole("button", { name: "draw", exact: true }).count(), 1);
  await row(0).getByRole("button", { name: "wayfinder", exact: true }).scrollIntoViewIfNeeded();

  // ── The sketch in the reply, and the window it expands into ───────────
  await inner("Board").getByRole("button", { name: "Move" }).click();
  await inner("Board").getByRole("button", { name: "Move 1" }).waitFor();
  await p.evaluate((h) => { window.trial.history = h; }, [{ item: { type: "assistant_message", text: fence("app", OLDER) } }, { item: { type: "assistant_message", text: REPLY } }]);
  await row(0).getByRole("button", { name: "expand", exact: true }).click();
  const room = p.getByRole("dialog", { name: "Board" });
  await room.getByRole("button", { name: "back", exact: true }).waitFor();
  await inner("Board", room).getByRole("button", { name: "Move 1" }).waitFor();
  // The window is lifted into the top layer where it stands, so it is still inside the row.
  assert.equal(await row(0).locator('iframe:not([role="dialog"] iframe)').count(), 0, "the sketch runs once, in the window");
  assert.equal(await p.locator("iframe").count() - await p.locator('[role="dialog"] iframe').count(), await p.locator("iframe").count() - 1, "one frame in the window");
  assert.equal(await p.locator('iframe[title="Board"]').count(), 2, "the window's sketch, and the later reply's own");
  await press("versions", room);
  await verb("compare").click();
  await verb("1 · Older").click();
  await p.locator('iframe[title="B · Older"]').waitFor();
  await inner("B · Older").getByRole("button", { name: "Step" }).click();
  await inner("B · Older").getByRole("button", { name: "Step 1" }).waitFor();
  await p.waitForTimeout(300);
  await shot("8-room");
  assert.equal(await room.locator("iframe:visible").count(), tag === "wide" ? 2 : 1, "two sides stand together only where there is room");
  await verb("edit copy").click();
  await room.getByLabel("sketch source").fill('<title>Mine</title><button onclick="this.textContent=\'B went\'">B go</button>');
  await room.getByLabel("not tried").waitFor();
  await verb("try as B").first().click();
  await inner("B · Mine").getByRole("button", { name: "B go" }).waitFor();
  await verb("A · Board").click();
  await verb("versions").click();
  await press("include state", room);
  await room.getByText('pinned JSON {"n":1}', { exact: false }).waitFor();
  const [download] = await Promise.all([p.waitForEvent("download"), press("export HTML", room)]);
  assert.equal(download.suggestedFilename(), "sketch.html");
  // A slip over the window takes Escape first; the window stays.
  await press("canvas", room);
  await p.getByRole("dialog", { name: "canvas" }).getByLabel("canvas note").fill("keep this");
  await p.keyboard.press("Escape", room);
  await p.getByRole("dialog", { name: "canvas" }).waitFor({ state: "hidden" });
  await room.waitFor();
  await press("continue in draft", room);
  await room.waitFor({ state: "hidden" });
  const drafted = await p.locator("#draft").inputValue();
  assert.match(drafted, /^my own draft\nUse this exact preview as the starting version\./);
  assert.match(drafted, /window\.genui\.state\?\?=JSON\.parse\("\{\\"n\\":1\}"\)/);
  assert.deepEqual(await p.evaluate(() => window.sent), [], "continue in draft sends nothing");
  // Back in the reply the sketch is where it was left, and B is remembered.
  await inner("Board").getByRole("button", { name: "Move 1" }).waitFor();
  await row(0).getByRole("button", { name: "expand", exact: true }).click();
  await verb("B · Mine").waitFor();
  await verb("back").focus();
  await p.keyboard.press("Escape");
  await room.waitFor({ state: "hidden" });
  assert.equal(await narrow(), true);
  assert.deepEqual(errors, []);

  // ── On a light host the words are still the host's ─────────────────────
  await open("reply", "&light=1");
  await row(0).getByText("$377", { exact: true }).waitFor();
  await row(0).getByRole("button", { name: "wayfinder", exact: true }).click();
  await p.waitForTimeout(200);
  await shot("9-light");

  // ── The file panel ────────────────────────────────────────────────────
  await open("file");
  assert.equal(await p.locator("iframe").count(), 0, "a file is read only when asked for");
  await p.evaluate(() => { window.trial.fail = true; });
  await verb("preview HTML").click();
  await p.getByText("WF-HTML-READ", { exact: true }).waitFor();
  await p.getByText("wayfinder left the HTML unopened. Check that the file is in an allowed folder, then retry.").waitFor();
  await shot("10-file-unread");
  await p.evaluate(() => { window.trial.fail = false; });
  await verb("retry file").click();
  await inner("Page").getByRole("button", { name: "press" }).click();
  await inner("Page").getByRole("button", { name: "pressed" }).waitFor();
  assert.equal(await p.locator("iframe").first().getAttribute("sandbox"), "allow-scripts");
  await verb("hide snapshot").click();
  assert.equal(await p.locator("iframe").count(), 0);
  await verb("reopen snapshot").click();
  await p.locator('iframe[title="Page"]').waitFor();
  await verb("source").click();
  await p.getByText("Open the downloaded HTML in a browser only if you trust it.").waitFor();
  await verb("copy original path").click();
  await verb("path copied").waitFor();
  assert.equal(await p.evaluate(() => navigator.clipboard.readText()), "/work/page.html");
  assert.equal(await verb("open original in workspace").count(), 0, "this page is not a workspace, so the verb is not offered");
  const [original] = await Promise.all([p.waitForEvent("download"), verb("download original HTML").click()]);
  assert.equal(original.suggestedFilename(), "original.html");
  await p.waitForTimeout(200);
  await shot("11-file");
  await p.evaluate(() => { window.wfFile = { path: "/work/big.html", size: 4 * 1024 * 1024 + 1, text: "" }; });
  await p.addInitScript(() => { window.wfFile = { path: "/work/big.html", size: 4 * 1024 * 1024 + 1, text: "" }; });
  await open("file");
  await verb("preview HTML").click();
  await p.getByText("WF-HTML-SIZE", { exact: true }).waitFor();
  await p.getByText("This HTML exceeds the 4 MiB wayfinder preview limit. Open the original from its folder if you trust it.").waitFor();
  await shot("12-file-size");
  assert.equal(await narrow(), true);

  // ── The library panel and the settings screen are the star's ──────────
  await open("library");
  const library = p.getByRole("button", { name: /^library,/ });
  await library.waitFor();
  await p.waitForTimeout(600);
  assert.equal(await library.getAttribute("aria-expanded"), "true", "the panel opens the star on its library point");
  await shot("13-library");
  await open("settings");
  await p.getByRole("heading", { name: "agent instructions" }).waitFor();
  await p.getByRole("switch", { name: "Web lookups" }).click();
  await p.waitForFunction(() => window.trial.settingsSaves?.at(-1)?.webLookups === true);
  await shot("14-settings");
  assert.equal(await narrow(), true);
  assert.deepEqual(errors, []);
  await context.close();
  console.log(tag, "conversation journey passed");
}
await browser.close();
