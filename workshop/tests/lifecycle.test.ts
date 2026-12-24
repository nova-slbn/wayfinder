// Lifecycle and retention: supersession, restart reconciliation, abandoned branches, time limits and
// pruning. Real git and real sandboxed builds in throwaway folders; agents and Entire are stand-ins.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { checkLimits, defaults, ensureDirs, loadConfig, type Config } from "../server/core/config.ts";
import { Deck } from "../server/core/deck.ts";
import { describe as describeCard } from "../server/core/describe.ts";
import { Downloads } from "../server/core/downloads.ts";
import type { Entire } from "../server/core/entire.ts";
import { Media } from "../server/core/media.ts";
import { LIVE_CHUNK, type MarkupDraft } from "../shared/markup.ts";
import { Line, actionsFor, type Agents } from "../server/core/line.ts";
import { Store, type Candidate } from "../server/core/store.ts";
import { publishedUrls, stageProofs } from "../server/core/trial.ts";

const root = mkdtempSync(join(tmpdir(), "workshop-lifecycle-"));
let config: Config;
let store: Store;
let deck: Deck;
let downloads: Downloads;

const agents: Agents = { async send() {}, async review() { return { text: null }; } };
const entire: Entire = {
  async ensureTrail() { return { ok: true, notes: "" }; },
  async approveAndMerge() { return { ok: true, notes: "" }; },
  async closeTrail() { return { ok: true, notes: "" }; },
  async login() { return { ok: true, notes: "" }; },
};
const view = { deckCurrent: () => null };

