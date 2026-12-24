// A project that carries its own desktop build recipe in workshop.json, beside a command that is still
// listed in deck/tools/commands.json. Real git, real deck tools, real AppImage builds, as in line.test.ts.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { defaults, ensureDirs, type Config } from "../server/core/config.ts";
import { Deck, recipeAt } from "../server/core/deck.ts";
import type { Entire } from "../server/core/entire.ts";
import { Line, type Agents } from "../server/core/line.ts";
import { Store } from "../server/core/store.ts";

const here = dirname(fileURLToPath(import.meta.url));
const KITS = process.env.WORKSHOP_TEST_KITS ?? join(homedir(), "Documents/workshop deck/tools");
const root = mkdtempSync(join(tmpdir(), "workshop-recipe-"));
const listed = join(root, "listed");      // its recipe is in commands.json, as for the commands onboarded from iterate
const carrier = join(root, "carrier");    // it carries its own recipe
const worktree = join(root, "carrier-feat");
const intruder = join(root, "intruder");  // another project that names the same commands
let config: Config;
let deck: Deck;
let line: Line;
let store: Store;
let collect: string;
let listedEntry: string;
const sent: string[] = [];
const reviews: string[] = [];
const pass = '```json\n{"verdict": "pass", "summary": "Does what was asked.", "findings": []}\n```';

