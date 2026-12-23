import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  readFileSync,
  mkdirSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import type { PolicyInput, Policy } from "./rpc";
type Op = NonNullable<PolicyInput["edit"]>["operation"];
type Site = NonNullable<PolicyInput["edit"]>["host"];
const operations: Op[] = [
  "read",
  "sync",
  "push",
  "review",
  "merge",
  "delete",
  "force",
];
const hosts: Site[] = ["GitHub", "Entire"];
function load(data: string, project: string, global = false) {
  if (!/^[a-z0-9][a-z0-9_-]{0,100}$/.test(project)) throw Error("world-id");
  const dir = join(data, "world-policy"),
    defaults = join(dir, ".defaults.json"),
    file = global ? defaults : join(dir, project + ".json");
  const inherited =
    !global && existsSync(defaults) ? readFileSync(defaults, "utf8") : "{}";
  const fallback = JSON.parse(inherited);
  if (
    !fallback ||
    Array.isArray(fallback) ||
    typeof fallback !== "object" ||
    Object.values(fallback).some(
      (v) => !["allow", "deny", "inherit"].includes(String(v)),
    )
  )
    throw Error("world-defaults");
  const raw = existsSync(file) ? readFileSync(file, "utf8") : "{}";
  const saved = JSON.parse(raw);
  if (
    !saved ||
    typeof saved !== "object" ||
    Array.isArray(saved) ||
    Object.values(saved).some(
      (v) => !["allow", "deny", "inherit"].includes(String(v)),
    )
  )
    throw Error("world-policy");
  const rules = hosts.flatMap((host) =>
    operations.map((operation) => {
      const rule = saved[host + "." + operation] ?? "inherit";
      const effective =
        rule === "inherit"
          ? (fallback[host + "." + operation] ?? "inherit")
          : rule;
      return {
        host,
        operation,
        rule,
        allowed:
          effective === "allow" ||
          (effective === "inherit" &&
            operation !== "force" &&
            operation !== "delete"),
      };
    }),
  );
  return {
    rules,
    saved,
    file,
    dir,
    version: createHash("sha256")
      .update(JSON.stringify([global, project, raw, inherited]))
      .digest("hex"),
  };
}
function git(cwd: string, ...args: string[]) {
  return execFileSync(
    "git",
    ["--no-optional-locks", "-c", "core.fsmonitor=false", ...args],
    {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 2000,
      env: { ...process.env, GIT_NO_LAZY_FETCH: "1" },
    },
  ).trim();
}
function site(url: string): Site | undefined {
  if (url.startsWith("entire://")) return "Entire";
  if (
    /^(https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)/i.test(
      url,
    )
  )
    return "GitHub";
}
function recipeFile(cwd: string): string | null {
  for (const name of ["workshop.json", "assembly.json"]) {
    const p = join(cwd, name);
    if (existsSync(p)) return p;
  }
  return null;
}

