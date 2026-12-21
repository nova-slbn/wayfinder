import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  existsSync,
  rmSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
const home = mkdtempSync(join(tmpdir(), "wf-browser-"));
const data = join(home, "data"),
  config = join(home, "profile.json");
writeFileSync(config, JSON.stringify({ data, deck: join(home, "deck") }));
const env = { HOME: home, PATH: process.env.PATH, ASSEMBLY_CONFIG: config };
const pkg = resolve(process.env.WF_PACKAGE);
// CHROME or WAYFINDER_CHROME names the browser; otherwise the one Playwright keeps is used.
const find = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, e.name);
    if (e.isDirectory()) {
      const found = find(path);
      if (found) return found;
    } else if (/^(headless_shell|chrome-headless-shell)$/.test(e.name))
      return path;
  }
};
const chrome =
  process.env.CHROME ||
  process.env.WAYFINDER_CHROME ||
  find(join(process.env.HOME, ".cache/ms-playwright"));
// Screenshots go to WF_SHOTS when it is set.
const shots = process.env.WF_SHOTS && resolve(process.env.WF_SHOTS);
if (shots) mkdirSync(shots, { recursive: true });
const shot = (p, name) =>
  shots ? p.screenshot({ path: join(shots, "browser-" + name + ".png") }) : null;
const rect = (locator) => locator.boundingBox();
const apart = (a, b) =>
  a.x + a.width <= b.x + 1 ||
  b.x + b.width <= a.x + 1 ||
  a.y + a.height <= b.y + 1 ||
  b.y + b.height <= a.y + 1;
const cli = (...args) =>
  JSON.parse(
    execFileSync(join(pkg, "bin/wayfinder"), ["--json", ...args], {
      encoding: "utf8",
      env,
      timeout: 25000,
    }),
  ).data;