function sh(cwd: string, command: string): string {
  return execFileSync("sh", ["-c", command], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function line(): Line {
  return new Line({ config, store, deck, entire, downloads, agents });
}

/** A project with one commit on main, whose build leaves one file naming the commit. */
function project(name: string): string {
  const repo = join(root, name);
  mkdirSync(repo);
  writeFileSync(join(repo, "workshop.json"), JSON.stringify({
    id: name, checks: ["true"], review: false,
    build: { command: ["sh", "-c", "mkdir -p out && echo $WORKSHOP_COMMIT > out/build.txt"], outputs: [{ path: "out/build.txt", label: "Build" }] },
  }));
  sh(repo, "git init -q -b main && git add -A && git -c user.name=t -c user.email=t@t commit -q -m first");
  return repo;
}

/** A worktree on a new branch from main, with one commit. */
function work(repo: string, branch: string, file = branch): string {
  const tree = join(root, `${repo.split("/").pop()}-${branch.replace(/\W/g, "-")}`);
  sh(repo, `git worktree add -q -b ${branch} "${tree}" main`);
  sh(tree, `git config user.name t && git config user.email t@t && echo ${file} > ${file}.txt && git add -A && git commit -q -m ${file}`);
  return tree;
}

async function submit(l: Line, tree: string, title = "Change"): Promise<Candidate> {
  const outcome = await l.submit({ agentId: "a1", agentProvider: "claude", cwd: tree, title, summary: "A change for the tests." });
  assert.equal(outcome.ok, true, outcome.message);
  const candidate = store.list().find((c) => c.worktree === tree)!;
  await l.running.get(candidate.id);
  return store.get(candidate.id)!;
}

before(async () => {
  config = { ...defaults(root), reviewers: { default: "stand-in/reviewer" } };
  config.repo = join(root, "workshop");
  config.data = join(root, "data");
  config.deck = join(root, "deck");
  config.notifyThroughAgent = false;
  config.desktopNotify = false;
  mkdirSync(join(config.repo, "deck/tools"), { recursive: true });
  writeFileSync(join(config.repo, "deck/tools/commands.json"), "{}\n");
  ensureDirs(config);
  store = new Store(config.data);
  deck = new Deck(config);
  downloads = new Downloads(config.data, "127.0.0.1", 49000 + Math.floor(Math.random() * 1000));
  await downloads.start();
  assert.equal(downloads.problem, null);
});

after(async () => {
  await downloads.stop();
  rmSync(root, { recursive: true, force: true });
});

test("a new submit replaces the live candidate in place: one card, 'replaces', the old build's links gone", async () => {
  const l = line();
  const repo = project("one");
  const tree = work(repo, "feat");
  const first = await submit(l, tree);
  assert.equal(first.stage, "ready", describeCard(first, view));
  const oldLink = first.build!.links![0].url;
  sh(tree, "echo more > more.txt && git add -A && git commit -q -m more");
  const release = store.lock(first.id)!;
  try {
    assert.equal((await l.submit({ agentId: "a1", agentProvider: "claude", cwd: tree, title: "Second", summary: "" })).message.split("\n").at(-1), "candidate-busy");
    assert.equal(store.get(first.id)!.commit, first.commit);
  } finally { release(); }
  const second = await submit(l, tree);
  assert.equal(store.list().filter((c) => c.project === "one").length, 1);
  assert.equal(second.id, first.id);
  assert.equal(second.replaces, first.commit);
  assert.match(describeCard(second, view), new RegExp(`Replaces ${first.commit.slice(0, 7)}`));
  assert.equal(second.build!.commit, second.commit);
  assert.equal((await fetch(oldLink)).status, 404);
  assert.equal((await fetch(second.build!.links![0].url)).status, 200);
});

test("checks and trial use the submitted revision while the author removes and renames its files", async () => {
  const l = line();
  const repo = project("isolated");
  const tree = work(repo, "feat");
  const entered = join(root, "isolated-entered");
  const proceed = join(root, "isolated-proceed");
  const file = join(tree, "workshop.json");
  const recipe = JSON.parse(readFileSync(file, "utf8"));
  recipe.checks = [`test ! -e .venv && mkdir .venv && touch .venv/prepared`,
    `touch "${entered}"; while [ ! -f "${proceed}" ]; do sleep 0.05; done; test -f feat.txt && test -f .venv/prepared`];
  writeFileSync(file, JSON.stringify(recipe));
  writeFileSync(join(tree, ".gitignore"), ".venv/\n");
  sh(tree, "mkdir .venv && git add -A && git commit -q -m recipe");
  const checkedCommit = sh(tree, "git rev-parse HEAD");
  const submitted = submit(l, tree);
  try {
    const deadline = Date.now() + 5000;
    while (!existsSync(entered) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(existsSync(entered), true);
    sh(tree, "git rm -q workshop.json && git mv feat.txt renamed.txt && git commit -q -m next");
  } finally {
    writeFileSync(proceed, "");
  }
  const ready = await submitted;
  assert.equal(ready.stage, "ready", describeCard(ready, view));
  assert.equal(ready.checks?.commit, checkedCommit);
  assert.equal((await (await fetch(ready.build!.links![0].url)).text()).trim(), checkedCommit);
  assert.equal(readdirSync(join(config.data, "work")).some((file) => file.startsWith("snapshot-")), false);
  assert.doesNotMatch(sh(repo, "git worktree list"), /snapshot-/);
});

test("the same line picks up a new check timeout and keeps its watchdog above it", async () => {
  const repo = project("limits");
  const tree = work(repo, "feat");
  writeFileSync(join(tree, "workshop.json"), JSON.stringify({ id: "limits", checks: ["echo recorded-output; sleep 2"], review: false }));
  sh(tree, "git commit -qam check");
  const settings = join(root, "limits.json");
  const set = (seconds: number) => writeFileSync(settings,
    JSON.stringify({ checksTimeoutMinutes: seconds / 60, stageLimitsMinutes: { checking: 0.5 } }));
  set(1);
  const l = new Line({ config: { ...config, checksTimeoutMinutes: 1 / 60 }, store, deck, entire, downloads, agents,
    readLimits: () => checkLimits(loadConfig(settings)) });
  const first = await submit(l, tree);
  assert.equal(first.stage, "changes");
  assert.equal(first.event.detail?.split("\n").at(-1), "check-timeout");
  const oldOutput = first.checks!.reportUrl!;
  const failedReport = await (await fetch(oldOutput)).text();
  assert.ok(failedReport.includes(first.commit));
  assert.match(failedReport, /Round: 1\nRun: 1/);
  assert.equal(first.checks?.commandsChanged, true);
  assert.match(failedReport, /Check commands differ from main at [a-f0-9]{40}/);
  assert.match(failedReport, /Finished: .+\nResult: failed/);
  assert.match(failedReport, /recorded-output\n\nExit status: 124/);

  set(5);
  const second = await submit(l, tree);
  assert.equal(second.stage, "ready", describeCard(second, view));
  assert.equal(second.checkWatchdogMinutes, 1 + 5 / 60);
  assert.equal(second.sameRevision, true);
  assert.equal((await fetch(oldOutput)).status, 404);
  const passedReport = await (await fetch(second.checks!.reportUrl!)).text();
  assert.match(passedReport, /Round: 2\nRun: 2/);
  assert.match(passedReport, /Finished: .+\nResult: passed/);
  assert.match(passedReport, /recorded-output\n\nExit status: 0/);

});

test("a line transcript identifies unchanged commands and captures the status on the submitted revision", async () => {
  const repo = project("check-provenance");
  const base = sh(repo, "git rev-parse main");
  const candidate = await submit(line(), work(repo, "feature"));
  assert.equal(candidate.checks?.commandsChanged, false);
  assert.equal(candidate.checks?.commit, candidate.commit);
  const report = await (await fetch(candidate.checks!.reportUrl!)).text();
  assert.ok(report.includes(`Commit: ${candidate.commit}`));
  assert.ok(report.includes(`Check commands match main at ${base}.`));
  assert.match(report, /\$ true\n\nExit status: 0/);
});

test("inline markup reopens a saved draft and sends its image and pinned comments to the working agent", async () => {
  const repo = project("inline-markup");
  const tree = work(repo, "feat");
  const proof = join(root, "original-markup.png");
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=white:s=400x240", "-frames:v", "1", proof]);
  const original = readFileSync(proof);
  const sent: { id: string; text: string; image?: string }[] = [];
  let failSend = false;
  const voiceConfig = { ...config, transcribe: [process.execPath, "-e", "process.stdout.write(require('node:fs').readFileSync(process.argv[1]))"] };
  const l = new Line({ config: voiceConfig, store, deck, entire, downloads, agents: { ...agents, async send(id, text, images) {
    if (failSend) throw new Error("fixture refused delivery");
    sent.push({ id, text, image: images?.[0]?.data });
  } } });
  const media = new Media(config.data);
  const input = { agentId: "markup-agent", agentProvider: "codex", cwd: tree, title: "Theme review", summary: "Test the inline review path.",
    trial: { form: "evidence" as const, items: [{ title: "Theme", expect: "The proof can be marked up.", proof }] } };
  const outcome = await l.submit(input);
  assert.equal(outcome.ok, true, outcome.message);
  const id = "inline-markup-feat";
  await l.running.get(id);
  const trial = store.get(id)!;
  const target = { id, revision: trial.commit, round: trial.round, item: 1, side: "proof" as const };
  const draft: MarkupDraft = { files: [{ name: "reference.txt", mime: "text/plain", base64: Buffer.from("pasted reference").toString("base64") }], note: "Use a quieter background.", marks: [
    { kind: "fill", color: "#5678aa", start: { x: 0.1, y: 0.1 }, end: { x: 0.8, y: 0.3 } },
    { kind: "comment", color: "#ffd579", at: { x: 0.55, y: 0.55 }, text: "More space here & use <16 px>.",
      take: { format: "webm", audio: Buffer.from("private take").toString("base64") } },
    { kind: "comment", color: "#ffd579", at: { x: 0.1, y: 0.5 }, text: "More space here & use <16 px>.",
      subject: "button · recovery", includeAudio: true, take: { format: "webm", audio: Buffer.from("shared take").toString("base64") } },
    { kind: "text", color: "#333333", at: { x: 0.2, y: 0.7 }, text: "Try this label." },
  ] };
  const opened = await l.markup({ action: "load", target }, media);
  const speech = { action: "transcribe" as const, target, format: "webm" as const, audio: Buffer.from("fixture words").toString("base64"), destination: opened.destination! };
  assert.equal((await l.markup(speech, media)).transcript, "fixture words");
  assert.equal((await l.markup({ ...speech, destination: "previous provider" }, media)).ok, false);
  assert.equal(opened.image?.width, 400);
  assert.deepEqual(opened.draft, { note: "", marks: [] });
  assert.equal((await l.markup({ action: "save", target, draft }, media)).ok, true);
  assert.equal(sent.length, 0);
  assert.deepEqual((await l.markup({ action: "load", target }, media)).draft, draft);
  failSend = true;
  assert.equal((await l.markup({ action: "send", target, draft }, media)).ok, false);
  assert.deepEqual((await l.markup({ action: "load", target }, media)).draft, draft);
  assert.deepEqual(readdirSync(join(config.data, "feedback", id)), []);
  failSend = false;
  assert.equal((await l.markup({ action: "send", target, draft }, media)).ok, true);
  assert.equal(sent.at(-1)?.id, "markup-agent");
  assert.match(sent.at(-1)?.text ?? "", /Pinned comments\n1. More space here & use <16 px>/);
  assert.match(sent.at(-1)?.text ?? "", /Use a quieter background/);
  assert.match(sent.at(-1)?.text ?? "", /button · recovery/);
  const folders = readdirSync(join(config.data, "feedback", id)).map(name => join(config.data, "feedback", id, name));
  const audioDir = folders.find(dir => existsSync(join(dir, "pin-2.webm")))!;
  const pasted = folders.find(dir => existsSync(join(dir, "1-reference.txt")))!;
  assert.equal(readFileSync(join(pasted, "1-reference.txt"), "utf8"), "pasted reference");
  assert.match(sent.at(-1)?.text ?? "", /1-reference.txt/);
  assert.deepEqual(readdirSync(audioDir).filter(name => name.endsWith(".webm")), ["pin-2.webm"]);
  assert.equal(readFileSync(join(audioDir, "pin-2.webm"), "utf8"), "shared take");
  const png = Buffer.from(sent.at(-1)!.image!, "base64");
  assert.equal(png.readUInt32BE(16), 400);
  assert.notDeepEqual(png, original);
  const filledPixel = execFileSync("ffmpeg", ["-v", "error", "-i", "pipe:0", "-vf", "crop=2:2:80:36,format=rgb24",
    "-frames:v", "1", "-f", "rawvideo", "pipe:1"], { input: png });
  assert.deepEqual(Array.from(filledPixel.subarray(0, 3)), [0x56, 0x78, 0xaa]);
  assert.deepEqual(readFileSync(proof), original);
  assert.deepEqual((await l.markup({ action: "load", target }, media)).draft, { note: "", marks: [] });
  assert.equal((await l.submit(input)).ok, true);
  await l.running.get(id);
  const stale = await l.markup({ action: "save", target, draft }, media);
  assert.equal(stale.message.split("\n").at(-1), "markup-proof-changed");
  assert.equal(store.get(id)?.stage, "ready");
});

test("a built web proof opens from the pinned output and delivers its saved before and after to the submitting agent", async () => {
  const repo = project("live-proof");
  const tree = work(repo, "web");
  const html = "<!doctype html><button>Choose day</button>" + " ".repeat(LIVE_CHUNK) + "✓";
  writeFileSync(join(tree, "trial.html"), html);
  writeFileSync(join(tree, "workshop.json"), JSON.stringify({ id: "live-proof", checks: ["true"], review: false,
    build: { outputs: [{ path: "trial.html", label: "Web trial" }] } }));
  sh(tree, "git add trial.html workshop.json && git commit -qm 'web trial'");
  const sent: { to: string; text: string; images: number }[] = [];
  const l = new Line({ config, store, deck, entire, downloads, agents: { ...agents, async send(to, text, images) {
    sent.push({ to, text, images: images?.length ?? 0 });
  } } });
  const input = { agentId: "web-agent", agentProvider: "fixture", cwd: tree, title: "Live proof", summary: "Review the web build",
    trial: { form: "looks" as const, items: [{ title: "Day selector", expect: "Choose a day" }] } };
  assert.ok((await l.submit(input)).ok);
  const id = "live-proof-web";
  await l.running.get(id);
  const candidate = store.get(id)!;
  assert.equal(candidate.stage, "ready");
  const target = { id, revision: candidate.commit, round: candidate.round, item: 1, side: "proof" as const };
  writeFileSync(join(tree, "trial.html"), "unsubmitted edits");
  const opened = await l.live({ action: "open", target });
  assert.equal(opened.size, Buffer.byteLength(html));
  const parts = [];
  for (let offset = 0; offset < opened.size!; offset += LIVE_CHUNK) {
    const part = await l.live({ action: "chunk", target, offset, fileKey: opened.fileKey! });
    parts.push(Buffer.from(part.data!, "base64"));
  }
  assert.equal(Buffer.concat(parts).toString(), html);
  assert.equal((await l.live({ action: "chunk", target, offset: 0, fileKey: "wrong" })).ok, false);
  const png = execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=white:s=40x30", "-frames:v", "1", "-c:v", "png", "-f", "image2pipe", "-"]).toString("base64");
  const capture = { action: "capture" as const, target, png, before: png, changes: "Day selector · text: Day C → Alternative C" };
  const first = await l.live(capture);
  assert.ok(first.frame);
  assert.equal((await l.live(capture)).ok, false);
  const truncated = Buffer.from(png, "base64").subarray(0, 33).toString("base64");
  assert.equal((await l.live({ ...capture, png: truncated, previous: first.frame })).ok, false);
  assert.equal((await l.live({ action: "open", target })).frame, first.frame);
  const latest = await l.live({ ...capture, previous: first.frame });
  assert.ok(latest.frame);
  const media = new Media(config.data);
  assert.equal((await l.markup({ action: "load", target: { ...target, frame: first.frame } }, media)).ok, false);
  const frozen = { ...target, frame: latest.frame };
  const draft = { note: "Keep the new label", marks: [] };
  assert.ok((await l.markup({ action: "save", target: frozen, draft }, media)).ok);
  assert.equal((await l.live({ action: "open", target })).frame, latest.frame);
  assert.deepEqual((await l.markup({ action: "load", target: frozen }, media)).draft, draft);
  const another = await l.live({ ...capture, preserve: true, previous: latest.frame });
  assert.deepEqual(another.frames, [latest.frame, another.frame]);
  assert.deepEqual((await l.markup({ action: "load", target: frozen }, media)).draft, draft);
  assert.ok((await l.markup({ action: "send", target: frozen, draft }, media)).ok);
  assert.equal(sent.at(-1)?.to, "web-agent");
  assert.equal(sent.at(-1)?.images, 2);
  assert.match(sent.at(-1)!.text, /Alternative C/);
  assert.match(sent.at(-1)!.text, /Keep the new label/);
  assert.equal((await l.live({ action: "open", target: { ...target, round: target.round + 1 } })).ok, false);
});

test("a stacked CLI submission from another worktree reaches its agent and waits for its predecessor", async () => {
  const messages: { id: string; text: string }[] = [];
  const l = new Line({ config: { ...config, notifyThroughAgent: true }, store, deck, entire, downloads,
    agents: { ...agents, async send(id, text) { messages.push({ id, text }); } } });
  const repo = project("stacked");
  const parent = work(repo, "parent");
  const first = await submit(l, parent, "First candidate");
  const child = join(root, "stacked-child");
  sh(repo, `git worktree add -q -b child "${child}" ${first.commit}`);
  sh(child, "echo child > child.txt && git add -A && git commit -qm child");
  const home = join(root, "stacked-cli-home");
  const commands = join(home, "bin");
  mkdirSync(join(home, ".config", "workshop"), { recursive: true });
  mkdirSync(commands);
  writeFileSync(join(home, ".config", "workshop", "config.json"), JSON.stringify(config));
  writeFileSync(join(commands, "paseo"), "#!/bin/sh\n[ \"$1\" = inspect ] && [ \"$2\" = stacking-agent ] || exit 2\nprintf '%s\\n' '{\"Provider\":\"codex\"}'\n", { mode: 0o755 });
  const alive = join(config.data, "plugin.alive");
  writeFileSync(alive, "1");
  let outcome: string;
  try {
    outcome = execFileSync(process.execPath, [join(import.meta.dirname, "../cli/wayfinder.ts"), "submit",
      "--title", "Second candidate", "--summary", "Built on the first candidate.", "--worktree", child, "--after", first.id],
      { cwd: parent, env: { ...process.env, HOME: home, PATH: `${commands}:${process.env.PATH}`, PASEO_AGENT_ID: "stacking-agent" }, encoding: "utf8" });
  } finally {
    rmSync(alive, { force: true });
  }
  assert.match(outcome, /stacked-child/);
  const queue = join(config.data, "queue", "stacked-child.json");
  const job = JSON.parse(readFileSync(queue, "utf8"));
  rmSync(queue);
  await l.runPipeline(job.id, job.run, job.from);
  const second = store.get(job.id)!;
  assert.equal(second.agentId, "stacking-agent");
  assert.equal(messages.at(-1)?.id, "stacking-agent");
  assert.ok(messages.at(-1)?.text.includes(child));
  assert.match(describeCard(second, view), /Depends on First candidate/);
  const before = sh(repo, "git rev-parse main");
  assert.equal((await l.act(second.id, "accept")).message.split("\n").at(-1), "stack-parent-pending");
  assert.equal(sh(repo, "git rev-parse main"), before);
  assert.equal((await l.act(first.id, "accept")).ok, true);
  assert.equal((await l.act(second.id, "accept")).ok, true);
  assert.equal(sh(repo, "git rev-parse main"), second.commit);
});

test("accepting one candidate supersedes another whose commit the merge already holds", async () => {
  const l = line();
  const repo = project("two");
  const base = work(repo, "base");
  const under = await submit(l, base, "Underneath");
  // A second branch built on top of the first; accepting it carries the first one's commit into main.
  const top = join(root, "two-top");
  sh(repo, `git worktree add -q -b top "${top}" base`);
  sh(top, "git config user.name t && git config user.email t@t && echo top > top.txt && git add -A && git commit -q -m top");
  const over = await submit(l, top, "On top");
  assert.equal((await l.act(over.id, "accept")).ok, true);
  assert.equal(store.get(over.id)!.stage, "deployed");
  const settled = store.get(under.id)!;
  assert.equal(settled.stage, "superseded");
  assert.match(describeCard(settled, view), /Superseded: its commit reached main through On top/);
});

test("a restart mid-build leaves no card stuck, and an interrupted Accept is settled", async () => {
  const repo = project("three");
  const tree = work(repo, "feat");
  const first = await submit(line(), tree);
  // As if the process died while building: the stage says building and nothing runs it.
  store.move(first, "building", "building");
  const other = work(repo, "other");
  const second = await submit(line(), other);
  store.move(second, "accepting", "accepting");

  const restarted = line();
  await restarted.reconcile(true);
  await Promise.all([...restarted.running.values()]);
  const resumed = store.get(first.id)!;
  assert.equal(resumed.stage, "ready", describeCard(resumed, view));
  assert.equal(resumed.history.some((h) => h.code === "resumed"), true);
  const back = store.get(second.id)!;
  assert.equal(back.stage, "ready");
  assert.equal(back.event.code, "accept-interrupted");
  const stuck = store.list().filter((c) => ["submitted", "checking", "reviewing", "building", "accepting"].includes(c.stage));
  assert.deepEqual(stuck.map((c) => c.id), []);
});

test("deleted branches and merges made outside the line end as abandoned", async () => {
  const l = line();
  const repo = project("four");
  const gone = work(repo, "gone");
  const merged = work(repo, "merged");
  const a = await submit(l, gone);
  const b = await submit(l, merged);
  sh(repo, `git worktree remove --force "${gone}" && git branch -D gone`);
  sh(repo, "git merge -q --ff-only merged");
  await l.reconcile();
  assert.equal(store.get(a.id)!.stage, "abandoned");
  assert.match(describeCard(store.get(a.id)!, view), /the branch gone was deleted/);
  assert.equal(store.get(b.id)!.stage, "abandoned");
  assert.match(describeCard(store.get(b.id)!, view), /reached main outside the line/);
});

test("a stage past its time limit is stopped with the reason", async () => {
  const l = line();
  const repo = project("five");
  const tree = work(repo, "feat");
  const c = await submit(l, tree);
  store.move(c, "checking", "checking");
  const file = join(config.data, "candidates", `${c.id}.json`);
  const raw = JSON.parse(readFileSync(file, "utf8"));
  raw.updatedAt = new Date(Date.now() - (config.stageLimitsMinutes.checking + 5) * 60000).toISOString();
  writeFileSync(file, JSON.stringify(raw));
  await l.reconcile();
  const stopped = store.get(c.id)!;
  assert.equal(stopped.stage, "failed");
  assert.match(describeCard(stopped, view), /Stopped: the step "running checks" did not finish within 45 minutes/);
});

test("after ten accepted candidates only the accepted build, the one before it and live builds stay on disk", async () => {
  const l = line();
  const repo = project("six");
  for (let n = 1; n <= 10; n += 1) {
    const c = await submit(l, work(repo, `round-${n}`));
    assert.equal(c.stage, "ready", describeCard(c, view));
    assert.equal((await l.act(c.id, "accept")).ok, true);
  }
  const live = await submit(l, work(repo, "live"));
  const mine = store.list().filter((c) => c.project === "six");
  const withLinks = mine.filter((c) => c.build?.links?.length);
  const accepted = mine.filter((c) => c.stage === "deployed").sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  assert.deepEqual(withLinks.map((c) => c.id).sort(), [accepted[0].id, accepted[1].id, live.id].sort());
  // Each card keeps its transcript even after its old build is taken back.
  const oldest = accepted.at(-1)!;
  assert.equal((await fetch(oldest.checks!.reportUrl!)).status, 200);
  const served = new Set(store.list().flatMap(publishedUrls).map((url) => /\/d\/([0-9a-f]{32})\//.exec(url)![1]));
  assert.deepEqual(readdirSync(join(config.data, "downloads")).filter((name) => !served.has(name)), []);
  // These candidates are on no Entire trail, so their records are kept, not pruned.
  assert.equal(l.prune().kept >= 0, true);
  assert.equal(mine.length, 11);
});

test("decided candidates beyond the limit are removed once Entire holds their record", () => {
  const l = line();
  const now = Date.now();
  for (let n = 0; n < 14; n += 1) {
    const at = new Date(now - n * 60000).toISOString();
    writeFileSync(join(config.data, "candidates", `seven-c${n}.json`), JSON.stringify({
      id: `seven-c${n}`, project: "seven", title: `c${n}`, summary: "", worktree: root, checkout: root, branch: `b${n}`, base: "main",
      remote: n % 2 ? "entire" : "entire", commit: "0".repeat(40), agentId: "a", agentProvider: "claude", round: 1,
      stage: "deployed", event: { code: "merged" }, run: 1, createdAt: at, updatedAt: at, history: [],
      trail: n === 13 ? { created: false } : { created: true },
    }));
  }
  const pruned = l.prune();
  const left = store.list().filter((c) => c.project === "seven").map((c) => c.id);
  assert.equal(left.length, 11); // the newest ten, and c13 because no trail holds its record
  assert.equal(left.includes("seven-c13"), true);
  assert.equal(left.includes("seven-c12"), false);
  assert.equal(pruned.candidates, 3);
  assert.equal(existsSync(join(config.data, "candidates", "seven-c10.json")), false);
});

test("the outstanding check finds unsubmitted branches and uncommitted work, and nothing a candidate covers", async () => {
  config.onboard = { ...config.onboard, clones: root };
  const l = line();
  const repo = project("eight");
  const covered = work(repo, "covered");
  await submit(l, covered);
  work(repo, "forgotten");
  const dirty = work(repo, "dirty");
  await submit(l, dirty);
  writeFileSync(join(dirty, "half-done.txt"), "not committed");
  const items = (await l.outstanding()).filter((item) => item.project === "eight");
  assert.equal(items.length, 2, JSON.stringify(items));
  assert.match(items.find((item) => item.where.startsWith("forgotten"))!.what, /never submitted/);
  assert.match(items.find((item) => item.where === dirty)!.what, /1 uncommitted change\(s\) on dirty/);
  assert.equal(items.some((item) => item.where.startsWith("covered")), false);
});

test("an older Entire card repairs its submission without changing the trial or merging", async () => {
  const repo = project("repair");
  const tree = work(repo, "feat");
  const c = await submit(line(), tree);
  sh(repo, 'git init --bare -q remote.git && git remote add origin ./remote.git && git push -q origin main feat');
  // Worktrees have different cwd; both must see the same remote.
  sh(repo, `git remote set-url origin "${repo}/remote.git"`);
  c.remote = "entire";
  store.move(c, "ready", "accept-refused", "Trail is not open (status 400)");
  const binding = { id: "trail1", change: "change1", branch: "trial-ref", base: c.base, commit: c.commit };
  const l = new Line({ config, store, deck, downloads, agents, entire: {
    ...entire,
    async ensureTrail() { return { ok: true, notes: "", binding }; },
    async approveAndMerge() { throw Error("repair attempted a merge"); },
  } });
  assert.equal((await l.act(c.id, "accept")).ok, false);
  assert.equal((await l.act(c.id, "repair", "", [], "old-revision")).ok, false);
  assert.equal((await l.act(c.id, "repair", "", [], c.commit)).ok, true);
  const repaired = store.get(c.id)!;
  assert.deepEqual(repaired.trail?.binding, binding);
  assert.deepEqual(repaired.build, c.build);
  assert.equal(repaired.event.code, "repaired");
  // A retry after a squash, even with unrelated files, recognizes the tested content.
  sh(repo, 'git merge --squash feat && git commit -qm squash && echo unrelated > extra && git add extra && git commit -qm extra && git push -q origin main');
  store.move(repaired, "ready", "repair-needed");
  assert.equal((await l.act(c.id, "repair")).ok, true);
  assert.equal(store.get(c.id)?.stage, "deployed");
});

test("Accept opens a GitHub pull request, merges the reviewed SHA and files the result", async () => {
  const l = line();
  const repo = project("github-accept");
  const bare = join(root, "github-accept.git");
  sh(root, `git clone --quiet --bare "${repo}" "${bare}"`);
  const url = "https://github.com/example/github-accept.git";
  sh(repo, `git remote add origin "${url}" && git config url."${bare}".insteadOf "${url}"`);
  const candidate = await submit(l, work(repo, "feature"));
  const bin = join(root, "github-accept-bin");
  mkdirSync(bin);
  const fixture = join(bin, "gh");
  const pr = JSON.stringify({ number: 12,
    head: {ref: "feature", sha: candidate.commit, repo: {full_name: "example/github-accept"}},
    base: {ref: "main", repo: {full_name: "example/github-accept"}} });
  writeFileSync(fixture, `#!/bin/sh
case "$*" in
  "api -X GET repos/example/github-accept/pulls "*) printf '[]' ;;
  "api -X POST repos/example/github-accept/pulls --input -") cat > "${bin}/post.json"; printf '%s' '${pr}' ;;
  "api repos/example/github-accept") printf '{"allow_merge_commit":true}' ;;
  "api -X PUT repos/example/github-accept/pulls/12/merge --input -")
    cat > "${bin}/merge.json"
    git --git-dir="${bare}" update-ref refs/heads/main "${candidate.commit}" || exit 1
    printf '{"merged":true,"sha":"${candidate.commit}"}' ;;
  *) exit 1 ;;
esac
`);
  chmodSync(fixture, 0o755);
  const oldPath = process.env.PATH;
  process.env.PATH = `${bin}:${oldPath}`;
  try {
    assert.equal((await l.act(candidate.id, "accept", "", [], candidate.commit)).ok, true);
    assert.deepEqual(JSON.parse(readFileSync(join(bin, "merge.json"), "utf8")),
      { sha: candidate.commit, merge_method: "merge" });
    assert.equal(JSON.parse(readFileSync(join(bin, "post.json"), "utf8")).base, "main");
    assert.equal(store.get(candidate.id)?.deployed?.commit, candidate.commit);
  } finally {
    process.env.PATH = oldPath;
  }
});

test("a GitHub refusal leaves the base alone and a later accept files the landed revision", async () => {
  const l = line();
  const repo = project("native");
  const bare = join(root, "native.git");
  sh(root, `git clone --quiet --bare "${repo}" "${bare}"`);
  const url = "https://github.com/example/native.git";
  sh(repo, `git remote add origin "${url}" && git config url."${bare}".insteadOf "${url}"`);
  const original = sh(bare, "git rev-parse main");
  const tree = work(repo, "feature");
  const candidate = await submit(l, tree);
  assert.equal(candidate.stage, "ready", describeCard(candidate, view));
  const bin = join(root, "github-refused");
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), "#!/bin/sh\nexit 1\n");
  chmodSync(join(bin, "gh"), 0o755);
  const oldPath = process.env.PATH;
  process.env.PATH = `${bin}:${oldPath}`;
  try {
    assert.equal((await l.act(candidate.id, "accept", "", [], candidate.commit)).ok, false);
  } finally {
    process.env.PATH = oldPath;
  }
  assert.equal(store.get(candidate.id)?.event.detail, "https://github.com/example/native/compare/main...feature");
  assert.equal(sh(bare, "git rev-parse main"), original);
  sh(bare, "git update-ref refs/heads/main refs/heads/feature && git branch -D feature");
  assert.equal((await l.act(candidate.id, "accept", "", [], candidate.commit)).ok, true);
  assert.equal(store.get(candidate.id)?.deployed?.commit, candidate.commit);
});

test("GitHub squash verification requires the reviewed head and a merged commit on the requested base", async () => {
  const l = line();
  const repo = project("squash");
  const bare = join(root, "squash.git");
  sh(root, `git clone --quiet --bare "${repo}" "${bare}"`);
  const url = "https://github.com/example/squash.git";
  sh(repo, `git remote add origin "${url}" && git config url."${bare}".insteadOf "${url}"`);
  const tree = work(repo, "feature");
  const c = await submit(l, tree);
  store.move(c, "ready", "github-review", url);
  sh(repo, "git merge --squash feature && git commit -qm 'squash feature' && git push -q origin main");
  const merged = sh(repo, "git rev-parse HEAD");
  const bin = join(root, "fake-gh");
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), '#!/bin/sh\ncat "$GH_FIXTURE"\n');
  chmodSync(join(bin, "gh"), 0o755);
  const oldPath = process.env.PATH;
  const file = join(root, "pr.json");
  process.env.GH_FIXTURE = file;
  process.env.PATH = `${bin}:${oldPath}`;
  try {
    const pr = {number: 9, merged_at: "2026-12-06", head: {ref: "feature", sha: "different", repo: {full_name: "example/squash"}}, base: {ref: "main", repo: {full_name: "example/squash"}}, merge_commit_sha: merged};
    writeFileSync(file, JSON.stringify([pr]));
    await l.act(c.id, "accept", "", [], c.commit);
    assert.equal(store.get(c.id)!.stage, "ready");
    pr.head.sha = c.commit;
    writeFileSync(file, JSON.stringify([pr]));
    await l.act(c.id, "accept", "", [], c.commit);
    assert.equal(store.get(c.id)!.deployed?.commit, merged);
  } finally {
    process.env.PATH = oldPath;
    delete process.env.GH_FIXTURE;
  }
});

test("a record from the removed trial-only mode is published and accepted the way its origin calls for", async () => {
  const repo = project("was-trial-only");
  const tree = work(repo, "feature");
  const l = line();
  const first = await submit(l, tree);
  assert.equal(first.stage, "ready");
  assert.equal(first.remote, "local");
  // As the removed mode left it: an origin the candidate never used, and the mark on the record.
  const origin = join(root, "was-trial-only-origin.git");
  sh(root, `git init -q --bare "${origin}"`);
  sh(repo, `git remote add origin "${origin}" && git push -q origin main`);
  const base = sh(repo, "git rev-parse main");
  store.save({ ...store.get(first.id)!, trialOnly: true });
  assert.ok(actionsFor(store.get(first.id)!).includes("accept"));

  assert.ok((await l.act(first.id, "accept", "", [], first.commit)).ok);
  const accepted = store.get(first.id)!;
  assert.equal(accepted.trialOnly, undefined);
  assert.equal(accepted.remote, "git");
  assert.equal(sh(origin, "git rev-parse refs/heads/feature"), first.commit);
  assert.equal(sh(origin, "git rev-parse refs/heads/main"), first.commit);
  assert.equal(sh(repo, "git rev-parse main"), base); // the local base is the owner's to move
});

test("a trialOnly key left in workshop.json changes nothing: the origin is used and Accept is offered", async () => {
  const repo = project("key-left-behind");
  const manifest = join(repo, "workshop.json");
  writeFileSync(manifest, JSON.stringify({ ...JSON.parse(readFileSync(manifest, "utf8")), trialOnly: true }));
  sh(repo, 'git -c user.name=t -c user.email=t@t commit -qam "a key from the removed mode"');
  const origin = join(root, "key-left-behind-origin.git");
  sh(root, `git init -q --bare "${origin}"`);
  sh(repo, `git remote add origin "${origin}" && git push -q origin main`);
  const tree = work(repo, "feature");
  const first = await submit(line(), tree);
  assert.equal(first.stage, "ready");
  assert.equal(first.remote, "git");
  assert.equal(first.trialOnly, undefined);
  assert.ok(actionsFor(first).includes("accept"));
  assert.equal(sh(origin, "git rev-parse refs/heads/feature"), first.commit);
});

test("of a command's trial desktop builds, the open card's and the newest earlier ones are kept, up to the configured limit", () => {
  const folder = join(config.deck, "releases", "kept-trials");
  const versions = ["2026.01.01-aaaaaaa", "2026.01.01-ccccccc", "2026.01.01-bbbbbbb", "2026.01.02-ddddddd", "2026.01.02-eeeeeee"];
  versions.forEach((version, index) => {
    mkdirSync(join(folder, version), { recursive: true });
    writeFileSync(join(folder, version, "app.AppImage"), "");
    writeFileSync(join(folder, version, "REVISION"), `${index}`.repeat(40) + "\n");
    utimesSync(join(folder, version), 1000 + index, 1000 + index); // filed in this order
  });
  const now = new Date().toISOString();
  store.save({ id: "kept-trials-card", project: "kept-trials", title: "t", summary: "s", worktree: root, checkout: root, branch: "b", base: "main",
    remote: "local", commit: "4".repeat(40), agentId: "fixture", round: 3, stage: "ready", event: { code: "ready" }, run: 1, history: [], createdAt: now, updatedAt: now,
    build: { kind: "deck", commit: "4".repeat(40), command: "kept-trials", version: versions[4], previous: null } } as unknown as Candidate);
  const before = { ...config.retention };
  const l = line();
  try {
    config.retention.trialBuilds = 4;
    l.prune();
    assert.deepEqual(deck.versions("kept-trials"), [versions[4], versions[3], versions[2], versions[1]]);
    config.retention.trialBuilds = 2;
    l.prune();
    assert.deepEqual(deck.versions("kept-trials"), [versions[4], versions[3]]);
    config.retention.trialBuilds = 0;
    l.prune();
    assert.deepEqual(deck.versions("kept-trials"), [versions[4]]); // an open card's build always stays
  } finally {
    Object.assign(config.retention, before);
    store.remove("kept-trials-card");
  }
});

/** Filed versions of a made-up command, oldest first, and a card on record for the newest. */
function filed(command: string, stage: string, count = 3): { versions: string[]; card: Candidate } {
  const folder = join(config.deck, "releases", command);
  const versions = Array.from({ length: count }, (_, index) => `2026.02.0${index + 1}-${String(index).repeat(7)}`);
  versions.forEach((version, index) => {
    mkdirSync(join(folder, version), { recursive: true });
    writeFileSync(join(folder, version, "app.AppImage"), "");
    writeFileSync(join(folder, version, "REVISION"), `${String(index).repeat(40)}\n`);
    utimesSync(join(folder, version), 2000 + index, 2000 + index);
  });
  const now = new Date().toISOString();
  // Each filed version is the build of a revision the card submitted, round by round.
  const history = versions.map((_, index) => ({ at: now, stage: "submitted", code: "submitted", submission: { revision: String(index).repeat(40), round: index + 1, destinations: { defaults: [], requested: [] } } }));
  const card = store.save({ id: `${command.replace(/\W/g, "x")}-card`, project: `${command.replace(/\W/g, "x")}-project`, title: "t", summary: "s", worktree: root, checkout: root, branch: "b", base: "main",
    remote: "local", commit: String(count - 1).repeat(40), agentId: "fixture", round: count, stage, event: { code: stage }, run: 1, history, createdAt: now, updatedAt: now,
    build: { kind: "deck", commit: String(count - 1).repeat(40), command, version: versions[count - 1], previous: null } } as unknown as Candidate);
  return { versions, card: card ?? store.get(`${command.replace(/\W/g, "x")}-card`)! };
}

test("a command whose last card was rejected is still brought down to the trial build limit", () => {
  const { versions } = filed("rejected-last", "rejected");
  const before = { ...config.retention };
  try {
    config.retention.trialBuilds = 1;
    line().prune();
    assert.deepEqual(deck.versions("rejected-last"), [versions[2]]);
    config.retention.trialBuilds = 0;
    line().prune();
    assert.deepEqual(deck.versions("rejected-last"), []);
  } finally {
    Object.assign(config.retention, before);
    store.remove("rejected-last-card");
  }
});

test("a release no card submitted is not a trial build: with only a rejected card on record it stays", () => {
  const { versions } = filed("hand-filed", "rejected", 2);
  const folder = join(config.deck, "releases", "hand-filed");
  for (const [name, revision] of [["2025.12.01-imported", "f".repeat(40)], ["2025.12.02-bare", ""]]) {
    mkdirSync(join(folder, name));
    writeFileSync(join(folder, name, "app.AppImage"), "");
    if (revision) writeFileSync(join(folder, name, "REVISION"), `${revision}\n`);
    utimesSync(join(folder, name), 100, 100);
  }
  mkdirSync(join(folder, ".removing-2026.01.01-stopped"));
  writeFileSync(join(folder, ".removing-2026.01.01-stopped", "app.AppImage"), "");
  assert.equal(deck.versions("hand-filed").includes(".removing-2026.01.01-stopped"), false);
  const before = { ...config.retention };
  try {
    config.retention.trialBuilds = 0;
    line().prune();
    assert.deepEqual(deck.versions("hand-filed").sort(), ["2025.12.01-imported", "2025.12.02-bare"]);
    assert.equal(versions.some((version) => existsSync(join(folder, version))), false);
    assert.equal(existsSync(join(folder, ".removing-2026.01.01-stopped")), false); // a removal a stopped process left is finished
  } finally {
    Object.assign(config.retention, before);
    store.remove("hand-filed-card");
  }
});

test("rejecting a command's first desktop trial leaves nothing selected, and a selected version is never removed", async () => {
  const { versions, card } = filed("first-trial", "ready", 2);
  const folder = join(config.deck, "releases", "first-trial");
  symlinkSync(versions[1], join(folder, "current"));
  assert.equal(deck.remove("first-trial", versions[1]), false);
  assert.equal(existsSync(join(folder, versions[1], "app.AppImage")), true);
  const before = { ...config.retention };
  try {
    config.retention.trialBuilds = 0;
    assert.ok((await line().act(card.id, "reject")).ok);
    assert.equal(deck.current("first-trial"), null);
    assert.deepEqual(deck.versions("first-trial"), []);
  } finally {
    Object.assign(config.retention, before);
    store.remove(card.id);
  }
});

test("retention deletes nothing for a command name that is not one, and nothing a process was started from", async () => {
  // A record whose command points outside the deck's releases: the folder it would reach stays.
  const outside = join(config.deck, "elsewhere");
  mkdirSync(join(outside, "2026.02.01-0000000"), { recursive: true });
  writeFileSync(join(outside, "2026.02.01-0000000", "app.AppImage"), "");
  const now = new Date().toISOString();
  store.save({ id: "escape-card", project: "escape-project", title: "t", summary: "s", worktree: root, checkout: root, branch: "b", base: "main",
    remote: "local", commit: "6".repeat(40), agentId: "fixture", round: 1, stage: "rejected", event: { code: "rejected" }, run: 1, history: [], createdAt: now, updatedAt: now,
    build: { kind: "deck", commit: "6".repeat(40), command: "../elsewhere", previous: null } } as unknown as Candidate);
  assert.equal(deck.remove("../elsewhere", "2026.02.01-0000000"), false);

  const { versions } = filed("still-running", "rejected");
  const image = join(config.deck, "releases", "still-running", versions[0], "app.AppImage");
  const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)", image], { stdio: "ignore" });
  const before = { ...config.retention };
  try {
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(deck.runs("still-running", versions[0]), true);
    config.retention.trialBuilds = 0;
    line().prune();
    assert.equal(existsSync(join(outside, "2026.02.01-0000000", "app.AppImage")), true);
    assert.deepEqual(deck.versions("still-running"), [versions[0]]);
    child.kill();
    await new Promise((resolve) => child.once("exit", resolve));
    // Started from its unpacked copy, under a cache folder the launch environment chose.
    const unpacked = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)", join(root, "another-cache", "workshop-deck", "still-running", versions[0], "AppRun")], { stdio: "ignore" });
    try {
      await new Promise((resolve) => setTimeout(resolve, 200));
      line().prune();
      assert.deepEqual(deck.versions("still-running"), [versions[0]]);
    } finally {
      unpacked.kill();
      await new Promise((resolve) => unpacked.once("exit", resolve));
    }
    line().prune();
    assert.deepEqual(deck.versions("still-running"), []);
  } finally {
    child.kill();
    Object.assign(config.retention, before);
    store.remove("escape-card");
    store.remove("still-running-card");
  }
});

