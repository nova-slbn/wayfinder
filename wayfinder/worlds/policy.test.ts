import { it, expect } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { guard, policy } from "./policy";
it("checks restrictions before dispatch and does not write any git ref", () => {
  const data = mkdtempSync(join(tmpdir(), "world-policy-"));
  const project = "fixture";
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: data, encoding: "utf8" }).trim();
  git("init", "-q");
  git("remote", "add", "origin", "https://github.com/example/fixture");
  writeFileSync(
    join(data, "workshop.json"),
    JSON.stringify({ id: project, base: "main" }),
  );
  const before = git("for-each-ref");
  const version = policy(data, { project }).version;
  const edit = {
    version,
    operation: "push",
    rule: "deny",
    host: "GitHub",
  } as const;
  policy(data, { project, edit });
  expect(policy(data, { project, edit }).conflict).toBe(true);
  expect(guard(data, "git", ["-C", data, "push", "origin", "work"])).toBe(true);
  expect(guard(data, "git", ["-C", data, "fetch", "origin"])).toBe(false);
  expect(guard(data, "git", ["-C", data, "branch", "-D", "work"])).toBe(true);
  for (const r of policy(data, { project }).rules) {
    const version = policy(data, { project }).version;
    policy(data, { project, edit: { ...r, rule: "deny", version } });
  }
  expect(
    guard(data, "gh", ["api", "-X", "PUT", "repos/a/b/pulls/1/merge"], data),
  ).toBe(true);
  expect(guard(data, "entire", ["trail", "approve"], data)).toBe(true);
  expect(guard(data, "git", ["-C", data, "fetch", "origin"])).toBe(true);
  expect(git("for-each-ref")).toBe(before);
});
it("keeps inherited rules stable on first use and pins overrides to the global version", () => {
  const data = mkdtempSync(join(tmpdir(), "world-defaults-"));
  const project = "first";
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: data, encoding: "utf8" });
  git("init", "-q");
  git("remote", "add", "origin", "https://github.com/example/first");
  writeFileSync(
    join(data, "workshop.json"),
    JSON.stringify({ id: project, base: "main" }),
  );
  const check = (...args: string[]) =>
    guard(data, "git", ["-C", data, ...args]);
  expect(check("push", "--force", "origin", "work")).toBe(true);
  expect(check("branch", "-D", "work")).toBe(true);
  expect(check("fetch", "origin")).toBe(false);
  const rule = { host: "GitHub", operation: "read", rule: "deny" } as const;
  const first = policy(data, { project });
  const other = "other";
  policy(data, {
    project: other,
    edit: { ...rule, version: policy(data, { project: other }).version },
  });
  expect(check("fetch", "origin")).toBe(false);
  expect(policy(data, { project })).toEqual(first);
  const global = policy(data, { project, global: true });
  policy(data, {
    project,
    global: true,
    edit: { ...rule, version: global.version },
  });
  expect(check("fetch", "origin")).toBe(true);
  expect(
    policy(data, {
      project,
      edit: { ...rule, rule: "allow", version: first.version },
    }).conflict,
  ).toBe(true);
  policy(data, {
    project,
    edit: {
      ...rule,
      rule: "allow",
      version: policy(data, { project }).version,
    },
  });
  expect(check("fetch", "origin")).toBe(false);
  expect(
    policy(data, { project: other }).rules.find(
      (r) => r.host === "GitHub" && r.operation === "read",
    )?.allowed,
  ).toBe(false);
});