async function session(args, run) {
  const { url } = cli("open", ...args, "--link");
  const { origin, hash } = new URL(url);
  const send = (data, token = hash.slice(1)) =>
    fetch(origin + "/session", {
      method: "POST",
      headers: {
        Origin: origin,
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
    });
  try {
    assert.equal((await send({ op: "list" }, "wrong")).status, 403);
    await run(url, send);
  } finally {
    await send({ op: "end" }).catch(() => {});
  }
}
test("The browser launcher opens a private interaction, draws and writes only the selected mark", async () => {
  assert.ok(cli("capabilities").commands.author.includes("open"));
  const browser = await chromium.launch({ executablePath: chrome });
  try {
    await session([], async (url) => {
      const token = new URL(url).hash.slice(1);
      const p = await browser.newPage({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
      });
      p.setDefaultTimeout(5000);
      const logs = [];
      p.on("console", (m) => logs.push(m.text()));
      p.on("pageerror", (e) => console.log("browser", e.message.slice(0, 150)));
      await p.goto(url);
      const frame = p.frameLocator("#view");
      const strip = p.getByRole("button", { name: "private mark" });
      await strip.waitFor();
      await p.evaluate(() => document.fonts.ready);
      // The star is the only identity, and the first trial is named on the floor.
      await p.getByRole("img", { name: "wayfinder" }).waitFor();
      assert.equal(await p.getByRole("heading").first().textContent(), "sleeve movement");
      for (const width of [320, 1024, 390]) {
        await p.setViewportSize({ width, height: 844 });
        await p.waitForTimeout(80);
        const title = await rect(p.getByRole("heading").first());
        const view = await rect(p.locator("#view"));
        const mark = await rect(strip);
        const leaf = await rect(
          p.getByRole("complementary", { name: "About this trial" }),
        );
        // Name, then the running proof, then its strip; nothing wider than the window.
        assert.ok(title.y + title.height <= view.y);
        assert.ok(apart(mark, view) && mark.x + mark.width <= width);
        assert.equal(mark.y >= view.y + view.height, width < 860);
        assert.ok(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
        assert.ok(view.height >= 300 && view.width >= width * 0.5);
        await strip.click();
        const editor = p.getByLabel("Wayfinder mark");
        await editor.waitFor();
        const slip = await rect(p.getByRole("dialog", { name: "mark" }));
        const box = await rect(editor);
        const proof = await rect(p.locator("#view"));
        // The mark and the running proof are both whole and in view: a paired view.
        assert.deepEqual(proof, view);
        assert.ok(apart(slip, proof));
        assert.ok(slip.y >= 0 && slip.y + slip.height <= 844 + 1);
        assert.ok(box.y + box.height <= 844);
        if (width >= 860) {
          // On a wide window the strip and the mark stand beside the proof, over the leaf.
          assert.ok(slip.x >= proof.x + proof.width && slip.x >= leaf.x - 1);
          assert.ok(box.width >= 320);
        } else assert.ok(box.width > width * 0.7);
        // Either way it hangs under the strip, over the leaf.
        assert.ok(slip.y >= mark.y + mark.height && slip.y >= leaf.y);
        await p.getByRole("button", { name: "close mark" }).click();
      }
      // Change something inside the running proof, whichever way it starts.
      const turn = frame.getByRole("button", { name: "double back" });
      const before = await turn.getAttribute("aria-pressed");
      await (before === "true" ? frame.getByRole("button", { name: "straight" }) : turn).tap();
      const changed = before === "true" ? "false" : "true";
      assert.equal(await turn.getAttribute("aria-pressed"), changed);
      await p.getByRole("button", { name: "draw", exact: true }).tap();
      const drawing = p.getByRole("dialog", { name: "drawing" }),
        canvas = drawing.locator("canvas");
      await canvas.waitFor();
      await canvas.evaluate(
        (el) =>
          new Promise((ok, fail) => {
            const end = setTimeout(() => fail(Error("image")), 3000);
            const read = () => {
              if (el.dataset.ready === "true") {
                clearTimeout(end);
                ok();
              } else requestAnimationFrame(read);
            };
            read();
          }),
      );
      const keep = drawing.getByRole("button", { name: "keep drawing" });
      const b = await canvas.boundingBox();
      await p.touchscreen.tap(b.x + b.width * 0.6, b.y + b.height * 0.3);
      await drawing.getByRole("button", { name: "undo" }).tap();
      assert.ok(await keep.isDisabled());
      await p.touchscreen.tap(b.x + b.width * 0.8, b.y + b.height * 0.5);
      await shot(p, "phone-drawing");
      await keep.tap();
      await p.getByLabel("Wayfinder mark").fill("Slow the turn.");
      await p.getByLabel("mark not saved").waitFor();
      await shot(p, "phone-mark");
      // An unsaved mark is not left behind without a yes.
      let asked = "";
      p.once("dialog", (d) => {
        asked = d.message();
        void d.dismiss();
      });
      await p.getByRole("button", { name: "end session" }).click();
      assert.equal(asked, "Discard the unsaved mark?");
      assert.equal(await p.getByLabel("Wayfinder mark").inputValue(), "Slow the turn.");
      await p.getByRole("button", { name: "review mark" }).tap();
      assert.equal(cli("map", "history", "daily").length, 0);
      await p.getByRole("button", { name: "save in journal" }).tap();
      await p.getByRole("heading", { name: "saved in journal" }).waitFor();
      assert.equal(await p.getByRole("button", { name: "add to conversation draft" }).count(), 0);
      const [note] = cli("map", "history", "daily");
      assert.ok(note.context.includes("sleeve movement"));
      assert.ok(readFileSync(note.files[0]).length > 1000);
      await p.getByRole("button", { name: "done" }).tap();
      // The proof kept running through all of it.
      assert.equal(await turn.getAttribute("aria-pressed"), changed);
      await shot(p, "standalone");
      // The link's secret is in neither the page nor its console.
      assert.ok(!(await p.content()).includes(token));
      assert.ok(!logs.join("\n").includes(token));
      await p.getByRole("button", { name: "end session" }).tap();
      await p.getByText("Trial closed.").waitFor();
      await p.close();
    });
    // A staged trial is listed ahead of the example for the length of one session.
    const staged = join(data, "candidates", "listed.json"),
      proof = join(data, "proofs", "listed", "r1-1-proof-page.html");
    mkdirSync(join(data, "proofs", "listed"), { recursive: true });
    mkdirSync(join(data, "candidates"), { recursive: true });
    writeFileSync(proof, "<b>staged proof</b>");
    writeFileSync(
      staged,
      JSON.stringify({ id: "listed", title: "demo", run: 1, stage: "ready", commit: "a".repeat(40), round: 1, event: { code: "ready" }, trial: { items: [{ title: "staged", proof }] } }),
    );
    try {
      await session([], async (url) => {
        const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
        p.setDefaultTimeout(5000);
        await p.goto(url);
        const frame = p.frameLocator("#view");
        await frame.getByText("staged proof", { exact: true }).waitFor();
        assert.equal(await p.getByRole("heading").first().textContent(), "demo · staged");
        // The other trial is chosen by name, with the keyboard.
        const other = p
          .getByRole("group", { name: "Trial" })
          .getByRole("button", { name: "sleeve movement" });
        await other.focus();
        await p.keyboard.press("Enter");
        await frame.getByText("show mine", { exact: true }).waitFor();
        assert.equal(await other.getAttribute("aria-current"), "true");
        await p.close();
      });
    } finally {
      rmSync(staged);
      rmSync(join(data, "proofs", "listed"), { recursive: true });
    }
    const file = join(home, "my example.html");
    writeFileSync(file, '<button onclick="this.textContent=42">try</button>');
    await session(["--html", file], async (url, send) => {
      const p = await browser.newPage();
      await p.goto(url);
      const button = p.frameLocator("#view").locator("button");
      await button.click();
      assert.equal(await button.textContent(), "42");
      assert.equal((await (await send({ op: "list" })).json()).length, 1);
      await p.close();
    });
  } finally {
    await browser.close();
  }
  assert.ok(!existsSync(join(data, "plugin.alive")));
});
// A session played from fixed answers: no trial, journal or agent is involved.
test("The page compares a trial with its feedback, sends a mark and follows it to the revised round", async () => {
  const origin = "http://wayfinder.test";
  const commit = "c".repeat(40);
  const target = {
    id: "fixture",
    project: "demo",
    agentId: "agent-one",
    revision: commit,
    round: 1,
    run: 1,
    lastFeedback: "",
  };
  // The first trial may be answered by either of two agents.
  const other = { ...target, id: "example", project: "wayfinder", agentId: "agent-two" };
  const entry = (round) => ({
    title: "demo · last note",
    subject: ["fixture", commit, "round " + round, "item 1", "proof"].join(" · "),
    round,
    request: "Hold the last note a beat longer.",
    prior: "fixture · " + commit + " · round 1 · item 1 · proof",
    reply: "The last note now holds for two beats.",
    detail: "Expect the last note to hold.",
  });
  const uid = "3b241101-e2bb-4255-8caf-4136c566a962";
  const browser = await chromium.launch({ executablePath: chrome });
  try {
    for (const [tag, width, height] of [
      ["phone", 384, 832],
      ["wide", 1280, 850],
    ]) {
      const entries = [
        entry(1),
        { title: "demo · timing report", subject: "fixture · " + commit + " · round 1 · item 2 · proof", detail: "Expect four rows." },
      ];
      const asked = [];
      let follows = 0;
      const answer = (input) => {
        if (input.op === "list") return [200, entries];
        if (input.op === "view")
          return input.index === 9
            ? [409, { kind: "changed" }]
            : [200, { html: "<style>body{font:18px serif;margin:24px}</style><h1 id=round>" + entries[input.index].title + " · round " + (entries[input.index].round ?? 1) + "</h1>", hash: "h" + input.index, basis: "b".repeat(64), targets: input.index === 1 ? [] : input.index === 0 ? [target, other] : [target] }];
        if (input.op === "save")
          return [200, { kind: "map", follow: !!input.send, delivery: input.send ? "sent" : undefined, recorded: uid, entries: [{ uid, text: input.text, context: entries[input.index].subject }] }];
        if (input.op === "follow") {
          follows++;
          if (follows === 1) return [200, { stage: "working" }];
          if (follows === 2) {
            entries.push(entry(2));
            return [200, { index: 2 }];
          }
          return [409, { kind: "changed" }];
        }
        return [200, {}];
      };
      const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: tag === "phone" ? 2 : 1 });
      await context.route(origin + "/**", async (route) => {
        const request = route.request(),
          path = new URL(request.url()).pathname;
        if (path === "/") return route.fulfill({ contentType: "text/html", body: readFileSync(join(pkg, "browser/index.html")) });
        if (path === "/app.js") return route.fulfill({ contentType: "text/javascript", body: readFileSync(join(pkg, "browser/app.js")) });
        if (path !== "/session" || request.headers().authorization !== "Bearer synthetic") return route.fulfill({ status: 403, body: "{}" });
        const input = request.postDataJSON();
        asked.push(input);
        const [status, body] = answer(input);
        return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
      });
      const p = await context.newPage();
      p.setDefaultTimeout(5000);
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto(origin + "/#synthetic");
      const frame = p.frameLocator("#view");
      await frame.locator("#round").waitFor();
      await p.evaluate(() => document.fonts.ready);
      const leaf = p.getByRole("complementary", { name: "About this trial" });
      // The floor names the trial with its exact facts; the leaf reads what was asked.
      assert.equal(await p.getByRole("heading").first().textContent(), "demo · last note");
      await p.getByText("cccccccccccc · round 1 · item 1 · proof").waitFor();
      await leaf.getByText("Hold the last note a beat longer.").waitFor();
      await shot(p, tag + "-1-feedback");
      await leaf.getByRole("button", { name: "trial 1" }).click();
      await leaf.getByText("The last note now holds for two beats.").waitFor();
      await leaf.getByText("Expect the last note to hold.").waitFor();
      assert.equal(await leaf.getByText("Hold the last note a beat longer.").count(), 0);
      await leaf.getByRole("button", { name: "source" }).click();
      await leaf.getByText("fixture · " + commit + " · round 1 · item 1 · proof").waitFor();
      if (tag === "phone") await leaf.getByRole("button", { name: "trials" }).click();
      const names = leaf.getByRole("group", { name: "Trial" }).getByRole("button");
      assert.deepEqual(await names.allTextContents(), ["demo · last note", "demo · timing report"]);
      await shot(p, tag + "-2-trials");
      // fit and actual size are told to the proof, which sizes itself.
      await p.getByRole("button", { name: "actual size" }).click();
      await p.getByRole("button", { name: "fit", exact: true }).click();
      // A mark for the trial's agent: written, reviewed, then saved and sent.
      await p.getByRole("button", { name: "mark", exact: true }).click();
      const slip = p.getByRole("dialog", { name: "mark" });
      // The mark itself offers everyone it may go to, beside "private"; the page has no chooser of its own.
      assert.equal(await slip.getByRole("button", { name: "private", exact: true }).getAttribute("aria-pressed"), "true");
      await slip.getByRole("button", { name: "to wayfinder · example" }).click();
      await slip.getByText(/^change · wayfinder · example · c+ · round 1 · agent agent-two$/).waitFor();
      assert.equal(await p.getByText("a mark can go to").count(), 0);
      assert.equal(await p.getByRole("group", { name: "Recipient" }).count(), 0);
      await slip.getByRole("button", { name: "to demo · fixture" }).click();
      await slip.getByText(/^change · demo · fixture · c+ · round 1 · agent agent-one$/).waitFor();
      // What is kept with the mark names the trial. This page is no conversation.
      await slip.getByText(entries[0].subject, { exact: true }).waitFor();
      assert.equal(await slip.getByText(/conversation/).count(), 0);
      await slip.getByLabel("Wayfinder mark").fill("Two beats is right.");
      await shot(p, tag + "-3-mark");
      assert.ok(apart(await rect(slip), await rect(p.locator("#view"))));
      await slip.getByRole("button", { name: "review mark" }).click();
      assert.equal(asked.filter((a) => a.op === "save").length, 0);
      await slip.getByRole("button", { name: "save and send" }).click();
      await slip.getByText("sent to agent-one").waitFor();
      const saved = asked.find((a) => a.op === "save");
      assert.deepEqual(
        { ...saved, media: undefined },
        { op: "save", basis: "b".repeat(64), index: 0, hash: "h0", send: { target, intent: "change" }, media: undefined, text: "Two beats is right.", include: true },
      );
      await slip.getByRole("button", { name: "done" }).click();
      // The sent mark is followed: the stage first, then the revised round.
      const check = p.getByRole("button", { name: "check revision" });
      await p.getByText("working", { exact: true }).waitFor();
      await shot(p, tag + "-4-working");
      await check.click();
      await p.getByText("working", { exact: true }).waitFor();
      assert.equal(await frame.locator("#round").textContent(), "demo · last note · round 1");
      await check.click();
      await frame.getByText("demo · last note · round 2").waitFor();
      await p.getByText("cccccccccccc · round 2 · item 1 · proof").waitFor();
      assert.equal(await check.count(), 0);
      assert.deepEqual(await p.evaluate(() => history.state), { index: 2 });
      await shot(p, tag + "-5-followed");
      // A draft left on a trial is asked about before another is opened.
      await p.getByRole("button", { name: "mark", exact: true }).click();
      await slip.getByLabel("Wayfinder mark").fill("Not saved yet.");
      await slip.getByRole("button", { name: "close", exact: true }).click();
      await p.getByRole("button", { name: "resume mark" }).waitFor();
      assert.equal(
        await p.evaluate(() => Object.keys(sessionStorage).join("|")),
        "#synthetic.h2." + entries[2].subject,
      );
      if (tag === "phone") await leaf.getByRole("button", { name: "trials" }).click();
      p.once("dialog", (d) => void d.dismiss());
      await names.nth(1).click();
      assert.equal(await p.getByRole("heading").first().textContent(), "demo · last note");
      p.once("dialog", (d) => void d.accept());
      await names.nth(1).click();
      await frame.getByText("demo · timing report · round 1").waitFor();
      assert.equal(await p.evaluate(() => sessionStorage.length), 0);
      // This trial has no recipient, so its mark is private; one pane needs no chooser.
      await p.getByRole("button", { name: "private mark" }).waitFor();
      await leaf.getByText("Expect four rows.").waitFor();
      // Back on the revised round the discarded draft does not return.
      if (tag === "phone") await leaf.getByRole("button", { name: "trials" }).click();
      await names.nth(2).click();
      await frame.getByText("demo · last note · round 2").waitFor();
      await p.getByRole("button", { name: "mark", exact: true }).waitFor();
      // A revision that cannot be matched, and a trial that cannot be read, each say so once.
      await p.getByRole("button", { name: "mark", exact: true }).click();
      await slip.getByRole("button", { name: "to demo · fixture" }).click();
      await slip.getByLabel("Wayfinder mark").fill("Again.");
      await slip.getByRole("button", { name: "review mark" }).click();
      await slip.getByRole("button", { name: "save and send" }).click();
      await slip.getByRole("button", { name: "done" }).click();
      await check.click();
      await leaf.getByText("WF-FOLLOW").waitFor();
      assert.equal(await leaf.getByRole("alert").first().innerText(), "I couldn’t match the revised proof.\nOpen the candidate’s history in workshop.\nWF-FOLLOW");
      await shot(p, tag + "-6-unmatched");
      await p.evaluate(() => history.replaceState({ index: 9 }, ""));
      entries.length = 10;
      entries.fill(entry(3), 3);
      await p.reload();
      await leaf.getByText("WF-OPEN-VIEW").waitFor();
      assert.equal(await leaf.getByRole("alert").first().innerText(), "I couldn't reach this trial.\nThe link expired or the source changed. Run wayfinder open again.\nWF-OPEN-VIEW");
      await p.getByLabel("no trial is open").waitFor();
      await shot(p, tag + "-7-unreachable");
      assert.ok(!(await p.content()).includes("synthetic"));
      await p.getByRole("button", { name: "end session" }).click();
      await p.getByText("Trial closed.").waitFor();
      await shot(p, tag + "-8-closed");
      assert.deepEqual(errors, []);
      await context.close();
    }
  } finally {
    await browser.close();
  }
});
test("A staged trial link refuses stale records and excludes other files", async () => {
  const id = "fixture",
    dir = join(data, "proofs", id),
    proof = join(dir, "r1-1-proof-page.html");
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(data, "candidates"), { recursive: true });
  writeFileSync(proof, "<b>first revision</b>");
  const folder = "b".repeat(32);
  const published = join(data, "downloads", folder);
  mkdirSync(published, { recursive: true });
  mkdirSync(join(data, "keys"), { recursive: true });
  writeFileSync(join(data, "keys/feedback-token"), "fixture");
  writeFileSync(join(published, "trial.html"), "<b>generated preview</b>");
  const record = (round) =>
    writeFileSync(
      join(data, "candidates", id + ".json"),
      JSON.stringify({
        id,
        title: "demo",
        run: 1,
        stage: "ready",
        commit: "a".repeat(40),
        round,
        event: { code: "ready" },
        trial: {
          items: [
            { title: "example", proof },
            { title: "outside", proof: join(home, "my example.html") },
            {
              title: "generated",
              proof: "project:preview",
              proofUrl: "http://127.0.0.1:6769/d/" + folder + "/trial.html",
            },
          ],
        },
      }),
    );
  record(1);
  await session([id], async (url, send) => {
    assert.equal((await (await send({ op: "list" })).json()).length, 2);
    assert.match(
      (await (await send({ op: "view", index: 1 })).json()).html,
      /generated preview/,
    );
    const view = await (await send({ op: "view", index: 0 })).json();
    assert.ok(view.html.includes("first revision"));
    record(2);
    assert.equal(
      (
        await send({
          op: "save",
          index: 0,
          basis: view.basis,
          hash: view.hash,
          text: "stale note",
        })
      ).status,
      409,
    );
    assert.equal((await send({ op: "view", index: 0 })).status, 409);
  });
});
test(
  "Desktop and Android launch the same private URL and release the reverse route",
  { skip: process.platform !== "linux" },
  async () => {
    // No external browser, Android hardware or existing debugging server.
    const bin = join(home, "tools");
    mkdirSync(bin);
    for (const cmd of ["adb", "xdg-open"])
      writeFileSync(
        join(bin, cmd),
        '#!/bin/sh\nprintf "%s\\n" "$*" >>"$HOME/launch"\n',
        { mode: 0o700 },
      );
    const original = env.PATH;
    env.PATH = bin + ":" + original;
    try {
      for (const flag of [[], ["--android"]]) {
        const { url } = cli("open", "--demo", "sleeve-movement", ...flag);
        const { origin, hash, port } = new URL(url);
        const log = () => readFileSync(join(home, "launch"), "utf8");
        try {
          assert.ok(log().includes(url));
          if (flag.length)
            assert.ok(
              log().includes(
                "reverse --no-rebind tcp:" + port + " tcp:" + port,
              ),
            );
        } finally {
          await fetch(origin + "/session", {
            method: "POST",
            headers: {
              Origin: origin,
              Authorization: "Bearer " + hash.slice(1),
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ op: "end" }),
          });
        }
        if (flag.length) {
          const expected = "reverse --remove tcp:" + port;
          for (let i = 0; i < 40 && !log().includes(expected); i++)
            await new Promise((r) => setTimeout(r, 50));
          assert.ok(log().includes(expected));
        }
      }
    } finally {
      env.PATH = original;
    }
  },
);
test("A loose sketch needs a deliberate wayfinder binding and refuses a replaced recipient", async () => {
  const file = join(home, "isolated.html");
  writeFileSync(file, "<p>Private</p>");
  const id = "wayfinder-example";
  mkdirSync(join(data, "candidates"), { recursive: true });
  const record = (agentId) =>
    writeFileSync(
      join(data, "candidates", id + ".json"),
      JSON.stringify({
        id,
        title: "test",
        project: "wayfinder",
        agentId,
        commit: "b".repeat(40),
        round: 1,
        run: 1,
        stage: "ready",
        history: [],
      }),
    );
  record("first");
  const view = async (send) => (await send({ op: "view", index: 0 })).json();
  await session(["--html", file], async (_, send) =>
    assert.deepEqual((await view(send)).targets, []),
  );
  await session(["--html", file, "--wayfinder", id], async (_, send) => {
    const { hash, basis, targets } = await view(send);
    assert.equal(targets[0].agentId, "first");
    record("replacement");
    const payload = {
      op: "save",
      index: 0,
      basis,
      hash,
      text: "private",
      send: { target: targets[0], intent: "observe" },
    };
    assert.equal((await send(payload)).status, 409);
  });
});
