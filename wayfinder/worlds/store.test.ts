import { it, expect } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { history } from "./store";
it("pages across the complete project and reverses an exact batch without touching trials", () => {
  const data = mkdtempSync(join(tmpdir(), "worlds-"));
  const rows = Array.from({ length: 81 }, (_, i) => ({
    project: i === 80 ? "other" : "miraeproof",
    id: "t" + i,
    title: "sample",
    summary: "",
    commit: "rev" + i,
    round: 2,
    branch: i === 0 ? "rename-mac-to-map" : "map-in-code",
    agentProvider: "fixture",
    agentId: "a",
    updatedAt: String(i).padStart(3, "0"),
    remote: "local",
    stage: "superseded",
    feedback: [{ text: "keep" }],
    history: ["decision"],
  }));
  const before = structuredClone(rows);
  const q = {
    project: "miraeproof",
    query: "",
    filter: "current" as const,
    offset: 0,
  };
  expect(history(data, rows, { ...q, offset: 72 }).rows).toHaveLength(8);
  expect(history(data, rows, { ...q, query: "rename-mac-to-map" }).total).toBe(
    1,
  );
  const pins = history(data, rows, q)
    .rows.slice(0, 2)
    .map((r) => r.pin);
  const archive = { ...q, change: { pins, archive: true } };
  for (const patch of [
    { stage: "working" },
    { pendingFeedback: {} },
    { commit: "new" },
    { head: "new" },
    { untold: "unknown" },
  ]) {
    const changed = rows.map((r, i) => (i === 78 ? { ...r, ...patch } : r));
    expect(() => history(data, changed, archive)).toThrow();
    const fresh = history(data, changed, q).rows[1];
    if (!("commit" in patch)) expect(fresh.eligible).toBe(false);
    expect(history(data, rows, q).total).toBe(80);
  }
  expect(history(data, rows, archive).total).toBe(78);
  expect(history(data, rows, { ...q, filter: "archived" }).total).toBe(2);
  expect(
    history(data, rows, { ...q, change: { pins, archive: false } }).total,
  ).toBe(80);
  expect(rows).toEqual(before);
});

import { routes } from "./store";
import { order } from "./rpc";
it("orders only permitted trial destinations and rejects stale edits", () => {
  const data = mkdtempSync(join(tmpdir(), "world-routing-"));
  const project = "fixture";
  const previous = routes(data, { project }).settings;
  const save = { first: "Browser", fallback: "Host" } as const;
  expect(routes(data, { project, previous, save }).settings).toEqual(save);
  expect(routes(data, { project, previous, save: previous }).conflict).toBe(
    true,
  );
  expect(routes(data, { project: "other" }).settings).toEqual(previous);
  expect(order(save, ["Workshop", "Host", "Browser"])).toEqual([
    "Browser",
    "Host",
    "Workshop",
  ]);
  expect(order(save, ["Workshop", "Host"])).toEqual(["Host", "Workshop"]);
  expect(order(save, ["Evidence"])).toEqual(["Evidence"]);
  expect(order(previous, ["Android", "Evidence"])).toEqual([
    "Android",
    "Evidence",
  ]);
});
import { observe, workshopRecords } from "./store";
it("files an idle unresolved question without changing the decision or hiding new work", async () => {
  const data = mkdtempSync(join(tmpdir(), "inactive-"));
  const project = "miraeproof";
  const trial = {
    id: "question",
    stage: "working",
    project,
    branch: "rename-mac-to-map",
    event: { code: "feedback" },
    feedback: [{ text: "What's the status?" }],
    head: "a",
    commit: "a",
    agentId: "origin",
    agentProvider: "fixture",
    updatedAt: "2026-01-01",
    summary: "question",
    title: "Question",
    remote: "local",
    round: 1,
  };
  const child = {
    ...trial,
    id: "child",
    branch: "map-in-code",
    after: { id: trial.id, commit: "a" },
  };
  const records = [
    trial,
    child,
    ...Array.from({ length: 90 }, (_, i) => ({ ...trial, id: "item" + i })),
  ];
  const original = structuredClone(records);
  const agent = { status: "idle", updatedAt: "1", nextTurnPending: false };
  const items: string[] = [];
  const host: any = {
    agents: {
      ref: () => ({
        queue: { list: async () => ({ items }) },
        refresh: async () => ({ agent }),
      }),
    },
  };
  let busy = false;
  const line = { worldBusy: () => busy };
  const read = async (
    filter: "active" | "archived" | "possibly stale" | "attention",
    change?: { pins: string[]; archive: boolean },
  ) =>
    history(
      data,
      records,
      { project, query: "question", filter, offset: 0, change },
      false,
      await observe(records, host, line),
    );
  const workshop = () =>
    workshopRecords(data, { list: () => records }, host, line);
  const listed = await history(
    data,
    records,
    { project, query: "rename-mac", filter: "possibly stale", offset: 84 },
    false,
    await observe(records, host, line),
  );
  const row = listed.rows.find((t) => t.id === trial.id)!;
  expect(row.dependents).toContain("child");
  const change = { pins: [row.archivePin], archive: true };
  busy = true;
  await expect(read("active", change)).rejects.toThrow();
  busy = false;
  for (const patch of [
    { pendingFeedback: {} },
    { stage: "checking" },
    { stage: "accepting" },
    { head: "b" },
    { untold: "lost" },
  ]) {
    records[0] = { ...trial, ...patch };
    await expect(read("active", change)).rejects.toThrow();
    records[0] = trial;
  }
  agent.status = "running";
  await expect(read("active", change)).rejects.toThrow();
  agent.status = "idle";
  items.push("pending");
  await expect(read("active", change)).rejects.toThrow();
  items.pop();
  agent.nextTurnPending = true;
  await expect(read("active", change)).rejects.toThrow();
  agent.nextTurnPending = false;
  child.round++;
  await expect(read("active", change)).rejects.toThrow();
  child.round--;
  expect((await read("active", change)).total).toBe(91);
  expect(await workshop()).not.toContain(trial);
  expect((await read("attention")).total).toBe(92);
  expect((await read("archived")).total).toBe(1);
  await read("active", { ...change, archive: false });
  expect(await workshop()).toContain(trial);
  expect(records).toEqual(original);
  await read("active", change);
  agent.updatedAt = "2";
  expect(await workshop()).toContain(trial);
  expect((await read("archived")).total).toBe(0);
});
