import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { mkdirSync } from "node:fs";
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: ["--renderer-process-limit=3"],
});
const base = process.argv[2] || "trial";
const dir = process.env.EVIDENCE || "dist/check";
mkdirSync(dir, { recursive: true });
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  reducedMotion: "reduce",
});
const errors = [];
page.on("pageerror", (e) => {
  if (e.message !== "broken") errors.push(e.message);
});
page.setDefaultTimeout(3400);
const at = (name) => page.getByText(name, { exact: true }).first();
const tap = async (name) => at(name).tap();
const show = async (name) => {
  await page.selectOption("select", name);
  await page.waitForTimeout(150);
};
const shot = async (name) => {
  await page.waitForTimeout(140);
  await page.screenshot({ path: dir + "/" + base + "-" + name + ".png" });
};
// A sketch put beside another keeps both frames; only the ones in view are counted.
const frame = (i = 0) => page.frameLocator("iframe:visible").nth(i);
// A narrow strip shows its verbs a few at a time.
const press = async (name) => {
  const verb = page.getByRole("dialog").getByRole("button", { name, exact: true });
  for (let i = 0; i < 3 && !(await verb.isVisible()); i++) await page.getByRole("button", { name: /^more, / }).tap();
  await verb.tap();
};
const fail = page.locator("nav input");
const output = async (i = 0) => frame(i).locator("output").innerText();
const wide = async (width = 1152) => page.setViewportSize({ width, height: 860 });
try {
  await page.goto(pathToFileURL("dist/" + base + ".html").href);
  await shot("estimate");
  if (base === "start") {
    await show("sketch");
    await frame().locator("#next").tap();
    await tap("Expand preview");
    console.log("baseline after expand", await output());
    await wide();
    await tap("Find recent versions");
    await tap("Choose comparison");
    await shot("pair");
  } else {
    const number = page.locator("article input").first();
    await number.fill("20");
    await number.press("Enter");
    await at("$580").waitFor();
    await number.press("ArrowUp");
    assert.equal(await number.inputValue(), "21");
    await page.getByLabel("increase Seats").tap();
    assert.equal(await number.inputValue(), "22");
    const track = page.locator("[aria-valuenow]").first();
    const b = await track.boundingBox();
    await page.touchscreen.tap(b.x + b.width * 0.5, b.y + 18);
    assert.equal(await number.inputValue(), "26");
    await page.mouse.move(b.x + 2, b.y + 25);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width - 1, b.y + 25, { steps: 6 });
    await page.mouse.up();
    assert.equal(await number.inputValue(), "50");
    await tap("Basic");
    await tap("include equipment");
    await fail.check();
    await tap("send estimate");
    await page.getByText(/genui-reply/).waitFor();
    await shot("failure");
    await fail.uncheck();
    await tap("send estimate");
    await page.locator("output").filter({ hasText: "Include equipment" }).waitFor();
    await show("form");
    await page.locator("article input").fill("Slow Riot");
    await show("estimate");
    await show("form");
    assert.equal(await page.locator("article input").inputValue(), "Slow Riot");
    await show("reference");
    await page.getByLabel("increase Seats").click();
    await shot("reference");
    await tap("return to 12");
    assert.equal(await number.inputValue(), "12");
    await show("trend");
    await tap("previous");
    await at("Sat").waitFor();
    await shot("trend");
    await tap("all values");
    await at("hide values").waitFor();
    // The library is the star, opened on its library point.
    await show("gallery");
    const library = page.getByRole("button", { name: /^library,/ });
    await library.waitFor();
    await page.waitForTimeout(500);
    assert.equal(await library.getAttribute("aria-expanded"), "true");
    await shot("gallery");
    await tap("edit a sketch");
    const editor = page.getByLabel("Sketch source for synthesis");
    await editor.fill("<title>Slider</title><button>sketched here</button>");
    await at("sketch editor").waitFor();
    await frame().getByText("sketched here").waitFor();
    await tap("restart preview");
    await frame().getByText("sketched here").waitFor();
    await shot("playground");
    await tap("personal library");
    await show("settings");
    await page.locator("article input").first().click();
    await show("attachment");
    assert.equal(page.frames().length, 1);
    await fail.check();
    await tap("preview HTML");
    await tap("retry file");
    await fail.uncheck();
    await tap("retry file");
    assert.equal(await output(), "1 / 5");
    await show("unfinished");
    assert.equal(page.frames().length, 1);
    await tap("source");
    await show("recovery");
    await tap("retry preview");
    await tap("expand");
    await tap("versions");
    await tap("edit copy");
    await page.getByLabel("sketch source").fill("<h1>Recovered</h1>");
    await tap("try as B");
    await frame().getByText("Recovered").waitFor();
    await tap("back");
    await show("sketch");
    await frame().locator("#next").tap();
    await page.waitForTimeout(60);
    await tap("expand");
    assert.equal(await output(), "2 / 5");
    await tap("back");
    await fail.check();
    await tap("expand");
    await tap("versions");
    await tap("compare");
    await page.getByText(/WF-PREVIEW-HISTORY/).waitFor();
    await fail.evaluate((n) => n.click());
    await tap("retry");
    await tap("1 · wide fan");
    assert.equal(await output(), "1 / 5");
    await frame().locator("#next").tap();
    await frame().locator("#next").tap();
    await tap("A · waterfall");
    assert.equal(await output(), "2 / 5");
    await tap("B · wide fan");
    assert.equal(await output(), "3 / 5");
    await shot("phone");
    await wide(719);
    await page.waitForTimeout(120);
    assert.equal(await page.locator("iframe:visible").count(), 1);
    await wide(720);
    await page.waitForTimeout(120);
    assert.equal(await page.locator("iframe:visible").count(), 2);
    await wide();
    await shot("pair");
    assert.equal(await output(0), "2 / 5");
    assert.equal(await output(1), "3 / 5");
    // The strip gives the versions verbs back before it offers where the sketch goes.
    await press("versions");
    const download = page.waitForEvent("download");
    await press("export HTML");
    await (await download).saveAs(dir + "/export.html");
    await press("continue in draft");
    assert.match(await page.locator("#draft").inputValue(), /wide fan/);
    await tap("expand");
    await at("B · wide fan").waitFor();
    await page.keyboard.press("Escape");
    await at("expand").waitFor();
    const choices = await page.locator("option").allTextContents();
    if (process.env.PRIVATE_TRIAL) {
      assert.ok(choices.includes("original"));
      assert.ok(choices.includes("conversation"));
    }
    if (choices.includes("original")) {
      await wide(390);
      await show("original");
      await frame().locator("body").waitFor();
      // The owner's own sketch has five views; the packaged fixture is a single counter.
      if (await frame().locator("#sets button").count()) {
        for (let i = 0; i < 5; i++) {
          await frame().locator("#sets button").nth(i).tap();
          assert.equal(await frame().locator("#sets button").nth(i).getAttribute("aria-pressed"), "true");
        }
        await frame().locator("#opts button").last().tap();
        assert.equal(await frame().locator("#opts button").last().getAttribute("aria-pressed"), "true");
        console.log("five original views selected and last option switched");
      } else {
        await frame().locator("#counter").tap();
        assert.equal(await frame().locator("#counter").textContent(), "open");
        console.log("fixture sketch answered a tap");
      }
      await tap("expand");
      await tap("zoom");
      await tap("fit");
      await tap("back");
    }
    if (choices.includes("conversation")) {
      await wide(390);
      await show("conversation");
      await number.fill("16");
      await number.press("Enter");
      await at("$464").waitFor();
      await tap("choose room");
      await at("you · 16 listeners").waitFor();
      await page.reload();
      await at("you · 16 listeners").waitFor();
      await frame().locator("#next").tap();
      await shot("conversation");
      await tap("expand");
      await tap("versions");
      await tap("compare");
      await tap("1 · wide fan");
      await press("versions");
      await press("continue in draft");
      assert.match(await page.locator("#draft").inputValue(), /wide fan/);
      console.log("room selection, reload, scripted next reply and second draft");
      await wide();
    }
    await wide();
    await show("stream");
    await page.waitForTimeout(1600);
    await shot("stream");
    await at("send estimate").waitFor({ timeout: 8000 });
    await tap("light");
    await shot("wide");
    await page.goto(pathToFileURL(dir + "/export.html").href);
    assert.equal(await page.locator("iframe").getAttribute("sandbox"), "allow-scripts");
    await frame().locator("#next").click();
    assert.equal(await output(), "2 / 5");
    assert.deepEqual(errors, []);
    console.log("trial ok");
  }
} catch (e) {
  await shot("stopped");
  console.log(errors, (await page.locator("body").innerText()).slice(-460));
  throw e;
} finally {
  await browser.close();
}
