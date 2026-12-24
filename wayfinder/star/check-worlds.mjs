// Walk the worlds reading in its own preview. node wayfinder/star/check-worlds.mjs [worlds.html] [shots dir]
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { readdirSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
const find = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = d + "/" + e.name; if (e.isDirectory()) { const r = find(p); if (r) return r; } else if (/^(headless_shell|chrome-headless-shell)$/.test(e.name)) return p; } };
const file = resolve(process.argv[2] ?? "dist/star/worlds.html"), shots = resolve(process.argv[3] ?? "dist/star");
mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME || find(process.env.HOME + "/.cache/ms-playwright") });
for (const [tag, width, height] of [["wide", 1280, 850], ["phone", 384, 832]]) {
  const p = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: tag === "phone" ? 2 : 1 });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const shot = (name) => p.screenshot({ path: `${shots}/worlds-${tag}-${name}.png` });
  const tall = async (name) => { await p.setViewportSize({ width, height: 2600 }); await p.waitForTimeout(80); await shot(name); await p.setViewportSize({ width, height }); };
  const b = (name, exact = true) => p.getByRole("button", { name, exact });
  const box = (name) => p.getByRole("checkbox", { name, exact: true });
  const asked = async (key) => JSON.parse(await p.evaluate((k) => JSON.stringify(window.trial.asked.filter(([n]) => n === k).map(([, i]) => i)), key));
  const last = async (key) => (await asked(key)).at(-1);
  const said = () => p.locator("output").textContent();
  await p.goto("file://" + file);
  await b(/^sleight, /, false).waitFor();
  await p.evaluate(() => document.fonts.ready);

  // The list: a name, a revision once known, and one fact each.
  assert.match(await b(/^sleight, /, false).getAttribute("aria-label"), /in workshop$/);
  assert.match(await b(/^lanes-between, /, false).getAttribute("aria-label"), /set up; 1 step left for you$/);
  assert.match(await b(/^gummi, /, false).getAttribute("aria-label"), /setup stopped$/);
  await p.getByText("4c89f0305d1a").first().waitFor();
  await shot("1-list");

  // Add a world: the form unfolds in place and sends exactly what it shows.
  await b("add a world").click();
  assert.equal(await b("set up world").isDisabled(), true);
  await p.getByLabel("Repository link for this world").fill("https://github.com/fixture/re-wind");
  await box("copy repository to entire").click();
  assert.equal(await b("set up world").isDisabled(), true);
  await p.getByLabel("Destination Entire project").fill(" re-wind ");
  await box("keep world setting (automatic for new worlds)").click();
  await box("in workshop").click();
  await box("on host").click();
  await b("setup options").click();
  await p.getByLabel("Standalone HTML trial path").fill("trial/index.html");
  await p.getByLabel("Test command for this world, optional").fill("npm test");
  await shot("2-add");
  await b("set up world").click();
  await b(/^re-wind, setting up/, false).waitFor();
  assert.deepEqual(await last("line.onboard"), { link: "https://github.com/fixture/re-wind", destinations: ["workshop", "host"], inside: true, preview: "trial/index.html", check: "npm test", copyToEntire: "re-wind" });
  assert.equal(await p.getByLabel("Repository link for this world").inputValue(), "");
  // A refused request keeps the form and says why.
  await p.getByLabel("Repository link for this world").fill("https://entire.com/fixture/form");
  await p.evaluate(() => (window.trial.fail = true));
  await b("set up world").click();
  await p.getByText("setup-request-unanswered").waitFor();
  assert.equal(await p.getByLabel("Repository link for this world").inputValue(), "https://entire.com/fixture/form");
  await p.evaluate(() => (window.trial.fail = false));
  await b("close setup").click();

  // A world with a step left for the owner.
  await b(/^lanes-between, /, false).click();
  await p.getByText("Deploy key · yours: Add the key shown in the fixture to the repository.").waitFor();
  assert.equal(await p.getByText("Setup files · done").count(), 0);
  await b("setup").click();
  await p.getByText("Setup files · done: Pushed to a branch.").waitFor();
  await b("test trial setup").click();
  await p.getByText("The trial opened in workshop.").waitFor();
  assert.deepEqual(await last("line.test_trial_setup"), { id: "lanes-between" });
  await shot("3-setup");
  await b("i've done my steps").click();
  await p.getByText("in workshop", { exact: true }).waitFor();
  assert.deepEqual(await last("line.project_confirm"), { id: "lanes-between" });
  assert.equal(await b("i've done my steps").count(), 0);
  await b("all worlds").click();

  // A stopped setup retries with the world's own record.
  await b(/^gummi, /, false).click();
  await p.getByText("setup-copy-stopped").waitFor();
  await b("retry setup").click();
  await p.waitForFunction(() => window.trial.asked.filter(([n]) => n === "line.onboard").length === 3);
  assert.deepEqual(await last("line.onboard"), { link: "https://github.com/fixture/gummi", copyToEntire: "gummi" });
  assert.equal(await b("tasks").count(), 0);
  await b("all worlds").click();

  // One world, opened in place.
  await b(/^sleight, /, false).click();
  await p.getByText("1–12 of 26").waitFor();
  assert.deepEqual((await asked("wayfinder.worlds")).at(-1), { project: "sleight", query: "", filter: "current", offset: 0 });
  await shot("4-world");

  // Tasks: look, start, refresh, look again.
  await b("tasks").click();
  assert.equal(await b("review map").count(), 0);
  await b("continue").click();
  await b("start worktree and submit for review").click();
  await b("refresh findings").click();
  await p.getByText("Two trials are older than their base.").waitFor();
  await b("new investigation").click();
  await b("start worktree and submit for review").waitFor();
  const pin = "0".repeat(63 - 1) + "a7";
  assert.deepEqual((await asked("wayfinder.focus")).map((f) => [f.pin, f.task, f.action, f.attempt]), [[pin, "Continue", "inspect", undefined], [pin, "Continue", "start", 0], [pin, "Continue", "refresh", 0], [pin, "Continue", "inspect", 1]]);
  await b("outstanding work").click();
  await b("start investigation").waitFor();

  // Map: a failed creation says so, a made one brings its review and findings.
  await p.evaluate(() => (window.trial.fail = true));
  await b("create submission map").click();
  await p.getByText("world-map-create").waitFor();
  await p.getByText("world-history-read").waitFor();
  await p.evaluate(() => (window.trial.fail = false));
  await b("create submission map").click();
  await p.getByText("Submission map · revision status only · accuracy unverified").waitFor();
  assert.deepEqual(await last("wayfinder.create_world_map"), { project: "sleight" });
  assert.equal(await p.getByText("world-history-read").count(), 0);
  await b("review map").click();
  await b("start investigation").click();
  await b("refresh findings").click();
  await p.getByText(/Intake · Reads the form\./).waitFor();
  await p.getByText("unknown-station · No such station in this map.").waitFor();
  assert.equal(await b("flag in journal").count(), 1);
  await b("flag in journal").click();
  await b("apply explanation").waitFor();
  const finding = { station: "intake", evidence: "form.ts:12 reads the query, not the form.", method: "Reads the query string." };
  assert.deepEqual(await last("wayfinder.correct_map"), { project: "sleight", basis: "f".repeat(64), finding, apply: false });
  await shot("5-findings");
  await b("apply explanation").click();
  await p.waitForFunction(() => window.trial.asked.filter(([n]) => n === "wayfinder.correct_map").length === 2);
  assert.deepEqual(await last("wayfinder.correct_map"), { project: "sleight", basis: "f".repeat(64), finding, apply: true });
  await b("tasks").click();

  // Destinations: a choice is a draft until saved, and the save names what it replaces.
  await b("destinations").click();
  const routes = (await asked("wayfinder.routes")).length;
  await b("preferred browser").click();
  await b("fallback host").click();
  assert.equal((await asked("wayfinder.routes")).length, routes);
  await b("save destinations").click();
  await p.getByText("browser · host").waitFor();
  assert.deepEqual(await last("wayfinder.routes"), { project: "sleight", save: { first: "Browser", fallback: "Host" }, previous: { first: "Auto", fallback: "Auto" } });
  await b("preferred android").click();
  await b("cancel").click();
  assert.equal(await b("save destinations").count(), 0);
  await b("destinations").click();

  // Permissions: a rule is chosen, then saved or withdrawn.
  await b("permissions").click();
  await p.getByText("Merge · blocked").waitFor();
  assert.deepEqual(await last("wayfinder.policy"), { project: "sleight", global: false });
  await b("Force push allow").click();
  await b("cancel").click();
  await b("Merge allow").click();
  assert.equal((await asked("wayfinder.policy")).length, 1);
  await shot("6-permissions");
  await b("save allow").click();
  await p.getByText("Merge · permitted").waitFor();
  assert.deepEqual(await last("wayfinder.policy"), { project: "sleight", global: false, edit: { host: "GitHub", operation: "merge", rule: "allow", version: "v1" } });
  assert.equal(await b("save allow").count(), 0);
  await b("Entire").click();
  await p.getByText("Merge · blocked").waitFor();
  await b("all worlds · defaults").click();
  await b("Merge built-in").waitFor();
  assert.deepEqual(await last("wayfinder.policy"), { project: "sleight", global: true });
  await b("Delete branch deny").click();
  await b("set default · deny").waitFor();
  await b("cancel").click();
  await b("permissions").click();

  // History: pages of twelve, selection by pin, archive and restore.
  await b("next").click();
  await p.getByText("13–24 of 26").waitFor();
  await b("previous").click();
  await p.getByText("1–12 of 26").waitFor();
  assert.equal(await box("select, last note").count(), 0);
  await box("select, timing report").click();
  await box("select, sleeve pass 3").click();
  await box("select, sleeve pass 3").click();
  await box("select, sleeve pass 4").click();
  assert.equal((await last("wayfinder.worlds")).change, undefined);
  await shot("7-selected");
  await b("archive 2 in workshop").click();
  await p.getByText("1–12 of 24").waitFor();
  const hex = (n) => ("c" + n.toString(16)).padStart(64, "0");
  assert.deepEqual(await last("wayfinder.worlds"), { project: "sleight", query: "", filter: "current", offset: 0, change: { archive: true, pins: [hex(1), hex(3)] } });
  assert.equal(await b(/^archive \d/, false).count(), 0);
  await b("archived").click();
  await p.getByText("1–6 of 6").waitFor();
  assert.equal((await last("wayfinder.worlds")).change, undefined);
  await box("select, timing report").click();
  await b("restore 1 in workshop").click();
  await p.getByText("1–5 of 5").waitFor();
  assert.deepEqual((await last("wayfinder.worlds")).change, { archive: false, pins: [hex(1)] });
  await p.getByLabel("Find trials").fill("timing");
  await b("all").click();
  await p.getByText("1–1 of 1 · timing").waitFor();
  assert.deepEqual(await last("wayfinder.worlds"), { project: "sleight", query: "timing", filter: "all", offset: 0 });
  await b("record, timing report").click();
  await p.getByText("checks passed · review clean").waitFor();
  assert.deepEqual(await last("wayfinder.trial_record"), { project: "sleight", pin: ("b1").padStart(64, "0") });
  await b("session, timing report").click();
  await b("repair preview, timing report").click();
  await b("start worktree and submit for review").waitFor();
  assert.deepEqual(await last("wayfinder.focus"), { project: "sleight", pin: ("b1").padStart(64, "0"), task: "Repair preview", action: "inspect" });
  await shot("8-row");
  await b("timing report").click();
  assert.equal(await said(), "open trial · trial-2");
  // A listing that does not answer keeps what is shown and says so.
  await p.evaluate(() => (window.trial.fail = true));
  await p.getByLabel("Find trials").fill("zz");
  await b("search").click();
  await p.getByRole("alert").getByText("world-history-read").waitFor();
  await p.getByText("1–1 of 1 · timing").waitFor();
  await p.evaluate(() => (window.trial.fail = false));
  await b("reload").click();
  await p.getByText("1–1 of 1 · timing").waitFor();
  assert.equal(await p.getByRole("alert").count(), 0);
  await p.getByLabel("Find trials").fill("");
  await b("current").click();
  await p.getByText("1–12 of 25").waitFor();
  await tall("9-column");

  assert.deepEqual(errors, []);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
  // Nothing is boxed: no borders, radii, shadows or filled fields anywhere in the reading.
  const boxed = await p.evaluate(() => [...document.querySelectorAll("main *")].filter((e) => { const s = getComputedStyle(e); return parseFloat(s.borderTopWidth) || parseFloat(s.borderBottomWidth) || parseFloat(s.borderRadius) || s.boxShadow !== "none" || (/INPUT|TEXTAREA/.test(e.tagName) && s.backgroundColor !== "rgba(0, 0, 0, 0)"); }).length);
  assert.equal(boxed, 0);
  const small = await p.evaluate(() => [...document.querySelectorAll('main [role="button"], main [role="checkbox"]')].filter((e) => e.getBoundingClientRect().height < 30).length);
  assert.equal(small, 0);
  await b("all worlds").click();
  await b(/^sleight, /, false).waitFor();
  await p.close();
  console.log(tag, "worlds journey passed");
}
await browser.close();
