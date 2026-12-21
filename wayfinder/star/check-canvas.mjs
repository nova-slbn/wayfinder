// Walk the canvas and mark journeys in the strip harness.
// node wayfinder/star/check-canvas.mjs [canvas.html] [shots dir]
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { readdirSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
const find = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = d + "/" + e.name; if (e.isDirectory()) { const r = find(p); if (r) return r; } else if (/^(headless_shell|chrome-headless-shell)$/.test(e.name)) return p; } };
const file = resolve(process.argv[2] ?? "dist/star/canvas.html"), shots = resolve(process.argv[3] ?? "dist/star");
mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME || find(process.env.HOME + "/.cache/ms-playwright") });
for (const [tag, width, height] of [["wide", 1280, 850], ["phone", 384, 832]]) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: tag === "phone" ? 2 : 1, hasTouch: false });
  const errors = [];
  const open = async (query) => {
    const p = await context.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto("file://" + file + query);
    await p.getByRole("button", { name: "canvas", exact: true }).waitFor();
    await p.evaluate(() => document.fonts.ready);
    return p;
  };
  const focused = (p) => p.evaluate(() => (document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.tagName ?? "").slice(0, 80));
  const calls = (p, action) => p.evaluate((a) => window.canvasCalls.filter((c) => c.action === a), action);
  const records = (p) => p.evaluate(() => window.evidenceCalls.filter((c) => c.op === "record").map((c) => ({ ...c, media: c.media.map((m) => m.type) })));
  const drag = async (p, target, from, to) => {
    const b = await target.boundingBox();
    await p.mouse.move(b.x + b.width * from[0], b.y + b.height * from[1]);
    await p.mouse.down();
    await p.mouse.move(b.x + b.width * (from[0] + to[0]) / 2, b.y + b.height * (from[1] + to[1]) / 2, { steps: 4 });
    await p.mouse.move(b.x + b.width * to[0], b.y + b.height * to[1], { steps: 4 });
    await p.mouse.up();
  };

  // A host can advertise screen capture but reject both requests.
  {
    const page = await open("?agent=1&pictures=0");
    const press = name => page.getByRole("button", { name, exact: true }).click();
    const use = async file => {
      const chooser = page.waitForEvent("filechooser");
      await press("use a file");
      await (await chooser).setFiles(file);
    };
    await page.evaluate(() => {
      navigator.mediaDevices.getDisplayMedia = async () => { throw new DOMException("Denied","NotAllowedError"); };
    });
    await press("mark");
    await page.getByLabel("Wayfinder mark").fill("preserve me");
    await press("draw");
    await page.getByText("WF-MARK-SCREEN").waitFor();
    await press("record screen");
    await page.getByText("WF-MARK-SCREEN").waitFor();
    await use({name:"bad.mp4",mimeType:"video/mp4",buffer:Buffer.from("invalid")});
    await page.getByText("WF-MARK-FILE").waitFor();
    await use({name:"large.webm",mimeType:"video/webm",buffer:Buffer.alloc(7*1024*1024)});
    await page.getByText("WF-MARK-SIZE").waitFor();
    const clip = await page.evaluate(async () => {
      const c=document.createElement("canvas"), stream=c.captureStream(12);
      const r=new MediaRecorder(stream,{mimeType:"video/webm"});
      const ready=new Promise(resolve=>r.ondataavailable=async e=>resolve([...new Uint8Array(await e.data.arrayBuffer())]));
      r.start();
      c.getContext("2d").fillRect(0,0,50,50);
      await new Promise(done=>setTimeout(done,350));
      r.stop();
      stream.getTracks().forEach(t=>t.stop());
      return ready;
    });
    await use({name:"clip.webm",mimeType:"video/webm",buffer:Buffer.from(clip)});
    await page.locator("video").waitFor();
    assert.equal(await page.getByLabel("Wayfinder mark").inputValue(),"preserve me");
    await use({name:"still.png",mimeType:"image/png",buffer:await page.screenshot()});
    await page.waitForFunction(() => document.querySelector('canvas[aria-label="Draw on this view"]')?.dataset.ready === "true");
    assert.equal((await records(page)).length,0);
    await page.close();
  }
  // ---- the canvas, in a conversation ----
  let p = await open("?agent=1");
  const shot = (name) => p.screenshot({ path: `${shots}/canvas-${tag}-${name}.png` });
  const verb = (name) => p.getByRole("button", { name, exact: true });
  let canvas = p.getByRole("dialog", { name: "canvas" });
  const inCanvas = (name) => canvas.getByRole("button", { name, exact: true });
  // The harness is a real star that does not begin at the window's corner.
  const strip = await p.getByTestId("strip").boundingBox();
  const work = await p.getByTestId("work").boundingBox();
  const clear = (a, b) => a.x >= b.x + b.width || a.x + a.width <= b.x || a.y >= b.y + b.height || a.y + a.height <= b.y;
  const within = (a, w = width, h = height) => a.x >= 0 && a.y >= 0 && a.x + a.width <= w + 1 && a.y + a.height <= h + 1;
  assert.ok(work.y > 60 && strip.y >= work.y + work.height, "the strip lies under the work");
  await shot("1-strip");
  await verb("canvas").click();
  await canvas.waitFor();
  assert.equal(await focused(p), "canvas note");
  const sheet = await canvas.boundingBox();
  if (tag === "wide") {
    // The slip opens clear of the work: below the strip or beside the floor, inside the window, never over the floor.
    assert.ok(sheet.width >= 220 && sheet.width <= 420, "slip is a slip wide");
    assert.ok(clear(sheet, work), "slip leaves the floor uncovered");
    assert.ok(within(sheet), "slip is inside the window");
  } else {
    assert.equal(Math.round(sheet.width), width);
    assert.ok(sheet.y >= strip.y + strip.height, "sheet hangs under the strip");
  }
  // The slip is in the top layer: nothing on the page can be drawn over it, whatever its z-index.
  await p.evaluate(() => { const lid = document.createElement("div"); lid.id = "lid"; lid.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:#400"; document.body.append(lid); });
  assert.ok(await p.getByLabel("canvas note").evaluate((n) => { const r = n.getBoundingClientRect(); return n.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }), "the slip lies over a box of the highest z-index");
  await p.evaluate(() => document.getElementById("lid").remove());
  // The window changes size: the slip goes with the star, stays inside the window and off the work.
  if (tag === "wide") {
    for (const [w, h] of [[1000, 640], [1500, 980], [width, height]]) {
      await p.setViewportSize({ width: w, height: h });
      await p.waitForFunction(([was]) => { const r = document.querySelector('[data-testid="work"]').getBoundingClientRect(); return Math.round(r.width) + "x" + innerWidth !== was; }, [Math.round(work.width) + "x" + (w === width ? 0 : width)]);
      await p.waitForTimeout(450);
      const [floor, slip] = [await p.getByTestId("work").boundingBox(), await canvas.boundingBox()];
      assert.ok(clear(slip, floor), `slip leaves the floor uncovered at ${w} x ${h}`);
      assert.ok(within(slip, w, h), `slip is inside the window at ${w} x ${h}`);
    }
  }
  assert.equal(await canvas.evaluate((el) => getComputedStyle(el).backgroundColor), "rgb(34, 42, 60)");
  assert.equal(await canvas.evaluate((el) => getComputedStyle(el).borderRadius + getComputedStyle(el).boxShadow), "0pxnone");
  await p.getByLabel("canvas note").fill("closer to the beat");
  await shot("2-note");
  // Escape folds the slip, keeps the draft, returns to the verb, and sends nothing.
  await p.keyboard.press("Escape");
  await canvas.waitFor({ state: "detached" });
  assert.equal(await focused(p), "resume canvas");
  assert.equal(await p.getByLabel("canvas draft not sent").count(), 1);
  assert.equal((await calls(p, "send")).length, 0);
  await verb("resume canvas").click();
  assert.equal(await p.getByLabel("canvas note").inputValue(), "closer to the beat");
  // Draw on the work, then a region, then take the region back.
  await inCanvas("draw").click();
  const trace = p.getByTestId("trace");
  const floor = await trace.boundingBox();
  for (const side of ["x", "y", "width", "height"]) assert.ok(Math.abs(floor[side] - work[side]) < 1, "tracing paper lies exactly on the work: " + side + " " + floor[side] + " / " + work[side]);
  assert.ok(Math.abs(work.width / work.height - 16 / 9) > 0.02 || tag === "wide", "the work in this harness is not always 16:9");
  await drag(p, trace, [0.6, 0.15], [0.9, 0.3]);
  await canvas.getByText("1 line", { exact: true }).waitFor();
  await p.getByLabel("moment").fill("0:12");
  await p.getByLabel("moment").blur();
  await inCanvas("region").click();
  await drag(p, p.getByTestId("trace"), [0.55, 0.1], [0.95, 0.4]);
  await canvas.getByText("2 lines", { exact: true }).waitFor();
  await shot("3-drawn");
  await inCanvas("undo").click();
  await canvas.getByText("1 line", { exact: true }).waitFor();
  if (tag === "wide") {
    // While a tool is on, the slip steps back so the work stays in view.
    assert.equal(await p.getByLabel("canvas note").count(), 0);
    const stepped = await canvas.boundingBox();
    assert.ok(clear(stepped, floor), "slip stays off the work while a line is drawn");
  }
  await inCanvas("region").click();
  assert.equal(await p.getByTestId("trace").count(), 0);
  // An unanswered send is held: not sent twice, checked under the same id.
  await p.evaluate(() => (window.trial.canvasAnswer = { actions: ["send", "status"], status: "unknown" }));
  await inCanvas("send to chat").click();
  await canvas.getByText("WF-RECEIPT").waitFor();
  assert.equal(await inCanvas("send to chat").isDisabled(), true);
  assert.equal(await verb("resume canvas").count(), 1);
  await shot("4-uncertain");
  const [first] = await calls(p, "send");
  assert.equal(first.mark.text, "closer to the beat");
  assert.equal(first.mark.source, "Board");
  assert.equal(JSON.parse(first.mark.ink).length, 1);
  assert.equal(first.mark.gesture, "Paths [x,y,elapsed ms,pressure], normalized from upper left. draw · 0:12");
  // The note is rewritten while the receipt is unknown. The late receipt must not spend the newer note.
  await p.getByLabel("canvas note").fill("closer to the beat, and softer");
  await p.evaluate(() => (window.trial.canvasAnswer = undefined));
  await inCanvas("check receipt").click();
  await canvas.getByText("Sent to this chat", { exact: true }).waitFor();
  assert.deepEqual((await calls(p, "status")).map((c) => c.operationId), [first.operationId]);
  assert.equal((await calls(p, "send")).length, 1);
  assert.equal(await p.getByLabel("canvas note").inputValue(), "closer to the beat, and softer");
  assert.equal(await inCanvas("check receipt").count(), 0);
  // Sent as it stands, the draft is spent.
  await inCanvas("send to chat").click();
  await canvas.getByText("Sent to this chat", { exact: true }).waitFor();
  await p.waitForFunction(() => window.canvasCalls.filter((c) => c.action === "send").length === 2);
  const second = (await calls(p, "send"))[1];
  assert.notEqual(second.operationId, first.operationId);
  assert.equal(await p.getByLabel("canvas note").inputValue(), "");
  assert.equal(await verb("canvas").count(), 1);
  assert.equal(await p.getByLabel("canvas draft not sent").count(), 0);
  // More tools: capabilities are shown as they are, never faked.
  await inCanvas("more tools").click();
  assert.equal((await inCanvas("dictate").count()) + (await canvas.getByText("No dictation").count()), 1);
  assert.equal((await inCanvas("photo").count()) + (await canvas.getByText("No photo input").count()), 1);
  await shot("5-more");
  // Collect: a private save to the library. Nothing goes to the chat.
  await p.getByLabel("canvas note").fill("the pause before the move");
  await inCanvas("collect").click();
  await p.getByLabel("library title").fill("Beat");
  await inCanvas("whole interaction").click();
  await canvas.getByText("Saved interaction", { exact: true }).waitFor();
  const [kept] = await calls(p, "keep");
  assert.equal(kept.title, "Beat");
  assert.equal(kept.mark.selection, "<title>Board</title><button>Move</button>");
  assert.equal((await calls(p, "send")).length, 2);
  assert.equal(await p.getByLabel("canvas note").inputValue(), "the pause before the move");
  await inCanvas("collect").click();
  await inCanvas("quality in my note").click();
  await canvas.getByText("Saved technique", { exact: true }).waitFor();
  assert.equal((await calls(p, "technique"))[0].title, "the pause before the move");
  // wayfinder itself: remember, and a repair session with a receipt to check.
  await inCanvas("wayfinder itself").click();
  await inCanvas("remember feedback").click();
  await canvas.getByText("Feedback received", { exact: true }).waitFor();
  await inCanvas("researched redo").click();
  await canvas.getByText("Requested another version in this chat", { exact: true }).waitFor();
  await p.getByLabel("canvas note").fill("the slip covers the work");
  await inCanvas("wayfinder itself").click();
  await inCanvas("start repair session").click();
  await canvas.getByText("Repair session fixture", { exact: true }).waitFor();
  await inCanvas("check repair").click();
  await canvas.getByText("Repair · checking · fixture", { exact: true }).waitFor();
  // wayfinder feedback: only the note goes, and only to the chosen session.
  await inCanvas("wayfinder feedback").click();
  await p.getByLabel("wayfinder feedback", { exact: true }).fill("The receipt words are clear.");
  assert.equal(await inCanvas("send note").isDisabled(), true);
  await p.getByLabel("find session").fill("lab");
  assert.equal(await canvas.getByRole("button", { name: /^wayfinder · first-se/ }).count(), 0);
  await p.getByLabel("find session").fill("");
  await canvas.getByRole("button", { name: /^wayfinder · first-se/ }).click();
  await canvas.getByText("Only this note goes to wayfinder · first-session").waitFor();
  await shot("6-feedback");
  await p.evaluate(() => (window.trial.fail = true));
  await inCanvas("send note").click();
  await canvas.getByText("WF-PRODUCT-SESSION").waitFor();
  assert.equal(await p.getByLabel("wayfinder feedback", { exact: true }).inputValue(), "The receipt words are clear.");
  await p.evaluate(() => (window.trial.fail = false));
  await inCanvas("send note").click();
  await canvas.getByText("Sent to wayfinder feedback · first-session", { exact: true }).waitFor();
  const product = (await calls(p, "product")).at(-1);
  assert.deepEqual(product.mark, { source: "wayfinder", revision: "note", selection: "", text: "The receipt words are clear." });
  assert.equal(product.destination, "first-session");
  // The visible close returns to the verb.
  await inCanvas("close").click();
  await canvas.waitFor({ state: "detached" });
  assert.match(await focused(p), /canvas$/);

  // ---- a mark: written, kept across a close, drawn on, reviewed, saved privately ----
  let mark = p.getByRole("dialog", { name: "mark" });
  const inMark = (name) => mark.getByRole("button", { name, exact: true });
  await verb("canvas").click();
  await canvas.waitFor();
  await verb("mark").click();
  await mark.waitFor();
  await canvas.waitFor({ state: "detached" });
  assert.equal(await focused(p), "Wayfinder mark");
  await p.getByLabel("Wayfinder mark").fill("The second move lands late");
  await p.keyboard.press("Escape");
  await mark.waitFor({ state: "detached" });
  assert.equal(await focused(p), "resume mark");
  assert.equal(await p.getByLabel("mark not saved").count(), 1);
  assert.equal((await records(p)).length, 0);
  await shot("7-resume");
  // Draw from the strip: a picture of the view, two inks, undo, keep.
  await verb("draw").click();
  const drawing = p.getByRole("dialog", { name: "drawing" });
  const paper = drawing.getByLabel("Draw on this view");
  await p.waitForFunction(() => document.querySelector('canvas[aria-label="Draw on this view"]')?.dataset.ready === "true");
  assert.equal(await drawing.getByRole("button", { name: "keep drawing" }).isDisabled(), true);
  await drag(p, paper, [0.2, 0.3], [0.6, 0.5]);
  await drawing.getByRole("button", { name: "mint" }).click();
  await drag(p, paper, [0.3, 0.7], [0.8, 0.6]);
  await drag(p, paper, [0.1, 0.1], [0.2, 0.9]);
  await drawing.getByRole("button", { name: "undo" }).click();
  await shot("8-drawing");
  await drawing.getByRole("button", { name: "keep drawing" }).click();
  await drawing.waitFor({ state: "detached" });
  await mark.getByLabel("Drawing").waitFor();
  assert.equal(await p.getByLabel("Wayfinder mark").inputValue(), "The second move lands late");
  await shot("9-mark");
  // Cancel a second drawing: nothing is added.
  await inMark("draw").click();
  await p.waitForFunction(() => document.querySelector('canvas[aria-label="Draw on this view"]')?.dataset.ready === "true");
  await p.keyboard.press("Escape");
  await drawing.waitFor({ state: "detached" });
  await mark.waitFor();
  assert.equal(await mark.getByLabel("Drawing").count(), 1);
  await inMark("review mark").click();
  await mark.getByText("review mark", { exact: true }).waitFor();
  await mark.getByText("Board · conversation fixture").waitFor();
  await inMark("omit session details").click();
  assert.equal(await mark.getByText("Board · conversation fixture").count(), 0);
  await inMark("include session details").click();
  await shot("10-review");
  assert.equal((await records(p)).length, 0);
  // The journal does not answer: the draft stays, with the reason.
  await p.evaluate(() => (window.trial.evidenceLost = true));
  await inMark("save in journal").click();
  await mark.getByText("WF-MARK-SAVE").waitFor();
  await p.evaluate(() => (window.trial.evidenceLost = false));
  await inMark("save in journal").click();
  await mark.getByText("saved in journal", { exact: true }).waitFor();
  const [quiet] = await records(p);
  assert.deepEqual(quiet, { op: "record", id: "daily", basis: "b".repeat(64), station: "conversation", entry: { kind: "friction", text: "The second move lands late", context: "Board · conversation fixture" }, send: undefined, media: ["image/png"] });
  // Saved privately. The conversation draft is a separate verb, and nothing was delivered.
  assert.equal(await p.locator("#draft").inputValue(), "");
  await shot("11-saved");
  await inMark("add to conversation draft").click();
  assert.match(await p.locator("#draft").inputValue(), /^wayfinder · conversation\nBoard · conversation fixture\nThe second move lands late/);
  assert.equal(await inMark("added to draft").isDisabled(), true);
  await mark.getByRole("button", { name: "close", exact: true }).click();
  assert.equal(await focused(p), "saved mark");
  await verb("saved mark").click();
  await inMark("done").click();
  await mark.waitFor({ state: "detached" });
  assert.equal(await verb("mark").count(), 1);
  assert.equal(await p.getByLabel("mark not saved").count(), 0);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
  await p.close();

  // ---- a mark on a trial: directed delivery is its own choice with its own words ----
  p = await open("?agent=1&trial=1");
  mark = p.getByRole("dialog", { name: "mark" });
  await verb("mark").click();
  await inMark("to sleight · sample-case").waitFor();
  assert.equal(await inMark("private").getAttribute("aria-pressed"), "true");
  await p.getByLabel("Wayfinder mark").fill("B drifts after ten moves");
  await inMark("to sleight · sample-case").click();
  await inMark("observe").click();
  await mark.getByText(/^observe · sleight · sample-case · 4c89f0305d1a0+ · round 2 · agent fixture$/).waitFor();
  await shot("12-directed");
  await inMark("review mark").click();
  // The trial moved on while the editor was open: nothing is saved or sent.
  await p.evaluate(() => (window.trial.evidenceChanged = true));
  await inMark("save and send").click();
  await mark.getByText("WF-MARK-CHANGED").waitFor();
  await p.evaluate(() => (window.trial.evidenceChanged = false));
  // Saved, but delivery not confirmed: it does not say sent.
  await p.evaluate(() => (window.trial.delivery = "unsent"));
  await inMark("save and send").click();
  await mark.getByText("WF-MARK-UNSENT").waitFor();
  await mark.getByText("saved in journal", { exact: true }).waitFor();
  assert.equal(await inMark("add to conversation draft").count(), 0);
  await shot("13-unsent");
  await inMark("done").click();
  await p.evaluate(() => (window.trial.delivery = "sent"));
  await verb("mark").click();
  await p.getByLabel("Wayfinder mark").fill("B holds after the fix");
  await inMark("to sleight · sample-case").click();
  await inMark("review mark").click();
  await inMark("save and send").click();
  await mark.getByText("sent to fixture", { exact: true }).waitFor();
  const sends = (await records(p)).map((r) => r.send && [r.send.target.id, r.send.target.round, r.send.intent, r.station]);
  assert.deepEqual(sends, [["sample-case", 2, "observe", "trials"], ["sample-case", 2, "observe", "trials"], ["sample-case", 2, "change", "trials"]]);
  assert.equal(await p.locator("#draft").inputValue(), "");
  await p.close();

  // ---- no conversation: the canvas only collects, and a mark stays private ----
  p = await open("?pictures=0");
  mark = p.getByRole("dialog", { name: "mark" });
  canvas = p.getByRole("dialog", { name: "canvas" });
  await verb("canvas").click();
  assert.equal(await inCanvas("send to chat").count(), 0);
  await inCanvas("more tools").click();
  assert.equal(await inCanvas("researched redo").count() + await inCanvas("wayfinder feedback").count(), 0);
  await shot("14-library");
  await inCanvas("close").click();
  await verb("mark").click();
  await p.getByLabel("Wayfinder mark").fill("Nothing to send here");
  await inMark("review mark").click();
  await inMark("save in journal").click();
  await mark.getByText("saved in journal", { exact: true }).waitFor();
  assert.equal(await inMark("add to conversation draft").count(), 0);
  assert.equal((await records(p))[0].station, "sketches");
  await p.close();
  assert.deepEqual(errors, []);
  await context.close();
  console.log(tag, "canvas and mark journeys passed");
}
await browser.close();
