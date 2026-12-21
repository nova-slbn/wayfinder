import assert from "node:assert/strict";
import { test } from "node:test";
import { notice, splitNotice } from "../shared/notice.ts";

test("a notice opens with the cause and keeps its state, recovery and stable code", () => {
  const message = notice("practice-delivery", "state", "cause", "action");
  assert.equal(message, "cause state\n\naction\n\npractice-delivery");
  assert.deepEqual(splitNotice(message), {body:"cause state\n\naction", code:"practice-delivery"});
});

test("stored notices lose their old heading without losing extra context", () => {
  const stored = "Things left as they were\n\nstate\n\ncause\n\naction\n\ncontext\n\nsetup-running";
  assert.deepEqual(splitNotice(stored), {body:"cause state\n\naction\n\ncontext", code:"setup-running"});
  for (const message of ["plain text", "label\n\nnon-code", "a\n\nb\n\nnotes"])
    assert.deepEqual(splitNotice(message), {body:message});
});
