import { settleStar } from "./settle.mjs";
// Walk the trial journey in the built preview. node wayfinder/star/check.mjs [preview.html] [shots dir]
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { readdirSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
const find = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = d + "/" + e.name; if (e.isDirectory()) { const r = find(p); if (r) return r; } else if (/^(headless_shell|chrome-headless-shell)$/.test(e.name)) return p; } };
const file = resolve(process.argv[2] ?? "dist/star/preview.html"), shots = resolve(process.argv[3] ?? "dist/star");
mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME || find(process.env.HOME + "/.cache/ms-playwright") });
for (const [tag, width, height, reducedMotion] of [["wide", 1280, 850, "no-preference"], ["phone", 384, 832, "reduce"]]) {
  const p = await browser.newPage({ viewport: { width, height }, reducedMotion, deviceScaleFactor: tag === "phone" ? 2 : 1 });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const shot = (name) => p.screenshot({ path: `${shots}/${tag}-${name}.png` });
  const tagOf = (name) => p.getByRole("button", { name: new RegExp("^" + name + ",") });
  const settle = () => settleStar(p);
  await p.goto("file://" + file);
  await tagOf("workshop").waitFor();
  await p.evaluate(() => document.fonts.ready);
  assert.match(await tagOf("workshop").getAttribute("aria-label"), /1 trial ready/);
  await shot("1-closed");
  // Pull the workshop point, look part way, then let it finish.
  await tagOf("workshop").click();
  if (reducedMotion === "no-preference") { await p.waitForTimeout(120); await shot("2-travel"); }
  await settle();
  assert.equal(await tagOf("workshop").getAttribute("aria-expanded"), "true");
  const proof = p.frameLocator('iframe[title="Live proof"]').first();
  await p.locator('iframe[title="Live proof"]').first().waitFor();
  // The trial names its own verdicts ("Works", "Needs work"); they are shown lowercase.
  assert.equal(await p.getByRole("button", { name: "still open" }).count(), 0);
  await p.getByRole("button", { name: "needs work" }).click();
  await p.getByLabel("Note on last note").fill("A holds now. B lands a hair early at −10");
  await shot("3-trial");
  // Another item, then back: the verdict and note are still there.
  await p.getByRole("button", { name: /^timing report/ }).click();
  await p.getByRole("button", { name: "works", exact: true }).click();
  await shot("4-second-item");
  await p.getByRole("button", { name: /^last note, needs work/ }).click();
  assert.equal(await p.getByLabel("Note on last note").inputValue(), "A holds now. B lands a hair early at −10");
  // Reverse a fold part way: pull journal, then put it back before it settles.
  await tagOf("journal").click();
  await p.waitForTimeout(90);
  await tagOf("journal").click();
  await settle();
  assert.equal(await tagOf("journal").getAttribute("aria-expanded"), "false");
  await tagOf("journal").click();
  await settle();
  await shot("5-pair");
  if (tag === "phone") await tagOf("workshop").click(), await settle();
  assert.equal(await p.getByLabel("Note on last note").inputValue(), "A holds now. B lands a hair early at −10");
  if (tag === "wide") {
    await p.getByRole("button", { name: "all", exact: true }).click();
    await settle();
    await shot("6-all");
  }
  // Fold right down and reopen: the draft outlives the leaf.
  await p.keyboard.press("Escape");
  await settle();
  await p.keyboard.press("Escape");
  await settle();
  assert.equal(await tagOf("workshop").getAttribute("aria-expanded"), "false");
  await p.getByTestId("spiral-core").click();
  await settle();
  if (!(await tagOf("workshop").getAttribute("aria-expanded") === "true")) await tagOf("workshop").click(), await settle();
  assert.equal(await p.getByLabel("Note on last note").inputValue(), "A holds now. B lands a hair early at −10");
  // Another point takes the floor; the trial and its draft wait behind it.
  await tagOf("sketches").click();
  await settle();
  await p.locator('iframe[title="Sleeve movement"]').waitFor();
  await p.waitForTimeout(900);
  await shot("8-sketches");
  await tagOf("workshop").click();
  await settle();
  assert.equal(await p.getByLabel("Note on last note").inputValue(), "A holds now. B lands a hair early at −10");
  // Accept asks twice, and cancel leaves the trial alone.
  await p.getByRole("button", { name: "accept change", exact: true }).click();
  await p.getByRole("button", { name: "cancel", exact: true }).click();
  assert.equal(await p.evaluate(() => (window.trial.acted ?? []).length), 0);
  await p.getByRole("button", { name: "send to sleight · 4c89f03" }).click();
  await p.waitForFunction(() => window.trial.acted?.length === 1);
  const sent = await p.evaluate(() => window.trial.acted[0]);
  assert.deepEqual(sent.marks, [{ item: 1, verdict: "fails", note: "A holds now. B lands a hair early at −10" }, { item: 2, verdict: "works" }]);
  assert.deepEqual(sent.expected, { round: 2, lastFeedback: "2026-12-17T10:00:00Z" });
  await p.waitForTimeout(200);
  assert.equal(await p.getByLabel("Note on last note").count(), 0);
  await shot("7-sent");
  assert.deepEqual(errors, []);
  const wide = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  assert.equal(wide, false);
  await p.close();
  console.log(tag, "journey passed");
}
// Two otherwise identical ready trials must keep distinct drafts and visible destinations.
const phone = await browser.newPage({ viewport: { width: 360, height: 800 }, reducedMotion: "reduce" });
await phone.goto("file://" + file);
const workshop = phone.getByRole("button", { name: /^workshop,/ });
await workshop.waitFor();
await phone.evaluate(() => {
  const t = window.trial;
  const base = t.cards[0];
  t.cards = ["form", "ribbon"].map((project, i) => {
    const revision = (i ? "52be911" : "ac417ef").padEnd(40, "0");
    return { ...base, project, id: project, revision, commit: revision, title: "Keep the selected entry in view after returning from a long conversation",
      trial: { ...base.trial, items: [] }, lastFeedback: null, lastFeedbackAt: null };
  });
});
await workshop.click();
await settleStar(phone);
const field = phone.getByLabel(/^Feedback for revision/);
for (const [project, revision, note] of [["form", "ac417ef", "Keep the exercise."], ["ribbon", "52be911", "Keep the thread."]]) {
  const feedback = phone.getByLabel("Feedback for revision " + revision + ", " + project + " · round 2", { exact: true });
  assert.equal(await feedback.inputValue(), "");
  await feedback.fill(note);
  await phone.getByRole("button", { name: "send to " + project + " · " + revision, exact: true }).waitFor();
  await phone.getByRole("button", { name: /^open trial / }).click();
}
await phone.getByRole("button", { name: "send to form · ac417ef" }).waitFor();
assert.equal(await field.inputValue(), "Keep the exercise.");
assert.equal(await phone.evaluate(() => window.trial.acted?.length ?? 0), 0);
await phone.close();
console.log("adjacent trial drafts passed");
await browser.close();
