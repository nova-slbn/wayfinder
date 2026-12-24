// Trial forms: what a candidate is judged by, refusals when a form cannot show the change, the owner's marks,
// joined candidates accepted together, and who reviews when nothing names a reviewer. Real git in throwaway
// folders; agents and Entire are stand-ins.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { defaults, ensureDirs, type Config } from "../server/core/config.ts";
import { Deck } from "../server/core/deck.ts";
import { describe as describeCard, stageLabel } from "../server/core/describe.ts";
import { Downloads } from "../server/core/downloads.ts";
import type { Entire } from "../server/core/entire.ts";
import { Line, type Agents } from "../server/core/line.ts";
import { readProject } from "../server/core/project.ts";
import { chooseReviewer } from "../server/core/reviewer.ts";
import { Store, type Candidate } from "../server/core/store.ts";
import { derivedForm, parseMark, planTrial, trialFromArgs, type TrialInput } from "../server/core/trial.ts";

const root = mkdtempSync(join(tmpdir(), "workshop-trial-"));
let config: Config;
let store: Store;
let downloads: Downloads;
const sent: string[] = [];
const agents: Agents = { async send(_id, text) { sent.push(text); }, async review() { return { text: null }; } };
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
  return new Line({ config, store, deck: new Deck(config), entire, downloads, agents });
}

/** A project with no build and no review, one commit on main. */
function project(name: string, extra: Record<string, unknown> = {}): string {
  const repo = join(root, name);
  mkdirSync(repo);
  writeFileSync(join(repo, "workshop.json"), JSON.stringify({ id: name, checks: ["true"], review: false, build: null, ...extra }));
  writeFileSync(join(repo, "README.md"), "# Title\n\nThe old opening line.\n\nA second paragraph.\n");
  sh(repo, "git init -q -b main && git add -A && git -c user.name=t -c user.email=t@t commit -q -m first");
  return repo;
}

function work(repo: string, branch: string, change = `echo ${branch} > ${branch}.txt`): string {
  const tree = join(root, `${repo.split("/").pop()}-${branch}`);
  sh(repo, `git worktree add -q -b ${branch} "${tree}" main`);
  sh(tree, `git config user.name t && git config user.email t@t && ${change} && git add -A && git commit -q -m ${branch}`);
  return tree;
}

async function submit(l: Line, tree: string, trial?: TrialInput): Promise<{ ok: boolean; message: string; candidate?: Candidate }> {
  const outcome = await l.submit({ agentId: "a1", agentProvider: "claude", cwd: tree, title: "Change", summary: "A change for the tests.", trial });
  if (!outcome.ok) return outcome;
  const candidate = store.list().find((c) => c.worktree === tree)!;
  await l.running.get(candidate.id);
  return { ...outcome, candidate: store.get(candidate.id)! };
}

before(async () => {
  config = { ...defaults(root), reviewers: { default: "stand-in/reviewer" } };
  config.repo = join(root, "workshop");
  config.data = join(root, "data");
  config.deck = join(root, "deck");
  config.notifyThroughAgent = false;
  mkdirSync(join(config.repo, "deck/tools"), { recursive: true });
  writeFileSync(join(config.repo, "deck/tools/commands.json"), "{}\n");
  ensureDirs(config);
  store = new Store(config.data);
  downloads = new Downloads(config.data, "127.0.0.1", 47000 + Math.floor(Math.random() * 1000));
  await downloads.start();
});

after(async () => {
  await downloads.stop();
  rmSync(root, { recursive: true, force: true });
});

test("an older project's form follows from what its build can show", () => {
  assert.equal(derivedForm(null), "evidence");
  assert.equal(derivedForm({ deck: "x" }), "run");
  assert.equal(derivedForm({ apk: { dir: "android", command: ["x"], output: "a.apk" } }), "device");
  assert.equal(derivedForm({ outputs: [{ path: "." }] }), "evidence", "handing over the source is not a trial");
  assert.equal(derivedForm({ outputs: [{ path: "docs/NOTES.md" }, { path: "." }] }), "evidence");
  assert.equal(derivedForm({ outputs: [{ path: "." }], launch: ["./open.sh"] }), "run");
  assert.equal(derivedForm({ command: ["make"], outputs: [{ path: "dist/app.zip" }] }), "run");
});

test("workshop.json takes a trial form and refuses an unknown one", () => {
  const repo = project("form-check", { trial: { form: "looks" } });
  assert.equal(readProject(repo)!.trial?.form, "looks");
  writeFileSync(join(repo, "workshop.json"), JSON.stringify({ id: "form-check", trial: { form: "watch" } }));
  assert.throws(() => readProject(repo), /"trial" must be/);
});

