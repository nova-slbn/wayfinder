import { notice } from "../../shared/notice.ts";
import { destinationList, type Destination } from "../../shared/destinations.ts";
// What a project says about itself (assembly.json in its repository) and where its work stands in git.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { git, gitOut } from "./run.ts";
import { previewRecipe, previewPathNotice, type PreviewRecipe } from "./preview.ts";
import { FORMS, isForm, type TrialForm } from "./trial.ts";

export interface ProjectConfig {
  /** The project's identifier; cards and candidate ids use it. */
  id: string;
  /** The branch accepted work is merged into. */
  base: string;
  /** Prepare iterations locally without publishing a branch or offering release actions. */
  /** Shell commands run in the worktree; all must exit 0. */
  checks: string[];
  /** Why the project has no checks, when it has none on purpose. Without it a candidate must add some. */
  untested?: string;
  /** false turns the independent review off; an object can name the reviewer and what to look for. */
  review: false | { provider?: string; focus?: string };
  /** What the owner gets to try: a command in the assembly deck, an Android package, anything else (ArtifactRecipe), or nothing. */
  build: null | { deck: string } | { apk: ApkRecipe } | ArtifactRecipe;
  /**
   * How a change to this project is usually tried (trial.ts): run, device, host, data, looks, words or evidence.
   * Each submit may name another. Without it, the form follows from what the build can show.
   */
  trial?: { destinations?: Destination[]; form?: TrialForm; nativeMarks?: "qt" | "none"; inside?: boolean; preview?: PreviewRecipe };
}

export interface ApkRecipe {
  /** Folder of the Gradle project, relative to the repository. */
  dir: string;
  /** The build command, run in that folder inside the sandbox. The line turns its release build into an unsigned `.trial` package (tools/trial.init.gradle). */
  command: string[];
  /** The unsigned APK it leaves, relative to that folder. */
  output: string;
}

/** Any deliverable: a build command and the files or folders it leaves, each handed to the owner as a link. */
export interface SetupInput {
  /** Environment variable; inherited values are used before asking the owner. */
  name: string;
  label: string;
  secret?: boolean;
}
export interface SetupRecipe {
  /** Idempotent installer from this exact build; no shell interpolation by assembly. */
  command: string[];
  inputs?: SetupInput[];
  /**
   * Undoes a trial installation: run from the build that installed it, with ASSEMBLY_MODE=trial, when the
   * trial is rejected, replaced, accepted or its build is cleared away. Never run for the accepted installation.
   */
  remove?: string[];
}
export interface ArtifactRecipe {
  inputs?: string[];
  /** Run on the first owner click, before launch, for each trial/accepted revision. */
  setup?: SetupRecipe;
  /** Run at the exact commit in the sandbox (no home folder, network on); optional when the outputs are committed files. */
  command?: string[];
  /** Folder the command runs in and outputs are named from, relative to the repository. Default: its top. */
  dir?: string;
  /**
   * What to hand over. A file is a download; a folder holding index.html opens in the browser; any other
   * folder is zipped. Include whatever else the owner needs to try it (a host app, a runtime, sample data):
   * prerequisites are part of the deliverable. "out:<path>" names a path under $ASSEMBLY_OUT.
   */
  outputs: { path: string; label?: string }[];
  /** Optional: a command the owner can start on this machine from the card, run in the built tree. */
  launch?: string[];
  /** Steps for the owner: how to install and try it, in order. */
  try?: string;
}

export function isArtifact(build: ProjectConfig["build"]): build is ArtifactRecipe {
  return !!build && "outputs" in build;
}

/** Canonical GitHub repository for the two supported Git transports. */
export function githubRepository(origin: string): string | null {
  const match = /^(?:https?:\/\/github\.com\/|git@github\.com:)([a-z0-9-]+\/[a-z0-9._-]+)$/i.exec(origin.trim().replace(/\/+$/, "").replace(/\.git$/, ""));
  return match ? match[1].toLowerCase() : null;
}

