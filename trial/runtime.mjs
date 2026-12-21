import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  for (const width of [390, 1120]) {
    const p = await browser.newPage({
      viewport: { width, height: 800 },
      hasTouch: width === 390,
      reducedMotion: width === 390 ? "reduce" : "no-preference",
    });
    p.setDefaultTimeout(4500);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route(/^https?:/, (r) => {
      errors.push("network");
      return r.abort();
    });
    await p.goto(
      pathToFileURL(resolve(process.argv[2] || "dist/trial.html")).href +
        "#original",
    );
    const btn = p.frameLocator("iframe").first().locator("#counter");
    const click = () => (width === 390 ? btn.tap() : btn.click());
    assert.equal(await btn.textContent(), "closed");
    await click();
    assert.equal(await btn.textContent(), "open");
    await click();
    assert.equal(await btn.textContent(), "closed");
    assert.equal(await btn.evaluate(() => window.origin), "null");
    assert.deepEqual(errors, []);
    await p.getByLabel("example", { exact: true }).selectOption("sketch");
    await p.waitForFunction(() =>
      document.querySelector("iframe")?.srcdoc.includes("waterfall"),
    );
    const f = await p.locator("iframe").first().elementHandle();
    assert.equal(
      await (await f.contentFrame()).evaluate(() => typeof window.React),
      "undefined",
    );
    console.log(width, "reversal and plain sketch isolation passed");
    await p.close();
  }
} finally {
  await browser.close();
}
