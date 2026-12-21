import { settleStar } from "./settle.mjs";
// Walk the workshop point beyond the first trial. node wayfinder/star/check-workshop.mjs [preview.html] [shots dir]
// Build first: node wayfinder/star/preview.mjs dist/star/workshop.html   Everything here is synthetic.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { readdirSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
const find = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = d + "/" + e.name; if (e.isDirectory()) { const r = find(p); if (r) return r; } else if (/^(headless_shell|chrome-headless-shell)$/.test(e.name)) return p; } };
const file = resolve(process.argv[2] ?? "dist/star/workshop.html"), shots = resolve(process.argv[3] ?? "dist/star");
mkdirSync(shots, { recursive: true });
// A synthetic microphone stands in for a real one; nothing outside the page is heard or recorded.
const browser = await chromium.launch({ executablePath: process.env.CHROME || find(process.env.HOME + "/.cache/ms-playwright"), args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
const ARCHIVED = "20261216-090807-000-abcdef12";
const TOKEN = "0b8f6f0e-1111-4222-8333-444455556666";
const FRAME = "20261217-101112-000-abcdef12";

// More cards than the stock preview has, one for each group and each message.
const fixture = ({ TOKEN, FRAME, ARCHIVED, clip }) => {
  const t = window.trial;
  const first = t.cards[0];
  const pixel = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  Object.assign(first, {
    compactUrl: "https://example.invalid/compact/sample-case", launchable: true, canCapture: true, buildName: "sleight 0.9",
    gaps: ["Does the last note hold at 200 bpm?"],
    nativeFrames: [{ key: FRAME, revision: first.revision, round: 2 }, { key: "20261216-090807-000-abcdef12", revision: first.revision, round: 1 }],
    checkEvidence: { ok: true, url: "https://example.invalid/run.log" },
    review: "Reviewed: no findings.", findings: ["Timing table matches the recording."], detail: "3 files changed", previousRevision: "b".repeat(40),
    unavailableDestinations: ["android"],
    links: [
      { label: "Timing table after the change", url: "https://example.invalid/files/timing-table-4c89f03.png", open: false, media: "image" },
      { label: "sleight.apk", url: "https://example.invalid/files/sleight.apk", open: true, media: null },
      { label: "design notes", url: "https://example.invalid/files/notes.pdf", open: false, media: null },
      ...(clip ? [{ label: "Walkthrough of the change", url: "https://example.invalid/files/walkthrough-4c89f03.webm", open: false, media: "video" }] : []),
    ],
  });
  const make = (over) => ({ ...first, compactUrl: undefined, launchable: false, canCapture: false, gaps: undefined, nativeFrames: undefined, checkEvidence: undefined, unavailableDestinations: undefined, links: [], lastFeedback: null, lastFeedbackAt: undefined, buildName: undefined, ...over });
  t.cards = [
    first,
    make({
      id: "gain-staging", title: "gain staging", summary: "Input gain follows the meter.", stageLabel: "Ready", round: 1,
      pendingFeedback: { token: TOKEN, agentId: "fixture", round: 1 },
      acceptRefusal: ["Things not permitted", "I left gain staging unaccepted.", "Its parent trial is still open.", "Accept the parent trial first.", "accept-parent-open"].join("\n\n"),
      dependency: { id: "sample-case", revision: first.revision, state: "pending" },
      note: "Waiting on the parent trial",
      trial: { ...first.trial, items: [{ title: "meter", expect: "The meter should follow the input.", proof: { url: "https://example.invalid/files/meter-after.png", media: "image" }, before: { url: "https://example.invalid/files/meter-before.png", media: "image" }, passage: null }] },
    }),
    make({ id: "tempo-map", title: "tempo map", summary: "", stage: "building", stageLabel: "Building", tone: "busy", attention: "running", actions: [], trial: null }),
    make({ id: "old-meter", title: "old meter", summary: "The meter before the rewrite.", stage: "accepted", stageLabel: "Accepted", tone: "done", attention: "decided", actions: [], trial: null }),
    make({ id: "click-track", title: "click track", stage: "rejected", stageLabel: "Rejected", tone: "idle", attention: "decided", actions: [], trial: null }),
  ];
  t.projects = [{ id: "sleight", steps: [], confirmed: true, running: false }];
  t.decks = [{ command: "sigil", current: "v3", versions: ["v3", "v2", "v1"] }, { command: "form", current: null, versions: [] }];
  t.later = [
    { key: "11111111-1111-4111-8111-111111111111", id: "gain-staging", revision: first.revision, round: 1, project: "sleight", title: "gain staging", text: "Try the meter with a quieter source." },
    { key: "22222222-2222-4222-8222-222222222222", id: "sample-case", revision: first.revision, round: 2, project: "sleight", title: "last note", text: "Ask about swing later." },
  ];
  t.status = { host: "fixture-host", rows: [{ label: "assembly line", value: "running", tone: "ok" }, { label: "disk", value: "92% used", tone: "warn" }] };
  t.outstanding = [{ project: "sleight", where: "worktree quiet-fox", what: "2 uncommitted files" }];
  t.sent = () => [{ agentId: "fixture", intent: "observe", round: 1, commit: first.commit, text: "Keep A on the beat while I change B.", files: 1, marks: [{ item: 1, verdict: "fails", note: "early" }], next: { round: 2, commit: first.commit, summary: "B moves alone now.", evidence: { checks: "passed", review: "clean" } } }];
  // What was drawn and said on the archived mark, and a service that turns a take into words.
  t.markDrafts = { [ARCHIVED]: { marks: [{ kind: "draw", color: "#ff5858", points: [{ x: 0.2, y: 0.2 }, { x: 0.6, y: 0.5 }, { x: 0.8, y: 0.4 }] }, { kind: "comment", color: "#ffd579", at: { x: 0.6, y: 0.5 }, text: "early here" }], note: "Kept from round 1." } };
  t.transcriber = "fixture-ears";
  if (clip) t.media = { video: { items: [{ at: null, mime: "audio/webm", base64: clip }] } };
  t.media = { ...t.media, text: { items: [{ at: null, mime: "text/plain", base64: "", text: "$ npm test\n41 passed\nexit 0" }] }, image: { items: [{ at: null, mime: "image/png", base64: pixel }] } };
  t.launchReply = (input) => (input.values?.SLEIGHT_TOKEN ? { ok: true, message: "Opened on host" } : { ok: false, message: ["Things I could not find", "Nothing was started.", "The build needs a token.", "Enter it and continue.", "launch-input-missing"].join("\n\n"), requiredInputs: [{ name: "SLEIGHT_TOKEN", label: "Sleight token", secret: true }] });
};

for (const [tag, width, height, reducedMotion] of [["wide", 1280, 850, "no-preference"], ["phone", 384, 832, "reduce"]]) {
  const p = await browser.newPage({ viewport: { width, height }, reducedMotion, deviceScaleFactor: tag === "phone" ? 2 : 1 });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const shot = (name) => p.screenshot({ path: `${shots}/workshop-${tag}-${name}.png` });
  const tagOf = (name) => p.getByRole("button", { name: new RegExp("^" + name + ",") });
  const verb = (name, exact = true) => p.getByRole("button", { name, exact });
  const settle = () => settleStar(p);
  const said = () => p.locator("output").textContent();
  const heard = (part) => p.waitForFunction((x) => document.querySelector("output").textContent.includes(x), part);
  const text = (t) => p.getByText(t, { exact: false }).first();
  await p.goto("file://" + file);
  await tagOf("workshop").waitFor();
  await p.evaluate(() => document.fonts.ready);
  // A tiny recording made in the page from the synthetic microphone, for the mock host to serve as a report.
  const clip = await p.evaluate(async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const recorder = new MediaRecorder(stream, { mimeType: "audio/webm" });
    const chunks = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const stopped = new Promise((done) => (recorder.onstop = done));
    recorder.start();
    await new Promise((done) => setTimeout(done, 500));
    recorder.stop();
    await stopped;
    stream.getTracks().forEach((track) => track.stop());
    let binary = "";
    for (const byte of new Uint8Array(await new Blob(chunks).arrayBuffer())) binary += String.fromCharCode(byte);
    return btoa(binary);
  });
  assert.ok(clip.length > 200, "a recording to play");
  await p.evaluate(fixture, { TOKEN, FRAME, ARCHIVED, clip });
  /** Every verb of the floor's strip is inside it, on one line (phone) or at most two, and nothing scrolls sideways. */
  const stripFits = async (when) => {
    const r = await p.getByTestId("workshop-strip").evaluate((el) => {
      const box = el.getBoundingClientRect();
      const kids = [...el.querySelectorAll('[role="button"]')].map((k) => k.getBoundingClientRect()).filter((b) => b.width).map((b) => ({ left: b.left, right: b.right, top: Math.round(b.top), bottom: b.bottom }));
      return { left: box.left, right: box.right, top: box.top, kids, scrollers: [...el.querySelectorAll("*")].filter((n) => /auto|scroll/.test(getComputedStyle(n).overflowX)).length };
    });
    assert.ok(r.kids.length > 0, when + ": the strip has verbs");
    for (const k of r.kids) assert.ok(k.left >= r.left - 1 && k.right <= r.right + 1 && k.bottom <= r.top + (tag === "wide" ? 64 : 30) + 2, when + ": a verb leaves the strip " + JSON.stringify([k, r.left, r.right, r.top]));
    assert.ok(new Set(r.kids.map((k) => k.top)).size <= (tag === "wide" ? 2 : 1), when + ": too many lines");
    assert.equal(r.scrollers, 0, when + ": nothing scrolls sideways");
  };
  const clear = (a, b, what) => assert.ok(a.x >= b.x + b.width || a.x + a.width <= b.x || a.y >= b.y + b.height || a.y + a.height <= b.y, what);
  const proofBox = () => p.locator('iframe[title="Live proof"]:visible').first().boundingBox();
  /** Whether the middle of something is what a finger there would touch. */
  const seen = (locator) => locator.evaluate((el) => { const b = el.getBoundingClientRect(); const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !!hit && (el.contains(hit) || hit.contains(el)); });
  /** The colours along the foot of a captured frame, beside the colour of its ground. */
  const ground = (which) => p.evaluate(async (which) => {
    const img = new Image();
    img.src = "data:image/png;base64," + (which === "before" ? window.trial.shot.before : window.trial.png);
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    const px = (x, y) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3).join();
    return { w: img.width, h: img.height, top: px(2, 2), foot: [px(2, img.height - 1), px(Math.floor(img.width / 2), img.height - 1), px(img.width - 3, img.height - 2)] };
  }, which);
  const whole = async (which) => {
    const g = await ground(which);
    assert.notEqual(g.top, "255,255,255");
    assert.deepEqual(g.foot, [g.top, g.top, g.top], "the captured frame keeps its ground to the last row, with no white band: " + JSON.stringify(g));
    return g;
  };
  const near = (a, b, by = 1.5) => Math.abs(a - b) <= by;
  await tagOf("workshop").click();
  await settle();

  // 1. The groups, and the first waiting card open in place.
  await verb(/^open trial gain staging, ready/, false).waitFor();
  assert.match(await tagOf("workshop").getAttribute("aria-label"), /2 trials ready/);
  for (const h of ["needs attention", "in progress"]) await p.getByText(h, { exact: true }).waitFor();
  await verb(/^open trial tempo map, building/, false).waitFor();
  assert.equal(await verb("decided (2)").getAttribute("aria-expanded"), "false");
  assert.equal(await verb(/^open trial old meter/, false).count(), 0);
  await text("Does the last note hold at 200 bpm?").waitFor();
  await text("sleight 0.9 ·").waitFor();
  await p.locator('iframe[title="Live proof"]').first().waitFor();
  await shot("1-groups");
  // Keyboard focus weighs a verb down and moves nothing; a verb pressed with the pointer keeps its weight.
  const spots = () => p.evaluate(() => [...document.querySelectorAll('[role="button"]')].map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.left * 4), Math.round(r.width * 4), Math.round(r.height * 4)].join(); }).join(" "));
  const weight = () => p.evaluate(() => getComputedStyle([...document.activeElement.querySelectorAll("div")].filter((d) => !d.children.length).pop()).fontWeight);
  const still = await spots();
  await verb("trials").focus();
  for (const name of ["memos", "versions", "worlds"]) {
    await p.keyboard.press("Tab");
    assert.equal(await p.evaluate(() => document.activeElement.textContent.replaceAll("\u2060", "")), name + name, "tab reaches " + name);
    assert.equal(await weight(), "700", name + " shows keyboard focus");
    assert.equal(await spots(), still, "focus on " + name + " moves nothing");
  }
  await p.keyboard.press("Tab");
  assert.equal(await spots(), still, "focus on a trial's name moves nothing");
  await p.evaluate(() => document.activeElement.blur());

  // 2. Intent, files with their limit, a saved mark; the batch goes through the marks route.
  await verb("understand this").click();
  assert.equal(await p.getByLabel(/^Feedback for revision/).getAttribute("placeholder"), "What did you notice?");
  await p.getByLabel(/^Feedback for revision/).fill("Why does B drift at −10?");
  const picker = p.locator('input[type="file"]');
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  await picker.setInputFiles([{ name: "drift.png", mimeType: "image/png", buffer: png }, { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("B is early") }]);
  await verb("Remove drift.png").waitFor();
  await picker.setInputFiles(Array.from({ length: 7 }, (_, i) => ({ name: `extra-${i}.txt`, mimeType: "text/plain", buffer: Buffer.from("x") })));
  await heard("feedback-file-limit");
  assert.match(await said(), /One feedback message holds up to eight files totalling 8 MiB\. I kept the current draft\./);
  assert.equal(await verb(/^Remove /, false).count(), 2);
  await verb("include saved mark · 10:11:12 UTC").click();
  await verb("remove saved mark · 10:11:12 UTC").waitFor();
  await shot("2-draft");
  await verb("send to chat · sleight · 4c89f03 · 1 saved").click();
  await p.waitForFunction(() => window.trial.batch);
  const batch = await p.evaluate(() => window.trial.batch);
  assert.deepEqual({ ...batch, files: batch.files.map((f) => f.name) }, {
    action: "sendSavedBatch", target: { id: "sample-case", revision: batch.target.revision, round: 2 }, captures: [FRAME], intent: "understand",
    lastFeedback: "2026-12-17T10:00:00Z", text: "Why does B drift at −10?", files: ["drift.png", "notes.txt"], verdicts: [],
  });
  assert.equal(batch.files[1].base64, Buffer.from("B is early").toString("base64"));
  await p.waitForFunction(() => !document.querySelector('[aria-label^="Remove drift"]'));
  assert.equal(await p.getByLabel(/^Feedback for revision/).inputValue(), "");
  assert.equal(await p.evaluate(() => (window.trial.acted ?? []).length), 0);

  // A note kept for later is the text only, and leaves the verdicts in the draft.
  await verb("needs work").click();
  await p.getByLabel(/^Feedback for revision/).fill("Later: try a slower tempo.");
  await verb("save text to memos").click();
  await p.waitForFunction(() => window.trial.acted?.length === 1);
  assert.deepEqual(await p.evaluate(() => window.trial.acted[0]), { id: "sample-case", action: "keep", text: "Later: try a slower tempo.", revision: batch.target.revision, expected: { round: 2, lastFeedback: "2026-12-17T10:00:00Z" } });
  await p.waitForFunction(() => document.querySelector('[aria-label^="Feedback for revision"]').value === "");
  await verb("observation").click();
  await verb("send to chat · sleight · 4c89f03").click();
  await p.waitForFunction(() => window.trial.acted?.length === 2);
  const plain = await p.evaluate(() => window.trial.acted[1]);
  assert.equal(plain.intent, "observe");
  assert.deepEqual(plain.marks, [{ item: 1, verdict: "fails" }]);
  assert.equal("attachments" in plain, false);

  // 3. Reports unfold in place and can take the floor; history is read when asked.
  await verb("Show Timing table").click();
  await text("Timing table after the change").waitFor();
  await p.getByRole("img").first().waitFor();
  await verb("show on the floor").click();
  await p.getByText("Timing table", { exact: true }).first().waitFor();
  await verb("Zoom in").click();
  await p.getByText("150%", { exact: true }).waitFor();
  await shot("3-report-on-floor");
  await verb("fit").click();
  await verb("back to the proof").first().click();
  assert.equal(await verb("Zoom in").count(), 0);
  await verb(/^Show Assembly checks passed/, false).click();
  await text("41 passed").waitFor();
  await text("Assembly captured the commands, output and exit statuses.").waitFor();
  await verb("download the original").first().click();
  await heard("link · https://example.invalid/run.log");
  await verb("open: sleight.apk").waitFor();
  await verb("download: design notes").waitFor();
  await verb("trial marks").click();
  await verb("09:08:07 UTC · 4c89f03 · round 1 · archived").click();
  await p.getByText("trial mark · 09:08:07 UTC", { exact: true }).waitFor();
  // What was drawn on it is drawn again, and what was said is read beside it.
  await p.waitForFunction(() => document.querySelector('[data-testid="trial-marks"]')?.childElementCount === 4);
  assert.equal(await p.getByLabel("Mark up the trial proof").count(), 0, "an archived mark is only read");
  await text("1. early here").waitFor();
  await text("Kept from round 1.").waitFor();
  await shot("3b-saved-mark");
  await stripFits("a saved mark on the floor");
  await verb("back to the proof").first().click();
  // The mark of the round in view can still be written on.
  await verb("10:11:12 UTC · 4c89f03 · round 2").click();
  await p.getByText("marks · 10:11:12 UTC", { exact: true }).waitFor();
  await p.getByLabel("Mark up the trial proof").waitFor();
  await verb("return to the trial").click();
  assert.equal(await p.getByLabel("Mark up the trial proof").count(), 0);
  await verb("reports").last().click();
  await text("Replaces bbbbbbb").waitFor();
  await text("Timing table matches the recording.").waitFor();
  await verb("feedback history").click();
  await text("observation · 4c89f03 · round 1").waitFor();
  await text("next submission · 4c89f03 · round 2").waitFor();
  await text("Checks · passed · Review · clean").waitFor();
  await shot("4-reports-history");

  // 4. The ways to open the trial, on the pale floor.
  await text("On Android · Device launch unavailable. An APK download is separate.").waitFor();
  assert.equal(await verb("workshop preview").getAttribute("aria-pressed"), "true");
  await stripFits("the proof on the floor");
  // With the workshop leaf folded away, "more" opens the leaf first, so what it unfolds is read at once.
  await tagOf("journal").click();
  await settle();
  if (tag === "wide") {
    await tagOf("workshop").click();
    await settle();
  }
  assert.equal(await tagOf("workshop").getAttribute("aria-expanded"), "false");
  assert.equal(await verb("more").getAttribute("aria-expanded"), "false");
  assert.equal(await verb("compact window").count(), 0);
  await verb("more").click();
  await verb("compact window").waitFor();
  await p.waitForTimeout(900);
  assert.equal(await tagOf("workshop").getAttribute("aria-expanded"), "true", "more opened the workshop leaf");
  assert.equal(await verb("more").getAttribute("aria-expanded"), "true");
  assert.ok(await seen(verb("compact window")), "the unfolded ways can be seen and pressed in the leaf");
  await shot("5a-more-from-closed");
  if (tag === "wide") {
    await tagOf("journal").click();
    await settle();
  }
  await verb("more").click();
  // The ways used less wait behind one word, and unfold in the leaf where they can be read.
  assert.equal(await verb("more").getAttribute("aria-expanded"), "false");
  assert.equal(await verb("compact window").count(), 0);
  await verb("more").click();
  assert.equal(await verb("more").getAttribute("aria-expanded"), "true");
  const unfolded = await verb("compact window").boundingBox();
  assert.ok(unfolded.y >= 0 && unfolded.y + unfolded.height <= height, "the unfolded ways are in view");
  await shot("5a-more");
  await verb("open on host").click();
  await text("The build needs a token.").waitFor();
  assert.deepEqual(await p.evaluate(() => window.trial.launched), { id: "sample-case", revision: batch.target.revision, round: 2, values: {} });
  assert.equal(await p.getByLabel("Sleight token").getAttribute("type"), "password");
  await p.getByLabel("Sleight token").fill("synthetic-token");
  await shot("5-setup");
  await verb("continue setup").click();
  await text("Opened on host").waitFor();
  assert.deepEqual(await p.evaluate(() => window.trial.launched.values), { SLEIGHT_TOKEN: "synthetic-token" });
  await verb("compact window").click();
  await p.waitForFunction(() => window.trial.windowed);
  assert.deepEqual(await p.evaluate(() => window.trial.windowed), { id: "sample-case", revision: batch.target.revision, round: 2 });
  await verb("browser preview").click();
  await heard("link · https://example.invalid/compact/sample-case");
  await verb("android download").click();
  await heard("link · https://example.invalid/files/sleight.apk");
  await stripFits("with more unfolded");
  // A report on the floor, drawn larger; then a second leaf, which leaves the floor its narrowest.
  await verb("show on the floor").first().click();
  await verb("Zoom in").click();
  await stripFits("a report on the floor");
  if (tag === "wide") {
    await tagOf("journal").click();
    await settle();
    await stripFits("a report between two leaves");
    await shot("5b-narrow-floor-report");
    await verb("back to the proof").first().click();
    await stripFits("the proof between two leaves");
    await shot("5c-narrow-floor");
    await tagOf("journal").click();
    await settle();
  } else await verb("back to the proof").first().click();

  // 4a. The running proof, worked on where it runs. It is given the whole window and taken back as it was left.
  const inner = p.frameLocator('iframe[title="Live proof"] >> visible=true').frameLocator("iframe");
  const paper = p.getByLabel("Mark up the trial proof");
  const readout = () => inner.locator("output").textContent();
  await inner.locator("#more").click();
  const offset = await readout();
  assert.match(offset, /10/, "B was moved inside the proof");
  await p.getByLabel(/^Feedback for revision/).fill("Kept while the proof is large.");
  const small = await proofBox();
  for (const leave of ["escape", "escape in the proof", "return"]) {
    await verb("expand the proof").click();
    await verb("return from the expanded proof").waitFor();
    await settle();
    const large = await proofBox();
    assert.ok(large.x <= 1 && large.y <= 41 && near(large.width, width, 2) && near(large.y + large.height, height, 2), "the proof has the whole window: " + JSON.stringify(large));
    assert.ok(await p.evaluate(() => [[12, 60], [innerWidth - 12, innerHeight - 12], [innerWidth / 2, innerHeight / 2], [innerWidth - 12, 12]].every(([x, y]) => document.querySelector('[data-testid="workshop-cover"]').contains(document.elementFromPoint(x, y)))), "nothing of the star lies over the expanded proof");
    assert.equal(await readout(), offset, "the proof was not started again");
    if (leave === "escape") {
      await shot("5h-expanded");
      await p.keyboard.press("Escape");
    } else if (leave === "return") await verb("return from the expanded proof").click();
    else {
      await inner.locator("strong").click();
      await p.keyboard.press("Escape");
    }
    await verb("return from the expanded proof").waitFor({ state: "detached" });
    await settle();
    assert.equal(await tagOf("workshop").getAttribute("aria-expanded"), "true", "escape returned without folding the star");
    const back = await proofBox();
    assert.ok(near(back.x, small.x) && near(back.y, small.y) && near(back.width, small.width) && near(back.height, small.height), "the proof is back on the floor");
    assert.equal(await readout(), offset, "B is where it was left");
    assert.equal(await p.getByLabel(/^Feedback for revision/).inputValue(), "Kept while the proof is large.");
  }
  await p.getByLabel(/^Feedback for revision/).fill("");

  // A control is chosen in the proof and changed from the leaf: its words, its spacing by key, by step and by drag, its colour.
  const play = inner.locator("#play");
  const style = (name) => play.evaluate((el, name) => getComputedStyle(el)[name], name);
  const changes = (n) => text(n + " of 20 changes").waitFor();
  const became = async (name, value) => {
    for (let i = 0; i < 80 && (await style(name)) !== value; i++) await p.waitForTimeout(50);
    assert.equal(await style(name), value);
  };
  await verb("adjust control").click();
  await text("Choose a control in the app, or Tab to it and press Enter.").waitFor();
  await play.click();
  const label = p.getByLabel("Edit label");
  await label.waitFor();
  assert.equal(await label.inputValue(), "listen");
  await p.getByText("#play", { exact: true }).waitFor();
  assert.equal(await p.evaluate(() => document.activeElement.getAttribute("aria-label")), "Edit label", "the words can be typed at once");
  assert.equal(await p.locator('button[aria-label="Drag control edge to adjust spacing"]').count(), 0, "nothing floats over the proof");
  await label.fill("hear it");
  await label.press("Enter");
  await play.filter({ hasText: "hear it" }).waitFor();
  await changes(1);
  await text("Preview updated.").waitFor();
  const typedSpacing = p.getByLabel("Spacing in pixels");
  await typedSpacing.fill("24");
  await typedSpacing.press("Enter");
  await became("paddingLeft", "24px");
  await changes(2);
  const measure = p.getByRole("slider", { name: "Control spacing" });
  await measure.focus();
  await p.keyboard.press("ArrowRight");
  await became("paddingLeft", "25px");
  await changes(3);
  assert.equal(await measure.getAttribute("aria-valuenow"), "25");
  assert.equal(await typedSpacing.inputValue(), "25");
  await verb("more spacing").click();
  await became("paddingLeft", "26px");
  await changes(4);
  // One drag is one change, however far it goes.
  await measure.scrollIntoViewIfNeeded();
  const rule = await measure.boundingBox();
  await p.mouse.move(rule.x + 26 * 2 + 2, rule.y + rule.height / 2);
  await p.mouse.down();
  await p.mouse.move(rule.x + 26 * 2 + 12, rule.y + rule.height / 2, { steps: 3 });
  await p.mouse.move(rule.x + 26 * 2 + 22, rule.y + rule.height / 2, { steps: 3 });
  await p.mouse.up();
  await became("paddingLeft", "36px");
  await changes(5);
  assert.equal(await typedSpacing.inputValue(), "36");
  await verb("coral text").click();
  await became("color", "rgb(255, 88, 88)");
  await changes(6);
  await p.getByLabel("Text colour hex").fill("#00ff00");
  await became("color", "rgb(0, 255, 0)");
  await changes(7);
  await label.scrollIntoViewIfNeeded();
  await shot("5i-adjusting");
  // Held, the proof shows itself as it was; let go, the changes are back.
  const hold = verb("hold for original");
  await hold.scrollIntoViewIfNeeded();
  const holdAt = await hold.boundingBox();
  await p.mouse.move(holdAt.x + holdAt.width / 2, holdAt.y + holdAt.height / 2);
  await p.mouse.down();
  await inner.locator("img[data-assembly-comparison]").waitFor();
  await shot("5j-original-held");
  await p.mouse.up();
  await inner.locator("img[data-assembly-comparison]").waitFor({ state: "detached" });
  await verb("undo last adjustment").click();
  await changes(6);
  await became("color", "rgb(255, 88, 88)");
  assert.equal(await label.count(), 0, "undo lets the control go");
  assert.equal(await readout(), offset, "choosing a control did not press it");
  // "comment" asks the proof where: the place pointed at is captured, with the changes, and opens as a pin.
  await p.evaluate((b) => { window.trial.frameSize = { width: Math.round(b.width), height: Math.round(b.height) }; }, small);
  await verb("comment on the proof").click();
  await text("Click where the comment belongs, or focus a control and press Enter.").waitFor();
  await verb("cancel comment").waitFor();
  await inner.locator("#more").scrollIntoViewIfNeeded();
  const pointed = await inner.locator("#more").boundingBox();
  await inner.locator("#more").click();
  await paper.waitFor();
  await p.getByLabel("Pinned comment", { exact: true }).waitFor();
  await text("button · more · +10 ms").waitFor();
  const shotSent = await p.evaluate(() => window.trial.shot);
  assert.ok(shotSent.before.length > 400, "the unadjusted proof went with the frame");
  assert.match(shotSent.changes, /#play · text: listen → hear it/);
  assert.match(shotSent.changes, /#play · padding: .* → 36px/);
  await whole();
  await whole("before");
  const pinGrip = await verb("Pin 1, drag to move").boundingBox();
  const pinned = await paper.boundingBox();
  const want = [(pointed.x + pointed.width / 2 - small.x) / small.width, (pointed.y + pointed.height / 2 - small.y) / small.height];
  const got = [(pinGrip.x + pinGrip.width / 2 - pinned.x) / pinned.width, (pinGrip.y + pinGrip.height / 2 - pinned.y) / pinned.height];
  assert.ok(near(got[0], want[0], 0.03) && near(got[1], want[1], 0.03), "the pin stands where the proof pointed: " + JSON.stringify([want, got]));
  await shot("5k-comment-pin");
  await verb("cancel").click();
  await verb("return to the trial").click();
  await p.locator('iframe[title="Live proof"]:visible').first().waitFor();
  await play.filter({ hasText: "hear it" }).waitFor();
  assert.equal(await readout(), offset, "the proof kept running under the marks");

  // 4b. Mark on the running proof: a frame is taken, then drawn, filled, written and pinned on, saved as it goes, and sent.
  await verb("mark on the proof").click();
  await paper.waitFor();
  await p.getByText("marks · last note", { exact: true }).waitFor();
  assert.ok((await p.evaluate(() => window.trial.png.length)) > 400, "a frame of the running proof was taken");
  const kept = (n) => p.waitForFunction((n) => window.trial.saved?.draft.marks.length === n, n);
  const at = async (x, y) => {
    const b = await paper.boundingBox();
    return [b.x + b.width * x, b.y + b.height * y];
  };
  const drag = async (from, to) => {
    await p.mouse.move(...(await at(...from)));
    await p.mouse.down();
    await p.mouse.move(...(await at((from[0] + to[0]) / 2, (from[1] + to[1]) / 2 + 0.05)), { steps: 4 });
    await p.mouse.move(...(await at(...to)), { steps: 4 });
    await p.mouse.up();
  };
  await verb("draw tool").click();
  await drag([0.2, 0.3], [0.6, 0.5]);
  await kept(1);
  await verb("fill tool").click();
  await verb("blue ink").click();
  await drag([0.62, 0.6], [0.8, 0.85]);
  await kept(2);
  await verb("write tool").click();
  await p.mouse.click(...(await at(0.3, 0.75)));
  await p.getByLabel("Text on the proof").fill("too early");
  await verb("done").click();
  await kept(3);
  // A pin with a spoken take: recorded, heard, turned into words, and sent along when asked.
  await verb("pin tool").click();
  await p.mouse.click(...(await at(0.5, 0.4)));
  await p.getByLabel("Pinned comment", { exact: true }).waitFor();
  await verb("record comment").click();
  await verb("stop recording").waitFor();
  await p.waitForTimeout(600);
  await verb("stop recording").click();
  await p.locator('audio[aria-label="Play pinned recording"]').waitFor();
  await verb("transcribe with fixture-ears").click();
  await text("spoken words").waitFor();
  await verb("use transcript").click();
  assert.equal(await p.getByLabel("Pinned comment", { exact: true }).inputValue(), "spoken words");
  await verb("include audio with feedback").click();
  await p.mouse.click(...(await at(0.9, 0.2)));
  await shot("5d-pin");
  await verb("done").click();
  await kept(4);
  await verb("undo last mark").click();
  await kept(3);
  await p.mouse.click(...(await at(0.5, 0.4)));
  await p.getByLabel("Pinned comment", { exact: true }).fill("B lands early here");
  await verb("done").click();
  await kept(4);
  await p.getByLabel("Note for the agent").fill("See pin 1.");
  await p.waitForFunction(() => window.trial.saved?.draft.note === "See pin 1.");
  const saved = await p.evaluate(() => window.trial.saved);
  assert.equal(saved.target.frame, "one");
  assert.deepEqual([saved.target.id, saved.target.round, saved.target.item, saved.target.side], ["sample-case", 2, 1, "proof"]);
  assert.deepEqual(saved.draft.marks.map((m) => m.kind), ["draw", "fill", "text", "comment"]);
  assert.ok(saved.draft.marks[0].points.length >= 3 && saved.draft.marks[0].points.every((q) => q.x >= 0 && q.x <= 1 && q.y >= 0 && q.y <= 1));
  assert.ok(Math.abs(saved.draft.marks[0].points[0].x - 0.2) < 0.02 && Math.abs(saved.draft.marks[0].points.at(-1).y - 0.5) < 0.02, "the line is where it was drawn");
  assert.equal(saved.draft.marks[1].color, "#4e8ae0");
  assert.equal(saved.draft.marks[2].text, "too early");
  assert.deepEqual({ text: saved.draft.marks[3].text, x: Math.round(saved.draft.marks[3].at.x * 10), y: Math.round(saved.draft.marks[3].at.y * 10) }, { text: "B lands early here", x: 5, y: 4 });
  const spoken = await p.evaluate(() => window.trial.transcribed);
  assert.deepEqual([spoken.destination, spoken.format, spoken.audio.length > 100], ["fixture-ears", "webm", true]);
  assert.ok((await p.getByTestId("trial-marks").evaluate((el) => el.childElementCount)) >= 4, "every mark is drawn on the frame");
  await whole();
  await shot("5e-marking");
  // A pin is picked up and set down elsewhere; the arrow keys move it by the pixel; neither opens it.
  const pinAt = () => p.evaluate(() => window.trial.saved.draft.marks[3].at);
  const size = await paper.boundingBox();
  const grip = verb("Open pin 1, drag to move");
  const g = await grip.boundingBox();
  await p.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await p.mouse.down();
  await p.mouse.move(g.x + g.width / 2 + 30, g.y + g.height / 2 + 10, { steps: 4 });
  await p.mouse.move(g.x + g.width / 2 + 60, g.y + g.height / 2 + 30, { steps: 4 });
  await p.mouse.up();
  await p.waitForFunction(() => window.trial.saved.draft.marks[3].at.x > 0.52);
  const dropped = await pinAt();
  assert.ok(near(dropped.x, 0.5 + 60 / size.width, 0.01) && near(dropped.y, 0.4 + 30 / size.height, 0.01), "the pin is where it was dropped: " + JSON.stringify(dropped));
  assert.equal(await p.getByLabel("Pinned comment", { exact: true }).count(), 0, "a dragged pin is not opened");
  assert.equal(await p.evaluate(() => window.trial.saved.draft.marks[3].text), "B lands early here");
  await grip.focus();
  await p.keyboard.press("Shift+ArrowLeft");
  await p.waitForFunction((x) => window.trial.saved.draft.marks[3].at.x < x - 0.001, dropped.x);
  assert.ok(near((await pinAt()).x, dropped.x - 10 / size.width, 0.003), "shift and an arrow move the pin ten pixels");
  // Open, it is still tapped into place or stepped by the arrow verbs, and can be dragged as well.
  await p.keyboard.press("Enter");
  await p.getByLabel("Pinned comment", { exact: true }).waitFor();
  await verb("move down").click();
  const lifted = await verb("Pin 1, drag to move").boundingBox();
  const fromX = (await pinAt()).x;
  await p.mouse.move(lifted.x + lifted.width / 2, lifted.y + lifted.height / 2);
  await p.mouse.down();
  await p.mouse.move(lifted.x + lifted.width / 2 - 40, lifted.y + lifted.height / 2 - 20, { steps: 5 });
  await p.mouse.up();
  await p.waitForFunction((x) => window.trial.saved.draft.marks[3].at.x < x - 0.05, fromX);
  await p.mouse.click(...(await at(0.3, 0.3)));
  await verb("done").click();
  await p.waitForFunction(() => Math.abs(window.trial.saved.draft.marks[3].at.x - 0.3) < 0.02 && Math.abs(window.trial.saved.draft.marks[3].at.y - 0.3) < 0.02);
  // Drawn larger, the frame is slid under the floor's edge by hand or by step, and marks still land where the hand is.
  const floorBox = small;
  await verb("Zoom in").click();
  await verb("Zoom in").click();
  await p.getByText("200%", { exact: true }).waitFor();
  const big = await paper.boundingBox();
  assert.ok(near(big.width, size.width * 2, 3), "the frame being marked is drawn at twice its size");
  await verb("pan tool").click();
  await text("Scroll the proof or change its zoom.").waitFor();
  const mid = [floorBox.x + floorBox.width / 2, floorBox.y + floorBox.height / 2];
  await p.mouse.move(...mid);
  await p.mouse.down();
  await p.mouse.move(mid[0] - 40, mid[1] - 20, { steps: 4 });
  await p.mouse.move(mid[0] - 70, mid[1] - 30, { steps: 4 });
  await p.mouse.up();
  const slidBox = await paper.boundingBox();
  assert.ok(near(slidBox.x, big.x - 70, 2) && near(slidBox.y, big.y - 30, 2), "the frame followed the hand: " + JSON.stringify([big, slidBox]));
  assert.equal(await p.evaluate(() => window.trial.saved.draft.marks.length), 4, "sliding leaves no mark");
  await verb("slide right").click();
  assert.ok((await paper.boundingBox()).x < slidBox.x - 20, "a step slides the frame");
  for (let i = 0; i < 12; i++) await verb("slide left").click();
  const edge = await paper.boundingBox();
  assert.ok(near(edge.x, floorBox.x, 2), "the frame stops when its edge meets the floor's: " + JSON.stringify([edge, floorBox]));
  await verb("slide right").click();
  assert.ok((await paper.boundingBox()).x < edge.x - 20, "one step back from the edge is a step");
  await verb("draw tool").click();
  const now = await paper.boundingBox();
  const spot = (dx, dy) => [mid[0] + dx, mid[1] + dy];
  await p.mouse.move(...spot(-50, -20));
  await p.mouse.down();
  await p.mouse.move(...spot(0, 10), { steps: 4 });
  await p.mouse.move(...spot(50, 20), { steps: 4 });
  await p.mouse.up();
  await kept(5);
  const line = (await p.evaluate(() => window.trial.saved.draft.marks[4])).points;
  assert.ok(near(line[0].x, (mid[0] - 50 - now.x) / now.width, 0.01) && near(line.at(-1).y, (mid[1] + 20 - now.y) / now.height, 0.01), "a line drawn on the enlarged frame is kept where it was drawn");
  await shot("5l-marking-zoomed");
  await stripFits("a frame being marked, drawn larger");
  await verb("undo last mark").click();
  await kept(4);
  await verb("fit").click();
  assert.ok(near((await paper.boundingBox()).width, size.width, 2));
  // Files join a mark by paste or by choosing; too many are refused together and the mark keeps what it had.
  await p.getByLabel("Note for the agent").evaluate((el) => {
    const carried = new DataTransfer();
    carried.items.add(new File(["pasted"], "pasted.txt", { type: "text/plain" }));
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: carried, bubbles: true, cancelable: true }));
  });
  await verb("remove pasted.txt").waitFor();
  await p.waitForFunction(() => window.trial.saved.draft.files?.length === 1);
  assert.deepEqual(await p.evaluate(() => window.trial.saved.draft.files), [{ name: "pasted.txt", mime: "text/plain", base64: Buffer.from("pasted").toString("base64") }]);
  await p.locator('input[aria-label="Files for this mark"]').setInputFiles(Array.from({ length: 8 }, (_, i) => ({ name: `more-${i}.txt`, mimeType: "text/plain", buffer: Buffer.from("x") })));
  await p.getByText("feedback-file-limit", { exact: true }).waitFor();
  await text("One message holds eight files totalling 8 MiB.").waitFor();
  assert.equal(await verb(/^remove /, false).count(), 1, "none of the refused files was taken");
  await verb("attach files").waitFor();
  await verb("remove pasted.txt").click();
  await p.waitForFunction(() => window.trial.saved.draft.files?.length === 0);
  await stripFits("a frame being marked");
  await verb("send to agent · sleight · 4c89f03, this mark").click();
  await p.waitForFunction(() => window.trial.markSent);
  const marked = await p.evaluate(() => window.trial.markSent);
  assert.deepEqual([marked.target.frame, marked.draft.marks.length, marked.draft.note], ["one", 4, "See pin 1."]);
  await text("Feedback sent").waitFor();
  await verb("return to the trial").click();
  await p.locator('iframe[title="Live proof"]:visible').first().waitFor();
  // The marked frame can be opened again, with its strokes.
  await verb("marked frame 1").click();
  await p.waitForFunction(() => document.querySelector('[data-testid="trial-marks"]')?.childElementCount >= 4);
  await text("1. B lands early here").waitFor();
  await verb("back to the proof").first().click();

  // 4c. "draw" takes the proof's own picture; the mark slip opens clear of the work.
  await verb("draw").click();
  const board = p.locator('canvas[aria-label="Draw on this view"][data-ready="true"]');
  await board.waitFor();
  assert.ok((await board.evaluate((c) => c.width)) > 200, "the proof handed over its picture");
  const sheet = await board.boundingBox();
  await p.mouse.move(sheet.x + sheet.width * 0.3, sheet.y + sheet.height * 0.3);
  await p.mouse.down();
  await p.mouse.move(sheet.x + sheet.width * 0.6, sheet.y + sheet.height * 0.6, { steps: 5 });
  await p.mouse.up();
  await verb("keep drawing").click();
  const slip = p.getByRole("dialog", { name: "mark" });
  await slip.getByLabel("Drawing").waitFor();
  await settle();
  clear(await slip.boundingBox(), await proofBox(), "the mark slip leaves the proof uncovered");
  const fits = await slip.boundingBox();
  assert.ok(fits.x >= 0 && fits.y >= 0 && fits.x + fits.width <= width + 1 && fits.y + fits.height <= height + 1, "the mark slip is inside the window");
  await shot("5f-mark-slip");
  await slip.getByRole("button", { name: "discard mark", exact: true }).click();

  // 4d. A recording among the reports plays in the leaf; a spoken note joins the feedback.
  await verb("Show Walkthrough").click();
  const recording = p.locator('video[aria-label="Recording"]');
  await recording.waitFor();
  const played = await recording.evaluate(async (v) => {
    v.muted = true;
    await v.play();
    await new Promise((done) => setTimeout(done, 350));
    return { from: v.src.slice(0, 5), time: v.currentTime, error: v.error?.code ?? 0 };
  });
  assert.deepEqual([played.from, played.error, played.time > 0], ["blob:", 0, true]);
  await recording.scrollIntoViewIfNeeded();
  await shot("5g-recording");
  await verb("record audio").click();
  await verb("stop recording").waitFor();
  await p.waitForTimeout(500);
  await verb("stop recording").click();
  await p.locator('audio[aria-label^="Play voice-"]').waitFor();
  await verb(/^Remove voice-/, false).click();
  assert.equal(await p.locator('audio[aria-label^="Play voice-"]').count(), 0);

  // 5. Another waiting card: a receipt to settle, a refusal, a parent to open.
  await verb(/^open trial gain staging/, false).click();
  await text("Receipt " + TOKEN).waitFor();
  await text("feedback-delivery-unconfirmed").waitFor();
  await text("accept-parent-open").waitFor();
  await text("Waiting for parent revision 4c89f03").waitFor();
  await text("Waiting on the parent trial").waitFor();
  assert.equal(await verb("accept change").isDisabled(), true);
  await p.getByRole("img").first().waitFor();
  await verb("before").click();
  assert.equal(await verb("before").getAttribute("aria-pressed"), "true");
  await shot("6-receipt");
  await verb("confirmed unsent").click();
  await p.waitForFunction(() => window.trial.settled);
  assert.deepEqual(await p.evaluate(() => window.trial.settled), { id: "gain-staging", token: TOKEN, outcome: "unsent" });
  await verb("open parent trial").click();
  await verb(/^open trial gain staging/, false).waitFor();
  await p.getByLabel(/^Feedback for revision/).waitFor();

  // 6. Decided cards fold away until asked for.
  await verb("decided (2)").click();
  await verb(/^open trial old meter, accepted/, false).click();
  await text("The meter before the rewrite.").waitFor();
  assert.equal(await p.getByLabel(/^Feedback for revision/).count(), 0);
  assert.equal(await verb("decided (2)").getAttribute("aria-expanded"), "true");
  await shot("7-decided");

  // 7. memos, versions, worlds, and the foot.
  await verb("memos").click();
  await text("Try the meter with a quieter source.").waitFor();
  await text("gain staging · 4c89f03").waitFor();
  await verb("remove memo").first().click();
  await verb("cancel").click();
  assert.equal(await p.evaluate(() => window.trial.later.length), 2);
  await verb("remove memo").first().click();
  await verb("confirm remove").click();
  await p.waitForFunction(() => window.trial.later.length === 1);
  assert.equal(await text("Try the meter with a quieter source.").count(), 0);
  await shot("8-memos");
  await verb("versions").click();
  await text("nothing filed yet").waitFor();
  await verb("use v2 for sigil").click();
  await p.waitForFunction(() => window.trial.used);
  assert.deepEqual(await p.evaluate(() => window.trial.used), { command: "sigil", version: "v2" });
  await verb("find unsubmitted work").click();
  await text("sleight · worktree quiet-fox: 2 uncommitted files").waitFor();
  await verb("check now").click();
  await text("answered by fixture-host").waitFor();
  await text("92% used").waitFor();
  await shot("9-versions-foot");
  await verb("worlds").click();
  await p.waitForTimeout(300);
  await shot("10-worlds");
  await verb("memos").click();
  await verb(/^open trial last note/, false).click();
  assert.equal(await verb("trials").getAttribute("aria-pressed"), "true");
  await p.getByLabel(/^Feedback for revision/).waitFor();

  // 8. A draft written for a round that has passed is held back, then carried on request.
  await p.getByLabel(/^Feedback for revision/).fill("Written before the new round.");
  await p.evaluate(() => { window.trial.cards[0].round = 3; });
  await text("written for round 2").waitFor({ timeout: 9000 });
  await text("This draft belongs to an earlier version of the trial.").waitFor();
  assert.equal(await p.getByLabel(/^Feedback for revision/).count(), 0);
  await shot("11-held-back");
  await verb("use the current trial").click();
  assert.equal(await p.getByLabel(/^Feedback for revision/).inputValue(), "Written before the new round.");

  // 9. Nothing on the line, then a line that cannot be read.
  await p.evaluate(() => { window.trial.cards = []; });
  await p.getByLabel("No trials need a decision.").waitFor({ timeout: 9000 });
  assert.match(await tagOf("workshop").getAttribute("aria-label"), /nothing waiting/);
  await shot("12-empty");
  assert.deepEqual(errors, []);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
  await p.close();
  console.log(tag, "workshop journey passed");
}

