import { settleStar } from "./settle.mjs";
// Walk the sketches point in the built preview, in a conversation and from a trial.
// node wayfinder/star/preview.mjs dist/star/sketches.html && node wayfinder/star/check-sketches.mjs [preview.html] [shots dir]
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { readdirSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
const find = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = d + "/" + e.name; if (e.isDirectory()) { const r = find(p); if (r) return r; } else if (/^(headless_shell|chrome-headless-shell)$/.test(e.name)) return p; } };
const file = resolve(process.argv[2] ?? "dist/star/sketches.html"), shots = resolve(process.argv[3] ?? "dist/star");
mkdirSync(shots, { recursive: true });
const fence = (lang, code, close = true) => "```" + lang + "\n" + code + (close ? "\n```" : "");
// A sketch that remembers one fact about its view, so state can be seen to survive.
const counter = (title, word) => `<title>${title}</title><button id="go">${word}</button><script>
  const go=document.getElementById("go");let n=(window.genui&&genui.state&&genui.state.n)||0;
  const draw=()=>{go.textContent=n?"${word} "+n:"${word}"};draw();
  go.onclick=()=>{n++;draw();genui.remember({n})};</script>`;
const BOARD = counter("Board", "Move"), OLDER = counter("Older", "Step");
const MINE = '<title>Mine</title><button id="go" onclick="this.textContent=\'B went\'">B go</button>';
const UI = ['$n = 2', 'Card("Counter", [', '  Text("Count is **" + $n + "**"),', '  Stepper($n, 0, 5, 1, label: "count"),', '  Toggle($loud, "loud"),', '  Sparkline([1, 2, 3]),', '  Button("Ship it")', "])"].join("\n");
const history = [
  { item: { type: "assistant_message", text: fence("app", OLDER) } },
  { item: { type: "assistant_message", text: ["Here it is.", fence("ui", UI), fence("app", '<title>Broken</title><p>before</p><script>throw new Error("boom")</script>'), fence("app", BOARD)].join("\n") } },
  { item: { type: "assistant_message", text: "Still writing.\n" + fence("app", "<title>Half</title><p>", false) } },
];
const browser = await chromium.launch({ executablePath: process.env.CHROME || find(process.env.HOME + "/.cache/ms-playwright") });
for (const [tag, width, height, reducedMotion] of [["wide", 1280, 850, "no-preference"], ["phone", 384, 832, "reduce"]]) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion, deviceScaleFactor: tag === "phone" ? 2 : 1, acceptDownloads: true, permissions: ["clipboard-read", "clipboard-write"] });
  const p = await context.newPage();
  const errors = [];
  // The broken fixture throws "boom" inside its own frame, on purpose.
  p.on("pageerror", (e) => e.message === "boom" || errors.push(e.message));
  const shot = (name) => p.screenshot({ path: `${shots}/sketches-${tag}-${name}.png` });
  const tagOf = (name) => p.getByRole("button", { name: new RegExp("^" + name + ",") });
  const verb = (name) => p.getByRole("button", { name, exact: true });
  // A narrow strip shows its verbs a few at a time.
  const press = async (name) => {
    for (let i = 0; i < 3 && !(await verb(name).isVisible()); i++) await p.getByRole("button", { name: /^more, / }).click();
    await verb(name).click();
  };
  const settle = () => settleStar(p);
  const toast = () => p.locator("output").textContent();
  const frame = (title) => p.frameLocator(`iframe[title="${title}"]`).frameLocator("iframe").first();
  const inner = (title) => p.frameLocator(`iframe[title="${title}"]`);
  const narrow = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  // A sketch on the floor is whole: nothing of its page lies outside its frame.
  const whole = async (title, last) => {
    const page = inner(title).locator("html");
    const size = () => page.evaluate((root) => ({ tall: root.scrollHeight, room: root.clientHeight, wide: root.scrollWidth, width: root.clientWidth }));
    let m = await size();
    for (let i = 0; i < 20 && (m.tall > m.room + 1 || m.wide > m.width + 1); i++) await p.waitForTimeout(100), (m = await size());
    assert.ok(m.tall <= m.room + 1 && m.wide <= m.width + 1, `${tag} ${title} fits its floor: ${JSON.stringify(m)}`);
    const outer = await p.locator(`iframe[title="${title}"]`).boundingBox(), line = await inner(title).locator(last).boundingBox();
    assert.ok(line.height > 0 && line.y + line.height <= outer.y + outer.height + 1, `${tag} ${title}: its last line is inside the floor`);
  };
  const reply = (...texts) => p.evaluate(([h, t]) => { window.trial.history = [...h, ...t.map((text) => ({ item: { type: "assistant_message", text } }))]; }, [history, texts]);
  const hear = (event, turn = null) => p.evaluate(([e, t]) => { window.trial.turn = t; window.trial.stream(e); }, [event, turn]);
  const grew = { type: "timeline", item: { type: "assistant_message", text: "" } }, writing = { turnId: "t", startedAt: null };

  // ── In a conversation ──────────────────────────────────────────────────
  await p.addInitScript(() => { window.sent = []; });
  await p.goto("file://" + file + "?agent=1");
  await tagOf("sketches").waitFor();
  await p.evaluate((h) => { window.trial.history = h; window.trial.onReply = (t) => window.sent.push(t); const d = document.createElement("textarea"); d.id = "draft"; d.style.display = "none"; document.body.append(d); }, history);
  await p.evaluate(() => document.fonts.ready);
  await tagOf("sketches").click();
  await settle();
  await p.locator('iframe[title="Board"]').waitFor();
  assert.match(await tagOf("sketches").getAttribute("aria-label"), /4 sketches/);
  await inner("Board").getByRole("button", { name: "Move" }).click();
  await inner("Board").getByRole("button", { name: "Move 1" }).waitFor();
  await shot("1-app");

  // A ui sketch is drawn, not printed, and its send only says what it would send.
  await p.getByRole("button", { name: /^\$n = 2/ }).click();
  await p.getByText("Counter", { exact: true }).waitFor();
  assert.equal(await p.getByText("Stepper($n", { exact: false }).count(), 0, "the ui source is not what the floor shows");
  await p.getByRole("button", { name: "increase count" }).click();
  await p.waitForFunction(() => document.querySelector('input[aria-label="count"]')?.value === "3");
  const loud = p.getByRole("switch", { name: "loud" });
  await loud.click();
  await p.locator('[role="switch"][aria-checked="true"]').waitFor();
  // Every part is drawn by the component library; none falls back to its text.
  assert.equal(await p.getByText("read as text", { exact: false }).count(), 0);
  assert.equal(await p.getByText("Sparkline(", { exact: false }).count(), 0);
  await verb("Ship it").click();
  assert.equal(await toast(), "Would send Ship it");
  assert.deepEqual(await p.evaluate(() => window.sent), []);
  await press("source");
  await p.getByText('Stepper($n, 0, 5, 1, label: "count")', { exact: false }).waitFor();
  await shot("2-ui");
  await verb("copy").click();
  await p.waitForFunction(() => document.querySelector("output").textContent === "copied");
  assert.equal(await p.evaluate(() => navigator.clipboard.readText()), await p.evaluate((u) => u, UI));

  // Back on the app sketch: nothing reloaded it, and the ui sketch kept its values.
  await p.getByRole("button", { name: /^Board/ }).click();
  await inner("Board").getByRole("button", { name: "Move 1" }).waitFor();
  await press("source");
  await p.getByText("<title>Board</title>", { exact: false }).first().waitFor();
  await press("source");

  // Include state pins the exact view; export and continue carry it.
  await press("include state");
  await p.getByText('pinned JSON {"n":1}', { exact: true }).waitFor();
  const [download] = await Promise.all([p.waitForEvent("download"), press("export HTML")]);
  assert.equal(download.suggestedFilename(), "sketch.html");
  await press("continue in draft");
  const drafted = await p.locator("#draft").inputValue();
  assert.match(drafted, /Use this exact preview as the starting version\./);
  assert.match(drafted, /window\.genui\.state\?\?=JSON\.parse\("\{\\"n\\":1\}"\)/);
  assert.deepEqual(await p.evaluate(() => window.sent), [], "continue in draft sends nothing");
  await press("remove state");
  assert.equal(await p.getByText("pinned JSON", { exact: false }).count(), 0);

  // Versions: vary copies A's view to B; compare lists the other sketches.
  await press("versions");
  await shot("3-versions");
  await verb("vary").click();
  await p.locator('iframe[title="B · Board"]').waitFor();
  await inner("B · Board").getByRole("button", { name: "Move 1" }).waitFor();
  await inner("B · Board").getByRole("button", { name: "Move 1" }).click();
  await inner("B · Board").getByRole("button", { name: "Move 2" }).waitFor();
  await verb("A · Board").click();
  await inner("Board").getByRole("button", { name: "Move 1" }).waitFor();
  await verb("compare").click();
  await verb("2 · Older").click();
  await p.locator('iframe[title="B · Older"]').waitFor();
  await inner("B · Older").getByRole("button", { name: "Step" }).click();
  await inner("B · Older").getByRole("button", { name: "Step 1" }).waitFor();
  await p.getByText("this conversation · app · B", { exact: true }).waitFor();
  await shot("4-compare");

  // Edit a copy of B, leave before trying it, and find the edit waiting.
  await verb("edit copy").click();
  assert.equal(await p.getByLabel("sketch source").inputValue(), OLDER);
  await p.getByLabel("sketch source").fill(MINE);
  await p.getByLabel("not tried").waitFor();
  await shot("5-edit");
  await p.getByRole("button", { name: /^\$n = 2/ }).click();
  await p.getByText("Counter", { exact: true }).waitFor();
  assert.equal(await loud.getAttribute("aria-checked"), "true", "the ui sketch kept its values");
  await p.getByRole("button", { name: /^Board/ }).click();
  assert.equal(await p.getByLabel("sketch source").inputValue(), MINE);
  await verb("try as B").first().click();
  await p.locator('iframe[title="B · Mine"]').waitFor();
  await inner("B · Mine").getByRole("button", { name: "B go" }).click();
  await inner("B · Mine").getByRole("button", { name: "B went" }).waitFor();
  await verb("A · Board").click();
  await inner("Board").getByRole("button", { name: "Move 1" }).waitFor();
  await p.waitForTimeout(200);
  await shot("6-tried");

  // Expand takes the window and gives the same state back.
  await press("expand");
  await verb("back").waitFor();
  const size = await p.locator('iframe[title="Board"]').boundingBox();
  assert.ok(size.height > height - 80, "the expanded sketch takes the window");
  await inner("Board").getByRole("button", { name: "Move 1" }).waitFor();
  await inner("Board").getByRole("button", { name: "Move 1" }).click();
  await inner("Board").getByRole("button", { name: "Move 2" }).waitFor();
  await shot("7-expanded");
  // Keys typed inside a sketch stay in the sketch, so the window has to hold focus first.
  await verb("back").focus();
  await p.keyboard.press("Escape");
  await settle();
  assert.equal(await verb("back").count(), 0);
  assert.equal(await tagOf("sketches").getAttribute("aria-expanded"), "true", "Escape gave the window back and left the star open");
  await inner("Board").getByRole("button", { name: "Move 2" }).waitFor();
  assert.equal(await verb("A · Board").count(), 1, "B is still beside it");

  // What stops keeps its earlier words and code.
  await p.getByRole("button", { name: /^Broken/ }).click();
  await p.getByText("The sketch reported a page error.").waitFor();
  await p.getByText("WF-PREVIEW-ERROR", { exact: true }).waitFor();
  await shot("8-page-error");
  await press("retry preview");
  await p.getByText("The sketch reported a page error.").waitFor();
  await p.getByRole("button", { name: /^Half/ }).click();
  await p.getByText("wayfinder did not run this sketch. Its closing fence is missing.").waitFor();
  await p.getByText("WF-PREVIEW-INCOMPLETE", { exact: true }).waitFor();
  assert.equal(await verb("expand").count(), 0);
  await press("source");
  await p.getByText("<title>Half</title><p>", { exact: true }).waitFor();
  await shot("9-incomplete");

  // A reply still being written: its open fence is listed as receiving and grows under one name.
  await hear({ type: "turn_started" }, writing);
  await reply("Coming.\n" + fence("app", "<title>Arriving</title><p>one", false));
  await hear(grew, writing);
  const arriving = p.getByRole("button", { name: /^Arriving/ });
  await arriving.waitFor();
  assert.match(await arriving.textContent(), /app · receiving$/);
  assert.match(await p.getByRole("button", { name: /^Half/ }).textContent(), /app · incomplete$/, "an earlier reply's open fence stays incomplete");
  await arriving.click();
  await p.getByText("receiving sketch", { exact: true }).waitFor();
  await p.getByText("this conversation · app · receiving", { exact: true }).waitFor();
  assert.equal(await p.locator('iframe[title="Arriving"]').count(), 0, "a sketch still arriving is not run");
  assert.equal(await p.getByText("WF-PREVIEW-INCOMPLETE", { exact: true }).locator("visible=true").count(), 0);
  assert.equal(await verb("expand").count(), 0);
  await press("source");
  await p.getByText("<title>Arriving</title><p>one", { exact: true }).waitFor();
  await shot("10-receiving");
  await reply("Coming.\n" + fence("app", "<title>Arriving</title><p>one two", false));
  await hear(grew, writing);
  await p.getByText("<title>Arriving</title><p>one two", { exact: true }).waitFor();
  assert.equal(await p.getByText("this conversation · app · receiving", { exact: true }).isVisible(), true, "the growing sketch stays chosen");
  // Its fence closes and the reply ends: the same choice now runs.
  const ARRIVED = '<title>Arriving</title><p>one two</p><button onclick="this.textContent=\'Here\'">Arrive</button>';
  await reply("Coming.\n" + fence("app", ARRIVED));
  await hear({ type: "turn_completed" });
  await p.locator('iframe[title="Arriving"]').waitFor();
  await inner("Arriving").getByRole("button", { name: "Arrive" }).click();
  await inner("Arriving").getByRole("button", { name: "Here" }).waitFor();
  assert.match(await arriving.textContent(), /app$/);
  await p.getByText("this conversation · app", { exact: true }).waitFor();
  assert.match(await tagOf("sketches").getAttribute("aria-label"), /5 sketches/);
  assert.equal(await p.getByText("receiving sketch", { exact: true }).locator("visible=true").count(), 0);
  // A reply that stops before its fence closes keeps the earlier words and code.
  await reply("Coming.\n" + fence("app", ARRIVED), "More.\n" + fence("app", "<title>Stalled</title><p>", false));
  await hear(grew, writing);
  const stalled = p.getByRole("button", { name: /^Stalled/ });
  await stalled.click();
  await p.getByText("receiving sketch", { exact: true }).waitFor();
  await hear({ type: "turn_canceled" });
  await p.getByText("wayfinder did not run this sketch. Its closing fence is missing.").locator("visible=true").waitFor();
  await p.getByText("WF-PREVIEW-INCOMPLETE", { exact: true }).locator("visible=true").waitFor();
  assert.match(await stalled.textContent(), /app · incomplete$/);
  await p.getByText("this conversation · app · incomplete", { exact: true }).waitFor();
  await shot("11-stopped");
  // A ui sketch arriving draws what has compiled and cannot be pressed until it is whole.
  await reply("Words.\n" + fence("ui", 'Text("arriving words")\nButton("Go"', false));
  await hear(grew, writing);
  const words = p.getByRole("button", { name: /^Text\("arriving words"\)/ });
  await words.waitFor();
  assert.match(await words.textContent(), /ui · receiving$/);
  await words.click();
  await p.getByRole("progressbar", { name: "receiving answer" }).waitFor();
  await p.getByText("arriving words", { exact: true }).waitFor();
  await p.getByText("this conversation · ui · receiving", { exact: true }).waitFor();
  await shot("12-ui-receiving");
  await reply("Words.\n" + fence("ui", 'Text("arriving words")\nButton("Go")'));
  await hear({ type: "turn_completed" });
  await verb("Go").waitFor();
  assert.equal(await p.getByRole("progressbar", { name: "receiving answer" }).locator("visible=true").count(), 0);
  await verb("Go").click();
  assert.equal(await toast(), "Would send Go");

  await p.evaluate(() => { window.trial.fail = true; });
  await p.getByRole("button", { name: /^Sleeve movement/ }).click();
  await p.locator('iframe[title="Sleeve movement"]').waitFor();
  await press("versions");
  await verb("compare").click();
  await p.getByText("WF-PREVIEW-HISTORY", { exact: true }).waitFor();
  await verb("retry").waitFor();
  await press("versions");
  await verb("refresh sketches").click();
  await p.getByText("I could not read this conversation.").waitFor();
  await p.getByText("wayfinder-history", { exact: true }).waitFor();
  await shot("13-unread");
  assert.equal(await narrow(), true);
  assert.deepEqual(errors, []);

  // ── From a trial ───────────────────────────────────────────────────────
  await p.goto("file://" + file + "?screen=wayfinder");
  await tagOf("sketches").waitFor();
  await p.evaluate((h) => { window.trial.history = h; }, history);
  await tagOf("sketches").click();
  await settle();
  // With no conversation the example takes the floor, and fits it; nothing is cut off.
  await p.locator('iframe[title="Sleeve movement"]').waitFor();
  await whole("Sleeve movement", "small");
  await shot("15-sleeve-movement");
  assert.equal(await verb("refresh sketches").count(), 0, "a screen has no conversation of its own");
  await verb("browse trials").click();
  await verb("sample-case").click();
  await p.getByRole("heading", { name: "Sample" }).waitFor();
  await p.getByText("sample · aaaaaaaaa · round 1 · ready", { exact: true }).waitFor();
  await p.getByText("Build match unverified · Checks unverified", { exact: true }).waitFor();
  // The trial names its conversation, so its sketches can be read; none is chosen for the person.
  await p.getByRole("button", { name: /^Board/ }).waitFor();
  await p.locator('iframe[title="Sleeve movement"]').waitFor();
  await p.getByRole("button", { name: /^Board/ }).click();
  await p.locator('iframe[title="Board"]').waitFor();
  await shot("16-trial");
  await verb("recheck revision").click();
  await p.getByText("wayfinder-target-changed", { exact: true }).waitFor();
  await p.getByText("sample · aaaaaaaaa · round 2 · ready", { exact: true }).waitFor();
  await p.locator('iframe[title="Sleeve movement"]').waitFor();
  assert.equal(await p.locator('iframe[title="Board"]').count(), 0, "the old preview was cleared");
  await shot("17-changed");
  assert.equal(await narrow(), true);
  await verb("open trial").click();
  await settle();
  // Open trial unfolds the workshop on that trial. The two points share a side,
  // so the sketches leaf folds and the floor goes to the trial's proof.
  assert.equal(await tagOf("workshop").getAttribute("aria-expanded"), "true");
  assert.equal(await p.evaluate(() => window.trial.listed?.candidate), "sample-case", "the workshop was asked for this trial");
  assert.equal(await tagOf("sketches").getAttribute("aria-expanded"), "false");
  await shot("18-open-trial");
  // The sketch and the trial it was reached from are where they were left.
  await tagOf("sketches").click();
  await settle();
  await p.locator('iframe[title="Sleeve movement"]').waitFor();
  await p.getByRole("heading", { name: "Sample" }).waitFor();
  await p.getByText("sample · aaaaaaaaa · round 2 · ready", { exact: true }).waitFor();
  await whole("Sleeve movement", "small");
  if (tag === "phone") {
    // The narrowest phone: the floor is 288 by 179.
    await p.setViewportSize({ width: 320, height: 700 });
    await settle();
    await whole("Sleeve movement", "small");
    await shot("19-320");
    assert.equal(await narrow(), true);
  }
  assert.deepEqual(errors, []);
  await context.close();
  console.log(tag, "sketches journey passed");
}
await browser.close();
