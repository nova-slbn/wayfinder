import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { discoverPreview, previewRecipe } from "../server/core/preview.ts";
import { planTrial } from "../server/core/trial.ts";
import type { ProjectConfig } from "../server/core/project.ts";

test("inside review discovers only a supported locked Vite app or a supplied trial", t => {
  const root = mkdtempSync(join(tmpdir(), "preview-project-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, "index.html"), "<button>Record</button>");
  assert.deepEqual(discoverPreview(root, true), { path: "index.html" });
  writeFileSync(join(root, "package.json"), '{"devDependencies":{"vite":"^7"}}');
  assert.equal(discoverPreview(root, true), undefined);
  writeFileSync(join(root, "package-lock.json"), '{"packages":{"node_modules/vite":{"version":"7.0.1"}}}');
  assert.equal(discoverPreview(root, true)?.preset, "vite");
  assert.equal(discoverPreview(root), undefined);
  writeFileSync(join(root, "assembly-trial.html"), "<button>Trial</button>");
  assert.deepEqual(discoverPreview(root), { path: "assembly-trial.html" });
});

test("review setup validates the build and the interaction as a pair", () => {
  assert.equal(previewRecipe({ path: "../trial.html" }), false);
  assert.equal(previewRecipe({ path: "trial.html", check: { click: "button" } }), false);
  assert.equal(previewRecipe({ path: "trial.html", check: { click: "button", expect: "#saved" } }), true);
});

test("a project default requires a live trial and the task can override it", async t => {
  const root = mkdtempSync(join(tmpdir(), "preview-forms-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, "screenshot.png"), "sample");
  const project: ProjectConfig = {id:"counter", base:"main", build:null, checks:[], review:false,
    trial:{form:"run", inside:true, preview:{path:"trial.html"}}};
  const item = { title:"Record", expect:"Count increases" };
  const live = await planTrial(root, "", "", project, {items:[item]});
  assert.ok(live.ok && live.trial.inside && live.trial.items[0].proof === "project:preview");
  const items = [{...item, proof:"screenshot.png"}];
  assert.equal((await planTrial(root, "", "", project, {items})).ok, false);
  assert.equal((await planTrial(root, "", "", project, {form:"looks", inside:false, items})).ok, true);
});

test("project destination defaults, additions, exclusions and replacements resolve at submission", async () => {
  const project: ProjectConfig = {id:"sample", base:"main", build:{deck:"sample"}, checks:[], review:false,
    trial:{form:"run", destinations:["assembly","host"], preview:{path:"trial.html"}}};
  const items = [{title:"Try",expect:"Opens"}];
  const cases: [import("../shared/destinations.ts").DestinationChanges | undefined, string[]][] = [
    [undefined, ["assembly","host"]],
    [{add:["android"]}, ["assembly","host","android"]],
    [{only:["android"]}, ["android"]],
    [{exclude:["host"]}, ["assembly"]],
  ];
  for (const [edits, expected] of cases) {
    const result = await planTrial(".", "", "", project, {items, destinations:edits});
    assert.ok(result.ok);
    assert.deepEqual(result.trial.destinations?.requested, expected);
    assert.deepEqual(result.trial.destinations?.defaults, ["assembly","host"]);
    assert.deepEqual(result.trial.destinations?.changes, edits);
    assert.equal(!!result.trial.inside, expected.some(d => d === "assembly"));
  }
  assert.equal((await planTrial(".", "", "", project, {items, destinations:{only:["android"], add:["host"]}})).ok,false);
  const legacy = {...project, trial:undefined};
  const old = await planTrial(".", "", "", legacy, {});
  assert.ok(old.ok && old.trial.destinations?.automatic);
  assert.deepEqual(old.trial.destinations.requested, ["host"]);
  const add = await planTrial(".", "", "", legacy, {items, destinations:{add:["android"]}});
  assert.ok(add.ok);
  assert.deepEqual(add.trial.destinations?.requested, ["host","android"]);
});