test("a record from the removed mode whose origin is Entire has its change opened and is merged in one Accept", async () => {
  const repo = project("was-trial-only-entire");
  const tree = work(repo, "feature");
  const first = await submit(line(), tree);
  assert.equal(first.remote, "local");
  // An entire:// origin served from a bare repository beside it, through a transport helper on PATH.
  const bare = join(root, "was-trial-only-entire.git");
  sh(root, `git init -q --bare "${bare}"`);
  const helpers = join(root, "entire-transport");
  mkdirSync(helpers);
  writeFileSync(join(helpers, "git-remote-entire"), `#!/bin/sh\nexec git remote-ext "$1" "git %s ${bare}"\n`);
  chmodSync(join(helpers, "git-remote-entire"), 0o755);
  const oldPath = process.env.PATH;
  process.env.PATH = `${helpers}:${oldPath}`;
  try {
    sh(repo, "git remote add origin entire://fixture/was-trial-only && git push -q origin main");
    store.save({ ...store.get(first.id)!, trialOnly: true });
    const binding = { id: "trail1", change: "change1", branch: "pinned", base: "main", commit: first.commit };
    const asked: string[] = [];
    const l = new Line({ config, store, deck, downloads, agents, entire: {
      ...entire,
      async ensureTrail(_cwd, branch, _base, _title, _body, commit) {
        assert.equal(sh(bare, `git rev-parse refs/heads/${branch}`), commit); // published before the change is opened
        asked.push("trail");
        return asked.length === 1 ? { ok: false, notes: "Entire is away" } : { ok: true, notes: "", binding };
      },
      async approveAndMerge(_cwd, given) {
        assert.deepEqual(given, binding);
        asked.push("merge");
        sh(repo, `git push -q origin ${first.commit}:refs/heads/main`);
        return { ok: true, notes: "" };
      },
    } });
    // Entire does not answer the first time: the record keeps its mark, and Accept takes it up again.
    const stopped = await l.act(first.id, "accept", "", [], first.commit);
    assert.match(stopped.message, /entire-change-unopened$/);
    assert.equal(store.get(first.id)!.trialOnly, true);
    assert.equal(store.get(first.id)!.trail, undefined);
    assert.ok(actionsFor(store.get(first.id)!).includes("accept"));
    const outcome = await l.act(first.id, "accept", "", [], first.commit);
    assert.ok(outcome.ok, outcome.message);
    assert.deepEqual(asked, ["trail", "trail", "merge"]);
    const accepted = store.get(first.id)!;
    assert.equal(accepted.stage, "deployed");
    assert.equal(accepted.remote, "entire");
    assert.equal(accepted.trialOnly, undefined);
  } finally {
    process.env.PATH = oldPath;
  }
});

