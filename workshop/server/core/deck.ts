// The workshop deck: desktop builds, filed by the deck tools in this repository (deck/tools/collect.py).
import { existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Config } from "./config.ts";
import { git, run, tail } from "./run.ts";
import { runCapped } from "./slots.ts";

const COMMAND_NAME = /^[a-z0-9][a-z0-9-]*$/;
/** A version folder taken aside for removal; never listed as a version. */
const REMOVING = ".removing-";

function samePath(a: string, b: string): boolean {
  try {
    return realpathSync(a) === realpathSync(b);
  } catch {
    return a === b;
  }
}

/**
 * What a project's workshop.json says, at one commit, about building one deck command.
 * "recipe": it carries the recipe (an entry in the deck tools' format, without "project").
 * "none": it carries none, so the command's entry in commands.json is used, if it has one.
 */
export type ProjectRecipe =
  | { kind: "recipe"; entry: Record<string, unknown> }
  | { kind: "none" }
  | { kind: "invalid"; why: string };

/** What collect.py's recipe_problem checks too: the fields a launcher pastes into sh, and their types. */
function recipeProblem(recipe: Record<string, unknown>): string | null {
  const env = recipe.env ?? {};
  if (typeof env !== "object" || Array.isArray(env) || env === null ||
      Object.entries(env).some(([name, value]) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || typeof value !== "string")) {
    return '"env" must map variable names to strings';
  }
  const flags = recipe.flags ?? [];
  if (!Array.isArray(flags) || flags.some((flag) => typeof flag !== "string" || /[\s"'`$\\;&|<>()]/.test(flag))) {
    return '"flags" must be a list of plain words';
  }
  if (recipe.run !== undefined && recipe.run !== "extract" && recipe.run !== "unpack") return '"run" must be "extract" or "unpack"';
  for (const key of ["name", "note", "branch"]) {
    if (recipe[key] !== undefined && typeof recipe[key] !== "string") return `"${key}" must be a string`;
  }
  const source = recipe.source ?? ["."];
  if (!Array.isArray(source) || source.some((path) => typeof path !== "string")) return '"source" must be a list of repository paths';
  return buildProblem(recipe.build as Record<string, unknown>);
}

const strings = (value: unknown) => Array.isArray(value) && value.every((item) => typeof item === "string");
const stringMap = (value: unknown) => !!value && typeof value === "object" && !Array.isArray(value) &&
  Object.entries(value).every(([, item]) => typeof item === "string");

/** Mirrors collect.py's build_problem: the types of everything the deck tools read from "build". */
function buildProblem(spec: Record<string, unknown>): string | null {
  for (const key of ["runtime", "entry", "apprun", "icon", "title", "compression"]) {
    if (key in spec && typeof spec[key] !== "string") return `"build.${key}" must be a string`;
  }
  for (const key of ["layout", "links", "submodules"]) {
    if (key in spec && !stringMap(spec[key])) return `"build.${key}" must map paths to paths`;
  }
  for (const key of ["drop", "unset", "test", "pinned"]) {
    if (key in spec && !strings(spec[key])) return `"build.${key}" must be a list of strings`;
  }
  const keep = spec.keep;
  if (keep !== undefined && !(keep && typeof keep === "object" && !Array.isArray(keep) && Object.values(keep).every(strings))) {
    return '"build.keep" must map paths to lists of names';
  }
  if (spec.hooks !== undefined && !(Array.isArray(spec.hooks) && spec.hooks.every(strings))) {
    return '"build.hooks" must be a list of commands, each a list of strings';
  }
  if (spec.base !== undefined && typeof spec.base !== "boolean") return '"build.base" must be true or false';
  if (!spec.base && typeof spec.runtime !== "string") return '"build" needs "runtime" (a kit in runtimes.json) or "base": true';
  return null;
}

/** Read build.recipe from workshop.json as committed at `commit` in `repo`. */
export async function recipeAt(repo: string, commit: string, command: string): Promise<ProjectRecipe> {
  const shown = await git(repo, "show", `${commit}:workshop.json`);
  const fileLabel = "workshop.json";
  if (shown.code !== 0) return { kind: "none" };
  let raw: { base?: unknown; build?: { deck?: unknown; recipe?: unknown } | null };
  try {
    raw = JSON.parse(shown.out);
  } catch {
    return { kind: "invalid", why: `${fileLabel} is not valid JSON` };
  }
  const build = raw?.build;
  if (!build || typeof build !== "object" || build.deck !== command || build.recipe === undefined) return { kind: "none" };
  const recipe = build.recipe as Record<string, unknown>;
  if (!recipe || typeof recipe !== "object" || Array.isArray(recipe)) return { kind: "invalid", why: "build.recipe must be an object" };
  for (const key of ["project", "gate"]) {
    if (key in recipe) return { kind: "invalid", why: `build.recipe must not set "${key}"; the line sets the project, and Entire's protected base is the gate` };
  }
  if (!recipe.build || typeof recipe.build !== "object" || Array.isArray(recipe.build)) {
    return { kind: "invalid", why: 'build.recipe needs "build", the deck tools\' recipe (for example {"runtime": "python-qt", "layout": {...}, "entry": "..."})' };
  }
  const problem = recipeProblem(recipe);
  if (problem) return { kind: "invalid", why: `build.recipe ${problem}` };
  const base = typeof raw.base === "string" && raw.base ? raw.base : "main";
  return { kind: "recipe", entry: { ...recipe, project: repo, branch: typeof recipe.branch === "string" ? recipe.branch : base } };
}

export interface DeckBuild {
  ok: boolean;
  version?: string;
  /** True when that commit was filed before and nothing was built. */
  already: boolean;
  notes: string;
}

export class Deck {
  private config: Config;
  /** Builds of one command in this process run one after another (collect.py's lock covers other processes). */
  private queues = new Map<string, Promise<unknown>>();

  constructor(config: Config) {
    this.config = config;
  }

  /** `limited`: a build, run under the build limits (slots.ts capped). */
  private async tools(args: string[], timeoutMs = 45 * 60000, limited = false) {
    const command = ["python3", "-B", join(this.config.repo, "deck/tools/collect.py"), ...args];
    const options = { env: { COMMAND_DECK: this.config.deck }, timeoutMs };
    return limited ? runCapped(this.config, command, options) : run(command[0], command.slice(1), options);
  }

  private listed(): Record<string, { project?: string }> {
    const file = join(this.config.repo, "deck/tools/commands.json");
    return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  }

  /** The commands on the deck: commands.json, which a command carrying its own recipe joins at its first build. */
  commands(): string[] {
    return Object.keys(this.listed());
  }

  /** collect.py keeps commands.json; commit what it changed there, as onboarding does. Best effort. */
  private async commitListed(message: string): Promise<void> {
    const path = "deck/tools/commands.json";
    if ((await git(this.config.repo, "diff", "--quiet", "--", path)).code === 1) {
      await git(this.config.repo, "commit", "--quiet", "-m", message, "--", path);
    }
  }

  current(command: string): string | null {
    try {
      return readlinkSync(join(this.config.deck, "releases", command, "current"));
    } catch {
      return null;
    }
  }

  revision(command: string, version = this.current(command)): string | null {
    if (!version) return null;
    const file = join(this.config.deck, "releases", command, version, "REVISION");
    return existsSync(file) ? readFileSync(file, "utf8").trim() : null;
  }

  versions(command: string): string[] {
    const folder = join(this.config.deck, "releases", command);
    if (!existsSync(folder)) return [];
    return readdirSync(folder, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith(".") && (existsSync(join(folder, entry.name, "app", "AppRun")) || existsSync(join(folder, entry.name, "app.AppImage"))))
      .map((entry) => entry.name)
      // Newest filing first. Names only say the day, so two builds of one day are told apart by when they were filed.
      .map((name) => ({ name, at: statSync(join(folder, name)).mtimeMs }))
      .sort((a, b) => b.at - a.at || (a.name < b.name ? 1 : -1))
      .map((entry) => entry.name);
  }

  /** The filed version made from this commit, if there is one. */
  versionOf(command: string, commit: string): string | null {
    return this.versions(command).find((version) => this.revision(command, version) === commit) ?? null;
  }

  /**
   * Delete one filed version, never the selected one and never one a process was started from. Git can
   * build it again. Only a folder two levels inside the deck's releases is ever deleted.
   */
  remove(command: string, version: string): boolean {
    if (!COMMAND_NAME.test(command) || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(version) || version === this.current(command)) return false;
    const releases = join(this.config.deck, "releases");
    const folder = join(releases, command, version);
    if (!existsSync(folder) || lstatSync(folder).isSymbolicLink() || !lstatSync(folder).isDirectory()) return false;
    if (lstatSync(join(releases, command)).isSymbolicLink() || realpathSync(folder) !== join(realpathSync(releases), command, version)) return false;
    if (this.runs(command, version)) return false;
    // Selection (collect.py use) runs on its own and may pick this version meanwhile. The folder is taken
    // out of sight first, so a later selection finds nothing to select; one that got in before is seen
    // here and the folder is put back; one that was halfway finds its version gone and undoes itself.
    const aside = join(releases, command, `${REMOVING}${version}`);
    renameSync(folder, aside);
    if (this.current(command) === version) {
      renameSync(aside, folder);
      return false;
    }
    rmSync(aside, { recursive: true, force: true });
    return true;
  }

  /** Finish removals a stopped process left set aside. */
  clearRemoved(command: string): void {
    const folder = join(this.config.deck, "releases", command);
    if (!COMMAND_NAME.test(command) || !existsSync(folder) || lstatSync(folder).isSymbolicLink()) return;
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name.startsWith(REMOVING)) rmSync(join(folder, entry.name), { recursive: true, force: true });
    }
  }

  /** Leave the command with no selected version, when the selected one is this. For a first trial that was rejected. */
  unselect(command: string, version: string): boolean {
    if (!COMMAND_NAME.test(command) || this.current(command) !== version) return false;
    rmSync(join(this.config.deck, "releases", command, "current"), { force: true });
    return true;
  }

  /** Whether a process on this machine was started from this filed version: its plain app dir, its image, or its unpacked copy. */
  runs(command: string, version: string): boolean {
    const appDir = join(this.config.deck, "releases", command, version, "app") + "/";
    const realAppDir = existsSync(appDir) ? realpathSync(appDir) + "/" : appDir;
    const image = join(this.config.deck, "releases", command, version, "app.AppImage");
    const images = new Set([image, existsSync(image) ? realpathSync(image) : image]);
    // The unpacked copy is under <cache>/workshop-deck/<command>/<version>/, and the cache is the launch
    // environment's own, so the tail of the path is what identifies it.
    const unpacked = `/workshop-deck/${command}/${version}/`;
    let pids: string[];
    try { pids = readdirSync("/proc").filter((name) => /^\d+$/.test(name)); } catch { return false; }
    for (const pid of pids) {
      try {
        const args = readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0");
        if (args.some((arg) => arg.startsWith(appDir) || arg.startsWith(realAppDir) || images.has(arg) || arg.includes(unpacked))) return true;
        const exe = readlinkSync(`/proc/${pid}/exe`);
        if (exe.startsWith(appDir) || exe.startsWith(realAppDir) || exe.includes(unpacked)) return true;
      } catch { /* the process ended, or is not ours to read */ }
    }
    return false;
  }

  launchVersion(command: string, version: string, commit: string): string[] | null {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(command) || !this.versions(command).includes(version) ||
        this.revision(command, version) !== commit) return null;
    return ["env", `COMMAND_DECK=${this.config.deck}`, "python3", "-B",
      join(this.config.repo, "deck/tools/collect.py"), "launch", command, version, commit];
  }

  launcher(command: string): string {
    return join(this.config.deck, "bin", command);
  }

  /**
   * Build one commit and make it the version that runs. Building a filed commit again does nothing.
   * With `repo`, a recipe the project carries at that commit (workshop.json build.recipe) is used for this
   * build and filed with it; a commit that carries none is built from the command's entry in commands.json,
   * or refused. A command joins commands.json at its first such build. `accepted`: this is the build of an
   * accepted merge, so its recipe becomes the command's entry in commands.json.
   */
  build(command: string, commit: string, repo?: string, accepted = false): Promise<DeckBuild> {
    const before = this.queues.get(command) ?? Promise.resolve();
    const next = before.then(() => this.buildNow(command, commit, repo, accepted));
    this.queues.set(command, next.catch(() => undefined));
    return next;
  }

  private async withRecipe<T>(recipe: Record<string, unknown>, act: (file: string) => Promise<T>): Promise<T> {
    const folder = mkdtempSync(join(tmpdir(), "workshop-recipe-"));
    try {
      writeFileSync(join(folder, "recipe.json"), JSON.stringify(recipe));
      return await act(join(folder, "recipe.json"));
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }

  private async buildNow(command: string, commit: string, repo: string | undefined, accepted: boolean): Promise<DeckBuild> {
    const outcome = await this.buildCommit(command, commit, repo);
    if (!outcome.carried || !outcome.result.ok) return outcome.result;
    const recipe = outcome.carried;
    const project = String(recipe.project);
    if (accepted) {
      const recorded = await this.withRecipe(recipe, (file) => this.tools(["record", command, "--recipe", file], 5 * 60000));
      if (recorded.code !== 0) {
        return { ...outcome.result, ok: false, notes: `${outcome.result.notes}\ncommands.json still holds the earlier recipe: ${tail(recorded.out, 3)}` };
      }
      await this.commitListed(`deck: ${command} recipe accepted from ${project} at ${commit.slice(0, 7)}`);
    } else {
      await this.commitListed(`deck: add ${command}, built from ${project} with its own recipe`);
    }
    return outcome.result;
  }

  /** The build itself, and the recipe the commit carried (null when it was built from commands.json). */
  private async buildCommit(command: string, commit: string, repo: string | undefined): Promise<{ result: DeckBuild; carried: Record<string, unknown> | null }> {
    const refuse = (notes: string) => ({ result: { ok: false, already: false, notes } as DeckBuild, carried: null });
    let carried: Record<string, unknown> | null = null;
    if (repo) {
      const found = await recipeAt(repo, commit, command);
      if (found.kind === "invalid") return refuse(`recipe at ${commit.slice(0, 7)}: ${found.why}`);
      if (found.kind === "recipe") carried = found.entry;
    }
    const listed = this.listed()[command];
    if (!carried && !listed) {
      return refuse(`${command}: ${repo ? `recipe at ${commit.slice(0, 7)}` : "this build"} carries no build recipe ` +
        `("build": {"deck": "${command}", "recipe": {...}}), and commands.json does not list it`);
    }
    if (carried && !COMMAND_NAME.test(command)) return refuse(`"${command}" is not a command name (lowercase letters, digits and hyphens)`);
    if (carried && listed && listed.project && !samePath(listed.project, String(carried.project))) {
      return refuse(`${command} is built from ${listed.project}; ${String(carried.project)} cannot build it`);
    }
    const filed = this.versionOf(command, commit);
    if (filed) {
      if (this.current(command) !== filed) {
        const used = await this.use(command, filed);
        if (!used.ok) return refuse(used.notes);
      }
      return { result: { ok: true, version: filed, already: true, notes: `${command} ${filed}: this commit is already filed` }, carried };
    }
    // A carried recipe is handed to collect.py for this one build. Under the deck's lock it refuses another
    // project, lists a new command, and files the recipe with the version.
    const args = ["build", command, "--ref", commit];
    const done = carried
      ? await this.withRecipe(carried, (file) => this.tools([...args, "--recipe", file], 45 * 60000, true))
      : await this.tools(args, 45 * 60000, true);
    const version = this.current(command);
    const built = done.code === 0 && version !== null && this.revision(command, version) === commit;
    return {
      result: { ok: built, version: built ? version : undefined, already: false, notes: done.timedOut ? "the build ran out of time" : tail(done.out, 30) },
      carried,
    };
  }

  async use(command: string, version: string): Promise<{ ok: boolean; notes: string }> {
    const done = await this.tools(["use", command, version], 60000);
    return { ok: done.code === 0, notes: tail(done.out, 5) };
  }

  async check(): Promise<{ ok: boolean; notes: string }> {
    const done = await this.tools(["check"], 120000);
    return { ok: done.code === 0, notes: tail(done.out, 30) };
  }
}
