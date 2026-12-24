// npm exec supplies a pinned Playwright CLI. Resolve its package from that CLI,
// so setup works equally from a checkout and from the installed plugin.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { delimiter, join } from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { liveDocument } from "../../client/live-document.ts";

const [file, instructions] = process.argv.slice(2);
const check = JSON.parse(instructions);
const find = name => (process.env.PATH || "").split(delimiter).map(dir => join(dir, name)).find(existsSync);
const cli = realpathSync(find("playwright-core"));
const { chromium } = createRequire(cli)("playwright-core");
const executablePath = process.env.WORKSHOP_CHROMIUM ||
  ["google-chrome-stable", "google-chrome", "chromium", "chromium-browser"].map(find).find(Boolean);
if (!executablePath && !existsSync(chromium.executablePath()))
  execFileSync(process.execPath, [cli, "install", "chromium"], { stdio: "inherit" });
const browser = await chromium.launch({ executablePath: executablePath || chromium.executablePath(), chromiumSandbox: true });
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 }, serviceWorkers: "block" });
  await page.route(/^https?:/i, route => route.abort());
  const failures = [];
  const blocked = new Promise((_, reject) => {
    page.on("requestfailed", request => {
      if (/^https?:/.test(request.url())) reject(new Error("The trial requests an external resource: " + new URL(request.url()).pathname));
    });
  });
  // A blocked dependency may arrive while the frame is being mounted.
  blocked.catch(() => {});
  page.on("pageerror", error => failures.push(error.message));
  page.on("console", msg => {
    if (msg.type() === "error" && /content security policy|refused to (load|connect|execute)/i.test(msg.text()))
      failures.push(msg.text().slice(0, 250));
  });
  const viewer = "https://workshop.invalid/trial";
  await page.route(viewer, route => route.fulfill({ contentType: "text/html",
    body: '<iframe sandbox="allow-scripts" title="Live proof"></iframe>' }));
  await page.goto(viewer);
  await page.locator("iframe").evaluate((el, doc) => { el.srcdoc = doc; }, liveDocument(readFileSync(file, "utf8")));
  const app = page.frameLocator('iframe[title="Live proof"]').frameLocator('iframe[title="Running trial app"]');
  const ready = app.locator(check.ready ?? 'body :visible:not(script):not(style)').first();
  await Promise.race([ready.waitFor({ state: "visible", timeout: 240000 }), blocked]);
  if (check.click) {
    await app.locator(check.click).click({ timeout: 15000 });
    await app.locator(check.expect).waitFor({ state: "visible", timeout: 15000 });
  }
  await app.locator("body").evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))).catch(() => {});
  if (failures.length) throw new Error(failures[0]);
  console.log(check.click ? "Trial interaction passed in the workshop viewer." : "Trial opened in the workshop viewer.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