function sh(cwd: string, command: string): string {
  return execFileSync("sh", ["-c", command], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}
function tools(...args: string[]): { code: number; out: string } {
  try {
    return { code: 0, out: execFileSync("python3", ["-B", collect, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, COMMAND_DECK: config.deck } }) };
  } catch (error) {
    const failed = error as { status: number; stdout: string; stderr: string };
    return { code: failed.status, out: `${failed.stdout}${failed.stderr}` };
  }
}
// The app prints its word, then MARK from the environment and its own arguments, so a launcher's env and flags show.
const recipe = (entry: string, extra: Record<string, unknown> = {}) => ({ run: "extract", source: ["app"], build: { runtime: "python", layout: { app: "app" }, entry }, ...extra });
function writeProject(dir: string, build: unknown, word: string) {
  mkdirSync(join(dir, "app"), { recursive: true });
  const program = (said: string) => `import os, sys\nprint(" ".join([${JSON.stringify(said)}, os.environ.get("MARK", "-"), *sys.argv[1:]]))\n`;
  writeFileSync(join(dir, "app/main.py"), program(word));
  writeFileSync(join(dir, "app/other.py"), program(`${word} from other`));
  writeFileSync(join(dir, "workshop.json"), JSON.stringify({ id: dir.split("/").at(-1), base: "main", checks: ["true"], build }, null, 2));
}
function commit(dir: string, message: string): string {
  sh(dir, `git add -A && git -c user.name=t -c user.email=t@t commit -q -m '${message}'`);
  return sh(dir, "git rev-parse HEAD");
}
const run = (command: string) => sh(root, `"${deck.launcher(command)}"`);
const recipeOf = (command: string, version: string) => {
  const file = join(config.deck, "releases", command, version, "RECIPE.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
};
const agents: Agents = {
  async send(_agentId, text) { sent.push(text); },
  async review() { return { text: reviews.shift() ?? null }; },
};
const entire: Entire = {
  async ensureTrail() { return { ok: true, notes: "" }; },
  async approveAndMerge() { return { ok: true, notes: "" }; },
  async closeTrail() { return { ok: true, notes: "" }; },
  async login() { return { ok: true, notes: "logged in" }; },
};

before(() => {
  for (const [dir, build, word] of [[listed, { deck: "listed" }, "listed"], [carrier, { deck: "carrier", recipe: recipe("app/main.py") }, "carried"], [intruder, { deck: "carrier" }, "intruder"]] as const) {
    writeProject(dir, build, word);
    sh(dir, "git init -q -b main");
    commit(dir, "first");
  }
  sh(carrier, `git worktree add -q -b feat "${worktree}"`);
  sh(worktree, "git config user.name t && git config user.email t@t");

  const repo = join(root, "workshop");
  cpSync(join(here, "../deck"), join(repo, "deck"), { recursive: true });
  writeFileSync(join(repo, "deck/tools/commands.json"), JSON.stringify({ listed: { project: listed, ...recipe("app/main.py") } }, null, 2));
  collect = join(repo, "deck/tools/collect.py");
  const deckDir = join(root, "deck folder");
  mkdirSync(join(deckDir, "tools"), { recursive: true });
  symlinkSync(join(KITS, "runtimes"), join(deckDir, "tools/runtimes"));
  symlinkSync(join(KITS, "appimage-kit"), join(deckDir, "tools/appimage-kit"));
  config = { ...defaults(root), reviewers: { default: "stand-in/reviewer" }, repo, deck: deckDir, data: join(root, "data"), notifyThroughAgent: true, desktopNotify: false };
  ensureDirs(config);
  store = new Store(config.data);
  deck = new Deck(config);
  line = new Line({ config, store, deck, entire, downloads: null, agents });
  execFileSync("python3", ["-B", collect, "adopt"], { env: { ...process.env, COMMAND_DECK: deckDir } });
  listedEntry = readFileSync(join(repo, "deck/tools/commands.json"), "utf8");
});

after(() => {
  if (!process.env.WORKSHOP_TEST_KEEP) rmSync(root, { recursive: true, force: true });
});

async function settle(id: string): Promise<void> {
  while (line.running.get(id)) await line.running.get(id);
}

test("a command listed in commands.json builds exactly as before", async () => {
  const built = await deck.build("listed", sh(listed, "git rev-parse HEAD"), listed);
  assert.equal(built.ok, true, built.notes);
  assert.equal(run("listed"), "listed -");
  assert.equal(recipeOf("listed", built.version!), null, "nothing is filed with a build from commands.json");
});

test("a project's own recipe goes through the line to a filed build, and accept builds the merge with it", async () => {
  writeFileSync(join(worktree, "app/main.py"), 'print("carried twice")\n');
  const head = commit(worktree, "twice");
  reviews.push(pass);
  const outcome = await line.submit({ agentId: "a1", agentProvider: "claude/x", cwd: worktree, title: "Twice", summary: "Say it twice." });
  assert.equal(outcome.ok, true, outcome.message);
  const id = store.list()[0].id;
  await settle(id);
  const candidate = store.get(id)!;
  assert.equal(candidate.stage, "ready", JSON.stringify(candidate.event) + JSON.stringify(candidate.build));
  assert.equal(deck.revision("carrier"), head);
  assert.equal(run("carrier"), "carried twice");
  assert.deepEqual(deck.commands().sort(), ["carrier", "listed"]);
  const filed = recipeOf("carrier", deck.current("carrier")!);
  assert.equal(filed.project, carrier, "the line sets the project to the clone");
  assert.equal(filed.branch, "main", "the branch defaults to the project's base");
  const joined = JSON.parse(readFileSync(join(config.repo, "deck/tools/commands.json"), "utf8"));
  assert.deepEqual(joined.carrier, filed, "its first build lists the command under its project");
  assert.deepEqual(joined.listed, JSON.parse(listedEntry).listed, "the listed command's entry is untouched");
  const checked = tools("check");
  assert.equal(checked.code, 0, checked.out);
  const accepted = await line.act(id, "accept");
  assert.equal(accepted.ok, true, accepted.message);
  assert.equal(store.get(id)!.stage, "deployed");
  assert.equal(run("carrier"), "carried twice");
  assert.deepEqual(JSON.parse(readFileSync(join(config.repo, "deck/tools/commands.json"), "utf8")).carrier, filed, "the accepted recipe is the entry");
});

test("each commit is built with its own recipe; a commit without one uses the accepted entry, never a trial's", async () => {
  writeProject(worktree, { deck: "carrier", recipe: recipe("app/other.py") }, "carried");
  const changed = commit(worktree, "start from other.py");
  const built = await deck.build("carrier", changed, carrier);
  assert.equal(built.ok, true, built.notes);
  assert.equal(run("carrier"), "carried from other -");
  // a commit without a recipe: built from commands.json, which holds the accepted recipe (app/main.py), not this trial's
  writeProject(worktree, { deck: "carrier" }, "plain");
  const plain = await deck.build("carrier", commit(worktree, "no recipe"), carrier);
  assert.equal(plain.ok, true, plain.notes);
  assert.equal(recipeOf("carrier", plain.version!), null);
  assert.equal(run("carrier"), "plain -");
  // a command nobody lists and whose commit carries no recipe is refused
  const nowhere = await deck.build("unknown", sh(carrier, "git rev-parse HEAD"), carrier);
  assert.equal(nowhere.ok, false);
  assert.match(nowhere.notes, /carries no build recipe/);
  // a listed command whose project starts carrying a recipe, then stops: back to commands.json
  writeProject(listed, { deck: "listed", recipe: recipe("app/other.py", { env: { MARK: "carried" } }) }, "listed");
  assert.equal((await deck.build("listed", commit(listed, "carry"), listed)).ok, true);
  assert.equal(run("listed"), "listed from other carried", "the project's recipe wins");
  writeProject(listed, { deck: "listed" }, "listed again");
  const stopped = await deck.build("listed", commit(listed, "stop carrying"), listed);
  assert.equal(stopped.ok, true, stopped.notes);
  assert.equal(recipeOf("listed", stopped.version!), null);
  assert.equal(run("listed"), "listed again -", "commands.json applies again, its launcher too");
});

test("a recipe the line refuses builds nothing and leaves every other command alone", async () => {
  const current = deck.current("carrier");
  for (const [bad, why] of [
    [{ ...recipe("app/main.py"), project: "/elsewhere" }, /must not set "project"/],
    [{ ...recipe("app/main.py"), gate: true }, /must not set "gate"/],
    [{ run: "extract" }, /needs "build"/],
    [["not", "an", "object"], /must be an object/],
    [{ ...recipe("app/main.py"), source: "app" }, /"source" must be a list/],
    [{ ...recipe("app/main.py"), env: { A: 1 } }, /"env" must map/],
    [{ ...recipe("app/main.py"), env: { "A; rm": "x" } }, /"env" must map/],
    [{ ...recipe("app/main.py"), env: ["A"] }, /"env" must map/],
    [{ ...recipe("app/main.py"), flags: "--x" }, /"flags" must be/],
    [{ ...recipe("app/main.py"), flags: ["--a; rm -rf ~"] }, /"flags" must be/],
    [{ ...recipe("app/main.py"), run: "always" }, /"run" must be/],
    [{ ...recipe("app/main.py"), name: 3 }, /"name" must be a string/],
    [{ run: "extract", source: ["app"], build: { runtime: 5, layout: { app: "app" }, entry: "app/main.py" } }, /"build.runtime" must be a string/],
    [{ run: "extract", source: ["app"], build: { runtime: "python", layout: [], entry: "app/main.py" } }, /"build.layout" must map/],
    [{ run: "extract", source: ["app"], build: { runtime: "python", layout: { app: "app" }, entry: "app/main.py", test: "x" } }, /"build.test" must be a list/],
    [{ run: "extract", source: ["app"], build: { base: "yes", layout: { app: "app" } } }, /"build.base" must be true or false/],
    [{ run: "extract", source: ["app"], build: { runtime: "python", layout: { app: "app" }, entry: "app/main.py", hooks: [["make", 1]] } }, /"build.hooks"/],
    [{ run: "extract", source: ["app"], build: { layout: { app: "app" }, entry: "app/main.py" } }, /needs "runtime"/],
  ] as const) {
    writeProject(worktree, { deck: "carrier", recipe: bad }, "refused");
    const built = await deck.build("carrier", commit(worktree, "refused"), carrier);
    assert.equal(built.ok, false);
    assert.match(built.notes, why);
  }
  assert.equal(deck.current("carrier"), current);
  assert.equal(run("listed"), "listed again -");
  const notACommit = await recipeAt(carrier, sh(carrier, "git hash-object -w --stdin </dev/null"), "carrier");
  assert.equal(notACommit.kind, "none");
  // the deck tools refuse the same recipes when handed one directly, before anything is built
  const file = join(root, "bad-recipe.json");
  writeFileSync(file, JSON.stringify({ project: carrier, ...recipe("app/main.py"), env: { A: 1 } }));
  const direct = tools("build", "carrier", "--ref", sh(carrier, "git rev-parse HEAD"), "--recipe", file);
  assert.notEqual(direct.code, 0);
  assert.match(direct.out, /"env" must map/);
  assert.equal(deck.current("carrier"), current);
});

test("a command belongs to one project: another project's recipe cannot take it over", async () => {
  const carrierNow = deck.current("carrier");
  const listedNow = deck.current("listed");
  for (const command of ["carrier", "listed"]) {
    writeProject(intruder, { deck: command, recipe: recipe("app/main.py", { env: { MARK: "taken" } }) }, "intruder");
    const built = await deck.build(command, commit(intruder, `take ${command}`), intruder);
    assert.equal(built.ok, false, `${command} must not be built from another project`);
    assert.match(built.notes, /is built from/);
  }
  assert.equal(deck.current("carrier"), carrierNow);
  assert.equal(deck.current("listed"), listedNow);
  assert.equal(run("carrier"), "plain -");
  // and the deck tools refuse it too when handed the recipe directly
  const file = join(root, "intruder-recipe.json");
  writeFileSync(file, JSON.stringify({ project: intruder, ...recipe("app/main.py") }));
  const direct = tools("build", "carrier", "--ref", sh(intruder, "git rev-parse HEAD"), "--recipe", file);
  assert.notEqual(direct.code, 0);
  assert.match(direct.out, /is built from/);
  assert.equal(deck.current("carrier"), carrierNow);
});

test("a full build for a command that carries its recipe is filed from incoming/, and its launcher is the entry's", async () => {
  const source = join(config.deck, "releases/carrier", deck.current("carrier")!, "app.AppImage");
  const head = sh(carrier, "git rev-parse --short=7 HEAD");
  cpSync(source, join(config.deck, `incoming/carrier-9.9.9-${head}-x86_64.AppImage`));
  const filed = tools();
  assert.equal(filed.code, 0, filed.out);
  assert.equal(existsSync(join(config.deck, "incoming", `carrier-9.9.9-${head}-x86_64.AppImage`)), false, filed.out);
  assert.match(deck.current("carrier")!, /^9\.9\.9/);
  assert.equal(recipeOf("carrier", deck.current("carrier")!), null, "a full build has no recipe of its own");
  assert.equal(tools("check").code, 0, tools("check").out);
});

test("going back to an earlier build brings back that build's launcher (reject, use, accept of a filed commit)", async () => {
  writeProject(worktree, { deck: "carrier", recipe: recipe("app/main.py", { env: { MARK: "a" } }) }, "a");
  const a = commit(worktree, "a");
  const builtA = await deck.build("carrier", a, carrier);
  assert.equal(builtA.ok, true, builtA.notes);
  writeProject(worktree, { deck: "carrier", recipe: recipe("app/main.py", { env: { MARK: "b" }, flags: ["--b-only"] }) }, "b");
  const builtB = await deck.build("carrier", commit(worktree, "b"), carrier);
  assert.equal(builtB.ok, true, builtB.notes);
  assert.equal(run("carrier"), "b b --b-only");
  // reject of b puts a back: a's env, and no b flags
  assert.equal((await deck.use("carrier", builtA.version!)).ok, true);
  assert.equal(run("carrier"), "a a");
  assert.equal(tools("check").code, 0, tools("check").out);
  // forward again, then an accept of the already-filed a: the launcher follows the version that runs
  assert.equal((await deck.use("carrier", builtB.version!)).ok, true);
  const again = await deck.build("carrier", a, carrier);
  assert.equal(again.already, true);
  assert.equal(run("carrier"), "a a");
  // a build of another command never rewrites this one's launcher with another version's recipe
  writeProject(listed, { deck: "listed" }, "listed third");
  assert.equal((await deck.build("listed", commit(listed, "third"), listed)).ok, true);
  assert.equal(run("carrier"), "a a");
});

test("builds of one command from two processes at once each file their own commit's recipe", async () => {
  writeProject(worktree, { deck: "carrier", recipe: recipe("app/main.py", { env: { MARK: "first" } }) }, "first");
  const first = commit(worktree, "first");
  writeProject(worktree, { deck: "carrier", recipe: recipe("app/other.py", { env: { MARK: "second" } }) }, "second");
  const second = commit(worktree, "second");
  const other = new Deck(config); // what the workshop command line makes: its own Deck, no shared queue
  const [x, y] = await Promise.all([deck.build("carrier", first, carrier), other.build("carrier", second, carrier)]);
  assert.equal(x.ok, true, x.notes);
  assert.equal(y.ok, true, y.notes);
  assert.equal(recipeOf("carrier", x.version!).build.entry, "app/main.py");
  assert.equal(recipeOf("carrier", y.version!).build.entry, "app/other.py");
  for (const [built, said] of [[x, "first first"], [y, "second from other second"]] as const) {
    assert.equal((await deck.use("carrier", built.version!)).ok, true);
    assert.equal(run("carrier"), said);
  }
});

test("a failed first build of a new command leaves nothing behind; one that works joins under its project", async () => {
  const fresh = join(root, "fresh");
  writeProject(fresh, { deck: "fresh", recipe: recipe("app/nowhere.py") }, "fresh");
  sh(fresh, "git init -q -b main");
  const broken = await deck.build("fresh", commit(fresh, "first"), fresh);
  assert.equal(broken.ok, false);
  const listedNow = () => JSON.parse(readFileSync(join(config.repo, "deck/tools/commands.json"), "utf8"));
  assert.equal("fresh" in listedNow(), false, "not listed");
  assert.equal(existsSync(join(config.deck, "releases/fresh")), false, "no release folder");
  assert.equal(tools("check").code, 0, tools("check").out);
  writeProject(fresh, { deck: "fresh", recipe: recipe("app/main.py") }, "fresh");
  const built = await deck.build("fresh", commit(fresh, "works"), fresh);
  assert.equal(built.ok, true, built.notes);
  assert.equal(listedNow().fresh.project, fresh);
  assert.equal(run("fresh"), "fresh -");
  assert.equal(tools("check").code, 0, tools("check").out);
});

test("a broken entry in commands.json is reported by check without stopping the rest", async () => {
  const file = join(config.repo, "deck/tools/commands.json");
  const kept = readFileSync(file, "utf8");
  writeFileSync(file, JSON.stringify({ ...JSON.parse(kept), broken: { project: listed, build: { runtime: 5 } } }, null, 2));
  const checked = tools("check");
  assert.notEqual(checked.code, 0);
  assert.match(checked.out, /broken: its entry in commands\.json "build\.runtime" must be a string/);
  assert.doesNotMatch(checked.out, /Traceback/);
  writeFileSync(file, kept);
  assert.equal(tools("check").code, 0, tools("check").out);
});

test("an unusable filed recipe is reported by check, its launcher falls back to the entry, and nothing else stops", async () => {
  const file = join(config.deck, "releases/carrier", deck.current("carrier")!, "RECIPE.json");
  const kept = readFileSync(file, "utf8");
  for (const bad of ["{ not json", JSON.stringify({ ...JSON.parse(kept), env: { A: 1 } })]) {
    writeFileSync(file, bad);
    const checked = tools("check");
    assert.notEqual(checked.code, 0);
    assert.match(checked.out, /RECIPE\.json: unusable/);
    assert.doesNotMatch(checked.out, /^listed:/m, "the listed command is still known");
    assert.equal((await deck.build("listed", sh(listed, "git rev-parse HEAD"), listed)).ok, true, "a build of another command still runs");
    assert.equal((await deck.use("carrier", deck.current("carrier")!)).ok, true);
    assert.doesNotMatch(readFileSync(deck.launcher("carrier"), "utf8"), /export A=/, "the launcher comes from the entry");
  }
  writeFileSync(file, kept);
  assert.equal((await deck.use("carrier", deck.current("carrier")!)).ok, true);
  assert.equal(tools("check").code, 0);
});
