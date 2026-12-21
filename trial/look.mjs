import { chromium } from "playwright-core";
import { pathToFileURL } from "node:url";
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: ["--disable-dev-shm-usage", "--renderer-process-limit=3"],
});
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
page.on("pageerror", (e) => console.log(e.message, e.stack?.slice(0, 220)));
page.on("console", (m) => {
  if (m.type() === "error") console.log(m.text().slice(0, 150));
});
page.setDefaultTimeout(1800);
for (const name of process.argv.slice(3)) {
  await page.goto(pathToFileURL("dist/" + process.argv[2] + ".html") + "#" + name);
  await page.reload();
  await page.waitForTimeout(280);
  console.log(name, (await page.locator("body").innerText()).slice(0, 200), page.frames().length);
  await page.screenshot({ path: "/tmp/" + process.argv[2] + name + ".png" });
}
await browser.close();
