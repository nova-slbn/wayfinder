import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { blockers, entireCli } from "../server/core/entire.ts";

test("unknown mergeability does not report a conflict", () => {
  const change = { id: "c", branch: "feature", base: "main", status: "open" };
  assert.equal(blockers({ ...change, mergeability: { conflict_status: "unknown" } }), "");
  assert.match(blockers({ ...change, mergeability: { conflict_status: "conflicting" } }), /confirmed a conflict/);
});

test("Entire adapter targets only the pinned review and recovers from a completed change", async () => {
  const root = mkdtempSync(join(tmpdir(), "workshop-entire-"));
  const repo = join(root, "repo");
  const oldPath = process.env.PATH;
  try {
    mkdirSync(repo);
    const git = (...args: string[]) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();
    git("init", "-q", "-b", "main");
    git("config", "user.email", "fixture@example.invalid");
    git("config", "user.name", "fixture");
    git("commit", "--allow-empty", "-qm", "base");
    git("switch", "-qc", "feature");
    git("commit", "--allow-empty", "-qm", "reviewed");
    const commit = git("rev-parse", "HEAD");
    git("init", "--bare", "-q", join(root, "remote"));
    git("remote", "add", "origin", join(root, "remote"));
    git("push", "-q", "origin", "main", "feature");
    writeFileSync(join(root, "entire"), `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2), cmd = args[1];
const file = __dirname + "/trails.json";
const records = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : {};
const branch = args[args.indexOf("--branch") + 1];
fs.appendFileSync(__dirname + "/calls", JSON.stringify(args) + "\\n");
if (cmd === "show") {
  const record = records[branch] || Object.values(records).find(x => x.id === args[2]);
  if (!record) { console.error("no discoverable project trail"); process.exit(1); }
  console.log(JSON.stringify(record));
} else if (cmd === "create") {
  const id = String(Object.keys(records).length + 1);
  records[branch] = {id, status:"open", changes:[{id:"c"+id, branch, base:"main", status:"open"}]};
  fs.writeFileSync(file, JSON.stringify(records));
}
`, { mode: 0o755 });
    process.env.PATH = root + ":" + oldPath;
    const bind = () => entireCli.ensureTrail(repo, "feature", "main", "A trial", "Summary", commit);
    const first = await bind();
    assert.ok(first.binding, first.notes);
    assert.deepEqual((await bind()).binding, first.binding);
    const file = join(root, "trails.json");
    const records = JSON.parse(readFileSync(file, "utf8"));
    records[first.binding.branch].changes[0].status = "merged";
    writeFileSync(file, JSON.stringify(records));
    assert.equal((await entireCli.approveAndMerge(repo, first.binding)).stale, true);
    const repaired = await bind();
    assert.ok(repaired.binding, repaired.notes);
    assert.notEqual(repaired.binding.change, first.binding.change);
    assert.equal(repaired.binding.commit, commit);
    assert.equal((await entireCli.approveAndMerge(repo, repaired.binding)).ok, true);
    const calls = readFileSync(join(root, "calls"), "utf8").trim().split("\n").map(line => JSON.parse(line) as string[]);
    for (const cmd of ["approve", "merge"]) {
      const mutations = calls.filter(args => args[1] === cmd);
      assert.equal(mutations.length, 1);
      assert.equal(mutations[0][2], repaired.binding.id);
      assert.ok(mutations[0].includes(repaired.binding.branch));
    }
  } finally {
    process.env.PATH = oldPath;
    rmSync(root, { recursive: true, force: true });
  }
});
