// Walk the journal and maps journeys in a built preview.
// node wayfinder/star/preview.mjs dist/star/journal.html && node wayfinder/star/check-journal.mjs [preview.html] [shots dir]
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { readdirSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
const find = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = d + "/" + e.name; if (e.isDirectory()) { const r = find(p); if (r) return r; } else if (/^(headless_shell|chrome-headless-shell)$/.test(e.name)) return p; } };
const file = resolve(process.argv[2] ?? "dist/star/journal.html"), shots = resolve(process.argv[3] ?? "dist/star");
mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME || find(process.env.HOME + "/.cache/ms-playwright") });
const TEXT = "B lands a hair early at −10. Check whether the reading rounds before it draws.";
for (const [tag, width, height, reducedMotion] of [["wide", 1280, 850, "no-preference"], ["phone", 384, 832, "reduce"]]) {
  const p = await browser.newPage({ viewport: { width, height }, reducedMotion, deviceScaleFactor: tag === "phone" ? 2 : 1 });
  p.setDefaultTimeout(8000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const shot = (name) => p.screenshot({ path: `${shots}/journal-${tag}-${name}.png` });
  const tagOf = (name) => p.getByRole("button", { name: new RegExp("^" + name + ",") });
  const verb = (name) => p.getByRole("button", { name, exact: true });
  const settle = () => p.waitForTimeout(450);
  const chosen = async (name) => (await verb(name).evaluateAll((all) => all.some((el) => el.getAttribute("aria-pressed") === "true"))) ? "true" : "false";
  const pull = async (name) => { if ((await tagOf(name).getAttribute("aria-expanded")) !== "true") await tagOf(name).click(), await settle(); };
  const calls = () => p.evaluate(() => window.asked.map((c) => c.op + (c.id ? ":" + c.id : "")));
  await p.goto("file://" + file + "?agent=1");
  await tagOf("journal").waitFor();
  await p.evaluate(() => document.fonts.ready);
  // Count every request and give the mock conversation a draft to add to.
  await p.evaluate(() => {
    window.asked = [];
    const area = document.createElement("textarea");
    area.id = "draft";
    area.style.cssText = "position:fixed;left:-999px";
    document.body.append(area);
    const first = window.trial.evidence;
    window.trial.evidence = (input) => { window.asked.push(input); return (window.answer ?? first ?? window.trial.sampleEvidence)(input); };
  });
  // Closed, each point states its one fact.
  await p.waitForFunction(() => /4 entries/.test(document.querySelector('[aria-label^="journal,"]')?.getAttribute("aria-label") ?? ""));
  assert.match(await tagOf("maps").getAttribute("aria-label"), /3 maps/);

  // ---- journal: the reading, then a page pinned on the floor
  await pull("journal");
  await p.getByText("A stays on the beat after moving B. The earlier three notes did not move.").waitFor();
  await p.getByText("entries · 4").waitFor();
  const texts = await p.getByText(/Sleeve replay|A stays on the beat/).allInnerTexts();
  assert.match(texts[0], /A stays on the beat/, "newest entry first");
  await p.getByText("What happened next?").waitFor();
  // Reading alone leaves the floor to other work; a page takes it when one is begun.
  assert.equal(await verb("conversation").count(), 0);
  await verb("new entry").click();
  await verb("conversation").waitFor();
  await p.getByText("choose an area to write in").waitFor();
  await shot("1-reading");
  await verb("memories · 2").click();
  await p.getByText(/sketches · experience · .* · earlier build/).waitFor();
  assert.equal(await p.getByText("A stays on the beat after moving B. The earlier three notes did not move.").count(), 0);
  await verb("entries · 4").click();
  // Follow up on the newest entry: a retest, linked to it.
  await verb("retest").click();
  await p.getByLabel("Private entry").waitFor();
  await p.getByText("Continuing A stays on the beat after moving B. The earlier three notes did not move.").waitFor();
  assert.equal(await chosen("retest"), "true");
  assert.match(await tagOf("journal").getAttribute("aria-label"), /draft pinned/);
  await verb("discard draft").click();
  assert.equal(await p.getByLabel("Private entry").inputValue(), "");
  assert.match(await tagOf("journal").getAttribute("aria-label"), /4 entries/);
  // A fresh page in another area and kind.
  await verb("sketches").click();
  await verb("friction").click();
  await p.getByLabel("Private entry").fill(TEXT + "\n\n" + "More detail on a later line.\n".repeat(12));
  await p.getByLabel("Evidence and setting").fill("sleight · last note · round 2");
  assert.equal(await verb("maps").isDisabled(), true, "a pinned draft keeps its area");
  assert.equal(await verb("continue").first().isDisabled(), true);
  // The page is whatever scrolls around the entry on the floor.
  const page = { evaluate: (f, arg) => p.evaluate(([f, arg]) => {
    let el = document.querySelector("textarea[aria-label='Private entry']");
    while (el && !/auto|scroll/.test(getComputedStyle(el.parentElement).overflowY)) el = el.parentElement;
    return new Function("el", "arg", "return (" + f + ")(el, arg)")(el.parentElement, arg);
  }, [f.toString(), arg]) };
  await page.evaluate((el) => { el.scrollTop = 60; });
  await p.waitForTimeout(200);
  const scrolled = await page.evaluate((el) => el.scrollTop);
  assert.ok(scrolled > 0, "the page scrolls");
  await shot("2-pinned");
  const same = async (why) => {
    await p.getByLabel("Private entry").waitFor();
    assert.equal(await p.getByLabel("Private entry").inputValue(), TEXT + "\n\n" + "More detail on a later line.\n".repeat(12), why);
    assert.equal(await p.getByLabel("Evidence and setting").inputValue(), "sleight · last note · round 2", why);
    assert.equal(await chosen("friction"), "true", why);
    assert.equal(await page.evaluate((el) => el.scrollTop), scrolled, why + ": scroll");
  };
  // Fold right down and reopen.
  const before = (await calls()).filter((c) => c.endsWith(":daily")).length;
  await verb("fold").click();
  await settle();
  assert.equal(await tagOf("journal").getAttribute("aria-expanded"), "false");
  await shot("2b-folded");
  assert.match(await tagOf("journal").getAttribute("aria-label"), /draft pinned/);
  await pull("journal");
  await same("after folding");
  // Move around the star: a map takes the floor, then the journal returns.
  await pull("maps");
  await p.getByRole("button", { name: /^wayfinder · journal/ }).click();
  await p.frameLocator('iframe[data-testid="wayfinder-route"]').locator("#jump-record").waitFor();
  assert.equal(await p.getByLabel("Private entry").count(), 0, "the map has the floor");
  assert.match(await tagOf("journal").getAttribute("aria-label"), /draft pinned/);
  await shot("3-elsewhere");
  await verb("all maps").click();
  await p.getByRole("button", { name: /^wayfinder · journal/ }).waitFor();
  await pull("journal");
  await same("after another point took the floor");
  assert.equal((await calls()).filter((c) => c.endsWith(":daily")).length, before, "a pinned draft is not read over on return");
  // A map that moved on is refused, and the draft is kept.
  await p.evaluate(() => { window.answer = async () => ({ kind: "changed" }); });
  await verb("save privately").click();
  await p.getByText("wayfinder-map-changed").waitFor();
  await same("after a refusal");
  await shot("4-refused");
  await p.evaluate(() => { window.answer = undefined; });
  await verb("save privately").click();
  await p.getByText("saved privately").waitFor();
  assert.equal(await p.getByText("wayfinder-map-changed").count(), 0);
  const record = await p.evaluate(() => JSON.parse(JSON.stringify(window.asked.filter((c) => c.op === "record").at(-1))));
  assert.deepEqual({ ...record, entry: { ...record.entry, text: "" } }, { op: "record", id: "daily", station: "sketches", basis: "d".repeat(64), entry: { kind: "friction", text: "", context: "sleight · last note · round 2" } });
  assert.match(await tagOf("journal").getAttribute("aria-label"), /5 entries/);
  await p.getByText("entries · 5").waitFor();
  assert.equal(await verb("discard draft").count(), 0);
  // Saving sent nothing. A preview is a third, separate step, and inserting re-reads first.
  assert.equal(await p.locator("#draft").inputValue(), "");
  await verb("preview for conversation").last().click();
  await p.getByText("for conversation · fixture").waitFor();
  await shot("5-preview");
  assert.equal(await p.locator("#draft").inputValue(), "");
  // The journal changed underneath: the insert is held back.
  await p.evaluate(() => { window.answer = async () => ({ kind: "unavailable" }); });
  await verb("add to conversation draft").click();
  await p.getByText("wayfinder-map-read").waitFor();
  assert.equal(await p.locator("#draft").inputValue(), "");
  await p.evaluate(() => { window.answer = undefined; });
  await verb("refresh").click();
  await p.waitForFunction(() => !document.body.innerText.includes("wayfinder-map-read"));
  await verb("preview for conversation").first().click();
  const reads = (await calls()).filter((c) => c === "read:daily").length;
  await verb("add to conversation draft").click();
  await p.waitForFunction(() => document.querySelector("#draft").value.includes("wayfinder map show daily sketches"));
  assert.equal((await calls()).filter((c) => c === "read:daily").length, reads + 1, "read again before inserting");
  assert.match(await p.locator("#draft").inputValue(), /^journal \/ sketches\n/);
  await verb("close preview").click();
  assert.equal(await p.getByText("for conversation · fixture").count(), 0);

  // ---- maps: the list, a map on the floor, stations in the leaf
  await pull("maps");
  await p.getByRole("button", { name: /^sleight · changing the output/ }).waitFor();
  await p.getByText("4c89f0305d1a · current · trial sample-case").waitFor();
  await p.getByText("bc14d13af8df · different revision").waitFor();
  await p.getByText("bc14d13af8df · archived").waitFor();
  await shot("6-maps");
  await p.getByRole("button", { name: /^sleight · changing the output/ }).click();
  const map = p.frameLocator('iframe[data-testid="wayfinder-route"]');
  await map.locator("#jump-scan").waitFor();
  await p.getByText("current · 4c89f0305d1a · at import · ready · agent fixture · sample-case · round 2").waitFor();
  // The leaf names a station and the map follows.
  await p.getByRole("button", { name: "Look for players", exact: true }).click();
  await map.locator("dialog[open] h1", { hasText: "Look for players" }).waitFor();
  await p.getByText("Can the same process be requested again?").waitFor();
  assert.equal(await p.getByText("A pending process is skipped.", { exact: false }).count(), 0, "the explanation waits to be asked for");
  await verb("show explanation").click();
  await p.getByText("A pending process is skipped.", { exact: false }).waitFor();
  await map.getByText("A pending process is skipped.", { exact: false }).waitFor();
  await p.getByText("Eligibility does not establish", { exact: false }).waitFor();
  await p.getByText("src/sleight/windows_tap.py · watcher.request · 958-965").waitFor();
  await shot("7-station");
  // A mark can be drawn on the map: the map hands over its own picture, and the slip opens clear of it.
  await verb("draw").click();
  const board = p.locator('canvas[aria-label="Draw on this view"][data-ready="true"]');
  await board.waitFor();
  assert.ok((await board.evaluate((c) => c.width)) > 200, "the map handed over a picture of itself");
  const sheet = await board.boundingBox();
  await p.mouse.move(sheet.x + sheet.width * 0.3, sheet.y + sheet.height * 0.3);
  await p.mouse.down();
  await p.mouse.move(sheet.x + sheet.width * 0.6, sheet.y + sheet.height * 0.5, { steps: 5 });
  await p.mouse.up();
  await shot("7b-draw-on-map");
  await verb("keep drawing").click();
  const slip = p.getByRole("dialog", { name: "mark" });
  await slip.getByLabel("Drawing").waitFor();
  await p.getByText(/^maps · private$/).waitFor();
  await p.waitForTimeout(450);
  const over = await slip.boundingBox(), work = await p.locator('iframe[data-testid="wayfinder-route"]').boundingBox();
  assert.ok(over.x >= work.x + work.width || over.x + over.width <= work.x || over.y >= work.y + work.height || over.y + over.height <= work.y, "the mark slip leaves the map uncovered");
  await shot("7c-map-mark");
  await slip.getByRole("button", { name: "discard mark", exact: true }).click();
  await verb("source").click();
  await map.locator("dialog pre").first().waitFor();
  assert.match(await map.locator("dialog pre").first().innerText(), /self\.pending/);
  // The map names a station and the leaf follows.
  await map.locator("#back").click();
  await map.locator("#back").click();
  await map.locator("#jump-check").click();
  await p.getByText("Check the reset · explanation", { exact: false }).or(p.getByText("system · explanation")).first().waitFor();
  await p.getByText("The regression test starts with two pending processes.", { exact: false }).waitFor();
  // Flag the station privately; the draft holds the map open.
  await verb("flag in journal").click();
  await verb("challenge").click();
  await p.getByLabel("Private entry").last().fill("The fake watcher opens no device.");
  assert.equal(await verb("all maps").isDisabled(), true);
  assert.equal(await verb("inspect trial").isDisabled(), true);
  assert.match(await tagOf("maps").getAttribute("aria-label"), /draft pinned/);
  await shot("8-flag");
  await verb("save privately").last().click();
  await p.waitForFunction(() => window.asked.some((c) => c.op === "record" && c.id === "sleight"));
  const flagged = await p.evaluate(() => JSON.parse(JSON.stringify(window.asked.filter((c) => c.op === "record").at(-1))));
  assert.deepEqual(flagged, { op: "record", id: "sleight", station: "check", basis: "a".repeat(64), entry: { kind: "challenge", text: "The fake watcher opens no device.", context: "method" } });
  await p.getByText("entries · 2").waitFor();
  // Leave for the list and come back: the station is remembered for this map.
  await verb("all maps").click();
  await p.getByRole("button", { name: /^wayfinder · delivery/ }).click();
  await map.locator("#jump-chat").waitFor();
  assert.equal(await p.getByText("system · explanation").count(), 0);
  await verb("all maps").click();
  await p.getByRole("button", { name: /^sleight · changing the output/ }).click();
  await map.locator("dialog[open] h1", { hasText: "Check the reset" }).waitFor();
  await p.getByText("The regression test starts with two pending processes.", { exact: false }).waitFor();
  await shot("9-returned");
  // The trial behind the map opens in the workshop.
  await verb("inspect trial").click();
  await settle();
  assert.equal(await tagOf("workshop").getAttribute("aria-expanded"), "true");
  assert.deepEqual(errors, []);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
  await p.close();
  console.log(tag, "journal and maps journeys passed");
}
await browser.close();