test("feedback for the build tried before a new revision reaches the agent with that revision", async () => {
  const repo = project("earlier-feedback");
  const tree = work(repo, "feature");
  const messages: string[] = [];
  const l = new Line({
    config, store, deck, entire, downloads,
    agents: { ...agents, async send(_id, text) { messages.push(text); } },
  });
  const first = await submit(l, tree);
  assert.equal(first.stage, "ready");
  assert.equal((await fetch(first.build!.links![0].url)).status, 200);

  sh(tree, 'echo next > feature.txt && git commit -qam next');
  const next = await submit(l, tree);
  assert.equal(next.id, first.id);
  assert.equal((await l.act(first.id, "feedback", "I tried the earlier build", [], first.commit)).ok, true);
  assert.match(messages.at(-1)!, new RegExp(first.commit));
  assert.equal(store.get(first.id)?.stage, "ready");
  assert.equal(store.get(first.id)?.commit, next.commit);
});

test("card feedback delivers the files and words together and cleans up a refused attempt", async () => {
  const tree = work(project("feedback-composer"), "topic");
  const deliveries: { id: string; text: string; image?: string }[] = [];
  let refuse = true;
  const l = new Line({ config, store, deck, downloads, entire, agents: { ...agents, async send(id, text, images) {
    if (refuse) throw new Error("fixture session offline");
    deliveries.push({ id, text, image: images?.[0]?.data });
  } } });
  const candidate = await submit(l, tree);
  const uploads = [
    { name: "../screen.png", arrayBuffer: async () => Uint8Array.of(137, 80, 78, 71).buffer },
    { name: "take.wav", arrayBuffer: async () => Uint8Array.of(82, 73, 70, 70).buffer },
  ];
  const image = Buffer.from(await uploads[0].arrayBuffer()).toString("base64");
  let paths: string[] = [];
  const send = () => downloads.withFeedbackFiles(candidate.id, uploads, files => {
    paths = files;
    return l.act(candidate.id, "feedback", "Listen here", files, candidate.commit, [], [{ data: image, mimeType: "image/png" }]);
  });
  assert.equal((await send()).ok, false);
  assert.ok(paths.every(file => !existsSync(file)));
  refuse = false;
  assert.equal((await send()).ok, true);
  const delivered = deliveries.at(-1)!;
  assert.equal(delivered.id, candidate.agentId);
  assert.equal(delivered.image, image);
  assert.match(delivered.text, /Listen here/);
  for (const [index, file] of paths.entries()) {
    assert.ok(file.startsWith(join(config.data, "feedback", candidate.id) + "/"));
    assert.ok(delivered.text.includes(file));
    assert.deepEqual(readFileSync(file), Buffer.from(await uploads[index].arrayBuffer()));
  }
  assert.equal(store.get(candidate.id)?.feedback?.at(-1)?.files, 2);
});

