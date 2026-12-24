// The line end to end on a throwaway repository and a throwaway deck folder. Real git, real deck tools,
// real AppImage builds; only the agents and Entire are stand-ins. Needs the runtime kits of the command deck.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { defaults, ensureDirs, type Config } from "../server/core/config.ts";
import { Deck } from "../server/core/deck.ts";
import { Downloads } from "../server/core/downloads.ts";
import type { Entire } from "../server/core/entire.ts";
import { Line, parseReview, type Agents } from "../server/core/line.ts";
import { Store } from "../server/core/store.ts";

const here = dirname(fileURLToPath(import.meta.url));
const KITS = process.env.WORKSHOP_TEST_KITS ?? join(homedir(), "Documents/workshop deck/tools");
const root = mkdtempSync(join(tmpdir(), "workshop-test-"));
const project = join(root, "hello");
const worktree = join(root, "hello-feat");
let config: Config;
let line: Line;
let deck: Deck;
let store: Store;
const sent: { agentId: string; text: string }[] = [];
const reviews: string[] = [];
const entireCalls: string[] = [];

function sh(cwd: string, command: string): string {
  return execFileSync("sh", ["-c", command], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

const agents: Agents = {
  async send(agentId, text) {
    sent.push({ agentId, text });
  },
  async review() {
    return { text: reviews.shift() ?? null };
  },
};
const entire: Entire = {
  async ensureTrail() { entireCalls.push("ensure"); return { ok: true, notes: "" }; },
  async approveAndMerge() { entireCalls.push("merge"); return { ok: true, notes: "" }; },
  async closeTrail() { entireCalls.push("close"); return { ok: true, notes: "" }; },
  async login() { return { ok: true, notes: "logged in" }; },
};

const pass = 'Looks right.\n```json\n{"verdict": "pass", "summary": "Does what was asked.", "findings": [{"severity": "low", "where": "app/main.py:1", "text": "nit"}]}\n```';
const changes = '```json\n{"verdict": "changes", "summary": "Prints the wrong word.", "findings": [{"severity": "high", "where": "app/main.py:2", "text": "says goodbye"}]}\n```';

async function settle(id: string): Promise<void> {
  while (line.running.get(id)) await line.running.get(id);
}

before(() => {
  // the project
  mkdirSync(join(project, "app"), { recursive: true });
  writeFileSync(join(project, "app/main.py"), 'import sys\nprint("hello")\n');
  writeFileSync(join(project, "workshop.json"), JSON.stringify({
    id: "hello", checks: ['python3 -B -c "import ast; ast.parse(open(\'app/main.py\').read())"'], build: { deck: "hello" },
  }, null, 2));
  sh(project, 'git init -q -b main && git add -A && git -c user.name=t -c user.email=t@t commit -q -m first');
  sh(project, `git worktree add -q -b feat "${worktree}"`);
  sh(worktree, "git config user.name t && git config user.email t@t");

  // the workshop repository, as far as the deck needs it, with one test command
  const repo = join(root, "workshop");
  cpSync(join(here, "../deck"), join(repo, "deck"), { recursive: true });
  writeFileSync(join(repo, "deck/tools/commands.json"), JSON.stringify({
    hello: { project, run: "extract", source: ["app"], build: { runtime: "python", layout: { app: "app" }, entry: "app/main.py" } },
  }, null, 2));

  // the deck folder: its own releases, the machine's runtime kits
  const deckDir = join(root, "deck folder");
  mkdirSync(join(deckDir, "tools"), { recursive: true });
  symlinkSync(join(KITS, "runtimes"), join(deckDir, "tools/runtimes"));
  symlinkSync(join(KITS, "appimage-kit"), join(deckDir, "tools/appimage-kit"));

  config = { ...defaults(root), reviewers: { default: "stand-in/reviewer" }, repo, deck: deckDir, data: join(root, "data"), notifyThroughAgent: true, desktopNotify: false };
  ensureDirs(config);
  store = new Store(config.data);
  deck = new Deck(config);
  line = new Line({ config, store, deck, entire, downloads: null, agents });
  execFileSync("python3", ["-B", join(repo, "deck/tools/collect.py"), "adopt"], { env: { ...process.env, COMMAND_DECK: deckDir } });
});

after(() => {
  if (!process.env.WORKSHOP_TEST_KEEP) rmSync(root, { recursive: true, force: true });
});

test("a reviewer's reply is read from its last JSON object", () => {
  assert.equal(parseReview(pass)?.verdict, "pass");
  assert.equal(parseReview(changes)?.findings[0].severity, "high");
  assert.equal(parseReview('{"verdict": "changes", "summary": "s", "findings": [{"severity": "low", "text": "x"}]}')?.verdict, "pass");
  assert.equal(parseReview("no verdict here {}"), null);
});

test("submit refuses the base branch, uncommitted work and an unchanged branch", async () => {
  const input = { agentId: "a1", agentProvider: "claude/x", title: "Say more", summary: "Make it say hello twice." };
  assert.match((await line.submit({ ...input, cwd: project })).message, /not on main/);
  assert.match((await line.submit({ ...input, cwd: worktree })).message, /no commits beyond/);
  writeFileSync(join(worktree, "app/main.py"), 'import sys\nprint("goodbye"\n');
  sh(worktree, "git commit -q -am broken");
  writeFileSync(join(worktree, "stray.txt"), "x");
  assert.match((await line.submit({ ...input, cwd: worktree })).message, /uncommitted/);
  rmSync(join(worktree, "stray.txt"));
  assert.equal(store.list().length, 0);
});

test("a failing check goes back to the agent, then a failing review, then it is built and ready", async () => {
  const input = { agentId: "a1", agentProvider: "claude/x", cwd: worktree, title: "Say more", summary: "Make it say hello twice." };
  // round 1: the check fails (syntax error)
  let outcome = await line.submit(input);
  assert.equal(outcome.ok, true, outcome.message);
  const id = store.list()[0].id;
  assert.equal(id, "hello-feat");
  await settle(id);
  assert.equal(store.get(id)!.stage, "changes");
  assert.match(sent.at(-1)!.text, /A check failed/);
  assert.equal(deck.current("hello"), null, "nothing is built for a candidate that failed its checks");

  // round 2: the check passes, the reviewer finds a high finding
  writeFileSync(join(worktree, "app/main.py"), 'import sys\nprint("goodbye")\n');
  sh(worktree, "git commit -q -am goodbye");
  reviews.push(changes);
  outcome = await line.submit(input);
  await settle(id);
  assert.equal(store.get(id)!.stage, "changes");
  assert.match(sent.at(-1)!.text, /asked for changes/);
  assert.match(sent.at(-1)!.text, /says goodbye/);
  assert.equal(deck.current("hello"), null);

  // round 3: passes; built at exactly this commit
  writeFileSync(join(worktree, "app/main.py"), 'import sys\nprint("hello hello")\n');
  sh(worktree, "git commit -q -am twice");
  const commit = sh(worktree, "git rev-parse HEAD");
  reviews.push(pass);
  outcome = await line.submit(input);
  await settle(id);
  const candidate = store.get(id)!;
  assert.equal(candidate.stage, "ready", JSON.stringify(candidate.event) + (candidate.checks?.output ?? ""));
  assert.equal(candidate.round, 3);
  assert.equal(candidate.commit, commit);
  assert.equal(deck.revision("hello"), commit);
  assert.equal(candidate.build?.version, deck.current("hello"));
  assert.match(sent.at(-1)!.text, /ready for the owner's trial/);
  // the filed build really is this commit's program
  assert.equal(sh(root, `"${deck.launcher("hello")}"`), "hello hello");
  assert.equal(sh(root, `"${deck.launcher("hello")}" --version`), commit);
});

test("accept merges exactly the candidate, files nothing twice, and a second accept does nothing", async () => {
  const id = "hello-feat";
  const commit = store.get(id)!.commit;
  const logBefore = readFileSync(join(config.deck, "releases/LOG"), "utf8");
  const [first, second] = await Promise.all([line.act(id, "accept"), line.act(id, "accept")]);
  assert.equal(first.ok, true, first.message);
  assert.match(second.message, /Already accepted/);
  assert.equal(sh(project, "git rev-parse main"), commit);
  const candidate = store.get(id)!;
  assert.equal(candidate.stage, "deployed");
  assert.equal(candidate.deployed?.commit, commit);
  assert.equal(candidate.deployed?.already, true, "the candidate build is the deployed build: same commit");
  assert.equal(readFileSync(join(config.deck, "releases/LOG"), "utf8"), logBefore, "no second filing of the same commit");
  assert.equal((await line.act(id, "accept")).ok, true);
  assert.equal(readFileSync(join(config.deck, "releases/LOG"), "utf8"), logBefore);
});

test("the branch moving after review blocks accept; reject puts the previous build back", async () => {
  sh(project, `git worktree add -q -b second "${join(root, "hello-second")}"`);
  const second = join(root, "hello-second");
  sh(second, "git config user.name t && git config user.email t@t");
  writeFileSync(join(second, "app/main.py"), 'import sys\nprint("third")\n');
  sh(second, "git commit -q -am third");
  const accepted = deck.current("hello");
  reviews.push(pass);
  const outcome = await line.submit({ agentId: "a2", agentProvider: "codex/y", cwd: second, title: "Third", summary: "Make it say third." });
  assert.equal(outcome.ok, true, outcome.message);
  const id = "hello-second";
  await settle(id);
  assert.equal(store.get(id)!.stage, "ready");
  assert.notEqual(deck.current("hello"), accepted, "the candidate on trial is what the launcher starts");
  assert.equal(store.get(id)!.build?.previous, accepted);

  writeFileSync(join(second, "app/main.py"), 'import sys\nprint("fourth")\n');
  sh(second, "git commit -q -am fourth");
  const blocked = await line.act(id, "accept");
  assert.equal(blocked.ok, false);
  assert.match(blocked.message, /branch moved/);
  assert.equal(sh(project, "git rev-parse main"), store.get("hello-feat")!.commit, "main did not move");

  const rejected = await line.act(id, "reject");
  assert.equal(rejected.ok, true);
  assert.equal(deck.current("hello"), accepted);
  assert.equal(store.get(id)!.stage, "rejected");
  assert.equal((await line.act(id, "accept")).ok, false);
});

test("the deck folder passes its own check", async () => {
  const check = await deck.check();
  assert.equal(check.ok, true, check.notes);
  assert.match(check.notes, /1 commands, all in the standard layout/);
});

test("downloads serve a published file and nothing else", async () => {
  const downloads = new Downloads(config.data, "127.0.0.1", 46769);
  await downloads.start();
  assert.equal(downloads.problem, null);
  const source = join(root, "x.apk");
  writeFileSync(source, "apk bytes");
  const url = downloads.publish(source, "hello-abc1234-trial.apk");
  assert.equal(await (await fetch(url)).text(), "apk bytes");
  assert.equal((await fetch(url.replace(/\/d\/[0-9a-f]+\//, `/d/${"0".repeat(32)}/`))).status, 404);
  assert.equal((await fetch("http://127.0.0.1:46769/d/../../etc/passwd")).status, 404);
  assert.equal((await fetch("http://127.0.0.1:46769/")).status, 404);
  await downloads.stop();
  assert.ok(existsSync(source));
});

test("a project with no checks has its first candidate say how it is tested", async () => {
  const bare = join(root, "nochecks");
  const tree = join(root, "nochecks-feat");
  mkdirSync(bare);
  writeFileSync(join(bare, "workshop.json"), JSON.stringify({ id: "nochecks", checks: [], build: null }));
  sh(bare, 'git init -q -b main && git add -A && git -c user.name=t -c user.email=t@t commit -q -m first');
  sh(bare, `git worktree add -q -b feat "${tree}"`);
  sh(tree, "git config user.name t && git config user.email t@t");
  mkdirSync(join(tree, "tests"));
  writeFileSync(join(tree, "tests/test_it.py"), "import unittest\n");
  sh(tree, "git add -A && git commit -q -m work");
  const input = { agentId: "a9", agentProvider: "claude", cwd: tree, title: "First thing", summary: "The first deliverable of the project." };
  let outcome = await line.submit(input);
  assert.equal(outcome.ok, false);
  assert.match(outcome.message, /first deliverable/);
  assert.match(outcome.message, /python3 -m unittest discover -s tests/);
  assert.equal(store.list().some((c) => c.project === "nochecks"), false);
  // The agent records it in its branch; then the line takes the candidate.
  writeFileSync(join(tree, "workshop.json"), JSON.stringify({ id: "nochecks", checks: ["true"], review: false, build: null }));
  sh(tree, "git add -A && git commit -q -m checks");
  outcome = await line.submit(input);
  assert.equal(outcome.ok, true, outcome.message);
  // Or it says there is nothing to test.
  writeFileSync(join(tree, "workshop.json"), JSON.stringify({ id: "nochecks", checks: [], untested: "Only documents.", review: false, build: null }));
  sh(tree, "git add -A && git commit -q -m untested");
  assert.equal((await line.submit(input)).ok, true);
});

test("any deliverable: a build command, its outputs as links, prerequisites beside it", async () => {
  const repo = join(root, "anything");
  const tree = join(root, "anything-feat");
  mkdirSync(repo);
  writeFileSync(join(repo, "workshop.json"), JSON.stringify({ id: "anything", checks: ["true"], review: false, build: null }));
  sh(repo, 'git init -q -b main && git add -A && git -c user.name=t -c user.email=t@t commit -q -m first');
  sh(repo, `git worktree add -q -b feat "${tree}"`);
  sh(tree, "git config user.name t && git config user.email t@t");
  mkdirSync(join(tree, "plugin.koplugin"));
  writeFileSync(join(tree, "plugin.koplugin/main.lua"), "return {}\n");
  writeFileSync(join(tree, "build.sh"), [
    "set -e", "mkdir -p dist/site", 'test ! -e "$HOME/.ssh"',
    "echo \"<h1>demo $WORKSHOP_COMMIT</h1>\" > dist/site/index.html", "echo body{} > dist/site/a.css",
    "echo host-app > dist/host-app-1.2.bin", 'echo extra > "$WORKSHOP_OUT/notes.txt"', "",
  ].join("\n"));
  writeFileSync(join(tree, "workshop.json"), JSON.stringify({
    id: "anything", checks: ["true"], review: false,
    build: {
      command: ["sh", "build.sh"],
      outputs: [
        { path: "plugin.koplugin", label: "The plugin" },
        { path: "dist/host-app-1.2.bin", label: "Host app 1.2, the version tested with" },
        { path: "dist/site", label: "Demo page" },
        { path: "out:notes.txt" },
      ],
      launch: ["true"],
      try: "1. Install the host app. 2. Add the plugin.",
    },
  }));
  sh(tree, "git add -A && git commit -q -m work");
  const input = { agentId: "a7", agentProvider: "claude", cwd: tree, title: "Anything", summary: "A plugin with its host app and a demo page." };
  const served = new Downloads(config.data, "127.0.0.1", 47000 + Math.floor(Math.random() * 2000));
  await served.start();
  const line = new Line({ config, store, deck, entire, downloads: served, agents });
  const outcome = await line.submit(input);
  assert.equal(outcome.ok, true, outcome.message);
  // submit already started the pipeline; starting a second one with the same run would race it on one work folder.
  await line.running.get(store.list().find((c) => c.project === "anything")!.id);
  for (let i = 0; i < 100 && store.list().find((c) => c.project === "anything")!.stage !== "ready"; i += 1) await new Promise((r) => setTimeout(r, 100));
  const candidate = store.list().find((c) => c.project === "anything")!;
  assert.equal(candidate.stage, "ready", JSON.stringify(candidate.checks ?? candidate.event));
  const links = candidate.build!.links!;
  assert.deepEqual(links.map((link) => [link.label, link.open]), [
    ["The plugin", false], ["Host app 1.2, the version tested with", false], ["Demo page", true], ["notes.txt", false],
  ]);
  assert.match(links[0].url, /plugin\.koplugin-[0-9a-f]{7}\.zip$/);
  const commit = candidate.commit;
  const page = await fetch(links[2].url);
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type") ?? "", /text\/html/);
  assert.equal((await page.text()).trim(), `<h1>demo ${commit}</h1>`);
  assert.equal((await fetch(links[2].url.replace("index.html", "a.css"))).status, 200);
  assert.equal((await fetch(links[2].url.replace("index.html", "..%2f..%2fcandidates"))).status, 404);
  const host = await fetch(links[1].url);
  assert.match(host.headers.get("content-disposition") ?? "", /attachment/);
  assert.equal((await host.text()).trim(), "host-app");
  const zip = Buffer.from(await (await fetch(links[0].url)).arrayBuffer());
  assert.equal(zip.subarray(0, 2).toString(), "PK");
  assert.equal(candidate.build!.try, "1. Install the host app. 2. Add the plugin.");
  assert.equal(existsSync(join(candidate.build!.tree!, "dist/site/index.html")), true);
  // Reject takes the links back.
  await line.act(candidate.id, "reject");
  assert.equal((await fetch(links[1].url)).status, 404);
  assert.equal(existsSync(candidate.build!.tree!), false);
  await served.stop();
});

test("a card launches the filed build of its own revision, whichever version is selected", async () => {
  const selected = deck.current("hello");
  assert.ok(selected);
  const tree = join(root, "hello-stage-only");
  sh(project, `git worktree add -q -b stage-only "${tree}"`);
  writeFileSync(join(tree, "app/main.py"), 'print("staged trial")\n');
  sh(tree, 'git -c user.name=t -c user.email=t@t commit -qam "stage a trial"');
  const revision = sh(tree, "git rev-parse HEAD");
  const built = await deck.build("hello", revision, project);
  assert.ok(built.ok && built.version, built.notes);
  assert.equal(deck.current("hello"), built.version);
  assert.ok((await deck.use("hello", selected)).ok);
  const command = deck.launchVersion("hello", built.version, revision);
  assert.ok(command);
  assert.equal(execFileSync(command[0], command.slice(1), { encoding: "utf8" }).trim(), "staged trial");
  assert.equal(deck.current("hello"), selected);
  assert.equal(deck.launchVersion("hello", built.version, "other"), null);
});

test("retry filing reuses the landed revision after a desktop build failure", async () => {
  const tree = join(root, "hello-retry-filing");
  sh(project, `git worktree add -q -b retry-filing "${tree}" main`);
  writeFileSync(join(tree, "app/main.py"), 'print("file this trial")\n');
  sh(tree, 'git -c user.name=t -c user.email=t@t commit -qam "change for filing"');
  reviews.push(pass);
  const id = "hello-retry-filing";
  assert.equal((await line.submit({ agentId: "a1", agentProvider: "codex", cwd: tree, title: "Retry filing", summary: "Try the changed output." })).ok, true);
  await settle(id);
  assert.equal(store.get(id)?.stage, "ready");
  const originalBuild = deck.build;
  deck.build = async () => ({ ok: false, already: false, notes: "temporary fixture failure" });
  try {
    assert.equal((await line.act(id, "accept")).ok, false);
  } finally {
    deck.build = originalBuild;
  }
  const landed = sh(project, "git rev-parse main");
  assert.equal(store.get(id)?.event.code, "merged-build-failed");
  assert.equal(store.get(id)?.deployed?.commit, landed);
  assert.equal((await line.act(id, "file")).ok, true);
  assert.equal(store.get(id)?.event.code, "merged");
  assert.equal(sh(project, "git rev-parse main"), landed);
  assert.equal(deck.revision("hello"), landed);
});
