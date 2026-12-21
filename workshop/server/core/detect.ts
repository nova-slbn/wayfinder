// What a repository's own files say about how it is tested and what it delivers. Used when a project
// is put on the line, and again at its first candidate when nothing was known before (a new project
// has no files yet, so its first deliverable is where the answer comes from).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ProjectConfig } from "./project.ts";

function read(file: string): string {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

/** The project's own test commands, in the order a person would run them; empty when nothing says. */
export function detectChecks(top: string): string[] {
  const has = (name: string) => existsSync(join(top, name));
  const checks: string[] = [];

  if (has("package.json")) {
    let scripts: Record<string, string> = {};
    try {
      scripts = (JSON.parse(read(join(top, "package.json"))) as { scripts?: Record<string, string> }).scripts ?? {};
    } catch {
      scripts = {};
    }
    if (scripts.test && !/no test specified/.test(scripts.test)) {
      const tool = has("pnpm-lock.yaml") ? "pnpm" : has("yarn.lock") ? "yarn" : has("bun.lockb") || has("bun.lock") ? "bun" : "npm";
      const install = tool === "npm" ? (has("package-lock.json") ? "npm ci" : "npm install") : tool === "yarn" ? "yarn install --frozen-lockfile" : `${tool} install --frozen-lockfile`;
      // A fresh worktree has no node_modules; a project without dependencies needs no install.
      const needsInstall = /"(dev)?[dD]ependencies"\s*:\s*\{\s*"/.test(read(join(top, "package.json")));
      checks.push(needsInstall ? `${install} && ${tool} test` : `${tool} test`);
    }
  }
  const pyproject = read(join(top, "pyproject.toml"));
  if (has("pytest.ini") || /\[tool\.pytest/.test(pyproject) || /\bpytest\b/.test(pyproject) || has("tests/conftest.py") || has("conftest.py")) {
    checks.push(has("uv.lock") ? "uv run pytest -q" : "python3 -m pytest -q");
  } else if (has("tests") && readdirSync(join(top, "tests")).some((name) => /^test_.*\.py$/.test(name))) {
    checks.push("python3 -m unittest discover -s tests");
  }
  if (has("Cargo.toml")) checks.push("cargo test");
  if (has("go.mod")) checks.push("go test ./...");
  if (!checks.length && /^test\s*:/m.test(read(join(top, "Makefile")))) checks.push("make test");
  if (!checks.length && has("gradlew")) checks.push("./gradlew --no-daemon test");
  return checks;
}

/** What the project delivers for a trial: a desktop command the deck knows, an Android app, or nothing the line can build. */
export function detectBuild(top: string, id: string, deckCommands: string[]): ProjectConfig["build"] {
  if (deckCommands.includes(id)) return { deck: id };
  for (const dir of ["android", "."]) {
    if (existsSync(join(top, dir, "gradlew")) && (existsSync(join(top, dir, "app/build.gradle.kts")) || existsSync(join(top, dir, "app/build.gradle")))) {
      return { apk: { dir, command: ["./gradlew", "--no-daemon", ":app:assembleRelease"], output: "app/build/outputs/apk/release/app-release-unsigned.apk" } };
    }
  }
  return null;
}
