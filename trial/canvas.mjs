// The strip under a reply: the canvas note, lines on the work, where a note
// goes, and the requests each verb sends. Their recorded requests are replayed
// against the real handler by trial/transport.mjs.
import { chromium } from "playwright-core";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const b = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ||
    process.env.CHROME ||
    process.env.HOME + "/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell",
  args: ["--no-sandbox"],
});
const out = process.env.OUT || "/tmp";
const url = (name) => pathToFileURL(resolve("dist/trial.html")).href + "#" + name;
try {
  for (const width of [360, 1120]) {
    const p = await b.newPage({ viewport: { width, height: width === 360 ? 740 : 850 } });
    p.setDefaultTimeout(2500);
    p.on("pageerror", (e) => console.error(e));
    await p.goto(url("estimate"));
    console.log(width);
    const shot = (name) => p.screenshot({ path: out + "/canvas-" + width + "-" + name + ".png", fullPage: false });
    const btn = (name) => p.getByRole("button", { name, exact: true }).last();
    const icon = btn("wayfinder");
    const strip = p.getByTestId("wayfinder-reply-strip");
    const slip = p.getByRole("dialog", { name: "canvas" });
    const note = slip.getByLabel("canvas note");
    const work = p.getByTestId("wayfinder-reply-work");
    // The strip's own verb reads "canvas" until a note is begun, then "resume canvas".
    const canvas = strip.getByRole("button", { name: /^(resume )?canvas$/ });
    const sent = (keep) => p.evaluate((k) => window.canvasCalls.filter((c) => !["capabilities", "list", "destinations"].includes(c.action)).filter((c) => !k || c.action === k), keep);

    await p.locator("#draft").fill("original draft");
    assert.equal(await p.getByRole("button", { name: "wayfinder", exact: true }).count(), 1);
    await icon.click();
    await canvas.click();
    await note.waitFor();
    await shot("open");
    // Opening, closing and reopening the canvas leaves the work exactly as it was.
    const initialPixels = await work.screenshot();
    await p.keyboard.press("Escape");
    await note.waitFor({ state: "hidden" });
    await canvas.press("Enter");
    await note.waitFor();
    assert.ok((await work.screenshot()).equals(initialPixels), "The work changed on reopening");
    // Taking the picture scrolled the work into view; bring the strip back to where a person leaves it.
    await strip.evaluate((n) => n.nextElementSibling?.scrollIntoView({ block: "nearest" }));

    // Each part of the reply has its own note.
    await slip.getByRole("button", { name: "close", exact: true }).click();
    await strip.getByRole("button", { name: "previous", exact: true }).click();
    await canvas.click();
    await note.fill("Text only");
    await slip.getByRole("button", { name: "close", exact: true }).click();
    await strip.getByRole("button", { name: "next", exact: true }).click();
    await canvas.click();
    assert.equal(await note.inputValue(), "");
    await note.fill("Keep this gesture");
    await slip.getByRole("button", { name: "canvas mode", exact: true }).click();
    await shot("travel");
    await slip.getByRole("button", { name: "leave canvas", exact: true }).click();
    await shot("reverse");
    await slip.getByRole("button", { name: "canvas mode", exact: true }).click();

    // A cancelled touch draws nothing; a movement across the work is kept with its moment.
    await slip.getByRole("button", { name: "movement", exact: true }).click();
    const layer = p.getByTestId("trace");
    await layer.waitFor();
    const box = await layer.boundingBox();
    const top = Math.max(box.y, 0), bottom = Math.min(box.y + box.height, p.viewportSize().height);
    const at = (fx, fy) => [box.x + box.width * fx, top + (bottom - top) * fy];
    await p.mouse.move(...at(0.16, 0.35));
    await p.mouse.down();
    await layer.dispatchEvent("pointercancel");
    await p.mouse.up();
    assert.equal(await slip.getByRole("button", { name: "undo", exact: true }).count(), 0);
    await p.mouse.down();
    await p.mouse.move(...at(0.76, 0.7), { steps: 12 });
    await p.mouse.up();
    await slip.getByRole("button", { name: "undo", exact: true }).waitFor();
    await slip.getByLabel("moment").fill("0:03–0:06");
    await p.waitForTimeout(200);
    await shot("draw");
    const hand = await slip.getByRole("button", { name: "movement", exact: true }).boundingBox();
    assert.ok(hand.y >= 0 && hand.y + hand.height <= p.viewportSize().height, "the tool in use stays in view");
    assert.ok(await slip.evaluate((n) => n.scrollWidth <= n.clientWidth + 1), "the slip holds its tools without a sideways scroll");

    // Closing keeps the note; nothing has been sent, and the composer is untouched.
    await p.keyboard.press("Escape");
    await note.waitFor({ state: "hidden" });
    await canvas.press("Enter");
    assert.equal(await note.inputValue(), "Keep this gesture");
    assert.equal(await p.locator("#draft").inputValue(), "original draft");
    assert.equal((await sent()).length, 0);
    await slip.getByRole("button", { name: "send to chat", exact: true }).click();
    await p.waitForFunction(() => window.canvasCalls.some((c) => c.action === "send"));
    const [request] = await sent("send");
    assert.ok(JSON.parse(request.mark.ink)[0].at(-1)[2] > 0);
    assert.ok(request.mark.gesture.includes("0:03"));
    assert.ok(request.mark.source.startsWith("reply estimate · 2 · "));

    // The whole reply can be kept in the library from the same strip.
    if (await slip.count()) await slip.getByRole("button", { name: "close", exact: true }).click();
    await strip.getByRole("button", { name: /sections ·/ }).click();
    await strip.getByRole("button", { name: "whole reply", exact: true }).click();
    await canvas.click();
    await slip.getByRole("button", { name: "more tools", exact: true }).click();
    await slip.getByRole("button", { name: "collect", exact: true }).click();
    await slip.getByRole("button", { name: "whole interaction", exact: true }).click();
    await p.waitForFunction(() => window.canvasCalls.some((c) => c.action === "keep"));
    assert.ok((await sent("keep"))[0].mark.selection.includes("Adjust the room size"));
    await shot("library");
    // Another version, and a repair session with its receipt.
    const reopen = async () => {
      await p.waitForTimeout(150);
      if (!(await slip.isVisible())) await canvas.click();
      await slip.waitFor();
    };
    const tool = async (name) => {
      await reopen();
      const verb = slip.getByRole("button", { name, exact: true });
      if (!(await verb.count())) await slip.getByRole("button", { name: "more tools", exact: true }).click();
      await verb.click();
    };
    await tool("researched redo");
    await p.waitForFunction(() => window.canvasCalls.some((c) => c.action === "redo"));
    await tool("wayfinder itself");
    await slip.getByRole("button", { name: "start repair session", exact: true }).click();
    await p.waitForFunction(() => window.canvasCalls.some((c) => c.action === "repair"));
    await reopen();
    await slip.getByRole("button", { name: "check repair", exact: true }).click();
    await slip.getByText(/Repair · checking/).waitFor();
    assert.deepEqual((await sent()).map((c) => c.action), ["send", "keep", "redo", "repair", "status"]);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    writeFileSync(out + "/canvas-" + width + "-requests.json", JSON.stringify(await p.evaluate(() => window.canvasCalls)));

    // A reply that stopped can still be drawn on.
    await p.goto(url("unfinished"));
    await p.reload();
    await icon.click();
    await canvas.click();
    await slip.getByRole("button", { name: "draw", exact: true }).click();
    await layer.waitFor();

    // In a sketch's own window the canvas opens over it, and Escape closes only the canvas.
    await p.goto(url("sketch"));
    await p.reload();
    await btn("expand").click();
    const room = p.getByTestId("wayfinder-sketch-window");
    await room.waitFor();
    const within = async (name) => {
      const verb = room.getByRole("button", { name, exact: true });
      for (let i = 0; i < 3 && !(await verb.isVisible()); i++) await room.getByRole("button", { name: /^more, / }).click();
      await verb.click();
    };
    await within("canvas");
    await note.fill("preserve this");
    await p.keyboard.press("Escape");
    await note.waitFor({ state: "hidden" });
    await room.waitFor();
    await within("versions");
    await p.waitForTimeout(200);
    await shot("expanded");

    // A recipient without photos says so, in the host's light theme too.
    await p.goto(url("estimate"));
    await p.reload();
    await p.evaluate(() => (window.noPhotos = true));
    await btn("light").click();
    await icon.click();
    await canvas.click();
    await slip.getByRole("button", { name: "more tools", exact: true }).click();
    await slip.getByText("No photo input").waitFor();
    assert.equal(await slip.getByRole("button", { name: "photo", exact: true }).count(), 0);
    await shot("light");
    await slip.getByRole("button", { name: "close", exact: true }).click();
    await strip.getByRole("button", { name: "mark", exact: true }).click();
    await p.getByRole("dialog", { name: "mark" }).waitFor();
    await shot("review");
    await p.close();
  }
} finally {
  await b.close();
}