test("a project with no build reaches the owner as something to judge, not a trial", async () => {
  const repo = project("nobuild");
  const tree = work(repo, "feat");
  const { candidate } = await submit(line(), tree);
  assert.ok(candidate);
  assert.equal(candidate.stage, "ready");
  assert.equal(candidate.trial?.form, "evidence");
  assert.equal(candidate.trial?.declared, false);
  assert.equal(stageLabel(candidate), "ready to judge");
  assert.doesNotMatch(describeCard(candidate, view), /Ready for trial/);
  assert.match(describeCard(candidate, view), /Nothing was named to try/);
  // A record from before trial forms, with no build, says the same.
  const old = { ...candidate, trial: undefined };
  assert.equal(stageLabel(old), "ready to judge");
  assert.match(describeCard(old, view), /Nothing was built to try/);
});

test("a form that cannot show the change is refused before anything is recorded", async () => {
  const repo = project("refuse");
  const tree = work(repo, "feat");
  const l = line();
  let outcome = await submit(l, tree, { form: "run", items: [{ title: "Open it", expect: "It opens" }] });
  assert.equal(outcome.ok, false);
  assert.equal(outcome.message.split("\n").at(-1), "trial-unshowable");
  assert.match(outcome.message, /needs a build that opens/);
  outcome = await submit(l, tree, { form: "evidence" });
  assert.match(outcome.message, /needs the things to try/);
  outcome = await submit(l, tree, { form: "looks", items: [{ title: "Header", expect: "Slate blue", proof: "feat.txt" }] });
  assert.match(outcome.message, /not a picture or recording/);
  outcome = await submit(l, tree, { form: "evidence", items: [{ title: "Renamed", expect: "main exists", proof: "../outside.txt" }] });
  assert.match(outcome.message, /could not be used/);
  assert.equal(store.list().filter((c) => c.project === "refuse").length, 0);
});

test("a project's default form needs things to try; the submit may choose another form", async () => {
  const repo = project("defaulted", { trial: { form: "evidence" } });
  const tree = work(repo, "feat");
  const l = line();
  assert.match((await submit(l, tree)).message, /needs the things to try/);
  writeFileSync(join(tree, "proof.txt"), "$ git branch\n* main\n");
  sh(tree, "git add -A && git commit -q -m proof");
  const { candidate } = await submit(l, tree, { items: [{ title: "Branch renamed", expect: "main is the base", proof: "proof.txt" }] });
  assert.equal(candidate?.trial?.form, "evidence");
  assert.equal(candidate?.trial?.declared, true);
  const item = candidate!.trial!.items[0];
  assert.ok(item.proof && existsSync(item.proof) && item.proof.startsWith(join(config.data, "proofs")), "the proof is copied under the line's data");
  assert.equal((await fetch(item.proofUrl!)).status, 200, "and published beside the card");
});

test("the words form lists each changed passage as it was and as it is", async () => {
  const repo = project("words");
  const tree = work(repo, "feat", `sed -i 's/The old opening line./A new opening line./' README.md`);
  const top = tree;
  const planned = await planTrial(top, "main", sh(tree, "git rev-parse HEAD"), readProject(tree)!, { form: "words" });
  assert.equal(planned.ok, true);
  if (!planned.ok) return;
  assert.equal(planned.trial.items.length, 1);
  assert.deepEqual(planned.trial.items[0].passage, { file: "README.md", before: "The old opening line.", after: "A new opening line." });
  const { candidate } = await submit(line(), tree, { form: "words" });
  assert.equal(stageLabel(candidate!), "ready to judge");
  assert.match(describeCard(candidate!, view), /^Ready to judge\./);
});

test("the owner's marks reach the agent with each item named, and are kept with the candidate", async () => {
  const repo = project("marks", { trial: { form: "evidence" } });
  const tree = work(repo, "feat");
  const l = line();
  writeFileSync(join(root, "shot.txt"), "evidence");
  const { candidate } = await submit(l, tree, { items: [
    { title: "First claim", expect: "It holds", proof: join(root, "shot.txt") },
    { title: "Second claim", expect: "It also holds", proof: "https://example.com/proof" },
  ] });
  assert.ok(candidate);
  const bad = await l.act(candidate.id, "feedback", "", [], undefined, [{ item: 3, verdict: "fails" }]);
  assert.equal(bad.ok, false);
  assert.equal(bad.message.split("\n").at(-1), "marks-unknown");
  const sentBefore = sent.length;
  const done = await l.act(candidate.id, "feedback", "Close, but not yet.", [], undefined,
    [{ item: 1, verdict: "works" }, { item: 2, verdict: "fails", note: "the link shows the old name" }]);
  assert.equal(done.ok, true, done.message);
  const message = sent.slice(sentBefore).join("\n");
  assert.match(message, /Close, but not yet\./);
  assert.match(message, /1\. First claim \(expected: It holds\): Confirmed/);
  assert.match(message, /2\. Second claim .*: Disputed — the link shows the old name/);
  const kept = store.get(candidate.id)!.feedback!.at(-1)!;
  assert.equal(kept.text, "Close, but not yet.");
  assert.equal(kept.marks.length, 2);
  assert.equal(kept.round, 1);
});