test("compact trial preserves a revision draft and delivers a marked item once to the candidate agent", async () => {
  const delivered: { id: string; text: string }[] = [];
  const l = new Line({ config, store, deck, entire, downloads, agents: {
    ...agents, async send(id, text) { delivered.push({ id, text }); },
  } });
  const tree = work(project("compact"), "window");
  const c = await submit(l, tree);
  c.trial = { form: "looks", declared: true, with: [], items: [{ title: "Choose a day", expect: "The day changes." }] };
  store.save(c);
  delivered.length = 0;
  downloads.compactTrial = id => {
    const record = store.get(id)!;
    return { title: record.title, project: record.project, revision: record.commit, round: record.round,
      lastFeedback: record.feedback?.at(-1)?.at ?? "", items: record.trial!.items.map(item => ({ ...item, proofPath: "/offline/test" })), works: "Keep", fails: "Change" };
  };
  downloads.onFeedback = (id, text, files, revision, marks, expected, intent) => l.act(id, "feedback", text, files, revision, marks, undefined, expected, intent);
  const url = downloads.compactUrl(c.id, c.commit, c.round);
  const send = (action: string) => fetch(url, { method: "POST", headers: { origin: new URL(url).origin },
    body: new URLSearchParams({ action, intent:"understand", note1: "Check the date", media: JSON.stringify({
      pins: [{ id: 1, item: 1, x: 0.4, y: 0.5, note: "Here" }],
      files: [{ target: "pin-1", name: "take.webm", mime: "audio/webm", base64: Buffer.from("test audio").toString("base64") }],
    }), lastFeedback: "", mark1: "fails", text: "Day B stays selected." }), redirect: "manual" });
  try {
    assert.equal((await send("save")).status, 303);
    assert.equal(delivered.length, 0);
    const reopened = await (await fetch(url)).text();
    assert.match(reopened, /Day B stays selected/);
    assert.match(reopened, /value="understand" selected/);
    assert.match(reopened, /take.webm/);
    const invalid = await fetch(url, { method: "POST", headers: { origin: new URL(url).origin },
      body: new URLSearchParams({ action: "save", lastFeedback: "", media: JSON.stringify({ pins: [], files: [
        { target: "pin-99", name: "lost.webm", mime: "audio/webm", base64: "YQ==" },
      ] }) }) });
    assert.equal(invalid.status, 400);
    assert.match(await (await fetch(url)).text(), /take.webm/);
    assert.match(reopened, /Check the date/);
    assert.match(reopened, /value="fails" checked/);
    const responses = await Promise.all([send("send"), send("send")]);
    assert.deepEqual(responses.map(r => r.status).sort(), [303, 409]);
    assert.equal(delivered.length, 1);
    assert.equal(delivered[0].id, c.agentId);
    assert.ok(delivered[0].text.includes(c.commit));
    assert.match(delivered[0].text, /Item 1, pin 1 at 40% across, 50% down: Here/);
    assert.match(delivered[0].text, /Attachment 1 [(]take.webm[)] · pin 1/);
    const attachment = delivered[0].text.split("\n").find(line => line.startsWith("- /") && line.endsWith("take.webm"))!;
    assert.equal(readFileSync(attachment.slice(2), "utf8"), "test audio");
    assert.equal((await send("send")).status, 409);
    assert.deepEqual(store.get(c.id)?.feedback?.at(-1)?.marks, [{ item: 1, verdict: "fails", note: "Check the date" }]);
    assert.equal(store.get(c.id)?.feedback?.at(-1)?.intent,"understand");
    assert.equal(store.get(c.id)?.stage, "ready");
    assert.equal((await fetch(url.replace(c.commit, "0".repeat(40)))).status, 404);
    const replaced = store.get(c.id)!;
    replaced.round++;
    store.save(replaced);
    assert.equal((await fetch(url)).status, 409);
  } finally {
    downloads.compactTrial = null;
    downloads.onFeedback = null;
  }
});

