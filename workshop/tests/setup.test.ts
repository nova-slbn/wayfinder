import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareBuild } from "../server/core/setup.ts";
import { readProject } from "../server/core/project.ts";
import { defaults, ensureDirs } from "../server/core/config.ts";
import { Store, type Candidate } from "../server/core/store.ts";
import { Line } from "../server/core/line.ts";
import { Deck } from "../server/core/deck.ts";

test("setup asks only for missing values and redacts inherited secrets on failure", async () => {
  const root = mkdtempSync(join(tmpdir(), "assembly-setup-"));
  const name = "TEST_INSTALL_TOKEN";
  try {
    const recipe = { command: [process.execPath, "-e", `require("fs").writeSync(1,process.env.${name});process.exit(1)`], inputs: [{ name, label: "Token", secret: true }] };
    const waiting = await prepareBuild(root, undefined, recipe, {}, {});
    assert.deepEqual(waiting.requiredInputs, recipe.inputs);
    assert.equal(waiting.message.split("\n").at(-1), "setup-input-required");
    process.env[name] = "private-fixture-token";
    const failed = await prepareBuild(root, undefined, recipe, {}, {});
    assert.equal(failed.ok, false); assert.match(failed.message, /\[redacted\]/);
    assert.ok(!failed.message.includes("private-fixture-token"));
  } finally { delete process.env[name]; rmSync(root, { recursive: true, force: true }); }
});