export const CONFIG_FILES = ["workshop.json", "assembly.json"] as const;
export const CONFIG_FILE = CONFIG_FILES[0];

export function findProjectFile(top: string): string | null {
  for (const name of CONFIG_FILES) {
    const file = join(top, name);
    if (existsSync(file)) return file;
  }
  return null;
}

export function readProject(top: string): ProjectConfig | null {
  const file = findProjectFile(top);
  if (!file) return null;
  return parseProject(readFileSync(file, "utf8"));
}

export async function readProjectFileAt(repo: string, ref: string): Promise<string | null> {
  for (const name of CONFIG_FILES) {
    const shown = await git(repo, "show", `${ref}:${name}`);
    if (shown.code === 0) return shown.out;
  }
  return null;
}

export async function readProjectAt(repo: string, ref: string): Promise<ProjectConfig> {
  const raw = await readProjectFileAt(repo, ref);
  if (raw === null) throw new Error(`${CONFIG_FILE} (or assembly.json) not found at ${ref}`);
  return parseProject(raw);
}

export function parseProject(contents: string): ProjectConfig {
  const raw = JSON.parse(contents) as Partial<ProjectConfig>;
  if (!raw.id || !/^[a-z0-9][a-z0-9-]*$/.test(raw.id)) {
    throw new Error(`${CONFIG_FILE}: "id" must be lowercase letters, digits and hyphens`);
  }
  const checks = raw.checks ?? [];
  if (!Array.isArray(checks) || checks.some((check) => typeof check !== "string")) {
    throw new Error(`${CONFIG_FILE}: "checks" must be a list of commands`);
  }
  const build = raw.build ?? null;
  if (build && !("deck" in build) && !("apk" in build)) {
    const inputs = (build as ArtifactRecipe).inputs;
    if (inputs !== undefined && (!Array.isArray(inputs) ||
        inputs.some(name => typeof name !== "string" || !/^[a-z0-9-]+$/.test(name)) ||
        new Set(inputs).size !== inputs.length)) {
      throw new Error(notice("artifact-input-name", "I did not prepare this artifact build.",
        "The build input list contains an invalid or repeated name.", "Use distinct lowercase letters, digits and hyphens for the names in build.inputs."));
    }
    const outputs = (build as ArtifactRecipe).outputs;
    if (!Array.isArray(outputs) || !outputs.length || outputs.some((output) => !output || typeof output.path !== "string" || !output.path)) {
      throw new Error(`${CONFIG_FILE}: "build" needs "deck", "apk", or "outputs": [{"path": "...", "label": "..."}] with an optional "command"`);
    }
    const setup = (build as ArtifactRecipe).setup;
    if (setup !== undefined && (!setup || !Array.isArray(setup.command) || !setup.command.length ||
        setup.command.some((part) => typeof part !== "string" || !part) ||
        (setup.inputs !== undefined && (!Array.isArray(setup.inputs) || setup.inputs.some((input) =>
          !input || !/^[A-Z][A-Z0-9_]*$/.test(input.name) || input.name.startsWith("WORKSHOP_") || input.name.startsWith("ASSEMBLY_") ||
          ["PATH", "HOME", "LD_PRELOAD", "NODE_OPTIONS", "PYTHONPATH"].includes(input.name) ||
          typeof input.label !== "string" || !input.label.trim() ||
          (input.secret !== undefined && typeof input.secret !== "boolean")))) ||
        (setup.remove !== undefined && (!Array.isArray(setup.remove) || !setup.remove.length ||
          setup.remove.some((part) => typeof part !== "string" || !part))))) {
      throw new Error(`${CONFIG_FILE}: build.setup needs a command, valid named inputs and, when it names one, a removal command`);
    }
    for (const key of ["command", "launch"] as const) {
      const value = (build as ArtifactRecipe)[key];
      if (value !== undefined && (!Array.isArray(value) || value.some((part) => typeof part !== "string"))) {
        throw new Error(`${CONFIG_FILE}: "build.${key}" must be a list of strings, the program and its arguments`);
      }
    }
  }
  if (raw.trial !== undefined && (!raw.trial || !(isForm(raw.trial.form) || (raw.trial.form === undefined && (destinationList(raw.trial.destinations) || raw.trial.nativeMarks !== undefined))))) {
    throw new Error(`${CONFIG_FILE}: "trial" must be {"form": one of ${FORMS.join(", ")}}`);
  }
  if (raw.trial?.destinations !== undefined && !destinationList(raw.trial.destinations)) throw new Error(`${CONFIG_FILE}: trial.destinations must list distinct assembly, host or android entries`);
  if (raw.trial?.nativeMarks !== undefined && !["qt", "none"].includes(raw.trial.nativeMarks)) throw new Error(`${CONFIG_FILE}: trial.nativeMarks must be "qt" or "none"`);
  if (raw.trial && ((raw.trial.inside !== undefined && typeof raw.trial.inside !== "boolean") ||
      (raw.trial.preview !== undefined && !previewRecipe(raw.trial.preview)))) throw new Error(previewPathNotice);
  return {
    id: raw.id,
    base: raw.base ?? "main",
    checks,
    ...(typeof raw.untested === "string" && raw.untested.trim() ? { untested: raw.untested.trim() } : {}),
    review: raw.review === false ? false : (raw.review ?? {}),
    build: raw.build ?? null,
    ...(raw.trial ? { trial: { form: raw.trial.form, ...(raw.trial.nativeMarks ? { nativeMarks: raw.trial.nativeMarks } : {}), ...(raw.trial.destinations ? { destinations: raw.trial.destinations } : {}), ...(raw.trial.inside !== undefined ? { inside: raw.trial.inside } : {}), ...(raw.trial.preview ? { preview: raw.trial.preview } : {}) } } : {}),
  };
}

