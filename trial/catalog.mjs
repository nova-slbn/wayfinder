import { chromium } from "playwright-core";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: ["--renderer-process-limit=3"],
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(2300);
  await page.goto(pathToFileURL("dist/trial.html").href + "#gallery");
  for (const width of [375, 1100]) {
    await page.setViewportSize({ width, height: 800 });
    if (width > 400) await page.getByText("light", { exact: true }).click();
    for (const name of [
      "Layout",
      "Content",
      "Media",
      "Data",
      "Inputs",
      "Widgets",
      "Project",
      "Dev",
      "Manage",
      "Evidence",
    ]) {
      await page.getByText(name, { exact: true }).first().click();
      await page.waitForTimeout(190);
      console.log(
        width,
        name,
        await page.getByText("edit in playground", { exact: true }).count(),
        await page.evaluate(() => document.documentElement.scrollWidth),
      );
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    }
  }
  console.log(errors.slice(0, 4));
  assert.equal(errors.length, 0);
} finally {
  await browser.close();
}
