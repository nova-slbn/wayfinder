// Onboarding on throwaway folders. Real git; `entire` and `paseo` are small stand-in scripts on the
// PATH, and a bare repository stands in for the one on Entire.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { defaults, type Config } from "../server/core/config.ts";
import { Onboard, parseLink } from "../server/core/onboard.ts";

const root = mkdtempSync(join(tmpdir(), "workshop-onboard-"));
const bare = join(root, "entire-side.git");
const log = join(root, "calls.log");
const oldPath = process.env.PATH;
let config: Config;
const HOOKS = JSON.stringify({ hooks: { Stop: [{ matcher: null, hooks: [{ type: "command", command: "entire hooks codex stop", timeout: 30 }] }] } });

function sh(cwd: string, command: string): string {
  return execFileSync("sh", ["-c", command], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

before(() => {
  config = defaults(root);
  config.repo = join(root, "workshop");
  config.data = join(root, "data");
  config.onboard = {
    clones: join(root, "entire"), sources: join(root, "projects"), entireProject: "trial",
    gates: true, codexHooks: true, codexConfig: join(root, "codex.toml"),
  };
  // A clone whose Codex hooks the owner approved earlier.
  mkdirSync(join(root, "earlier/.codex"), { recursive: true });
  writeFileSync(join(root, "earlier/.codex/hooks.json"), HOOKS);
  writeFileSync(join(root, "codex.toml"), `model = "x"\n\n[hooks.state]\n\n[hooks.state."${join(root, "earlier/.codex/hooks.json")}:stop:0:0"]\ntrusted_hash = "sha256:abc"\n`);
  mkdirSync(join(config.repo, "deck/tools"), { recursive: true });
  writeFileSync(join(config.repo, "deck/tools/catalog.json"), "{}\n");
  writeFileSync(join(config.repo, "deck/tools/commands.json"), "{}\n");
  // Where the project lives today: a checkout whose origin is a plain git repository.
  const upstream = join(root, "upstream.git");
  sh(root, `git init -q --bare -b main upstream.git && git init -q --bare -b main entire-side.git`);
  sh(root, `git clone -q ${upstream} projects/hello 2>/dev/null; cd projects/hello && git config user.email t@example.invalid && git config user.name t && echo hi > README.md && git add . && git commit -q -m first && git push -q origin HEAD:main && git fetch -q && git remote set-head origin main`);
  sh(root, `git config --global --get user.email >/dev/null || true`);
  const bin = join(root, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "entire"), `#!/bin/sh
echo "$*" >> ${log}
case "$1 $2" in
  # With several logins the real CLI names the context it used before its answer.
  "repo view") if [ "$3" = /et/trial/hello ]; then echo "Using context 'trial@us.auth.entire.io'."; echo '{"placements":[{"role":"primary","cloneUrl":"${bare}"}]}'; else echo "repo $3 not found"; fi ;;
  "enable --agent") mkdir -p .entire .claude && echo '{"enabled":true}' > .entire/settings.json && echo '{}' > .claude/settings.json ;;
  "agent add") mkdir -p .codex && cp ${root}/earlier/.codex/hooks.json .codex/hooks.json ;;
  "api --to") if [ "$4" = -X ]; then cat > ${root}/gate-body.json; touch ${root}/gate-on; echo '{"gate":{"id":"G1","enabled":true,"config":{"min_reviewers":1,"allow_self_approval":true}}}';
     elif [ -e ${root}/gate-on ]; then echo '{"gates":[{"id":"G1","gateKey":"approvals","enabled":true,"config":{"min_reviewers":1,"allow_self_approval":true}}]}';
     else echo '{"gates":[{"id":"G1","gateKey":"approvals","enabled":false,"config":{"min_reviewers":1,"allow_self_approval":false}}]}'; fi ;;
  "repo protection") if [ -e ${root}/refuse-protection ]; then echo "no manage permission"; exit 1; fi ;;
esac
`);
  writeFileSync(join(bin, "paseo"), `#!/bin/sh
echo "paseo $*" >> ${log}
case "$1 $2" in
  "project ls") if [ -e ${root}/registered ]; then echo '[{"path":"${join(root, "entire/hello")}"}]'; else echo '[]'; fi ;;
  "project create") touch ${root}/registered ;;
esac
`);
  chmodSync(join(bin, "entire"), 0o755);
  chmodSync(join(bin, "paseo"), 0o755);
  process.env.PATH = `${bin}:${oldPath}`;
  process.env.GIT_AUTHOR_NAME = process.env.GIT_COMMITTER_NAME = "t";
  process.env.GIT_AUTHOR_EMAIL = process.env.GIT_COMMITTER_EMAIL = "t@example.invalid";
});

after(() => {
  process.env.PATH = oldPath;
  rmSync(root, { recursive: true, force: true });
});

test("a link is an Entire repository, a GitHub repository, or refused", () => {
  assert.deepEqual(parseLink("https://entire.com/et/p/some-app/settings/gates", "x"), { id: "some-app", path: "/et/p/some-app", source: null, named: true });
  assert.deepEqual(parseLink("git@github.com:Owner/App.git", "x"), { id: "app", path: "/et/x/app", source: "git@github.com:Owner/App.git", named: false });
  assert.equal(String(parseLink("some words", "x")).split("\n").at(-1), "repository-link-invalid");
  assert.deepEqual(parseLink("https://github.com/o/Bad_Name.git/"), { id: "bad-name", path: "", source: "https://github.com/o/Bad_Name.git", named: false });
});

test("an empty Entire repository becomes a new project", async () => {
  const onboard = new Onboard(config);
  const done = await onboard.run("https://entire.com/et/trial/hello");
  const states = Object.fromEntries(done.steps.map((step) => [step.label, step.state]));
  assert.equal(done.steps.some((step) => step.state === "failed"), false, JSON.stringify(done.steps, null, 1));
  assert.equal(states["Repository on Entire"], "already");
  assert.equal(states["Clone"], "done");
  assert.equal(states["Project files"], "done");
  assert.equal(states["main on Entire"], "done");
  assert.equal(states["Branch protection"], "done");
  assert.equal(states["Paseo project"], "done");
  assert.equal(states["Gates"], "done");
  assert.deepEqual(JSON.parse(readFileSync(join(root, "gate-body.json"), "utf8")), { enabled: true, config: { min_reviewers: 1, allow_self_approval: true } });
  assert.equal(states["Codex hooks"], "done");
  const codex = readFileSync(join(root, "codex.toml"), "utf8");
  assert.equal(codex.includes(`[hooks.state."${join(root, "entire/hello/.codex/hooks.json")}:stop:0:0"]\ntrusted_hash = "sha256:abc"`), true);
  assert.equal(codex.includes(`[projects."${join(root, "entire/hello")}"]\ntrust_level = "trusted"`), true);
  assert.equal(states["Checks"], "later");
  const clone = join(root, "entire/hello");
  assert.equal(sh(clone, "git remote get-url origin"), bare);
  assert.equal(sh(clone, "git status --porcelain"), "");
  assert.deepEqual(JSON.parse(readFileSync(join(clone, "workshop.json"), "utf8")), { id: "hello", base: "main", checks: [], review: {}, build: null });
  assert.match(readFileSync(join(clone, "AGENTS.md"), "utf8"), /## Workshop/);
  // A checkout of the same name elsewhere is not copied: Entire holds the setup commit alone.
  assert.equal(sh(bare, "git rev-list --count main"), "1");
  assert.equal(existsSync(join(clone, "README.md")), false);
  assert.equal(sh(bare, "git show --stat --format= main").includes("workshop.json"), true);
  assert.match(readFileSync(log, "utf8"), /repo protection add \/et\/trial\/hello main --server-side-merge-only/);
  assert.equal(onboard.list()[0].running, false);
});

test("running it again changes nothing", async () => {
  const before = sh(bare, "git rev-parse main");
  const done = await new Onboard(config).run("/et/trial/hello");
  const states = Object.fromEntries(done.steps.map((step) => [step.label, step.state]));
  assert.equal(states["Clone"], "already");
  assert.equal(states["Project files"], "already");
  assert.equal(states["main on Entire"], "already");
  assert.equal(states["Paseo project"], "already");
  assert.equal(states["Gates"], "already");
  assert.equal(states["Codex hooks"], "already");
  assert.equal(sh(bare, "git rev-parse main"), before);
});

test("a failing step stops the run and says why", async () => {
  writeFileSync(join(root, "refuse-protection"), "");
  const done = await new Onboard(config).run("/et/trial/hello");
  const last = done.steps.at(-1)!;
  assert.equal(last.label, "Branch protection");
  assert.equal(last.state, "failed");
  assert.match(last.note, /no manage permission/);
  rmSync(join(root, "refuse-protection"));
});

test("a repository Entire does not have is refused when its Entire link was given", async () => {
  const done = await new Onboard(config).run("https://entire.com/et/trial/absent");
  assert.equal(done.steps.at(-1)!.state, "failed");
  assert.equal(existsSync(join(root, "entire/absent")), false);
});

test("a Codex hook that differs from every approved one is left to the owner", async () => {
  const hooks = join(root, "entire/hello/.codex/hooks.json");
  const kept = readFileSync(hooks, "utf8");
  const before = readFileSync(join(root, "codex.toml"), "utf8");
  writeFileSync(hooks, kept.replace('"Stop"', '"SessionStart"'));
  const { approveCodexHooks } = await import("../server/core/codex.ts");
  const outcome = approveCodexHooks(join(root, "entire/hello"), join(root, "codex.toml"));
  assert.equal(outcome.ok, false);
  assert.equal(readFileSync(join(root, "codex.toml"), "utf8"), before);
  writeFileSync(hooks, kept);
});

test("a GitHub link copies the existing project and adds the setup on top", async () => {
  // Stand-ins: git is told to read the local upstream for the GitHub address, and Entire knows a second repository.
  const second = join(root, "entire-side-2.git");
  sh(root, "git init -q --bare -b main entire-side-2.git");
  const script = join(root, "bin/entire");
  writeFileSync(script, readFileSync(script, "utf8").replace('if [ "$3" = /et/trial/hello ]', `if [ "$3" = /et/trial/ported ]; then echo '{"placements":[{"role":"primary","cloneUrl":"${second}"}]}'; elif [ "$3" = /et/trial/hello ]`));
  process.env.GIT_CONFIG_COUNT = "1";
  process.env.GIT_CONFIG_KEY_0 = `url.${join(root, "upstream.git")}.insteadOf`;
  process.env.GIT_CONFIG_VALUE_0 = "https://github.com/someone/ported.git";
  try {
    const done = await new Onboard(config).run("https://github.com/someone/ported", [], "trial");
    assert.equal(done.steps.some((step) => step.state === "failed"), false, JSON.stringify(done.steps, null, 1));
    assert.match(done.steps.find((step) => step.label === "Clone")!.note, /copied from/);
    assert.equal(sh(second, "git rev-list --count main"), "2");
    assert.equal(readFileSync(join(root, "entire/ported/README.md"), "utf8").trim(), "hi");
    assert.equal(sh(join(root, "entire/ported"), "git remote get-url origin"), second);
  } finally {
    delete process.env.GIT_CONFIG_COUNT;
    delete process.env.GIT_CONFIG_KEY_0;
    delete process.env.GIT_CONFIG_VALUE_0;
  }
});

test("the test command comes from the owner, else from the repository's files", async () => {
  const { detectChecks, detectBuild } = await import("../server/core/detect.ts");
  const dir = join(root, "detect");
  mkdirSync(join(dir, "tests"), { recursive: true });
  assert.deepEqual(detectChecks(dir), []);
  writeFileSync(join(dir, "tests/test_a.py"), "");
  assert.deepEqual(detectChecks(dir), ["python3 -m unittest discover -s tests"]);
  writeFileSync(join(dir, "pyproject.toml"), "[tool.pytest.ini_options]\n");
  assert.deepEqual(detectChecks(dir), ["python3 -m pytest -q"]);
  writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { test: "node --test" } }));
  assert.deepEqual(detectChecks(dir), ["npm test", "python3 -m pytest -q"]);
  writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { test: "vitest" }, devDependencies: { vitest: "1" } }));
  writeFileSync(join(dir, "pnpm-lock.yaml"), "");
  assert.deepEqual(detectChecks(dir), ["pnpm install --frozen-lockfile && pnpm test", "python3 -m pytest -q"]);
  assert.equal(detectBuild(dir, "detect", []), null);
  assert.deepEqual(detectBuild(dir, "detect", ["detect"]), { deck: "detect" });
  mkdirSync(join(dir, "android/app"), { recursive: true });
  writeFileSync(join(dir, "android/gradlew"), "");
  writeFileSync(join(dir, "android/app/build.gradle.kts"), "");
  assert.equal("apk" in (detectBuild(dir, "detect", []) as object), true);

  // Through onboarding: a third repository whose files name a test, and one where the owner names it.
  for (const [name, given, want] of [["found", [], ["make test"]], ["told", ["./run-tests.sh"], ["./run-tests.sh"]]] as const) {
    const side = join(root, `entire-side-${name}.git`);
    sh(root, `git init -q --bare -b main ${side} && git clone -q ${side} seed-${name} 2>/dev/null && cd seed-${name} && printf 'test:\\n\\ttrue\\n' > Makefile && git add . && git commit -q -m first && git push -q origin HEAD:main`);
    const script = join(root, "bin/entire");
    writeFileSync(script, readFileSync(script, "utf8").replace('if [ "$3" = /et/trial/hello ]', `if [ "$3" = /et/trial/${name} ]; then echo '{"placements":[{"role":"primary","cloneUrl":"${side}"}]}'; elif [ "$3" = /et/trial/hello ]`));
    rmSync(join(root, "registered"), { force: true });
    const done = await new Onboard(config).run(`/et/trial/${name}`, [...given]);
    assert.equal(done.steps.some((step) => step.state === "failed"), false, JSON.stringify(done.steps, null, 1));
    assert.deepEqual(JSON.parse(readFileSync(join(root, `entire/${name}/workshop.json`), "utf8")).checks, want);
    assert.equal(done.steps.some((step) => step.label === "Checks"), false);
  }
});

