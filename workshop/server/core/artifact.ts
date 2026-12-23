// The general trial build: the project's own command at one exact commit, in the sandbox, and then
// whatever it names as outputs handed to the owner as links. Anything can be a deliverable this way:
// an archive, an installer, a plugin, a web page, plus the other software needed to try it.
import { randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, realpathSync, rmSync, statSync } from "node:fs";
import { basename, isAbsolute, join, sep } from "node:path";
import { notice } from "../../shared/notice.ts";
import type { Config } from "./config.ts";
import type { ArtifactRecipe } from "./project.ts";
import { run, tail } from "./run.ts";
import { sandboxed } from "./sandbox.ts";

export interface BuiltOutput {
  label: string;
  /** A file to download, or a folder with an index.html to open. */
  path: string;
  open: boolean;
}

export interface ArtifactBuild {
  ok: boolean;
  outputs: BuiltOutput[];
  /** The built tree, kept so the owner can launch from it. */
  tree?: string;
  notes: string;
}

const MAX_BYTES = 2 * 1024 ** 3;

function inside(root: string, relative: string): string | null {
  if (!relative || relative.startsWith("/") || relative.split(/[\\/]/).includes("..")) return null;
  const path = join(root, relative);
  if (!existsSync(path)) return null;
  const real = realpathSync(path);
  return real === root || real.startsWith(root + sep) ? real : null;
}

