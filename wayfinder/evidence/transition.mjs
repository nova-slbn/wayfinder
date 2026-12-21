// A disposable local Git history, no real recipients, no remote and no owner records.
import { chromium } from "playwright-core";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  mkdirSync,
  unlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
test("queue interruption, correction, same profile rollback, stale replay and local acceptance", async () => {
  const home = mkdtempSync(join(tmpdir(), "wf-switch-"));
  const repo = join(home, "repo"),
    data = join(home, "data"),
    file = join(home, "profile.json"),
    msg = join(home, "messages");
  const pkg = resolve(process.env.WF_PACKAGE);
  const previous = resolve(process.env.ASSEMBLY_SRC, "bin/assembly");
  mkdirSync(repo);
  mkdirSync(data);
  writeFileSync(
    file,
    JSON.stringify({
      data,
      deck: join(home, "deck"),
      downloads: { host: "127.0.0.1", port: 0 },
    }),
  );
  writeFileSync(
    join(home, "paseo"),
    `#!/bin/sh
case "$1" in
 inspect) echo '{"Provider":"test","Model":"fixture"}' ;;
 send) [ "$2" = fixture ] || exit 1; cat "$4" >> "$HOME/messages"; test ! -f "$HOME/drop" ;;
 *) exit 2 ;;
esac
`,
    { mode: 0o700 },
  );
  const options = {
    cwd: repo,
    encoding: "utf8",
    timeout: 30000,
    env: {
      HOME: home,
      PATH: [home, dirname(process.execPath), "/usr/bin", "/bin"].join(":"),
      ASSEMBLY_CONFIG: file,
      PASEO_HOME: join(home, "paseo-home"),
      GIT_CONFIG_NOSYSTEM: "1",
    },
  };
  const git = (...args) => execFileSync("git", args, options).trim();
  git("init", "--quiet", "-b", "main");
  git("config", "user.name", "fixture");
  git("config", "user.email", "test@example.invalid");
  writeFileSync(
    join(repo, "assembly.json"),
    JSON.stringify({
      id: "daily",
      review: false,
      checks: [],
      untested: "Text-only rehearsal.",
      build: null,
      trial: { form: "words" },
    }),
  );
  const commit = (text) => {
    writeFileSync(join(repo, "README.md"), text);
    git("add", ".");
    git("commit", "-qm", text);
  };
  commit("original");
  git("switch", "-qc", "change");
  const id = "daily-change";
  function run(bin, args, success = true) {
    const result = spawnSync(bin, ["--json", ...args], options);
    assert.equal(result.status === 0, success, result.stdout + result.stderr);
    return JSON.parse(result.stdout);
  }
  const current = join(pkg, "bin/wayfinder");
  const read = (bin) => run(bin, ["show", id]).data;
  function submit(text) {
    writeFileSync(
      join(repo, "proof.html"),
      '<button onclick="this.textContent=42">' + text + "</button>",
    );
    commit(text);
    const marker = join(data, "plugin.alive");
    writeFileSync(marker, "");
    run(current, [
      "submit",
      "--agent",
      "fixture",
      "--title",
      "Trial text",
      "--summary",
      "Read the new text.",
      "--form",
      "words",
      "--item",
      "Read text => " + text,
      "--proof",
      "proof.html",
    ]);
    assert.equal(read(current).candidate.stage, "submitted");
    unlinkSync(marker);
    run(current, ["recover"]);
    const { target, candidate } = read(current);
    assert.equal(candidate.stage, "ready", JSON.stringify(candidate.event));
    assert.deepEqual(read(previous).target, target);
    assert.deepEqual(read(join(pkg, "bin/assembly")).target, target);
    return target;
  }
  const first = submit("first wording");
  const feedback = [
    "feedback",
    id,
    "--revision",
    first.revision,
    "--round",
    String(first.round),
    "--last-feedback=",
    "--",
    "correct-this-once",
  ];
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  async function visit(check) {
    const { url } = run(current, [
      "open",
      id,
      "--link",
      "--item",
      String(read(current).candidate.trial.items.findIndex((i) => i.proof) + 1),
    ]).data;
    const p = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    p.setDefaultTimeout(5000);
    p.on("pageerror", (e) => console.error(e.message));
    try {
      await p.goto(url);
      await p.frameLocator("#view").locator("button").click();
      await check(p);
    } finally {
      await p
        .getByText("end session")
        .click()
        .catch(() => {});
      await p.close();
    }
  }
  let second;
  try {
    await visit(async (p) => {
      await p.getByText("mark", { exact: true }).first().click();
      await p.getByLabel("Wayfinder mark").fill("correct-this-once");
      p.once("dialog", (d) => d.accept());
      await p.reload();
      await p.getByText("resume mark", { exact: true }).click();
      assert.equal(
        await p.getByLabel("Wayfinder mark").inputValue(),
        "correct-this-once",
      );
      await p.getByText("to daily · " + id).click();
      await p.getByText("review mark", { exact: true }).click();
      await p.getByText(/agent fixture/).waitFor();
      assert.equal(read(current).candidate.stage, "ready");
      await p.getByText("save and send").click();
      await p.getByText("sent to fixture", { exact: true }).waitFor();
      assert.equal(read(previous).candidate.stage, "working");
      // A deterministic disposable author consumes the queued instruction.
      // No model, provider credentials or outside recipient is involved.
      const instruction = readFileSync(msg, "utf8")
        .split("\n")
        .find((v) => v === "correct-this-once");
      const revision = new Map([
        ["correct-this-once", "corrected wording"],
      ]).get(instruction);
      assert.ok(revision);
      second = submit(revision);
      await p.getByText("check revision").click();
      await p.frameLocator("#view").getByText("corrected wording").waitFor();
      await p
        .locator(".comparison")
        .getByText(/correct-this-once/)
        .waitFor();
    });
  } catch (e) {
    await browser.close();
    throw e;
  }

  assert.equal(second.round, first.round + 1);
  run(current, feedback, false);
  assert.equal(readFileSync(msg, "utf8").split("correct-this-once").length, 2);
  try {
    await visit(async (p) => {
      await p
        .locator(".comparison")
        .getByText(/correct-this-once/)
        .waitFor();
      assert.ok(await p.locator("#lead").evaluate((c) => c.width > 300));
      if (process.env.WF_SHOTS)
        await p.screenshot({ path: join(process.env.WF_SHOTS, "return.png") });
      const post = (payload) =>
        p.evaluate(
          async (input) =>
            (
              await fetch("/session", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: "Bearer " + location.hash.slice(1),
                },
                body: JSON.stringify(input),
              })
            ).json(),
          payload,
        );
      const { hash, basis, targets } = await post({ op: "view", index: 0 });
      const mark = {
        op: "save",
        index: 0,
        hash,
        basis,
        include: true,
        text: "once-even-if-lost",
        send: { target: targets[0], intent: "observe" },
        media: [
          {
            type: "image/png",
            base64: (await p.screenshot()).toString("base64"),
          },
        ],
      };
      assert.equal(
        (
          await post({
            ...mark,
            send: {
              target: { ...targets[0], agentId: "other" },
              intent: "change",
            },
          })
        ).kind,
        "changed",
      );
      writeFileSync(join(home, "drop"), "");
      const result = await post(mark);
      assert.equal(
        result.delivery,
        "unknown",
        JSON.stringify(result).slice(0, 200),
      );
      assert.equal((await post(mark)).kind, "changed");
      const pending = read(previous).candidate.pendingFeedback;
      assert.equal(pending.agentId, "fixture");
      const messages = readFileSync(msg, "utf8");
      assert.ok(messages.includes(pending.attachments[0]));
      assert.ok(messages.includes(pending.token));
      assert.equal(messages.split("once-even-if-lost").length, 2);
      run(current, ["feedback-recover", id, pending.token, "delivered"]);
      assert.equal((await post(mark)).kind, "changed");
    });
  } finally {
    await browser.close();
  }
  run(current, ["accept", id]);
  assert.equal(git("rev-parse", "main"), second.revision);
  assert.equal(read(previous).candidate.stage, "deployed");
});