test("setup refuses escaped folders and malformed recipes", async () => {
  const root = mkdtempSync(join(tmpdir(), "assembly-setup-"));
  try {
    mkdirSync(join(root, "build")); symlinkSync(root, join(root, "build", "escape"));
    assert.equal((await prepareBuild(join(root, "build"), "escape", { command: ["touch", "unwanted"] }, {}, {})).ok, false);
    assert.equal(existsSync(join(root, "unwanted")), false);
    writeFileSync(join(root, "assembly.json"), JSON.stringify({ id: "x", build: { outputs: [{ path: "." }], setup: { command: [] } } }));
    assert.throws(() => readProject(root), /build.setup/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("first click installs once; accepted installs separately; stale and rejected cards cannot install", async () => {
  const root = mkdtempSync(join(tmpdir(), "assembly-setup-"));
  try {
    const config = defaults(root); ensureDirs(config);
    const store = new Store(config.data);
    const tree = join(root, "tree"); mkdirSync(tree);
    store.save({ id: "test", commit: "abc", stage: "ready", history: [], build: { kind: "artifact", commit: "abc", tree,
      setup: { command: [process.execPath, "-e", 'require("fs").appendFileSync("installed",process.env.ASSEMBLY_MODE+"\\n")'] } } } as unknown as Candidate);
    const line = new Line({ config, store, deck: new Deck(config), downloads: null, agents: {} as never, entire: {} as never });
    assert.equal((await line.launch("test", "stale")).ok, false);
    assert.equal(existsSync(join(tree, "installed")), false);
    assert.equal((await line.launch("test", "abc")).ok, true);
    assert.equal((await line.launch("test", "abc")).ok, true);
    const accepted = store.get("test")!; accepted.stage = "deployed"; accepted.deployed = { commit: "def" }; store.save(accepted);
    assert.equal((await line.launch("test", "abc")).ok, true);
    assert.equal(readFileSync(join(tree, "installed"), "utf8"), "trial\naccepted\n");
    accepted.event = { code: "merged-not-built" };
    store.save(accepted);
    assert.equal((await line.launch("test", "abc")).ok, false);
    const rejected = store.get("test")!; rejected.stage = "rejected"; store.save(rejected);
    assert.equal((await line.launch("test", "abc")).ok, false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

// --- an installed build from submit to decision: real git, real builds, a setup that leaves marks ---------

import { execFileSync } from "node:child_process";
import { after, before } from "node:test";
import { describe as describeCard, attention } from "../server/core/describe.ts";
import { Downloads } from "../server/core/downloads.ts";
import type { Entire } from "../server/core/entire.ts";
import { actionsFor, type Agents } from "../server/core/line.ts";
import type { Config } from "../server/core/config.ts";

const home = mkdtempSync(join(tmpdir(), "assembly-installed-"));
let config: Config;
let store: Store;
let downloads: Downloads;
const agents: Agents = { async send() {}, async review() { return { text: null }; } };
const entire: Entire = {
  async ensureTrail() { return { ok: true, notes: "" }; },
  async approveAndMerge() { return { ok: true, notes: "" }; },
  async closeTrail() { return { ok: true, notes: "" }; },
  async login() { return { ok: true, notes: "" }; },
};
const view = { deckCurrent: () => null };
const sh = (cwd: string, command: string) => execFileSync("sh", ["-c", command], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const code = (message: string) => message.split("\n").at(-1);

/**
 * A project whose build is installed: setup writes `<marks>/<mode>` holding the commit, removal deletes it
 * and counts itself in `<marks>/removed`. A file `<marks>/fail-<mode>` or `fail-remove` makes that step stop.
 */
function installed(name: string, inputs?: object[]): { repo: string; marks: string } {
  const repo = join(home, name);
  const marks = join(home, `${name}-marks`);
  mkdirSync(repo); mkdirSync(marks);
  writeFileSync(join(repo, "install.sh"), `[ ! -e "${marks}/fail-$ASSEMBLY_MODE" ] || { echo "the host refused"; exit 1; }\necho "$ASSEMBLY_COMMIT" > "${marks}/$ASSEMBLY_MODE"\n`);
  writeFileSync(join(repo, "remove.sh"), `[ ! -e "${marks}/fail-remove" ] || { echo "the stack is busy"; exit 1; }\nrm -f "${marks}/$ASSEMBLY_MODE"\necho "$ASSEMBLY_COMMIT" >> "${marks}/removed"\n`);
  writeFileSync(join(repo, "assembly.json"), JSON.stringify({
    id: name, checks: ["true"], review: false,
    build: { outputs: [{ path: "install.sh", label: "Installer" }], setup: { command: ["sh", "install.sh"], remove: ["sh", "remove.sh"], ...(inputs ? { inputs } : {}) } },
  }));
  sh(repo, "git init -q -b main && git add -A && git -c user.name=t -c user.email=t@t commit -q -m first");
  return { repo, marks };
}

function branch(repo: string, name: string): string {
  const tree = join(home, `${repo.split("/").pop()}-${name}`);
  sh(repo, `git worktree add -q -b ${name} "${tree}" main`);
  sh(tree, `git config user.name t && git config user.email t@t && echo ${name} > ${name}.txt && git add -A && git commit -q -m ${name}`);
  return tree;
}

async function hand(l: Line, tree: string): Promise<Candidate> {
  const outcome = await l.submit({ agentId: "a1", agentProvider: "claude", cwd: tree, title: "Change", summary: "A change for the tests." });
  assert.equal(outcome.ok, true, outcome.message);
  const candidate = store.list().find((c) => c.worktree === tree)!;
  await l.running.get(candidate.id);
  const ready = store.get(candidate.id)!;
  assert.equal(ready.stage, "ready", describeCard(ready, view));
  return ready;
}

const line = () => new Line({ config, store, deck: new Deck(config), entire, downloads, agents });
const mark = (marks: string, name: string) => existsSync(join(marks, name)) ? readFileSync(join(marks, name), "utf8").trim() : null;

before(async () => {
  config = defaults(home);
  config.repo = join(home, "assembly");
  config.data = join(home, "data");
  config.deck = join(home, "deck");
  config.notifyThroughAgent = false;
  config.desktopNotify = false;
  mkdirSync(join(config.repo, "deck/tools"), { recursive: true });
  writeFileSync(join(config.repo, "deck/tools/commands.json"), "{}\n");
  ensureDirs(config);
  store = new Store(config.data);
  downloads = new Downloads(config.data, "127.0.0.1", 50000 + Math.floor(Math.random() * 1000));
  await downloads.start();
  assert.equal(downloads.problem, null);
});

after(async () => {
  await downloads.stop();
  rmSync(home, { recursive: true, force: true });
});

test("a removal command must be a program and its arguments", () => {
  const root = mkdtempSync(join(tmpdir(), "assembly-setup-"));
  try {
    for (const remove of [[], "rm", ["rm", ""]]) {
      writeFileSync(join(root, "assembly.json"), JSON.stringify({ id: "x", build: { outputs: [{ path: "." }], setup: { command: ["true"], remove } } }));
      assert.throws(() => readProject(root), /build.setup/);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("Accept takes the trial away and installs the accepted version with no further click", async () => {
  const l = line();
  const { repo, marks } = installed("served");
  const ready = await hand(l, branch(repo, "feat"));
  assert.equal((await l.launch(ready.id, ready.commit)).ok, true);
  assert.equal(mark(marks, "trial"), ready.commit);
  const accepted = await l.act(ready.id, "accept");
  assert.equal(accepted.ok, true, accepted.message);
  const done = store.get(ready.id)!;
  assert.equal(done.event.code, "merged");
  assert.equal(mark(marks, "accepted"), done.deployed!.commit);
  assert.equal(mark(marks, "trial"), null);
  assert.equal(mark(marks, "removed"), ready.commit);
  assert.match(describeCard(done, view), /the accepted version is installed/);
  // The click afterwards opens what is there; nothing is installed or removed a second time.
  assert.equal((await l.launch(ready.id)).ok, true);
  assert.equal(mark(marks, "removed"), ready.commit);
});

test("an installer that stops leaves the candidate merged, not installed, and the click finishes it", async () => {
  const l = line();
  const { repo, marks } = installed("stubborn");
  const ready = await hand(l, branch(repo, "feat"));
  writeFileSync(join(marks, "fail-accepted"), "");
  const accepted = await l.act(ready.id, "accept");
  assert.equal(accepted.ok, false);
  assert.equal(code(accepted.message), "merged-not-installed");
  let card = store.get(ready.id)!;
  assert.equal(card.stage, "deployed");
  assert.equal(card.event.code, "merged-not-installed");
  assert.equal(attention(card), "waiting");
  assert.match(describeCard(card, view), /the host refused/);
  assert.equal(code(describeCard(card, view)), "merged-not-installed");
  assert.equal(sh(repo, "git rev-parse main"), card.deployed!.commit);
  assert.equal((await l.launch(ready.id)).ok, false);
  assert.equal(store.get(ready.id)!.event.code, "merged-not-installed");
  rmSync(join(marks, "fail-accepted"));
  assert.equal((await l.launch(ready.id)).ok, true);
  card = store.get(ready.id)!;
  assert.equal(card.event.code, "merged");
  assert.equal(attention(card), "decided");
  assert.equal(mark(marks, "accepted"), card.deployed!.commit);
});

test("an installer that needs a value only the owner has waits for it after the merge", async () => {
  const l = line();
  const { repo, marks } = installed("asking", [{ name: "TEST_SERVED_TOKEN", label: "Service token", secret: true }]);
  const ready = await hand(l, branch(repo, "feat"));
  const accepted = await l.act(ready.id, "accept");
  assert.equal(code(accepted.message), "merged-not-installed");
  assert.match(describeCard(store.get(ready.id)!, view), /needs Service token/);
  assert.equal(mark(marks, "accepted"), null);
  const asked = await l.launch(ready.id);
  assert.equal(code(asked.message), "setup-input-required");
  assert.equal((await l.launch(ready.id, undefined, { TEST_SERVED_TOKEN: "t" })).ok, true);
  assert.equal(store.get(ready.id)!.event.code, "merged");
  assert.equal(mark(marks, "accepted"), store.get(ready.id)!.deployed!.commit);
});

test("Reject takes the trial installation away; a removal that stops is said and does not block", async () => {
  const l = line();
  const { repo, marks } = installed("declined");
  const first = await hand(l, branch(repo, "one"));
  assert.equal((await l.launch(first.id, first.commit)).ok, true);
  const rejected = await l.act(first.id, "reject");
  assert.equal(rejected.ok, true);
  assert.match(rejected.message, /^Rejected\./);
  assert.equal(mark(marks, "trial"), null);

  const second = await hand(l, branch(repo, "two"));
  assert.equal((await l.launch(second.id, second.commit)).ok, true);
  writeFileSync(join(marks, "fail-remove"), "");
  const stuck = await l.act(second.id, "reject");
  assert.equal(stuck.ok, true);
  assert.equal(code(stuck.message), "trial-removal-failed");
  const card = store.get(second.id)!;
  assert.equal(card.stage, "rejected");
  assert.equal(code(describeCard(card, view)), "trial-removal-failed");
  assert.match(describeCard(card, view), /the stack is busy/);
  assert.equal(mark(marks, "trial"), second.commit);

  // The card stays until the owner says the installation is gone.
  assert.deepEqual(actionsFor(card), ["cleared"]);
  assert.equal((await l.act(second.id, "cleared")).ok, true);
  assert.equal(store.get(second.id)!.build!.leftover, undefined);
  assert.deepEqual(actionsFor(store.get(second.id)!), []);

  // A trial never set up has nothing to remove.
  rmSync(join(marks, "fail-remove"));
  const third = await hand(l, branch(repo, "three"));
  const before = mark(marks, "removed");
  assert.match((await l.act(third.id, "reject")).message, /^Rejected\./);
  assert.equal(mark(marks, "removed"), before);
});

test("a new round removes the trial installed from the round it replaces", async () => {
  const l = line();
  const { repo, marks } = installed("rounds");
  const tree = branch(repo, "feat");
  const first = await hand(l, tree);
  assert.equal((await l.launch(first.id, first.commit)).ok, true);
  sh(tree, "echo more > more.txt && git add -A && git commit -q -m more");
  const second = await hand(l, tree);
  assert.equal(mark(marks, "trial"), null);
  assert.equal(mark(marks, "removed"), first.commit);
  assert.equal((await l.launch(second.id, second.commit)).ok, true);
  assert.equal(mark(marks, "trial"), second.commit);
});

test("a trial another candidate has since set up in the same place is left alone", async () => {
  const l = line();
  const { repo, marks } = installed("shared");
  const older = await hand(l, branch(repo, "older"));
  const newer = await hand(l, branch(repo, "newer"));
  assert.equal((await l.launch(older.id, older.commit)).ok, true);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal((await l.launch(newer.id, newer.commit)).ok, true);
  assert.equal((await l.act(older.id, "reject")).ok, true);
  assert.equal(mark(marks, "trial"), newer.commit);
  assert.equal(mark(marks, "removed"), null);
});

test("a build cleared away by retention has its trial installation removed first", async () => {
  const l = line();
  const { repo, marks } = installed("gone");
  const ready = await hand(l, branch(repo, "feat"));
  assert.equal((await l.launch(ready.id, ready.commit)).ok, true);
  const tree = store.get(ready.id)!.build!.tree!;
  const ended = store.get(ready.id)!;
  store.move(ended, "abandoned", "abandoned", "its branch is gone");
  l.prune();
  for (let n = 0; n < 100 && existsSync(tree); n += 1) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(mark(marks, "trial"), null);
  assert.equal(mark(marks, "removed"), ready.commit);
  assert.equal(existsSync(tree), false);
  assert.equal(store.get(ready.id)!.build!.trialSetup, undefined);
});

test("an accepted revision still waiting to be installed is passed over once a newer one is accepted", async () => {
  const l = line();
  const { repo, marks } = installed("overtaken");
  const older = await hand(l, branch(repo, "older"));
  writeFileSync(join(marks, "fail-accepted"), "");
  assert.equal(code((await l.act(older.id, "accept")).message), "merged-not-installed");
  rmSync(join(marks, "fail-accepted"));
  const newer = await hand(l, branch(repo, "newer")); // from main as it is now, with the older merge in it
  const accepted = await l.act(newer.id, "accept");
  assert.equal(accepted.ok, true, accepted.message);
  const landed = store.get(newer.id)!.deployed!.commit;
  assert.equal(mark(marks, "accepted"), landed);
  const passed = store.get(older.id)!;
  assert.equal(passed.event.code, "install-passed-over");
  assert.equal(attention(passed), "decided");
  assert.match(describeCard(passed, view), /passed over/);
  assert.equal(code((await l.launch(older.id)).message), "build-unavailable");
  assert.equal(mark(marks, "accepted"), landed);
});

test("an older accepted build that was never installed cannot be installed over a newer one", async () => {
  const l = line();
  const { repo, marks } = installed("late");
  const older = await hand(l, branch(repo, "older"));
  assert.equal((await l.act(older.id, "accept")).ok, true);
  const newer = await hand(l, branch(repo, "newer"));
  assert.equal((await l.act(newer.id, "accept")).ok, true);
  const landed = store.get(newer.id)!.deployed!.commit;
  // As a record from before Accept installed: merged, its accepted setup never run.
  const record = store.get(older.id)!; delete record.build!.setupCompleted; store.save(record);
  assert.equal(code((await l.launch(older.id)).message), "build-unavailable");
  assert.equal(store.get(older.id)!.event.code, "install-passed-over");
  assert.equal(mark(marks, "accepted"), landed);
});

test("a build waiting to be installed outlives the retention limit; a trial that only asked for a value owns nothing", async () => {
  const l = line();
  const { repo, marks } = installed("kept", [{ name: "TEST_KEPT_TOKEN", label: "Service token" }]);
  const first = await hand(l, branch(repo, "first"));
  const second = await hand(l, branch(repo, "second"));
  assert.equal((await l.launch(first.id, first.commit, { TEST_KEPT_TOKEN: "t" })).ok, true);
  // The second only asks for its value: the place is still the first's, and rejecting the first clears it.
  assert.equal(code((await l.launch(second.id, second.commit)).message), "setup-input-required");
  assert.equal(store.get(second.id)!.build!.trialSetup, undefined);
  assert.equal((await l.act(first.id, "reject")).ok, true);
  assert.equal(mark(marks, "trial"), null);
  assert.equal(mark(marks, "removed"), first.commit);

  assert.equal(code((await l.act(second.id, "accept")).message), "merged-not-installed");
  const tree = store.get(second.id)!.build!.tree!;
  const before = { ...config.retention };
  config.retention.acceptedBuilds = 0; config.retention.decidedPerProject = 0;
  try { l.prune(); } finally { Object.assign(config.retention, before); }
  assert.equal(existsSync(tree), true);
  assert.equal((await l.launch(second.id, undefined, { TEST_KEPT_TOKEN: "t" })).ok, true);
  assert.equal(mark(marks, "accepted"), store.get(second.id)!.deployed!.commit);
});

test("building again keeps the trial with its candidate, and Reject removes it once", async () => {
  const l = line();
  const { repo, marks } = installed("again");
  const ready = await hand(l, branch(repo, "feat"));
  assert.equal((await l.launch(ready.id, ready.commit)).ok, true);
  assert.equal((await l.act(ready.id, "rebuild")).ok, true);
  await l.running.get(ready.id);
  assert.equal(store.get(ready.id)!.stage, "ready");
  assert.equal(mark(marks, "trial"), ready.commit);
  assert.equal(mark(marks, "removed"), null);
  assert.equal((await l.act(ready.id, "reject")).ok, true);
  assert.equal(mark(marks, "trial"), null);
  assert.equal(mark(marks, "removed"), ready.commit);
});

test("joined candidates all merge when one installer stops, and the message says which is not installed", async () => {
  const l = line();
  const one = installed("pair-one");
  const two = installed("pair-two");
  const treeOne = branch(one.repo, "feat");
  const treeTwo = branch(two.repo, "feat");
  const submitWith = async (tree: string, other: string) => {
    const outcome = await l.submit({ agentId: "a1", agentProvider: "claude", cwd: tree, title: "Joined", summary: "s", trial: { form: "run", items: [{ title: "Open it", expect: "It opens." }], with: [other] } } as never);
    assert.equal(outcome.ok, true, outcome.message);
    const candidate = store.list().find((c) => c.worktree === tree)!;
    await l.running.get(candidate.id);
    return store.get(candidate.id)!;
  };
  const a = await submitWith(treeOne, "pair-two:feat");
  const b = await submitWith(treeTwo, "pair-one:feat");
  assert.equal(a.stage, "ready", describeCard(a, view)); assert.equal(b.stage, "ready", describeCard(b, view));
  writeFileSync(join(one.marks, "fail-accepted"), "");
  const outcome = await l.act(a.id, "accept");
  assert.equal(code(outcome.message), "joined-not-finished");
  assert.equal(store.get(a.id)!.event.code, "merged-not-installed");
  assert.equal(store.get(b.id)!.event.code, "merged");
  assert.equal(mark(two.marks, "accepted"), store.get(b.id)!.deployed!.commit);
});

test("an Accept that resumes after a later one finished does not install over it", async () => {
  const l = line();
  const { repo, marks } = installed("resumed");
  const older = await hand(l, branch(repo, "older"));
  assert.equal((await l.act(older.id, "accept")).ok, true);
  const newer = await hand(l, branch(repo, "newer"));
  assert.equal((await l.act(newer.id, "accept")).ok, true);
  const landed = store.get(newer.id)!.deployed!.commit;
  // The older Accept as it was after its merge and before its installation.
  const paused = store.get(older.id)!;
  const merged = paused.deployed!.commit;
  delete paused.build!.setupCompleted; paused.stage = "accepting"; store.save(paused);
  await (l as unknown as { finishAccept(c: Candidate, m: string): Promise<unknown> }).finishAccept(paused, merged);
  assert.equal(store.get(older.id)!.event.code, "install-passed-over");
  assert.equal(mark(marks, "accepted"), landed);
});

test("a trial whose removal stopped still holds the place: an earlier candidate's removal leaves it alone", async () => {
  const l = line();
  const { repo, marks } = installed("held");
  const a = await hand(l, branch(repo, "a"));
  const b = await hand(l, branch(repo, "b"));
  assert.equal((await l.launch(a.id, a.commit)).ok, true);
  assert.equal((await l.launch(b.id, b.commit)).ok, true);
  writeFileSync(join(marks, "fail-remove"), "");
  assert.equal(code((await l.act(b.id, "reject")).message), "trial-removal-failed");
  rmSync(join(marks, "fail-remove"));
  assert.match((await l.act(a.id, "reject")).message, /^Rejected\./);
  assert.equal(mark(marks, "trial"), b.commit);
  assert.equal(mark(marks, "removed"), null);
  // The unanswered failure survives a later round's skipped removal, and goes only when the owner says so.
  assert.equal(code(describeCard(store.get(b.id)!, view)), "trial-removal-failed");
  assert.equal((await l.act(b.id, "cleared")).ok, true);
  // The earlier card no longer counts as set up once the place was another's: a click would install again.
  const c = await hand(l, branch(repo, "c"));
  assert.equal((await l.launch(c.id, c.commit)).ok, true);
  assert.equal(mark(marks, "trial"), c.commit);
});

test("a build record made again without its tree still removes the trial it installed", async () => {
  const l = line();
  const { repo, marks } = installed("rebuilt");
  const ready = await hand(l, branch(repo, "feat"));
  assert.equal((await l.launch(ready.id, ready.commit)).ok, true);
  // As after a Build again that failed: the record keeps the trial but has no tree or recipe of its own.
  const record = store.get(ready.id)!;
  delete record.build!.tree; delete record.build!.setup; delete record.build!.dir; store.save(record);
  l.prune();
  assert.equal(existsSync(record.build!.trialSetup!.tree!), true);
  assert.match((await l.act(ready.id, "reject")).message, /^Rejected\./);
  assert.equal(mark(marks, "trial"), null);
  assert.equal(mark(marks, "removed"), ready.commit);
});

test("a setup or removal that never gets its project's turn runs nothing", async () => {
  const l = line();
  l.placeWaitMs = 300;
  const { repo, marks } = installed("busy");
  const ready = await hand(l, branch(repo, "feat"));
  const release = store.lock("place-busy")!;
  try {
    const refused = await l.launch(ready.id, ready.commit);
    assert.equal(code(refused.message), "place-busy");
    assert.equal(mark(marks, "trial"), null);
    assert.equal(store.get(ready.id)!.build!.trialSetup, undefined);
  } finally { release(); }
  assert.equal((await l.launch(ready.id, ready.commit)).ok, true);
  const again = store.lock("place-busy")!;
  try {
    assert.equal(code((await l.act(ready.id, "reject")).message), "trial-removal-failed");
    assert.equal(mark(marks, "trial"), ready.commit);
  } finally { again(); }
});

test("a trial whose setup folder is missing claims nothing; retention's removal can be waited for", async () => {
  const l = line();
  const { repo, marks } = installed("folder");
  const owner = await hand(l, branch(repo, "owner"));
  const broken = await hand(l, branch(repo, "broken"));
  assert.equal((await l.launch(owner.id, owner.commit)).ok, true);
  const record = store.get(broken.id)!; record.build!.dir = "not-there"; store.save(record);
  assert.equal((await l.launch(broken.id, broken.commit)).ok, false);
  assert.equal(store.get(broken.id)!.build!.trialSetup, undefined);
  // The owner's trial is still the owner's: retention removes it, and idle() waits for that.
  store.move(store.get(owner.id)!, "abandoned", "abandoned", "its branch is gone");
  l.prune();
  await l.idle();
  assert.equal(mark(marks, "trial"), null);
  assert.equal(mark(marks, "removed"), owner.commit);
});
