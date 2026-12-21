import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {buildArtifact} from "../server/core/artifact.ts";
import {defaults} from "../server/core/config.ts";
import {parseProject} from "../server/core/project.ts";

test("disposable artifact sees only its requested project input, read-only", async t => {
  const root = mkdtempSync(join(tmpdir(), "assembly-inputs-"));
  t.after(() => rmSync(root, {recursive:true, force:true}));
  const project = "probe";
  const checkout = join(root, project);
  const kit = join(root, "tools", "qt");
  const keys = join(root, "tools", "keys");
  for (const dir of [checkout, kit, keys]) mkdirSync(dir, {recursive:true});
  writeFileSync(join(kit, "version"), "pinned");
  writeFileSync(join(keys, "test-only"), "hidden");
  const alias = join(root, "qt-kit");
  symlinkSync(kit, alias);
  const config = defaults(root);
  config.onboard.clones = root;
  config.buildInputs = {probe:{"qt-kit":alias, unused:keys}};
  const env = process.env.ASSEMBLY_INPUT_UNUSED;
  process.env.ASSEMBLY_INPUT_UNUSED = keys;
  t.after(() => { if (env === undefined) delete process.env.ASSEMBLY_INPUT_UNUSED; else process.env.ASSEMBLY_INPUT_UNUSED = env; });
  const recipe = {inputs:["qt-kit"], outputs:[{path:"result"}], command:["sh","-ec",`
    test "$ASSEMBLY_INPUT_QT_KIT" = "$1"
    test -z "$ASSEMBLY_INPUT_UNUSED"
    test "$(cat "$1/version")" = pinned
    test ! -e "$2/test-only"
    if ( echo modified > "$1/version" ) 2>/dev/null; then exit 1; fi
    echo passed > result
  `, "sh",kit,keys]};
  writeFileSync(join(checkout, "assembly.json"), JSON.stringify({id:project, build:recipe}));
  const git = (...args:string[]) => execFileSync("git", ["-C",checkout,...args], {encoding:"utf8"}).trim();
  git("init","-q"); git("add","assembly.json"); git("-c","user.name=test","-c","user.email=test@example.invalid","commit","-qm","fixture");
  const commit = git("rev-parse","HEAD");
  const build = (inputs:string[], projectId = project) => buildArtifact(config, checkout, commit, {...recipe,inputs}, "trial", {project:projectId});
  assert.match((await build(["missing"])).notes, /missing[\s\S]*buildInputs.probe.missing[\s\S]*artifact-input-unavailable$/);
  config.buildInputs.impostor = {"qt-kit":alias};
  mkdirSync(join(root,"impostor"));
  assert.match((await build(["qt-kit"], "impostor")).notes, /different checkout/);
  const result = await build(recipe.inputs);
  assert.ok(result.ok, result.notes);
  assert.equal(readFileSync(result.outputs[0].path, "utf8").trim(), "passed");
  assert.equal(readFileSync(join(kit,"version"),"utf8"),"pinned");
  assert.throws(() => parseProject(JSON.stringify({id:project, build:{...recipe, inputs:["../keys"]}})), /artifact-input-name/);
});
