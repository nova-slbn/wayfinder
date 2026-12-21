// A phone build of one commit: the project's own Gradle command in a sandbox, signed with the trial key.
// The sandbox follows iterate's (docs/android-apk.md): no home, no keys, a read-only SDK, a fresh Gradle
// home, the network.
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "./config.ts";
import type { ApkRecipe } from "./project.ts";
import { run, tail } from "./run.ts";
import { sandboxed } from "./sandbox.ts";

export interface ApkBuild {
  ok: boolean;
  file?: string;
  notes: string;
}

function buildTool(sdk: string, name: string): string | null {
  const folder = join(sdk, "build-tools");
  if (!existsSync(folder)) return null;
  for (const version of readdirSync(folder).sort().reverse()) {
    if (existsSync(join(folder, version, name))) return join(folder, version, name);
  }
  return null;
}

/** What is missing on this machine for phone builds; empty when everything is there. */
export function apkProblems(config: Config): string[] {
  const problems: string[] = [];
  if (!buildTool(config.android.sdk, "apksigner")) {
    problems.push(`no Android build-tools in ${config.android.sdk} (apksigner, zipalign)`);
  }
  if (!existsSync(config.android.keystore) || !existsSync(config.android.passwordFile)) {
    problems.push("the trial signing key has not been made (tools/make-trial-key.sh)");
  }
  return problems;
}

export async function buildApk(
  config: Config, checkout: string, commit: string, recipe: ApkRecipe, name: string,
): Promise<ApkBuild> {
  const problems = apkProblems(config);
  if (problems.length) return { ok: false, notes: problems.join("; ") };
  const work = join(config.data, "work", `${name}-${commit.slice(0, 12)}`);
  rmSync(work, { recursive: true, force: true });
  for (const part of ["src", "home", "gradle", "out"]) mkdirSync(join(work, part), { recursive: true });
  try {
    // The exact commit, not the worktree: git checks every object it writes out.
    const archive = await run("sh", ["-c", 'git -C "$1" archive "$2" | tar -x -C "$3"', "sh", checkout, commit, join(work, "src")], {
      timeoutMs: 300000,
    });
    if (archive.code !== 0) return { ok: false, notes: `could not check out ${commit.slice(0, 7)}: ${tail(archive.out, 5)}` };
    // Gradle runs every script in its home's init.d: this one makes the release build a trial package.
    mkdirSync(join(work, "gradle", "init.d"), { recursive: true });
    copyFileSync(join(config.repo, "tools", "trial.init.gradle"), join(work, "gradle", "init.d", "trial.init.gradle"));
    const sdk = config.android.sdk;
    const built = await sandboxed({
      config,
      work, cwd: join(work, "src", recipe.dir), command: recipe.command, readOnly: [sdk], timeoutMs: 60 * 60000,
      env: { GRADLE_USER_HOME: join(work, "gradle"), ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk },
    });
    if (built.code !== 0) return { ok: false, notes: `the Gradle build failed:\n${tail(built.out, 30)}` };
    const unsigned = join(work, "src", recipe.dir, recipe.output);
    if (!existsSync(unsigned)) return { ok: false, notes: `the build left no ${recipe.output}` };
    const aligned = join(work, "out", "aligned.apk");
    const signed = join(work, "out", `${name}-${commit.slice(0, 7)}-trial.apk`);
    const align = await run(buildTool(config.android.sdk, "zipalign")!, ["-f", "-p", "4", unsigned, aligned], { timeoutMs: 120000 });
    if (align.code !== 0) return { ok: false, notes: `zipalign failed: ${tail(align.out, 5)}` };
    const sign = await run(buildTool(config.android.sdk, "apksigner")!, [
      "sign", "--ks", config.android.keystore, "--ks-key-alias", config.android.alias,
      "--ks-pass", `file:${config.android.passwordFile}`, "--out", signed, aligned,
    ], { timeoutMs: 120000 });
    if (sign.code !== 0) return { ok: false, notes: `signing failed: ${tail(sign.out, 5)}` };
    // A package without the suffix would replace the owner's real app on install: never hand it out.
    const badge = await run(buildTool(config.android.sdk, "aapt2")!, ["dump", "packagename", signed], { timeoutMs: 60000 });
    const packageName = badge.out.trim().split("\n").pop() ?? "";
    if (badge.code !== 0 || !packageName.endsWith(".trial")) {
      rmSync(signed, { force: true });
      return { ok: false, notes: `the build is not a trial package (${packageName || tail(badge.out, 3)})` };
    }
    return { ok: true, file: signed, notes: "built and signed with the trial key" };
  } finally {
    for (const part of ["src", "home", "gradle"]) rmSync(join(work, part), { recursive: true, force: true });
  }
}