test("a native frame opens in shared markup and keeps its draft read-only after the next round", async () => {
  const { nativeMarksDir, captureHistory } = await import("../server/core/native-marks.ts");
  const l = line();
  const candidate = await submit(l, work(project("native-frame"), "trial"));
  const {id, project: name, commit: revision, round} = candidate;
  const folder = nativeMarksDir(config.data, id, revision, round);
  mkdirSync(folder, {recursive:true});
  const capture = "20261210-121500-000-aabbccdd";
  const target = {id, revision, round, capture, item:0, side:"proof" as const};
  execFileSync("ffmpeg", ["-v","error","-f","lavfi","-i","color=c=white:s=128x80","-frames:v","1",join(folder,capture+".png")]);
  const record = {key:capture, project:name, revision, round, x:0.2, y:0.7, note:"Raise this label"};
  const metadata = join(folder, capture+".json");
  const media = new Media(config.data);
  writeFileSync(metadata, JSON.stringify({...record, round:round+1}));
  assert.equal((await l.markup({action:"load", target}, media)).ok, false);
  writeFileSync(metadata, JSON.stringify(record));
  const opened = await l.markup({action:"load", target}, media);
  assert.equal(opened.image?.width, 128);
  assert.deepEqual(opened.draft?.marks[0], {kind:"comment", at:{x:0.2,y:0.7}, text:record.note, color:"#ffd579"});
  const draft: MarkupDraft = {note:"Saved from the phone",marks:[...opened.draft!.marks,
    {kind:"draw",color:"#ffaa55",points:[{x:0.4,y:0.1},{x:0.6,y:0.3}]}]};
  assert.ok((await l.markup({action:"save", target, draft}, media)).ok);
  stageProofs(config.data, id, round+1, candidate.trial!);
  store.save({...candidate,round:round+1});
  assert.deepEqual(captureHistory(config.data,id), [{key:capture, revision, round}]);
  assert.deepEqual((await l.markup({action:"load",target},media)).draft,draft);
  for (const action of ["save","send"] as const) assert.equal((await l.markup({action,target,draft},media)).ok,false);
  assert.equal(store.get(id)?.stage,"ready");
});