export async function buildArtifact(config: Config, checkout: string, commit: string, recipe: ArtifactRecipe, id: string, options: {project?:string; privateWork?:string} = {}): Promise<ArtifactBuild> {
  const work = options.privateWork ?? join(config.data, "work", `${id}-${commit.slice(0, 12)}`);
  rmSync(work, { recursive: true, force: true });
  for (const part of ["src", "home", "out"]) mkdirSync(join(work, part), { recursive: true });
  const fail = (notes: string): ArtifactBuild => {
    rmSync(work, { recursive: true, force: true });
    return { ok: false, outputs: [], notes };
  };
  const inputs: Record<string, string> = {};
  for (const name of recipe.inputs ?? []) {
    const project = options.project;
    // Project ids come from submitted source. Only the owner's checkout may use its grants.
    const registered = project && join(config.onboard.clones, project);
    const grants = project && Object.hasOwn(config.buildInputs, project) ? config.buildInputs[project] : undefined;
    const grant = grants && Object.hasOwn(grants, name) ? grants[name] : undefined;
    const configFile = process.env.WORKSHOP_CONFIG || process.env.ASSEMBLY_CONFIG || "~/.config/workshop/config.json";
    const unavailable = (cause: string) => fail(notice("artifact-input-unavailable",
      "I did not start the build command.", cause,
      `Check buildInputs.${project}.${name} in ${configFile}, then retry the build.`));
    if (typeof grant !== "string" || !isAbsolute(grant)) {
      return unavailable(`Input “${name}” has no absolute directory grant for ${project}.`);
    }
    let directory: string;
    try {
      if (!registered || realpathSync(registered) !== realpathSync(checkout)) {
        return unavailable(`The grant for “${name}” belongs to a different checkout of ${project}.`);
      }
      directory = realpathSync(grant);
      if (!statSync(directory).isDirectory()) throw Error("not a directory");
      const writable = realpathSync(work);
      if (directory === writable || directory.startsWith(writable + sep) || writable.startsWith(directory + sep) || directory === sep) {
        return unavailable(`Input “${name}” overlaps the writable build directory.`);
      }
    } catch {
      return unavailable(`The directory for input “${name}” could not be resolved for this checkout.`);
    }
    inputs["WORKSHOP_INPUT_" + name.toUpperCase().replaceAll("-", "_")] = directory;
    inputs["ASSEMBLY_INPUT_" + name.toUpperCase().replaceAll("-", "_")] = directory;
  }
  // The exact commit, not the worktree: git checks every object it writes out.
  const archive = await run("sh", ["-c", 'git -C "$1" archive "$2" | tar -x -C "$3"', "sh", checkout, commit, join(work, "src")], { timeoutMs: 300000 });
  if (archive.code !== 0) return fail(`could not check out ${commit.slice(0, 7)}: ${tail(archive.out, 5)}`);
  const src = realpathSync(join(work, "src"));
  const cwd = inside(src, recipe.dir ?? ".") ?? (recipe.dir && recipe.dir !== "." ? null : src);
  if (!cwd) return fail(`"dir" ${recipe.dir} is not a folder in the repository`);
  if (recipe.command?.length) {
    const sdk = existsSync(config.android.sdk) ? [config.android.sdk] : [];
    const built = await sandboxed({
      config,
      work, cwd, command: recipe.command, readOnly: [...new Set([...sdk, ...Object.values(inputs)])], timeoutMs: 90 * 60000,
      env: {
        ...inputs,
        ANDROID_HOME: config.android.sdk,
        ANDROID_SDK_ROOT: config.android.sdk,
        WORKSHOP_COMMIT: commit,
        WORKSHOP_OUT: join(work, "out"),
        ASSEMBLY_COMMIT: commit,
        ASSEMBLY_OUT: join(work, "out"),
      },
    });
    if (built.code !== 0) return fail(`the build command failed (${recipe.command.join(" ")}):\n${tail(built.out, 30)}`);
  }
  const outputs: BuiltOutput[] = [];
  for (const [index, wanted] of recipe.outputs.entries()) {
    // An output is named relative to the build folder, or to $ASSEMBLY_OUT as "out:<path>".
    const fromOut = wanted.path.startsWith("out:");
    const found = fromOut ? inside(realpathSync(join(work, "out")), wanted.path.slice(4)) : inside(cwd, wanted.path);
    if (!found) return fail(`the build left no ${wanted.path}`);
    const label = wanted.label || basename(found);
    if (statSync(found).isFile()) {
      if (statSync(found).size > MAX_BYTES) return fail(`${wanted.path} is larger than 2 GiB`);
      outputs.push({ label, path: found, open: false });
    } else if (existsSync(join(found, "index.html"))) {
      outputs.push({ label, path: found, open: true });
    } else {
      // A plain folder is handed over as one archive.
      const zip = join(work, "out", `.assembly-${index}-${basename(found).replace(/[^A-Za-z0-9._-]/g, "-")}.zip`);
      const zipped = await run("python3", ["-I", "-m", "zipfile", "-c", zip, basename(found)], { cwd: join(found, ".."), timeoutMs: 600000 });
      if (zipped.code !== 0) return fail(`could not archive ${wanted.path}: ${tail(zipped.out, 5)}`);
      outputs.push({ label, path: zip, open: false });
    }
  }
  return { ok: true, outputs, tree: src, notes: `built at ${commit.slice(0, 7)}` };
}

/** Keep a copy of the built tree where a Launch can run from it; returns the folder. */
export function keepTree(config: Config, id: string, tree: string): string {
  const kept = join(config.data, "builds", id);
  rmSync(kept, { recursive: true, force: true });
  mkdirSync(join(config.data, "builds"), { recursive: true });
  cpSync(tree, kept, { recursive: true, verbatimSymlinks: true });
  return kept;
}

/** Start a program on this machine's desktop, outside this process, so it outlives a plugin reload. */
export async function launchDetached(name: string, cwd: string, command: string[]): Promise<{ ok: boolean; notes: string }> {
  const unit = `assembly-launch-${name.replace(/[^A-Za-z0-9]/g, "-").slice(0, 40)}-${randomUUID()}`;
  const started = await run("systemd-run", ["--user", "--collect", "--quiet", `--unit=${unit}`, `--working-directory=${cwd}`, "--", ...command], { timeoutMs: 20000 });
  return { ok: started.code === 0, notes: started.code === 0 ? unit : tail(started.out, 4) };
}
