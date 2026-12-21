import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildName } from "../server/core/build-name.ts";

test("a build keeps its name across reads, including after the first pool fills", t => {
  const dir = mkdtempSync(join(tmpdir(), "assembly-names-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const names = Array.from({length: 801}, (_, round) => buildName(dir, "project", "same-revision", round));
  assert.equal(new Set(names).size, names.length);
  for (const i of [0, 500, 800]) assert.equal(buildName(dir, "project", "same-revision", i), names[i]);
  assert.ok(!names.includes(buildName(dir, "other-project", "same-revision", 0)));
});
