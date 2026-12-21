// Sample the actual app at a fixed clock, including an interrupted flyout.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const source = pathToFileURL(resolve(process.argv[2])).href;
const output = resolve(process.argv[3]);
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  for (const [label, width, height] of [
    ["phone", 390, 844],
    ["wide", 1360, 900],
  ]) {
    const page = await browser.newPage({
      offline: true,
      viewport: { width, height },
      hasTouch: label === "phone",
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(source);
    const core = page.getByTestId("spiral-core");
    await core.waitFor();
    await page.evaluate(() => document.fonts.ready);
    const paper = page.locator("canvas[data-phase]");
    const phase = () => paper.evaluate((el) => Number(el.dataset.phase));
    const pixels = () => paper.evaluate((el) => el.toDataURL());
    const shot = (name) =>
      page.screenshot({ path: resolve(output, label + "-" + name + ".png") });
    const epoch = 1800000000000;
    await page.clock.install({ time: epoch });
    await page.clock.pauseAt(epoch + 100);
    await shot("rest");
    const rest = await pixels();
    if (label === "phone") await page.touchscreen.tap(width / 2, height / 2);
    else await core.dispatchEvent("click");
    await page.clock.runFor(464);
    await shot("filled");
    await page.clock.runFor(208);
    assert.ok(Math.abs((await phase()) - 0.49) < 0.02);
    await shot("break");
    await page.keyboard.press("Escape");
    await page.clock.runFor(95);
    assert.ok((await phase()) < 0.45 && (await phase()) > 0.2);
    await core.dispatchEvent("click");
    await page.clock.runFor(590);
    assert.ok((await phase()) > 0.68);
    await shot("surge");
    await page.clock.runFor(600);
    assert.equal(await phase(), 1);
    await page.keyboard.press("Escape");
    await page.clock.runFor(670);
    assert.equal(await phase(), 0);
    assert.ok(rest === (await pixels()), "The same closed paper returns");
    assert.deepEqual(errors, []);
    console.log(
      label,
      "interrupted flyout, retry, surge and identical return passed",
    );
    await page.close();
  }
} finally {
  await browser.close();
}