test("joined candidates are accepted together, and not while one of them is not ready", async () => {
  const front = project("front");
  const back = project("back");
  const frontTree = work(front, "feat");
  const l = line();
  const first = await submit(l, frontTree, { with: ["back:feat"] });
  assert.equal(first.candidate?.stage, "ready");
  let refused = await l.act(first.candidate!.id, "accept");
  assert.equal(refused.ok, false);
  assert.equal(refused.message.split("\n").at(-1), "joined-not-ready");
  assert.match(refused.message, /back:feat \(not found\)/);

  const backTree = work(back, "feat");
  const second = await submit(l, backTree);
  assert.equal(second.candidate?.stage, "ready");
  // Accepting the one that names nothing still waits for the one that names it.
  const sentBefore = sent.length;
  const accepted = await l.act(second.candidate!.id, "accept");
  assert.equal(accepted.ok, true, accepted.message);
  assert.equal(store.get(first.candidate!.id)!.stage, "deployed");
  assert.equal(store.get(second.candidate!.id)!.stage, "deployed");
  assert.equal(sh(front, "git rev-parse main"), first.candidate!.commit);
  assert.equal(sh(back, "git rev-parse main"), second.candidate!.commit);
  assert.equal(sent.length, sentBefore);
  refused = await l.act(first.candidate!.id, "accept");
  assert.match(refused.message, /Already accepted/);
});

test("a reviewer is chosen from the project, the config, then Paseo's available providers", () => {
  assert.equal(chooseReviewer("claude/opus", "codex/x", { claude: "y/z" }, []), "codex/x");
  assert.equal(chooseReviewer("claude/opus", undefined, { claude: "y/z", default: "d/d" }, []), "y/z");
  assert.equal(chooseReviewer("codex/gpt", undefined, { claude: "y/z", default: "d/d" }, []), "d/d");
  assert.equal(chooseReviewer("claude/opus", undefined, {}, ["claude", "codex"]), "codex", "another family when there is one");
  assert.equal(chooseReviewer("claude/opus", undefined, {}, ["claude"]), "claude");
  assert.equal(chooseReviewer("claude/opus", undefined, {}, []), null);
  const fresh = mkdtempSync(join(tmpdir(), "workshop-fresh-"));
  assert.deepEqual(defaults(fresh).reviewers, {}, "a fresh installation names no reviewer of its own");
  rmSync(fresh, { recursive: true, force: true });
});

test("a review with nobody to do it goes on without one, and says why", async () => {
  const saved = config.reviewers;
  config.reviewers = {};
  try {
    const repo = project("noreviewer", { review: {} });
    const tree = work(repo, "feat");
    const l = new Line({ config, store, deck: new Deck(config), entire, downloads, agents: { ...agents, providers: async () => [] } });
    const { candidate } = await submit(l, tree);
    assert.equal(candidate?.review?.verdict, "unavailable");
    assert.match(candidate!.review!.summary, /No reviewer could be chosen/);
    assert.equal(candidate?.stage, "ready");
  } finally {
    config.reviewers = saved;
  }
});

test("submit flags and marks from the command line", () => {
  const read = () => '{"form": "looks", "items": [{"title": "A", "expect": "B", "proof": "a.png"}]}';
  assert.deepEqual(trialFromArgs(["--title", "T", "--form", "data", "--item", "Writes a note => under Notes", "--proof", "dry.txt", "--with", "seoneon:open"], read),
    { form: "data", items: [{ title: "Writes a note", expect: "under Notes", proof: "dry.txt" }], with: ["seoneon:open"] });
  assert.deepEqual(trialFromArgs(["--trial", "@x.json"], read), { form: "looks", items: [{ title: "A", expect: "B", proof: "a.png" }] });
  assert.ok("error" in trialFromArgs(["--proof", "a.png"], read));
  assert.ok("error" in trialFromArgs(["--form", "watch"], read));
  assert.deepEqual(parseMark("2=fails:too dark"), { item: 2, verdict: "fails", note: "too dark" });
  assert.deepEqual(parseMark("1=works"), { item: 1, verdict: "works" });
  assert.equal(parseMark("one=works"), null);
});

test("native marking follows the project unless the round explicitly overrides it", async () => {
  const tree = project("mark-policy", {trial:{nativeMarks:"qt"}});
  const config = readProject(tree)!;
  const sha = sh(tree, "git rev-parse HEAD");
  const plan = (input: TrialInput) => planTrial(tree, "main", sha, config, input);
  const inherited = await plan({});
  assert.ok(inherited.ok);
  assert.equal(inherited.trial.nativeMarks, "qt");
  const override = trialFromArgs(["--native-marks", "none"], () => "");
  assert.ok(!("error" in override));
  const ordinary = await plan(override);
  assert.ok(ordinary.ok);
  assert.equal(ordinary.trial.nativeMarks, "none");
});