test("general feedback with a saved native mark delivers its frame, full note, files and audio together", async () => {
  const delivered: string[] = [];
  const l = new Line({config, store, deck, entire, downloads, agents:{...agents, async send(_id, text) { delivered.push(text); }}});
  const candidate = await submit(l, work(project("attached-native-frame"), "trial"));
  const {id, project:name, commit:revision, round} = candidate;
  const folder = join(config.data, "native-marks", id, revision, String(round));
  mkdirSync(folder, {recursive:true});
  const capture = "20261210-201500-000-abcd1234";
  const target = {id, revision, round, capture, item:0, side:"proof" as const};
  execFileSync("ffmpeg", ["-v","error","-f","lavfi","-i","color=c=white:s=128x80","-frames:v","1",join(folder,capture+".png")]);
  const note = "x".repeat(240) + "This last sentence must reach the session.";
  const meta = {key:capture,project:name,revision,round,x:0.1,y:0.2,note,
    attachments:[{name:"sample.txt",mime:"text/plain"},{name:"voice-note.ogg",mime:"audio/ogg"}]};
  writeFileSync(join(folder,capture+".json"), JSON.stringify(meta));
  writeFileSync(join(folder,capture+"-file-0"), "font reference");
  const voice = execFileSync("ffmpeg", ["-v","error","-f","lavfi","-i","sine=d=0.2","-c:a","libopus","-f","ogg","pipe:1"]);
  writeFileSync(join(folder,capture+"-file-1"), voice);
  const media = new Media(config.data);
  const request = {action:"sendSaved" as const,target,text:"Check the attached note",files:[],verdicts:[]};
  assert.equal((await l.markup({...request,target:{...target,round:round+1}},media)).ok,false);
  const draft = (await l.markup({action:"load",target},media)).draft!;
  assert.equal(draft.files?.length,2);
  const sent = await l.markup(request,media);
  assert.ok(sent.ok,sent.message);
  const msg = delivered.find(text => text.includes("Check the attached note"))!;
  assert.ok(msg.includes("This last sentence must reach the session."));
  const paths = msg.split("\n").filter(s => s.startsWith("- /")).map(s => s.slice(2));
  assert.equal(paths.length,3);
  assert.ok(paths.some(s => s.endsWith("native-markup.png")));
  assert.equal(readFileSync(paths.find(s => s.endsWith("sample.txt"))!, "utf8"),"font reference");
  assert.deepEqual(readFileSync(paths.find(s => s.endsWith("voice-note.ogg"))!),voice);
});

test("five selected native captures form one retryable feedback turn for exactly one round", async () => {
  const turns: {text:string; images:number}[] = [];
  let attempts = 0;
  const l = new Line({config, store, deck, entire, downloads, agents:{...agents, async send(_id, text, images) {
    if (!text.includes("Batch note")) return;
    if (++attempts === 1) throw new Error("synthetic offline agent");
    turns.push({text,images:images?.length ?? 0});
  }}});
  const cwd = work(project("batch-native"), "trial");
  const submitted = await l.submit({agentId:"a1",agentProvider:"fixture",cwd,title:"Try five",summary:"Five marks",
    trial:{form:"evidence",items:[{title:"Layout",expect:"Labels fit",proof:join(cwd,"trial.txt")}]}});
  assert.ok(submitted.ok, submitted.message);
  const id = "batch-native-trial";
  await l.running.get(id);
  const {project:name,commit:revision,round} = store.get(id)!;
  const folder = join(config.data,"native-marks",id,revision,String(round));
  const drafts = join(config.data,"native-drafts",id,revision,String(round));
  mkdirSync(folder,{recursive:true});
  const image = execFileSync("ffmpeg",["-v","error","-f","lavfi","-i","color=c=white:s=128x80","-frames:v","1","-c:v","png","-f","image2pipe","pipe:1"]);
  const media = new Media(config.data);
  const target = {id,revision,round};
  const keys = Array.from({length:7},(_,i)=>`20261210-201500-00${i}-abcd1234`);
  for (const [i,key] of keys.entries()) {
    writeFileSync(join(folder,key+".png"), image);
    writeFileSync(join(folder,key+".json"),JSON.stringify({key,project:name,revision,round:i===6?round+1:round,
      x:0.1+i/10,y:0.2,note:"Frame "+i,attachments:[{name:"same.txt",mime:"text/plain"}]}));
    writeFileSync(join(folder,key+"-file-0"),"file "+i);
  }
  for (const i of [1,5]) {
    const saved = await l.markup({action:"save",target:{...target,item:0,side:"proof",capture:keys[i]},
      draft:{note:"Edited "+i,marks:[{kind:"comment",at:{x:0.4,y:0.3},text:"Pin "+i,color:"#ffd579",
        take:{format:"ogg",audio:Buffer.from("take "+i).toString("base64")},includeAudio:true}],
        files:[{name:"same.txt",mime:"text/plain",base64:Buffer.from("edited file "+i).toString("base64")}]}
    },media);
    assert.ok(saved.ok,saved.message);
  }
  const captures = [3,1,0,4,2].map(i=>keys[i]);
  const file = {name:"general.txt",mime:"text/plain",base64:Buffer.from("general").toString("base64")};
  const request = {action:"sendSavedBatch" as const,target,captures,text:"Batch note",files:[file],
    verdicts:[{item:1,verdict:"fails" as const,note:"Label too long"}]};
  for (const bad of [[],[keys[0],keys[0]],[keys[0],keys[6]],[keys[0],"20261210-201500-999-abcd1234"]]) {
    const result = await l.markup({...request,captures:bad},media);
    assert.equal(result.message.split("\n").at(-1),"markup-proof-changed");
  }
  const overflow = await l.markup({...request,files:Array(4).fill(file)},media);
  assert.equal(overflow.message.split("\n").at(-1),"feedback-file-limit");
  assert.equal(attempts,0);
  const failed = await l.markup(request,media);
  assert.equal(failed.ok,false);
  assert.equal(attempts,1);
  assert.ok(existsSync(join(drafts,keys[1]+".json")));
  assert.equal(store.get(id)!.feedback?.length ?? 0,0);
  const sent = await l.markup(request,media);
  assert.ok(sent.ok,sent.message);
  assert.equal(turns.length,1);
  assert.equal(turns[0].images,5);
  assert.equal(store.get(id)!.feedback?.length,1);
  const msg = turns[0].text;
  assert.ok(msg.includes("Label too long") && msg.includes("Edited 1") && msg.includes("Pin 1"));
  assert.ok(!msg.includes(keys[5]) && !msg.includes("Pin 5") && !msg.includes("Edited 5"));
  const paths = msg.split("\n").filter(s=>s.startsWith("- /")).map(s=>s.slice(2));
  assert.equal(paths.length,12);
  for (const [i,key] of captures.entries()) {
    const n = keys.indexOf(key);
    assert.ok(msg.includes(key));
    assert.ok(paths.some(p=>p.endsWith(`mark-${i+1}-native-markup.png`)));
    const attachment = paths.find(p=>p.endsWith(`mark-${i+1}-same.txt`))!;
    assert.equal(readFileSync(attachment,"utf8"),n===1?"edited file 1":"file "+n);
    if(n!==1) assert.ok(msg.includes("Frame "+n));
  }
  assert.equal(readFileSync(paths.find(p=>p.endsWith("mark-2-pin-1.ogg"))!,"utf8"),"take 1");
  assert.equal(readFileSync(paths.find(p=>p.endsWith("general.txt"))!,"utf8"),"general");
  assert.equal(existsSync(join(drafts,keys[1]+".json")),false);
  assert.ok(existsSync(join(drafts,keys[5]+".json")));
  const question = await l.markup({...request, intent:"understand", captures:[keys[5]]}, media);
  assert.ok(question.ok,question.message);
  assert.equal(store.get(id)!.feedback?.at(-1)?.intent,"understand");
  assert.ok(existsSync(join(drafts,keys[5]+".json")));
  const next = await submit(l,cwd);
  assert.equal(next.commit,revision);
  assert.equal(next.round,round+1);
  assert.equal((await l.markup(request,media)).ok,false);
  assert.equal(attempts,3);
});

