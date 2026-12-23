// A command's JSON answer survives the notices a CLI prints around it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { printed } from "../server/core/run.ts";

test("printed reads the outermost JSON after and around other text", () => {
  const notice = "Using context 'nova-slbn@us.auth.entire.io'.\n";
  const repo = { placements: [{ role: "primary", cloneUrl: "entire://cell/et/zeta/wayfinder" }] };
  assert.deepEqual(printed(notice + JSON.stringify(repo, null, 2)), repo);
  assert.deepEqual(printed("warn: something\n[{\"path\":\"/a\"},{\"path\":\"/b\"}]\ndone"), [{ path: "/a" }, { path: "/b" }]);
  assert.deepEqual(printed(JSON.stringify({ a: 1 })), { a: 1 });
});

test("printed gives nothing for output that is not JSON", () => {
  assert.equal(printed("Using context 'x'. error: login required"), undefined);
  assert.equal(printed('{"open": true'), undefined);
  assert.equal(printed(""), undefined);
});