/** The top of the worktree that holds `cwd`, or null outside a repository. */
export async function worktreeTop(cwd: string): Promise<string | null> {
  const done = await git(cwd, "rev-parse", "--show-toplevel");
  return done.code === 0 && done.out ? done.out : null;
}

export interface GitState {
  top: string;
  checkout: string;
  branch: string;
  commit: string;
  dirty: boolean;
  remote: "entire" | "git" | "local";
  /** The ref the candidate is compared with: origin/<base> when there is a remote. */
  baseRef: string;
  ahead: number;
}

/** Where a checkout's work is published: its origin on Entire, another origin, or nowhere. */
export async function remoteKind(top: string): Promise<GitState["remote"]> {
  const origin = await git(top, "remote", "get-url", "origin");
  return origin.code !== 0 ? "local" : origin.out.startsWith("entire://") ? "entire" : "git";
}

export async function gitState(top: string, base: string): Promise<GitState> {
  const common = await gitOut(top, "rev-parse", "--path-format=absolute", "--git-common-dir");
  const checkout = common.endsWith("/.git") ? dirname(common) : top;
  const branch = await gitOut(top, "rev-parse", "--abbrev-ref", "HEAD");
  const commit = await gitOut(top, "rev-parse", "HEAD");
  const dirty = (await gitOut(top, "status", "--porcelain")) !== "";
  const remote = await remoteKind(top);
  let baseRef = base;
  if (remote !== "local") {
    await git(top, "fetch", "--quiet", "origin", base);
    baseRef = `origin/${base}`;
  }
  const known = await git(top, "rev-parse", "--verify", "--quiet", `${baseRef}^{commit}`);
  if (known.code !== 0) throw new Error(`${baseRef} is not known in ${top}`);
  const ahead = Number(await gitOut(top, "rev-list", "--count", `${baseRef}..HEAD`));
  return { top, checkout, branch, commit, dirty, remote, baseRef, ahead };
}
