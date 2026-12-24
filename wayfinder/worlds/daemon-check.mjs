// Extend the network-isolated daemon rehearsal without installing a provider.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
export async function checkWorld(client, data) {
  const project = "fixture";
  const root = join(
    process.env.HOME,
    ".local/share/workshop/projects",
    project,
  );
  mkdirSync(root, { recursive: true });
  const git = (...args) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=test",
        "-c",
        "user.email=test@example.invalid",
        ...args,
      ],
      { cwd: root, encoding: "utf8" },
    ).trim();
  git("init", "-q", "-b", "main");
  writeFileSync(
    join(root, "workshop.json"),
    JSON.stringify(
      { id: project, base: "main", checks: ["true"], build: null },
      null,
      2,
    ),
  );
  git("add", "workshop.json");
  git("commit", "-qm", "sample");
  const api = (name, payload = {}) =>
    client.invokePluginRpc("wayfinder", "wayfinder." + name, {
      project,
      ...payload,
    });
  const read = () => api("worlds", { query: "", filter: "current", offset: 0 });
  const initial = await read();
  assert.equal(initial.workspace.revision, git("rev-parse", "HEAD"));
  assert.equal(initial.map, false);
  assert.equal((await api("create_world_map")).created, true);
  const mapped = await read();
  assert.equal(mapped.map, true);
  assert.notEqual(initial.workspace.pin, mapped.workspace.pin);
  assert.equal((await api("create_world_map")).created, false);
  const correction = {
    basis: mapped.review.basis,
    finding: {
      station: "checks",
      evidence: "The declared command is true.",
      method: "This check exits successfully.",
    },
  };
  assert.equal(
    (await api("correct_map", { ...correction, apply: false })).done,
    true,
  );
  assert.equal(
    (await api("correct_map", { ...correction, apply: true })).done,
    true,
  );
  assert.equal(
    (await api("correct_map", { ...correction, apply: true })).done,
    false,
  );
  const global = await api("policy", { global: true });
  await api("policy", {
    global: true,
    edit: {
      host: "GitHub",
      operation: "read",
      rule: "deny",
      version: global.version,
    },
  });
  const before = await api("policy");
  assert.equal(
    before.rules.find((r) => r.host === "GitHub" && r.operation === "read")
      .allowed,
    false,
  );
  assert.match(before.refs[0], /Local main/);
  const after = await api("policy", {
    edit: {
      version: before.version,
      operation: "merge",
      host: "Entire",
      rule: "deny",
    },
  });
  assert.equal(
    after.rules.find((r) => r.host === "Entire" && r.operation === "merge")
      .allowed,
    false,
  );
  const previous = (await api("routes")).settings;
  const save = { first: "Browser", fallback: "Host" };
  assert.deepEqual((await api("routes", { save, previous })).settings, save);
  assert.equal(
    (
      await api("focus", {
        pin: initial.workspace.pin,
        task: "Review map",
        action: "inspect",
      })
    ).state,
    "unavailable",
  );

  const commit = git("rev-parse", "HEAD");
  const file = join(data, "candidates", "fixture-question.json");
  const at = new Date(0).toISOString();
  const trial = {
    id: "fixture-question",
    project,
    title: "Status",
    summary: "Status question",
    checkout: root,
    worktree: root,
    branch: "sample",
    base: "main",
    remote: "local",
    commit,
    head: commit,
    stage: "working",
    agentId: "missing-agent",
    agentProvider: "fixture",
    round: 1,
    run: 1,
    event: { code: "feedback" },
    createdAt: at,
    updatedAt: at,
    history: [],
    feedback: [
      { round: 1, commit, at, text: "How is it going?", marks: [], files: 0 },
    ],
  };
  const raw = JSON.stringify(trial);
  writeFileSync(file, raw);
  const candidate = (await read()).rows[0];
  assert.equal(candidate.eligible, true, JSON.stringify(candidate));
  const change = { pins: [candidate.archivePin], archive: true };
  const workshop = () => client.invokePluginRpc("wayfinder", "line.list", {});
  const archive = (archive) =>
    api("worlds", {
      query: "",
      filter: "current",
      offset: 0,
      change: { ...change, archive },
    });
  assert.equal((await archive(true)).total, 0);
  assert.equal((await workshop()).cards.length, 0);
  assert.equal(readFileSync(file, "utf8"), raw);
  assert.equal((await archive(false)).total, 1);
  assert.equal((await workshop()).cards[0].stage, "working");
  await archive(true);
  writeFileSync(file, JSON.stringify({ ...trial, round: 2 }));
  assert.equal((await workshop()).cards[0].round, 2);
}
