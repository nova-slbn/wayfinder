import { describe, expect, it } from "vitest";
import { mkdtemp, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { desktopEnvironment, pin } from "./desk.mjs";
import { reviews } from "./reviews.mjs";

describe("opening a named trial", () => {
  const card = {
    id: "test-case",
    project: "test",
    title: "sample",
    stage: "ready",
    commit: "e".repeat(40),
    round: 2,
    run: 3,
    agentId: "author",
  };
  const options = { id: card.id, revision: card.commit, round: "2", run: "3" };
  const store = (changes = {}) => ({ store: { get: () => ({ ...card, ...changes }) } });
  it("uses the recipient and feedback epoch from the ready card", () => {
    expect(pin(store(), options)).toMatchObject({ agentId: "author", run: 3, lastFeedback: "", round: 2 });
    expect(pin(store(), { id: card.id })).toEqual(pin(store(), options));
  });
  it("leaves a superseded or unconfirmed trial closed", () => {
    for (const change of [{ stage: "building" }, { round: 3 }, { run: 4 }, { commit: "f".repeat(40) }, { id: "other" }, { pendingFeedback: {} }])
      expect(() => pin(store(change), options)).toThrow("stale");
  });
});

it("links cases by scanned version, keeps a private comparison and survives a missed scan", async () => {
  const data = await mkdtemp(join(tmpdir(), "wf-review-"));
  const folder = join(data, "2026-12-18");
  const file = join(data, "scan.json");
  const env = { data, configPath: join(data, "config.json") };
  await mkdir(folder);
  await writeFile(env.configPath, JSON.stringify({ file, evaluations: data }));
  const row = {
    name: "origami-ui",
    kind: "tool",
    result: "gap",
    id: "layer",
    bundle: "one",
    evidence: "case",
    proposal: "try",
    check: "repeat",
  };
  await writeFile(join(folder, "reviews.json"), JSON.stringify([row, { ...row, id: "other", bundle: "two" }]));
  await writeFile(
    file,
    JSON.stringify({ snapshot: { [row.name]: "one" }, sent: {}, last: { date: "2026-12-18", skills: 1, cases: 1, waiting: 0 } }),
  );
  const report = await reviews(env, { op: "reviews" });
  expect(report.offline).toBe(false);
  expect(report.report.cases).toEqual([{ ...row, date: "2026-12-18" }]);
  const before = { passed: true, minutes: 10, retries: 1, corrections: 1 };
  const pair = { op: "compare", task: "sample", name: row.name, bundle: row.bundle, before, after: { ...before, retries: 0 } };
  await expect(reviews(env, { ...pair, bundle: "two" })).rejects.toThrow("comparison");
  await expect(reviews(env, { ...pair, after: { ...before, minutes: -1 } })).rejects.toThrow("comparison");
  await reviews(env, pair);
  await writeFile(file, "{}");
  const cached = await reviews(env, { op: "reviews" });
  expect(cached.offline).toBe(true);
  expect(cached.report).toEqual(report.report);
  expect(cached.pairs).toHaveLength(1);
  expect(cached.pairs[0].after.retries).toBe(0);
});

it("finds the login display for a background terminal without importing shell settings", () => {
  const read = () => "DISPLAY=:2\nWAYLAND_DISPLAY=wayland-3\nXDG_SESSION_TYPE=wayland\nPATH=/other\nUNRELATED=ignored";
  const env = { PATH: "/usr/bin" };
  expect(desktopEnvironment(env, read)).toEqual({ ...env, DISPLAY: ":2", WAYLAND_DISPLAY: "wayland-3", XDG_SESSION_TYPE: "wayland" });
  for (const set of [{ QT_QPA_PLATFORM: "offscreen" }, { DISPLAY: ":1" }, { WAYLAND_DISPLAY: "wayland-0" }])
    expect(desktopEnvironment(set, read)).toBe(set);
  expect(
    desktopEnvironment(env, () => {
      throw Error();
    }),
  ).toEqual(env);
});
