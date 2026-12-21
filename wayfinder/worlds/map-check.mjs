import { build } from "esbuild";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const cwd = mkdtempSync(join(tmpdir(), "world-map-"));
const outfile = join(cwd, "atlas.mjs");
await build({
  entryPoints: ["wayfinder/evidence/store.ts"],
  outfile,
  bundle: true,
  platform: "node",
  format: "esm",
  loader: { ".html": "text" },
});
const { Atlas } = await import(outfile);
const atlas = new Atlas(cwd, { get: () => undefined }, [], "fixture");
const git = (...args) =>
  execFileSync(
    "git",
    ["-c", "user.name=test", "-c", "user.email=test@example.invalid", ...args],
    { cwd, encoding: "utf8" },
  ).trim();
git("init", "-q");
writeFileSync(
  join(cwd, "assembly.json"),
  JSON.stringify(
    { id: "fixture", base: "main", checks: ["true"], build: null },
    null,
    2,
  ),
);
git("add", "assembly.json");
git("commit", "-qm", "recipe");
const id = "fixture";
const one = await atlas.createWorld(id, cwd);
assert.equal(one.revision, git("rev-parse", "HEAD"));
const sheet = await atlas.handle({ op: "read", id });
assert.equal(sheet.kind, "map");
assert.equal(sheet.labels.id, "World");
assert.equal(sheet.basis, one.basis);
git("commit", "--allow-empty", "-qm", "advance");
assert.equal(
  (await atlas.handle({ op: "read", id })).freshness,
  "different revision",
);
await assert.rejects(atlas.createWorld(id, cwd), { code: "EEXIST" });
assert.equal((await atlas.load(id)).basis, one.basis);
await assert.rejects(atlas.createWorld("other", cwd));
const finding = {
  station: "checks",
  evidence: "assembly.json declares true, not a full test suite",
  method: "The configured check only exits successfully.",
};
assert.equal(await atlas.correct(id, one.basis, finding, false), true);
assert.equal((await atlas.load(id)).basis, one.basis);
assert.equal(await atlas.correct(id, one.basis, finding, true), true);
assert.equal(await atlas.correct(id, one.basis, finding, true), false);
const updated = await atlas.handle({ op: "read", id });
assert.equal(updated.entries[0].station, "checks");
assert.equal(updated.entries[0].basis, one.basis);
assert.equal(updated.freshness, "different revision");
assert.notEqual(
  (await atlas.snapshot(id, one.basis)).stations.checks.method,
  finding.method,
);
assert.equal((await atlas.load(id)).map.stations.checks.method, finding.method);
