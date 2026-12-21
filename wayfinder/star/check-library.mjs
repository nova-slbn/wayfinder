import { settleStar } from "./settle.mjs";
// Walk the library point and the settings sheet in the built preview.
// node wayfinder/star/preview.mjs dist/star/library.html && node wayfinder/star/check-library.mjs [preview.html] [shots dir]
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { readdirSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
const find = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = d + "/" + e.name; if (e.isDirectory()) { const r = find(p); if (r) return r; } else if (/^(headless_shell|chrome-headless-shell)$/.test(e.name)) return p; } };
const file = resolve(process.argv[2] ?? "dist/star/library.html"), shots = resolve(process.argv[3] ?? "dist/star");
mkdirSync(shots, { recursive: true });
const seed = [
  { id: "a".repeat(64), kind: "whole", title: "Board", sample: "<title>Board</title><body style=\"background:#0f151b;color:#e9edff;font:20px system-ui;padding:24px\"><button style=\"font:inherit;padding:12px\" onclick=\"this.textContent='Moved'\">Move</button>", revision: "4c89f0305d1a77aa", source: "s1" },
  { id: "b".repeat(64), kind: "technique", title: "Soft landing", sample: "Ease the last frame so the sleeve settles instead of stopping.", revision: "9be21c04aa10ffee", source: "s2" },
  { id: "c".repeat(64), kind: "whole", title: "History example", sample: 'Stack([\n  Text("History example"),\n  Button("Again")\n])', revision: "77d0a1b2c3d4e5f6", source: "s3" },
  { id: "d".repeat(64), kind: "technique", title: "Long study", sample: "Long. ".repeat(1400), revision: "0f0f0f0f0f0f0f0f", source: "s4" },
  { id: "e".repeat(64), kind: "lesson", title: "Keep the label quiet", sample: "Keep the label quiet while the note moves.", revision: "abcdabcdabcdabcd", source: "s5" },
];
const browser = await chromium.launch({ executablePath: process.env.CHROME || find(process.env.HOME + "/.cache/ms-playwright") });
for (const [tag, width, height, reducedMotion] of [["wide", 1280, 850, "no-preference"], ["phone", 384, 832, "reduce"]]) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion, deviceScaleFactor: tag === "phone" ? 2 : 1 });
  const errors = [];
  const start = async (query) => {
    const p = await context.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto("file://" + file + query);
    await p.getByRole("button", { name: /^library,/ }).waitFor();
    await p.evaluate(() => document.fonts.ready);
    return p;
  };
  const tools = (p) => ({
    shot: (name) => p.screenshot({ path: `${shots}/library-${tag}-${name}.png` }),
    point: (name) => p.getByRole("button", { name: new RegExp("^" + name + ",") }),
    verb: (name) => p.getByRole("button", { name, exact: true }),
    settle: () => settleStar(p),
    calls: (action) => p.evaluate((a) => window.canvasCalls.filter((c) => c.action === a), action),
    narrowed: () => p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
  });

  // 1. No conversation, nothing saved: the empty shelf, and no "adapt here".
  let p = await start("?screen=wayfinder");
  let { shot, point, verb, settle, calls, narrowed } = tools(p);
  await p.waitForFunction(() => /0 saved/.test(document.querySelector('[aria-label^="library,"]')?.getAttribute("aria-label") ?? ""));
  await point("library").click();
  await settle();
  await p.getByLabel("No entries to show").waitFor();
  await shot("1-empty");
  await p.evaluate((s) => { window.trial.librarySeed = s; }, seed);
  await verb("lessons").click();
  await p.getByRole("button", { name: /^Keep the label quiet, lesson · abcdabcd/ }).waitFor();
  await verb("collection").click();
  await p.getByRole("button", { name: /^Board, whole · 4c89f030/ }).waitFor();
  assert.equal(await verb("adapt here").count(), 0);
  assert.match(await point("library").getAttribute("aria-label"), /4 saved/);
  await p.close();

  // 2. In a conversation: the open app sample runs on the floor.
  p = await start("?agent=1");
  ({ shot, point, verb, settle, calls, narrowed } = tools(p));
  await p.evaluate((s) => { window.trial.librarySeed = s; }, seed);
  await point("library").click();
  await settle();
  await p.locator('iframe[title="Board"]').waitFor();
  assert.equal(await p.locator('iframe[title="Board"]').getAttribute("sandbox"), "allow-scripts");
  await p.frameLocator('iframe[title="Board"]').getByRole("button", { name: "Move" }).click();
  await p.frameLocator('iframe[title="Board"]').getByRole("button", { name: "Moved" }).waitFor();
  await shot("2-app");
  // A saved app sample is fitted whole to the floor.
  const fits = await p.frameLocator('iframe[title="Board"]').locator("html").evaluate((root) => root.scrollHeight <= root.clientHeight + 1 && root.scrollWidth <= root.clientWidth + 1);
  assert.equal(fits, true, "the saved app sample fits its floor");
  // A saved ui sample is drawn by the renderer, not printed; its send only says what it would send.
  await p.getByRole("button", { name: /^History example,/ }).click();
  const drawn = p.getByLabel("History example", { exact: true });
  await drawn.getByText("History example", { exact: true }).waitFor();
  await drawn.getByRole("button", { name: "Again", exact: true }).click();
  await p.waitForFunction(() => document.querySelector("output").textContent === "Would send Again");
  assert.equal(await drawn.getByText('Text("History example")', { exact: false }).count(), 0, "the ui source is not what the floor shows");
  assert.equal(await drawn.getByText("genui-spec", { exact: false }).count(), 0);
  await p.evaluate(() => { document.querySelector("output").textContent = ""; });
  await shot("3-ui-live");
  // A note reads as text.
  await p.getByRole("button", { name: /^Soft landing,/ }).click();
  await p.getByLabel("Soft landing", { exact: true }).getByText("Ease the last frame so the sleeve settles instead of stopping.").waitFor();
  // An entry over 8,000 characters is not offered for editing.
  await p.getByRole("button", { name: /^Long study,/ }).click();
  await verb("remove").waitFor();
  assert.equal(await verb("edit").count(), 0);
  // 3. Edit in place; the draft outlives another entry and another point.
  await p.getByRole("button", { name: /^Soft landing,/ }).click();
  await verb("edit").click();
  await p.getByLabel("entry title").fill("Softer landing");
  await p.getByLabel("entry text").fill("Ease the last two frames.");
  await p.getByLabel("not saved").first().waitFor();
  await p.getByLabel("Soft landing", { exact: true }).getByText("Ease the last two frames.").waitFor();
  await shot("4-editing");
  await p.getByRole("button", { name: /^Board,/ }).click();
  await p.getByRole("button", { name: /^Soft landing, technique · 9be21c04, not saved/ }).click();
  assert.equal(await p.getByLabel("entry text").inputValue(), "Ease the last two frames.");
  await point("sketches").click();
  await settle();
  // Fold the library leaf away if it is still out, then pull it again.
  if ((await point("library").getAttribute("aria-expanded")) === "true") await point("library").click(), await settle();
  assert.equal(await p.getByLabel("entry title").count(), 0);
  await point("library").click();
  await settle();
  assert.equal(await p.getByLabel("entry title").inputValue(), "Softer landing");
  assert.equal(await p.getByLabel("entry text").inputValue(), "Ease the last two frames.");
  // The app sample kept its state while it was out of sight.
  assert.equal((await calls("edit")).length, 0);
  await verb("save changes").click();
  await p.getByText("Saved changes").waitFor();
  const [edit] = await calls("edit");
  assert.deepEqual({ ...edit, operationId: "" }, { agentId: "fixture", action: "edit", operationId: "", itemId: "b".repeat(64), title: "Softer landing", mark: { source: "s2", revision: "9be21c04aa10ffee", selection: "", text: "Ease the last two frames." } });
  await p.getByRole("button", { name: /^Softer landing, technique · 9be21c04$/ }).waitFor();
  assert.equal(await p.getByLabel("entry text").count(), 0);
  await shot("5-saved");
  // Cancel drops an edit without a call.
  await verb("edit").click();
  await p.getByLabel("entry text").fill("thrown away");
  await verb("cancel").click();
  assert.equal(await p.getByLabel("entry text").count(), 0);
  assert.equal((await calls("edit")).length, 1);
  // 4. Remove asks twice; cancel leaves the entry alone.
  await verb("remove").click();
  await verb("confirm removal").waitFor();
  await shot("6-confirm");
  await verb("cancel").click();
  assert.equal((await calls("remove")).length, 0);
  // An uncertain removal is kept, blocks other requests, and its receipt can be checked.
  await p.evaluate(() => { window.trial.canvasAnswer = { actions: ["remove"], lost: true }; });
  await verb("remove").click();
  await verb("confirm removal").click();
  await p.getByText("WF-RECEIPT").waitFor();
  assert.equal(await verb("confirm removal").isDisabled(), true);
  await shot("7-uncertain");
  await p.evaluate(() => { window.trial.canvasAnswer = null; });
  await verb("check receipt").click();
  await p.getByText("Removed from library").waitFor();
  const [gone] = await calls("remove"), [status] = await calls("status");
  assert.deepEqual([gone.itemId, status.operationId, status.agentId], ["b".repeat(64), gone.operationId, "fixture"]);
  assert.equal(await p.getByRole("button", { name: /^Softer landing,/ }).count(), 0);
  assert.match(await point("library").getAttribute("aria-label"), /3 saved/);
  // 5. Adapt here goes to this conversation.
  await p.getByRole("button", { name: /^Board,/ }).click();
  await verb("adapt here").click();
  await p.getByText("Sent to this chat").waitFor();
  const [adapt] = await calls("adapt");
  assert.deepEqual([adapt.agentId, adapt.itemId, adapt.mark.source], ["fixture", "a".repeat(64), "library"]);
  // A refused request says why with the store's code.
  await p.evaluate(() => { window.trial.canvasAnswer = { actions: ["edit"], status: "failed", code: "private" }; });
  await p.getByRole("button", { name: /^History example,/ }).click();
  await verb("edit").click();
  await p.getByLabel("entry text").fill("see https://example.invalid");
  await verb("save changes").click();
  await p.getByText("WF-PRIVATE").waitFor();
  assert.equal(await p.getByLabel("entry text").inputValue(), "see https://example.invalid");
  // What was typed no longer compiles: the last drawing stays, under the renderer's notice.
  await p.getByLabel("History example", { exact: true }).getByText("I kept the source.").waitFor();
  await p.getByLabel("History example", { exact: true }).getByRole("button", { name: "Again", exact: true }).waitFor();
  await verb("cancel").click();
  // 6. Lessons, and a shelf that does not answer.
  await p.evaluate(() => { window.trial.canvasAnswer = null; });
  await verb("lessons").click();
  await p.getByRole("button", { name: /^Keep the label quiet, lesson/ }).waitFor();
  await shot("8-lessons");
  await p.evaluate(() => { window.trial.canvasAnswer = { actions: ["list"], lost: true }; });
  await verb("collection").click();
  await p.getByText("WF-LIST").waitFor();
  await p.getByLabel("No entries to show").waitFor();
  await shot("9-unread");
  await p.evaluate(() => { window.trial.canvasAnswer = null; });
  await verb("lessons").click();
  await p.getByRole("button", { name: /^Keep the label quiet, lesson/ }).waitFor();
  await verb("collection").click();
  await p.getByRole("button", { name: /^Board,/ }).waitFor();
  assert.equal(await p.getByText("WF-LIST").count(), 0);
  // 7. Edit a sketch: source in the leaf, the result on the floor.
  await verb("edit a sketch").click();
  await p.getByLabel("Sketch source for synthesis").fill("<title>Scratch</title><body style=\"background:#0f151b;color:#e9edff;font:20px system-ui;padding:24px\"><button onclick=\"this.textContent='Pressed'\">Press</button>");
  const scratch = p.frameLocator('iframe[title="sketch editor"]');
  await scratch.getByRole("button", { name: "Press" }).click();
  await scratch.getByRole("button", { name: "Pressed" }).waitFor();
  await verb("restart preview").click();
  await scratch.getByRole("button", { name: "Press", exact: true }).waitFor();
  await verb("copy").click();
  await p.waitForFunction(() => /copied|WF-PREVIEW-COPY/.test(document.querySelector("output").textContent));
  // The mock host's toast line is not part of the star; clear it before going on.
  await p.evaluate(() => { document.querySelector("output").textContent = ""; });
  await shot("10-sketch-editor");
  // ui source is drawn live beside the editor while it is typed.
  const UI = ['$n = 1', 'Card("Scratch pad", [', '  Text("Scratch count " + $n),', '  Stepper($n, 0, 5, 1, label: "scratch"),', '  Button("Send it")', "])"].join("\n");
  const floor = p.getByLabel("sketch editor", { exact: true });
  await p.getByLabel("Sketch source for synthesis").fill(UI);
  await floor.getByText("Scratch count 1", { exact: true }).waitFor();
  assert.equal(await p.locator('iframe[title="sketch editor"]').count(), 0);
  assert.equal(await floor.getByText("Stepper($n", { exact: false }).count(), 0, "the floor draws the source, it does not print it");
  await floor.getByRole("button", { name: "increase scratch" }).click();
  await floor.getByText("Scratch count 2", { exact: true }).waitFor();
  // Typing goes on drawing with the values in hand.
  await p.getByLabel("Sketch source for synthesis").fill(UI.replace("Scratch pad", "Scratch sheet"));
  await floor.getByText("Scratch sheet", { exact: true }).waitFor();
  await floor.getByText("Scratch count 2", { exact: true }).waitFor();
  await shot("11-ui-editor");
  // A line that does not compile: the renderer says so, the last good drawing stays, the editor keeps what was typed.
  const BROKEN = UI.replace("Scratch pad", "Scratch sheet") + '\nText("half';
  await p.getByLabel("Sketch source for synthesis").fill(BROKEN);
  await floor.getByText("I kept the source.").waitFor();
  await floor.getByText("genui-spec", { exact: true }).waitFor();
  await floor.getByText(/^7:\d+ unterminated string/).waitFor();
  await floor.getByText("Scratch count 2", { exact: true }).waitFor();
  assert.equal(await p.getByLabel("Sketch source for synthesis").inputValue(), BROKEN);
  await shot("12-ui-editor-held");
  await p.getByLabel("Sketch source for synthesis").fill(UI);
  await floor.getByText("Scratch pad", { exact: true }).waitFor();
  assert.equal(await floor.getByText("I kept the source.").count(), 0);
  // Restart preview starts the drawing over; a send only says what it would send.
  await verb("restart preview").click();
  await floor.getByText("Scratch count 1", { exact: true }).waitFor();
  await floor.getByRole("button", { name: "Send it", exact: true }).click();
  await p.waitForFunction(() => document.querySelector("output").textContent === "Would send Send it");
  await p.evaluate(() => { document.querySelector("output").textContent = ""; });
  assert.equal(await narrowed(), false);
  await verb("personal library").click();
  await p.getByLabel("History example", { exact: true }).waitFor();
  assert.equal(await p.locator('iframe[title="sketch editor"]').count(), 0);
  await verb("edit a sketch").click();
  assert.match(await p.getByLabel("Sketch source for synthesis").inputValue(), /Scratch/);

  // 8. Settings: a switch saves as it turns; typed text waits, marked, and survives hiding the sheet.
  const sheet = p.getByRole("button", { name: "settings", exact: true });
  await sheet.click();
  await settle();
  await p.getByRole("switch", { name: "Web lookups" }).click();
  assert.equal(await p.evaluate(() => window.trial.values.webLookups), true);
  assert.equal(await p.getByRole("switch", { name: "Web lookups" }).getAttribute("aria-checked"), "true");
  assert.equal(await verb("save new sessions").isDisabled(), true);
  assert.equal(await verb("apply folder changes").isDisabled(), true);
  await p.getByLabel("Provider", { exact: true }).fill(" claude ");
  await p.getByLabel("Extra folders", { exact: true }).fill("~/dev/scratch, ~/notes");
  await p.getByLabel("Provider not saved").waitFor();
  await p.getByLabel("Extra folders not saved").waitFor();
  await shot("13-settings-unsaved");
  await sheet.click();
  await settle();
  assert.equal(await p.getByLabel("Provider", { exact: true }).count(), 0);
  await sheet.click();
  await settle();
  assert.equal(await p.getByLabel("Provider", { exact: true }).inputValue(), " claude ");
  assert.equal(await p.getByLabel("Extra folders", { exact: true }).inputValue(), "~/dev/scratch, ~/notes");
  assert.equal(await p.evaluate(() => window.trial.values.repairProvider), "codex");
  // A refused save says so and keeps what was typed.
  await p.evaluate(() => { window.trial.settings = { refuse: true }; });
  await verb("apply folder changes").click();
  await p.getByText("genui-settings").waitFor();
  assert.equal(await p.getByLabel("Extra folders", { exact: true }).inputValue(), "~/dev/scratch, ~/notes");
  await p.getByLabel("Extra folders not saved").waitFor();
  await shot("14-settings-refused");
  await p.evaluate(() => { window.trial.settings = {}; });
  await verb("apply folder changes").click();
  await p.waitForFunction(() => window.trial.values.extraFolders === "~/dev/scratch, ~/notes");
  assert.equal(await p.getByLabel("Extra folders not saved").count(), 0);
  assert.equal(await p.getByText("genui-settings").count(), 0);
  // Enter in a value saves it where it is.
  await p.getByLabel("Provider", { exact: true }).press("Enter");
  await p.waitForFunction(() => window.trial.values.repairProvider === "claude");
  assert.equal(await p.getByLabel("Provider", { exact: true }).inputValue(), "claude");
  assert.equal(await p.getByLabel("Provider not saved").count(), 0);
  // The limits hold the save back.
  await p.getByLabel("Provider", { exact: true }).fill("p".repeat(101));
  assert.equal(await verb("save new sessions").isDisabled(), true);
  await p.getByText("101 of 100").waitFor();
  const saves = () => p.evaluate(() => window.trial.settingsSaves.length);
  const before = await saves();
  await p.getByLabel("Provider", { exact: true }).press("Enter");
  await p.getByLabel("Provider", { exact: true }).fill("");
  assert.equal(await verb("save new sessions").isDisabled(), true);
  // What holds a value back is said beside it, and Enter leaves it as typed.
  await p.getByText("needs a name", { exact: true }).waitFor();
  await p.getByLabel("Provider not saved").waitFor();
  await p.getByLabel("Provider", { exact: true }).press("Enter");
  await p.waitForTimeout(150);
  assert.equal(await saves(), before, "a held value is not saved");
  await shot("15-settings-held");
  await p.getByLabel("Provider", { exact: true }).fill("claude");
  await p.getByLabel("Model", { exact: true }).fill("m".repeat(151));
  assert.equal(await verb("save new sessions").isDisabled(), true);
  await p.getByLabel("Model", { exact: true }).fill("fast");
  assert.equal(await verb("save new sessions").isDisabled(), false);
  await p.getByLabel("Model not saved").waitFor();
  await shot("16-settings");
  await p.getByLabel("Model", { exact: true }).press("Enter");
  await p.waitForFunction(() => window.trial.values.repairModel === "fast");
  assert.equal(await p.getByLabel("Model not saved").count(), 0);
  assert.equal(await verb("save new sessions").isDisabled(), true);
  // Loading and a host error have their words.
  await sheet.click();
  await p.evaluate(() => { window.trial.settings = { status: "loading" }; });
  await sheet.click();
  await p.getByText("Loading settings…").waitFor();
  await sheet.click();
  await p.evaluate(() => { window.trial.settings = { status: "error", error: "Settings are unavailable in this fixture." }; });
  await sheet.click();
  await p.getByText("Settings are unavailable in this fixture.").waitFor();
  await sheet.click();
  await p.evaluate(() => { window.trial.settings = null; });
  await sheet.click();
  assert.equal(await p.getByLabel("Model", { exact: true }).inputValue(), "fast");

  assert.deepEqual(errors, []);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
  await context.close();
  console.log(tag, "library and settings passed");
}
await browser.close();
