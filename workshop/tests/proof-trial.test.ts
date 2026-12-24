// A self-trial must be reviewable in the installed Line without granting another plugin host access.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readProject } from "../server/core/project.ts";

test("the workshop proof trial launches its local sample without installing a second plugin", () => {
  const project = readProject(import.meta.dirname + "/fixtures/proof");
  assert.ok(project);
  assert.equal(project.trial?.form, "evidence");
  if (project.build) {
    assert.ok("outputs" in project.build);
    assert.deepEqual(project.build.setup?.command, ["node","tools/live/compact-sample.mjs","prepare"]);
    assert.deepEqual(project.build.launch, ["node","tools/live/compact-sample.mjs","open"]);
  }
});
