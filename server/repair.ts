import { execFile } from "node:child_process";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { CanvasReceipt } from "../shared/canvas-rpc";

const run = promisify(execFile);
const read = async (path: string) => JSON.parse(await readFile(path, "utf8"));
const sha = /^[a-f0-9]{40}$/;
export const repairRoot = (home: string) =>
  join(home, "entire/.paseo-worktrees/wayfinder-repairs");

async function installed(home: string) {
  const plugin = (await read(join(home, ".paseo/config.json"))).plugins[
    "wayfinder"
  ];
  const base = join(home, ".local/share/wayfinder-releases");
  if (
    !plugin.enabled ||
    plugin.source !== "directory" ||
    !plugin.path.startsWith(base + "/") ||
    (await realpath(plugin.path)) !== plugin.path ||
    !plugin.path.endsWith("/package")
  )
    throw Error("release-path");
  const info = await read(join(plugin.path, "provenance.json"));
  const pin = info.conversation.revision;
  if (
    !info.conversation.clean ||
    !sha.test(pin) ||
    !sha.test(info.workshop.revision) ||
    info.packageIdentity !== pin + ":" + info.workshop.revision
  )
    throw Error("release-pin");
  const repo=(await readFile(join(plugin.path,"../source"),"utf8")).trim();
  if(!repo.startsWith("/") || await realpath(repo)!==repo)throw Error("release-source");
  return {pin,release:plugin.path,repo};
}

// The checkout is only the object store. Its current branch never selects the repair base.
export async function workspace(
  key?: string,
  home = homedir(),
): Promise<string | null> {
  try {
    const { pin, release, repo } = await installed(home);
    const git = async (...args: string[]) =>
      (await run("git", ["-C", repo, ...args])).stdout.trim();
    if (
      (await git("rev-parse", "--show-toplevel")) !== repo ||
      (await git("rev-parse", pin + "^{commit}")) !== pin
    )
      return null;
    await git("cat-file", "-e", pin + ":wayfinder/update/verify.sh");
    await git("cat-file", "-e", pin + ":wayfinder/build.mjs");
    if (!key) return repo;
    if (!/^[a-f0-9]{64}$/.test(key)) return null;
    const parent = repairRoot(home);
    await mkdir(parent, { recursive: true, mode: 0o700 });
    const cwd = join(parent, key);
    await git("worktree", "add", "-b", "wayfinder-repair-" + key, cwd, pin);
    await run(
      "npm",
      ["ci", "--offline", "--ignore-scripts", "--no-audit", "--no-fund"],
      { cwd, timeout: 120000 },
    );
    if ((await installed(home)).release !== release) return null;
    await writeFile(join(parent, key + ".base"), pin + "\n" + release + "\n", {
      flag: "wx",
      mode: 0o600,
    });
    return cwd;
  } catch {
    return null;
  }
}

export async function outcome(
  key: string,
  home = homedir(),
): Promise<Partial<CanvasReceipt>> {
  try {
    const [verification, commit] = (
      await readFile(join(repairRoot(home), key + ".result"), "utf8")
    )
      .trim()
      .split(" ");
    if (!sha.test(commit)) return { verification: "failed" };
    if (verification === "activated")
      return {
        commit,
        verification:
          (await installed(home)).pin === commit ? "activated" : "superseded",
      };
    return {
      commit,
      verification: verification === "checking" ? "checking" : "failed",
    };
  } catch (e) {
    return {
      verification:
        (e as NodeJS.ErrnoException).code === "ENOENT"
          ? "dispatched"
          : "failed",
    };
  }
}

export const repairPrompt = `Improve wayfinder itself in this dedicated worktree. Stay on its existing branch. Reproduce the selected issue, implement and test the fix, then commit only your changes. Do not modify updater safeguards, publish, or contact the originating project. When your own commit is clean, automatically run bash wayfinder/update/verify.sh "$(git rev-parse HEAD)" --activate here. Do not bypass a failure or grant permissions. Report the exact revision and verified live outcome or the stage that stopped. Dispatch alone does not mean an update was installed.`;
