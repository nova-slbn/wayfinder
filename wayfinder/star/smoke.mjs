// One short pass over the star, by stable ids only: every point unfolds, shows
// something, and folds away again, at desktop and phone size. Also check
// labels and old links against the packaged registrations.   node wayfinder/star/smoke.mjs [preview.html]
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
const find = (d) => { if (!existsSync(d)) return; for (const e of readdirSync(d, { withFileTypes: true })) { const p = d + "/" + e.name; if (e.isDirectory()) { const r = find(p); if (r) return r; } else if (/^(headless_shell|chrome-headless-shell)$/.test(e.name)) return p; } };
const file = resolve(process.argv[2] ?? "dist/star/preview.html");
const POINTS = ["sketches", "workshop", "library", "journal", "maps"];
const browser = await chromium.launch({ executablePath: find(process.env.HOME + "/.cache/ms-playwright") || process.env.CHROME });
for (const [name, width, height] of [["desktop", 1280, 850], ["phone", 384, 832]]) {
  const p = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const id = (x) => p.getByTestId(x);
  const fits = async (at) => assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, at + " scrolls sideways");
  await p.goto("file://" + file + "?agent=1");
  await id("star-point-workshop").waitFor();
  p.setDefaultTimeout(8000);
  for (const point of POINTS) {
    const tag = id("star-point-" + point);
    assert.equal(await tag.locator("textPath").first().textContent(), point);
    assert.ok((await tag.getAttribute("aria-label")).startsWith(point + ","));
  }
  for (const point of POINTS) {
    await id("star-point-" + point).click();
    await p.waitForFunction((t) => document.querySelector(`[data-testid="star-point-${t}"]`)?.getAttribute("aria-expanded") === "true", point);
    await p.waitForFunction((t) => (document.querySelector(`[data-testid="star-leaf-${t}"]`)?.innerText ?? "").trim().length > 0, point);
    await id("star-work").waitFor();
    await fits(point);
  }
  await id("star-settings").click();
  await p.waitForFunction(() => (document.querySelector('[data-testid="star-settings-sheet"]')?.innerText ?? "").trim().length > 0);
  await id("star-settings").click();
  await id("star-fold").click();
  await p.waitForFunction(() => !document.querySelector('[data-testid^="star-point-"][aria-expanded="true"]'));
  await fits("closed");
  // Old screen IDs, command IDs and the slash command must still reach saved work.
  if (await p.evaluate(() => window.registration.packaged)) {
    assert.deepEqual(await p.evaluate(() => {
      const {screens,commands,slash,panels} = window.registration;
      const targets = [];
      const host = {openScreen: ({screenId}) => targets.push(screenId), openPanel: id => targets.push(id)};
      commands["open-gallery"].onSelect(host);
      commands["open-workspace-gallery"].onSelect(host);
      slash["wayfinder-library"].onSubmit(host);
      return [screens.line.title, screens.gallery.title, panels.gallery.title,
        commands["open-gallery"].title, commands["open-workspace-gallery"].title,
        slash["wayfinder-library"].description, targets];
    }), ["workshop", "personal library", "personal library", "wayfinder · open personal library",
      "wayfinder · open personal library in workspace", "Open the personal library", ["gallery","gallery","gallery"]]);
  }
  const button = name => p.getByRole("button", {name, exact:true});
  const screen = screenId => p.evaluate(screenId => window.openScreen({screenId}), screenId);
  await screen("gallery");
  await id("star-leaf-library").getByText("collection", {exact:true}).waitFor();
  await p.getByText("synthesis", {exact:true}).waitFor();
  await button("edit a sketch").click();
  await p.getByText(/UI components from the gallery/).waitFor();
  await p.getByLabel("Sketch source for synthesis").fill('Text("A sketch")');
  await p.getByText("A sketch", {exact:true}).waitFor();
  await screen("line");
  for (const label of ["trials","memos","versions","worlds","reports"])
    await button(label).first().waitFor();
  await button("memos").click();
  await p.getByLabel("No memos yet.").waitFor();
  await screen("wayfinder");
  await id("star-point-journal").click();
  await button("memories · 2").click();
  await p.getByText(/earlier build/).first().waitFor();
  await id("star-point-maps").click();
  await p.getByRole("button", {name:/^sleight · changing the output/}).click();
  await p.getByText("stations", {exact:true}).waitFor();
  assert.deepEqual(errors, []);
  await p.close();
  console.log(name, "smoke passed");
}
await browser.close();