// A browser with no microphone, no recorder and no screen capture: those verbs are not offered,
// the proof still hands over its own picture, and a frame the host will not keep says so.
{
  const p = await browser.newPage({ viewport: { width: 1280, height: 850 }, reducedMotion: "reduce" });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.addInitScript(() => {
    delete window.MediaRecorder;
    Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true });
  });
  const verb = (name, exact = true) => p.getByRole("button", { name, exact });
  await p.goto("file://" + file);
  await p.getByRole("button", { name: /^workshop,/ }).waitFor();
  await p.evaluate(() => document.fonts.ready);
  await p.evaluate(fixture, { TOKEN, FRAME, ARCHIVED, clip: "" });
  await p.getByRole("button", { name: /^workshop,/ }).click();
  await p.locator('iframe[title="Live proof"]:visible').first().waitFor();
  await p.getByLabel(/^Feedback for revision/).waitFor();
  assert.equal(await verb("record audio").count(), 0);
  await verb("attach files").waitFor();
  await verb("mark", true).click();
  const slip = p.getByRole("dialog", { name: "mark" });
  await slip.waitFor();
  for (const absent of ["speak", "record screen", "draw on screen"]) assert.equal(await slip.getByRole("button", { name: absent, exact: true }).count(), 0, absent + " is not offered");
  await slip.getByRole("button", { name: "draw", exact: true }).click();
  await p.locator('canvas[aria-label="Draw on this view"][data-ready="true"]').waitFor();
  await verb("cancel drawing").click();
  await slip.getByRole("button", { name: "discard mark", exact: true }).click();
  await p.evaluate(() => { window.trial.captureRefused = ["The frame store is full. I left the saved proof as it was.", "Reopen the trial on its current card.", "live-preview-unavailable"].join("\n\n"); });
  await verb("mark on the proof").click();
  await p.getByText("live-preview-unavailable", { exact: true }).waitFor();
  await p.getByText("The frame store is full. I left the saved proof as it was.", { exact: true }).waitFor();
  assert.equal(await p.getByLabel("Mark up the trial proof").count(), 0);
  await verb("mark on the proof").waitFor();
  await p.screenshot({ path: `${shots}/workshop-wide-13-no-capture.png` });
  // A picture proof has nothing to hand over and the screen cannot be captured, so "draw" is not offered at all.
  await verb(/^open trial gain staging/, false).click();
  await p.getByRole("img").first().waitFor();
  await verb("mark", true).waitFor();
  assert.equal(await verb("draw").count(), 0);
  assert.deepEqual(errors, []);
  await p.close();
  console.log("workshop without capture passed");
}
await browser.close();
