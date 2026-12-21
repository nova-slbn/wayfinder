// Browser smoke check for the same sandbox document that the proof row creates.
// Run with Node 24+, playwright-core, and Chromium. See TRIAL.md.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { liveDocument } from "../../client/live-document.ts";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
try {
  const page = await browser.newPage();
  await page.setContent('<iframe sandbox="allow-scripts" title="Proof"></iframe>');
  await page.evaluate(() => {
    window.events = [];
    window.addEventListener("message", event => window.events.push(event.data));
  });
  const frame = page.frameLocator('iframe[title="Proof"]').frameLocator('iframe[title="Running trial app"]');
  await page.locator("iframe").evaluate((el, html) => { el.srcdoc = html; },
    liveDocument('<button id="day" onclick="this.textContent=\'Tuesday\'">Monday</button>'));
  const send = data => page.locator("iframe").evaluate((el, cmd) => el.contentWindow.postMessage(cmd, "*"), data);
  const next = kind => page.waitForFunction(kind => window.events.find(event => event.proofEvent === kind), kind);
  await frame.getByRole("button", { name: "Monday" }).click();
  const button = frame.getByRole("button", { name: "Tuesday" });
  await send({ action: "pick", mode: "comment" });
  await next("picking");
  await button.click();
  const pin = await (await next("pointed")).jsonValue();
  assert.ok(pin.x > 0 && pin.x < 1 && pin.y > 0 && pin.y < 1);
  await page.evaluate(() => { window.events = []; });
  await send({ action: "pick" });
  await next("picking");
  await button.press("Enter");
  assert.equal((await (await next("selected")).jsonValue()).name, "#day");
  await send({ action: "apply", property: "text", value: "Rest day" });
  await frame.getByRole("button", { name: "Rest day" }).waitFor();
  await send({ action: "capture" });
  const capture = await (await next("captured")).jsonValue();
  assert.match(capture.changes, /Tuesday → Rest day/);
  assert.notEqual(capture.before, capture.png);
  for (const image of [capture.before, capture.png]) {
    assert.equal(Buffer.from(image, "base64").readUInt32BE(), 0x89504e47);
  }
  await send({ action: "compare", show: true });
  await frame.locator("[data-assembly-comparison]").waitFor();
  await send({ action: "compare", show: false });
  await frame.locator("[data-assembly-comparison]").waitFor({ state: "detached" });
  const edited = frame.getByRole("button", { name: "Rest day" });
  const originalPadding = await edited.evaluate(el => getComputedStyle(el).paddingLeft);
  await send({ action: "spacing-start" });
  await send({ action: "spacing-move", value: 24 });
  await send({ action: "spacing-end", value: 28 });
  await frame.locator('button[style*="28px"]').waitFor();
  await send({ action: "undo" });
  await frame.locator('button[style*="28px"]').waitFor({ state: "detached" });
  assert.equal(await edited.evaluate(el => getComputedStyle(el).paddingLeft), originalPadding);
  await send({ action: "undo" });
  await button.waitFor();
  console.log("Passed app input, keyboard selection, before and after capture, and undo.");
} finally {
  await browser.close();
}