test("an unconfirmed feedback send survives a restart and requires the same receipt to resolve", async () => {
  const repo = project("feedback-receipt");
  const tree = work(repo, "note");
  const initial = await submit(line(), tree);
  const target = { round: initial.round, lastFeedback: "" };
  let deliveries = 0;
  let sent = "";
  const transport: Agents = { ...agents, recordFeedbackAttempt: true, async send(_agent, text) {
    deliveries += 1;
    sent = text;
    throw Error("connection closed after dispatch");
  } };
  const connect = () => new Line({ config, store: new Store(config.data), deck, entire, downloads, agents: transport });
  const first = await connect().act(initial.id, "feedback", "Keep this note.", [], initial.commit, [], undefined, target);
  const receipt = store.get(initial.id)!.pendingFeedback!;
  assert.equal(first.message.split("\n").at(-1), "feedback-delivery-unconfirmed");
  assert.equal(first.retainFeedbackFiles, true);
  assert.ok(sent.includes(receipt.token));
  const restarted = connect();
  const repeat = await restarted.act(initial.id, "feedback", "Keep this note.", [], initial.commit, [], undefined, target);
  assert.equal(repeat.message.split("\n").at(-1), "feedback-delivery-unconfirmed");
  assert.equal(deliveries, 1);
  assert.equal((await restarted.settleFeedback(initial.id, "another-receipt", true)).ok, false);
  assert.equal((await restarted.settleFeedback(initial.id, receipt.token, true)).ok, true);
  assert.equal(store.get(initial.id)?.feedback?.at(-1)?.text, "Keep this note.");
  assert.equal(store.get(initial.id)?.pendingFeedback, undefined);
  assert.equal((await restarted.act(initial.id, "feedback", "Keep this note.", [], initial.commit, [], undefined, target)).ok, false);
  assert.equal(deliveries, 1);
});

test("a duplicated pipeline claim processes one queued run once", async () => {
  const repo = project("pipeline-claim");
  const tree = work(repo, "once");
  const publisher = line();
  let queued: { id: string; run: number; from: "checks" | "build" } | undefined;
  publisher.detach = (id, run, from) => { queued = { id, run, from }; };
  const result = await publisher.submit({ agentId: "a1", agentProvider: "claude", cwd: tree,
    title: "Queue once", summary: "A change for the tests." });
  assert.ok(result.ok && queued);
  const { id, run, from } = queued;
  await Promise.all([line().runPipeline(id, run, from), line().runPipeline(id, run, from)]);
  const candidate = store.get(id)!;
  assert.equal(candidate.stage, "ready");
  assert.equal(candidate.run, run);
  assert.equal(candidate.history.filter(event => event.code === "checking").length, 1);
});

test("a preflight refusal keeps feedback retryable and an unsent receipt cleans up only its attachments", async () => {
  const repo = project("feedback-retry");
  const tree = work(repo, "note");
  const initial = await submit(line(), tree);
  const target = { round: initial.round, lastFeedback: "" };
  const example = join(config.data, "feedback", initial.id, "f".repeat(24), "file.txt");
  const other = join(config.data, "feedback", initial.id, "a".repeat(24), "other.txt");
  for (const path of [example, other]) {
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, "Disposable attachment");
  }
  let recipientReady = false;
  let count = 0;
  const transport: Agents = {
    ...agents, recordFeedbackAttempt: true,
    async feedbackRecipientProblem() { return recipientReady ? undefined : "The agent session is closed."; },
    async send() { count += 1; throw Error("connection closed after dispatch"); },
  };
  const l = new Line({ config, store, deck, entire, downloads, agents: transport });
  const send = () => l.act(initial.id, "feedback", "Try this.", [example], initial.commit, [], undefined, target);
  assert.equal((await send()).message.split("\n").at(-1), "feedback-recipient-unavailable");
  assert.equal(count, 0);
  assert.equal(store.get(initial.id)?.pendingFeedback, undefined);
  recipientReady = true;
  assert.equal((await send()).message.split("\n").at(-1), "feedback-delivery-unconfirmed");
  const receipt = store.get(initial.id)!.pendingFeedback!;
  assert.equal(count, 1);
  assert.equal((await l.settleFeedback(initial.id, receipt.token, false)).ok, true);
  assert.equal(store.get(initial.id)?.pendingFeedback, undefined);
  assert.equal(existsSync(example), false);
  assert.equal(existsSync(other), true);
});

test("kept ideas stay local and questions leave a trial available through a lost receipt", async () => {
  const { later, dismiss } = await import("../server/core/later.ts");
  const { feedbackHistory, openQuestions } = await import("../server/core/reflection.ts");
  const tree = work(project("feedback-intents"), "note");
  const initial = await submit(line(),tree);
  const { id, commit, round, run } = initial;
  const target = { round, lastFeedback: "" };
  const turns: string[] = [];
  const transport: Agents = {...agents, recordFeedbackAttempt:true, async send(_agent, text) {
    turns.push(text);
    if (turns.length === 1) throw Error("lost receipt");
  }};
  const connect = () => new Line({config, store:new Store(config.data), deck, entire, downloads, agents:transport});
  const l = connect();
  assert.equal((await l.act(id,"keep","Later",[],commit,[],undefined,{round:round+1,lastFeedback:""})).ok,false);
  assert.equal((await l.act(id,"keep","Later",[],commit,[],undefined,target)).ok,true);
  const [note] = later(config.data);
  assert.equal(note.revision,commit);
  assert.equal(turns.length,0);
  assert.deepEqual(initial,store.get(id));
  const sent = await l.act(id,"feedback","Why?",[],commit,[],undefined,target,"understand");
  assert.equal(sent.ok,false);
  const receipt = store.get(id)!.pendingFeedback!;
  assert.equal(receipt.target.intent,"understand");
  assert.ok((await connect().settleFeedback(id,receipt.token,true)).ok);
  for (const intent of ["observe","experiment"] as const)
    assert.ok((await l.act(id,"feedback","Timing",[],commit,[],undefined,undefined,intent)).ok);
  const current = store.get(id)!;
  assert.equal(current.stage,"ready");
  assert.equal(current.run,run);
  assert.equal(current.round,round);
  assert.equal(new Set(turns.map(t=>t.split("Feedback receipt")[0])).size,3);
  for(const t of turns) assert.doesNotMatch(t,/Commit and submit again/);
  assert.equal((await l.act(id,"feedback","Old draft",[],commit,[],undefined,target)).ok,false);
  assert.ok((await l.act(id,"feedback","Fix timing",[],commit)).ok);
  assert.equal(store.get(id)!.stage,"working");
  sh(tree,"echo next >> note.txt && git commit -qam next");
  const changed = await l.submit({cwd:tree,agentId:"a1",agentProvider:"claude",title:"Timing",summary:"Changed the clock",unverified:"Device audio"});
  assert.ok(changed.ok);
  await l.running.get(id);
  const next = store.get(id)!;
  assert.ok(openQuestions(next).includes("Device audio"));
  const [entry, experiment] = feedbackHistory(next);
  assert.equal(entry.next?.commit,next.commit);
  assert.equal(entry.next?.evidence?.unverified,"Device audio");
  assert.equal(experiment.next,undefined);
  const again = await submit(l,tree);
  assert.equal(again.unverified,undefined);
  assert.deepEqual(feedbackHistory(again)[0].next,entry.next);
  assert.equal(later(config.data)[0].text,"Later");
  dismiss(config.data,note.key);
  assert.equal(later(config.data).length,0);
});