function refs(cwd: string, project: string) {
  const out: string[] = [];
  try {
    const file = recipeFile(cwd);
    if (!file) return ["Repository unknown"];
    const recipe = JSON.parse(readFileSync(file, "utf8"));
    if (recipe.id !== project || !/^[a-zA-Z0-9._/-]+$/.test(recipe.base))
      return ["Repository unknown"];
    const base = "refs/heads/" + recipe.base;
    const sha = git(cwd, "rev-parse", "--verify", base);
    out.push("Local " + recipe.base + " · " + sha.slice(0, 12));
    for (const remote of git(cwd, "remote")
      .split("\n")
      .filter((r) => /^[a-zA-Z0-9_][\w.-]*$/.test(r))
      .slice(0, 8)) {
      const name = site(git(cwd, "remote", "get-url", remote)) ?? "Other";
      const label =
        name +
        " · " +
        remote +
        (remote === "origin" ? " · delivery target" : "");
      try {
        const ref = "refs/remotes/" + remote + "/" + recipe.base;
        const [ahead, behind] = git(
          cwd,
          "rev-list",
          "--left-right",
          "--count",
          base + "..." + ref,
        ).split(/\s+/);
        out.push(
          label +
            " · cached · local ahead " +
            ahead +
            ", behind " +
            behind +
            (+ahead && +behind
              ? " · diverged"
              : +behind
                ? " · fast-forward possible"
                : ""),
        );
      } catch {
        out.push(label + " · tracking revision unknown");
      }
    }
  } catch {
    out.push("Repository unknown");
  }
  return out;
}
export function policy(data: string, input: PolicyInput, cwd?: string): Policy {
  let state = load(data, input.project, input.global);
  const edit = input.edit,
    conflict = !!edit && edit.version !== state.version;
  if (edit && !conflict) {
    state.saved[edit.host + "." + edit.operation] = edit.rule;
    mkdirSync(state.dir, { recursive: true, mode: 0o700 });
    const tmp = state.file + "." + randomUUID();
    writeFileSync(tmp, JSON.stringify(state.saved), {
      flag: "wx",
      mode: 0o600,
    });
    renameSync(tmp, state.file);
    state = load(data, input.project, input.global);
  }
  return {
    version: state.version,
    conflict,
    rules: state.rules,
    refs: cwd ? refs(cwd, input.project) : ["Repository unknown"],
  };
}
export function denied(
  data: string,
  project: string,
  host: Site | undefined,
  ops: Op[],
) {
  const rules = load(data, project).rules;
  return rules.some(
    (r) =>
      (!host || host === r.host) && ops.includes(r.operation) && !r.allowed,
  );
}
export function guard(
  data: string,
  command: string,
  args: string[],
  cwd?: string,
) {
  if (!["git", "gh", "entire"].includes(command)) return false;
  let host: Site | undefined;
  const ops: Op[] = [];
  if (command === "git" && cwd && args[0] !== "-C") args = ["-C", cwd, ...args];
  if (command === "git" && args[0] === "-C") {
    cwd = args[1];
    const verb = args[2];
    if (verb === "fetch" || verb === "ls-remote") ops.push("read");
    if (verb === "pull") ops.push("read", "sync");
    if (verb === "merge" || (verb === "branch" && args.includes("-f")))
      ops.push("sync");
    if (verb === "branch" && args.some((x) => x === "-d" || x === "-D"))
      ops.push("delete");
    if (verb === "push") {
      ops.push("push");
      if (
        args.some(
          (x) =>
            x === "--force" ||
            x === "-f" ||
            x.startsWith("+") ||
            (x.startsWith("--force-with-lease") && !x.endsWith(":")),
        )
      )
        ops.push("force");
      if (args.some((x) => x === "--delete" || x.startsWith(":")))
        ops.push("delete");
    }
  } else if (command === "gh" && args[0] === "api") {
    host = "GitHub";
    ops.push(
      args.includes("PUT")
        ? "merge"
        : args.includes("POST")
          ? "review"
          : "read",
    );
  } else if (command === "entire" && args[0] === "trail") {
    host = "Entire";
    ops.push(
      ["approve", "merge"].includes(args[1])
        ? "merge"
        : args[1] === "show"
          ? "read"
          : "review",
    );
  }
  if (!ops.length || !cwd) return false;
  try {
    const path = recipeFile(cwd);
    if (!path) {
      // New onboarding clones have no recipe yet. Their target was checked
      // before cloning. A tracked recipe disappearing is a different case.
      for (const name of ["workshop.json", "assembly.json"]) {
        try {
          git(cwd, "cat-file", "-e", `HEAD:${name}`);
          return true;
        } catch {}
      }
      return denied(data, cwd.split("/").at(-1)!, host, ops);
    }
    const recipe = JSON.parse(readFileSync(path, "utf8"));
    const common = git(
      cwd,
      "rev-parse",
      "--path-format=absolute",
      "--git-common-dir",
    );
    const rootRecipe = recipeFile(join(common, ".."));
    if (
      rootRecipe &&
      JSON.parse(readFileSync(rootRecipe, "utf8")).id !== recipe.id
    )
      return true;
    if (!host) {
      try {
        const origin = git(cwd, "remote", "get-url", "origin");
        host = site(origin);
        if (args[2] === "push") {
          const targets = git(
            cwd,
            "remote",
            "get-url",
            "--push",
            "--all",
            "origin",
          ).split("\n");
          if (targets.length !== 1 || targets[0] !== origin) return true;
        }
      } catch {
        if (
          args[2] === "push" &&
          git(cwd, "remote").split("\n").includes("origin")
        )
          return true;
      }
      if (
        args[2] === "push" &&
        args.some((v) => v.endsWith(":refs/heads/" + recipe.base))
      )
        ops.push("merge");
    }
    return denied(data, recipe.id, host, ops);
  } catch {
    return true;
  }
}
export const blocked =
  "Repository operation held\nI did not start this operation.\nThe world policy did not permit it.\nCheck repository permissions in worlds.\nworld-policy-denied";