test("GitHub setup preserves origin and base, resumes after the pull request, and never calls Entire", async () => {
  const url = "https://github.com/someone/native.git";
  const bare = join(root, "upstream.git");
  const before = sh(bare, "git rev-parse main");
  const previousCalls = readFileSync(log, "utf8");
  process.env.GIT_CONFIG_COUNT = "1";
  process.env.GIT_CONFIG_KEY_0 = `url.${bare}.insteadOf`;
  process.env.GIT_CONFIG_VALUE_0 = url;
  try {
    const onboard = new Onboard(config);
    const first = await onboard.run(url, ["echo tested"]);
    assert.equal(first.steps.at(-1)?.url, "https://github.com/someone/native/compare/main...workshop-setup");
    assert.equal(sh(bare, "git rev-parse main"), before);
    assert.equal(JSON.parse(sh(bare, "git show workshop-setup:workshop.json")).checks[0], "echo tested");
    assert.equal(sh(join(root, "entire/native"), "git config --get remote.origin.url"), url);
    assert.equal(onboard.confirm("native").message.split("\n").at(-1), "setup-unverified");
    assert.equal(first.steps.at(-1)?.note.split("\n").at(-1), "github-setup-review");
    const proposed = sh(bare, "git rev-parse workshop-setup");
    assert.equal((await onboard.run(url)).steps.at(-1)?.state, "yours");
    assert.equal(sh(bare, "git rev-parse workshop-setup"), proposed);
    sh(bare, "git update-ref refs/heads/main refs/heads/workshop-setup");
    const done = await onboard.run(url);
    assert.equal(done.steps.at(-1)?.label, "Paseo project", JSON.stringify(done.steps));
    assert.equal(sh(join(root, "entire/native"), "git rev-parse HEAD"), proposed);
    assert.doesNotMatch(readFileSync(log, "utf8").slice(previousCalls.length), /repo view|repo protection|api --to|enable --agent/);
  } finally {
    delete process.env.GIT_CONFIG_COUNT;
    delete process.env.GIT_CONFIG_KEY_0;
    delete process.env.GIT_CONFIG_VALUE_0;
  }
});

test("setup writes explicit destination defaults and a later unspecified setup preserves them", async () => {
  const setup = new Onboard(config);
  const result = await setup.run("/et/trial/hello", [], undefined, false, undefined, ["host","android"]);
  assert.ok(result.steps.every(step => step.state !== "failed"), JSON.stringify(result.steps));
  const file = join(root, "entire/hello", "workshop.json");
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")).trial.destinations, ["host","android"]);
  const retry = await setup.run("/et/trial/hello");
  assert.ok(retry.steps.every(step => step.state !== "failed"), JSON.stringify(retry.steps));
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")).trial.destinations, ["host","android"]);
});
