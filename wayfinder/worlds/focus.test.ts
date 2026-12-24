import { reviewSchema } from "./map-review";
import { it, expect, vi } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { fingerprint, focus } from "./focus";
it("recovers lost launch acknowledgement without a second send", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "world-session-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  git("init", "-q");
  writeFileSync(join(cwd, "workshop.json"), '{"id":"fixture"}');
  git("add", "workshop.json");
  git(
    "-c",
    "user.name=fixture",
    "-c",
    "user.email=test@example.invalid",
    "commit",
    "-qm",
    "sample",
  );
  const t = {
    project: "fixture",
    commit: git("rev-parse", "HEAD"),
    id: "trial",
    round: 2,
    checkout: cwd,
    agentId: "origin",
  };
  let entries: any[] = [];
  const create = vi.fn(async ({ labels, config }) => {
    entries = [{ agent: { labels, id: "review" } }];
    throw Error("lost");
  });
  const host: any = {
    agents: {
      create,
      list: async () => ({ entries }),
      ref: (id: string) => ({
        timeline: {
          refetch: async () => ({
            entries: [{ item: { type: "assistant_message", text: "finding" } }],
          }),
        },
      }),
    },
  };
  const input = {
    project: "fixture",
    pin: fingerprint(t),
    task: "Review stale trials" as const,
    action: "start" as const,
  };
  const launch = (trial = t) =>
    focus(
      cwd,
      () => [trial],
      host,
      input,
      async () => "test/model",
    );
  expect((await launch({ ...t, round: 3 })).state).toBe("unavailable");
  expect(create).not.toHaveBeenCalled();
  expect((await launch()).state).toBe("unknown");
  expect((await launch()).finding).toBe("finding");
  expect(create).toHaveBeenCalledTimes(1);
  expect(create.mock.calls[0][0].config.provider).toBe("test/model");
});
it("prepares separate pinned implementation worktrees and repeats only intentional reviews", async () => {
  const data = mkdtempSync(join(tmpdir(), "session-home-"));
  const cwd = mkdtempSync(join(tmpdir(), "session-repo-"));
  const git = (dir: string, ...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=fixture",
        "-c",
        "user.email=test@example.invalid",
        ...args,
      ],
      { cwd: dir, encoding: "utf8" },
    ).trim();
  git(cwd, "init", "-q", "-b", "main");
  writeFileSync(join(cwd, "workshop.json"), '{"id":"fixture"}');
  git(cwd, "add", "workshop.json");
  git(cwd, "commit", "-qm", "pin");
  const t = {
    project: "fixture",
    commit: git(cwd, "rev-parse", "HEAD"),
    id: "one",
    round: 1,
    stage: "working",
    checkout: cwd,
    agentId: "origin",
  };
  git(cwd, "commit", "--allow-empty", "-qm", "later");
  const entries: any[] = [];
  const create = vi.fn(async (request: any) => {
    const agent = {
      labels: request.labels,
      status: "idle",
      id: String(entries.length),
    };
    entries.push({ agent });
    return agent;
  });
  const host: any = {
    agents: {
      create,
      list: async () => ({ entries }),
      ref: () => ({ timeline: { refetch: async () => ({ entries: [] }) } }),
    },
  };
  const run = (
    task: "Continue" | "Review map" | "Repair preview",
    attempt = 0,
  ) =>
    focus(
      data,
      () => [t],
      host,
      {
        project: t.project,
        pin: fingerprint(t),
        action: "start",
        task,
        attempt,
      },
      async () => "fixture/model",
    );
  for (const task of ["Continue", "Repair preview"] as const) {
    const started = await run(task);
    expect(started.state).toBe("started");
    const req = create.mock.calls.at(-1)![0];
    expect(git(req.cwd, "rev-parse", "HEAD")).toBe(t.commit);
    expect(git(req.cwd, "branch", "--show-current")).toMatch(/^wayfinder-/);
    expect(req.prompt).toContain("wayfinder submit");
    expect(req.prompt).not.toContain("Read-only project investigation");
    expect((await run(task)).agent).toBe(started.agent);
  }
  expect(create.mock.calls[0][0].cwd).not.toBe(create.mock.calls[1][0].cwd);
  expect(git(cwd, "status", "--porcelain")).toBe("");
  await run("Review map");
  expect(create.mock.calls.at(-1)![0].prompt).toContain(
    JSON.stringify(reviewSchema()),
  );
  expect((await run("Review map", 1)).state).toBe("started");
  await run("Review map", 1);
  expect(create).toHaveBeenCalledTimes(4);
});
