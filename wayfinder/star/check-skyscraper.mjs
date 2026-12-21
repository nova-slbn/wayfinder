// Offline visual and interaction proof for the selected paper and centre mark.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const source = pathToFileURL(resolve(process.argv[2])).href;
const output = resolve(process.argv[3]);
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const errors = [];
const phase = (page, target) => page.waitForFunction(n =>
  Number(document.querySelector("canvas[data-phase]").dataset.phase) === n, target);
const canvasPhase = page => page.locator("canvas[data-phase]").evaluate(canvas => Number(canvas.dataset.phase));
const shot = (page, name) => page.screenshot({ path: resolve(output, name + ".png") });
try {
  // Sample the entire square inside the free end, including the joints
  // between turns. There should be no transparent slivers in the mark.
  const mark = await browser.newPage({ offline: true });
  const bytes = readFileSync(new URL("spiral.svg", source));
  const coverage = await mark.evaluate(async encoded => {
    const svg = new Image();
    svg.src = "data:image/svg+xml;base64," + encoded;
    await svg.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 340;
    const g = canvas.getContext("2d");
    g.drawImage(svg, 0, 0, 340, 340);
    const {data} = g.getImageData(1, 41, 338, 298);
    const alpha = (x,y) => g.getImageData(x,y,1,1).data[3];
    return {
      holes: data.filter((value, i) => i % 4 === 3 && value !== 255).length,
      tail: alpha(335,12), left: alpha(4,12), aboveFirstTurn: alpha(170,12), opposite: alpha(4,328)
    };
  }, bytes.toString("base64"));
  assert.deepEqual(coverage, {holes:0,tail:255,left:0,aboveFirstTurn:0,opposite:255});
  await mark.close();
  for (const [label, width, height, reducedMotion] of [
    ["wide", 1360, 900, "no-preference"], ["phone", 390, 844, "reduce"],
  ]) {
    const page = await browser.newPage({ offline: true, viewport: { width, height }, reducedMotion });
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(source);
    await page.getByTestId("spiral-core").waitFor();
    await page.evaluate(() => document.fonts.ready);
    await shot(page, label + "-closed");
    for (const point of ["workshop", "maps", "sketches", "journal", "library"]) {
      const button = page.getByTestId("star-point-" + point);
      await button.press("Enter");
      await phase(page, 1);
      assert.equal(await button.getAttribute("aria-expanded"), "true");
      await shot(page, label + "-" + point);
      await page.keyboard.press("Escape");
      await phase(page, 0);
    }
    assert.equal(await page.getByTestId("star-settings").count(),0);
    await page.getByTestId("spiral-core").press("Enter");
    await phase(page,1);
    await page.getByTestId("star-settings").click();
    await page.getByTestId("star-settings-sheet").waitFor();
    await shot(page, label + "-settings");
    await page.getByTestId("star-settings").click();
    await page.getByTestId("star-settings-sheet").waitFor({ state: "detached" });
    await page.getByTestId("star-fold").click();
    await phase(page,0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), true);
    if (label === "wide") {
      await page.getByTestId("spiral-core").press("Enter");
      await page.waitForFunction(() => {
        const d = Number(document.querySelector("canvas[data-phase]").dataset.phase);
        return d > 0.18 && d < 0.5;
      });
      await page.keyboard.press("Escape");
      await phase(page, 0);
      await page.evaluate(() => document.activeElement?.blur());

      const epoch = 1800000000000;
      await page.clock.install({ time: epoch });
      await page.clock.pauseAt(epoch + 100);
      await page.getByTestId("spiral-core").dispatchEvent("click");
      await page.clock.runFor(365);
      assert.ok(await canvasPhase(page) > 0.22 && await canvasPhase(page) < 0.32);
      await shot(page, "wide-charge");
      await page.clock.runFor(335);
      assert.ok(await canvasPhase(page) > 0.47 && await canvasPhase(page) < 0.55);
      await shot(page, "wide-rupture");
    }
    await page.close();
    console.log(label + " · five destinations, settings, keyboard and return verified");
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
