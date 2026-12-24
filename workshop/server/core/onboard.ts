import type { Destination } from "../../shared/destinations.ts";
import { discoverPreview, testPreviewSetup, previewPath, previewPathNotice } from "./preview.ts";
import { notice, splitNotice } from "../../shared/notice.ts";
// Putting a repository on the line from its link. Every step looks before it acts, so running it
// again continues where it stopped. Progress is one JSON file per project, which the screen reads.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { approveCodexHooks } from "./codex.ts";
import { recipeAt } from "./deck.ts";
import { detectBuild, detectChecks } from "./detect.ts";
import type { Config } from "./config.ts";
import { CONFIG_FILE, CONFIG_FILES, findProjectFile, githubRepository, readProject, readProjectFileAt, type ProjectConfig } from "./project.ts";
import { git, gitOut, printed, run, tail } from "./run.ts";

export interface Step {
  label: string;
  /** done: changed now; already: found in place; later: happens at the first candidate; yours: only the owner can do it; failed: stopped here. */
  state: "done" | "already" | "later" | "yours" | "failed";
  note: string;
  url?: string;
}

export interface Onboarding {
  id: string;
  link: string;
  running: boolean;
  /** The owner said their own steps are done. */
  confirmed: boolean;
  copyToEntire?: string;
  mirror?: boolean;
  checks?: string[];
  destinations?: Destination[];
  inside?: boolean;
  preview?: string;
  trialCheck?: { id: string; state: "checking" | "passed" | "failed"; message: string };
  steps: Step[];
  updatedAt: string;
}

interface Target {
  id: string;
  /** /et/<project>/<repo> */
  path: string;
  /** A git address to copy from when Entire holds nothing yet. */
  source: string | null;
  /** True when the link named the Entire repository, so it must exist. */
  named: boolean;
}

const NAME = /^[a-z0-9][a-z0-9-]*$/;
const RULES_HEADING = "## Workshop";
const RULES = [
  "The initiating agent translates explicit destination requests into trial.destinations with add, exclude or only. Omit the edit to inherit project defaults. The CLI accepts --trial JSON.",
  "Give each trial item one action and one observable result. Put exact control labels in backticks.",
  "This project uses Wayfinder Workshop for changes. Follow its repository instructions.",
  "Work on your own branch; never commit to, push or merge the base branch. When the change is complete and",
  "committed, hand it over once with `wayfinder submit --title \"...\" --summary \"...\"` run in your worktree: the workshop runs",
  "the checks in `workshop.json`, an independent review and a trial build, and the owner accepts or rejects it. Resubmit for requested changes",
  "and failed checks. Answer questions, observations and experiments in chat. Say how the owner should try it: `--form` (run, device, host,",
  "data, looks, words or evidence) and an `--item \"what to try => what should happen\"` for each thing to try, with",
  "`--proof FILE` where the form needs one (`wayfinder help` lists the flags). Never run `wayfinder accept`, `wayfinder reject` or",
  "`wayfinder onboard` yourself.",
].join("\n");

export type OnboardGuard = (id: string, kind: "GitHub" | "Entire" | undefined, scopes: string[]) => string | null;
let onboardGuard: OnboardGuard | null = null;

export function setOnboardGuard(guard: OnboardGuard | null): void {
  onboardGuard = guard;
}

/** What a pasted link refers to, or a sentence saying why it cannot be used. */
export function parseLink(link: string, entireProject = ""): Target | string {
  const text = link.trim().replace(/\/+$/, "").replace(/\.git$/, "");
  const entire = /^(?:https?:\/\/entire\.com|entire:\/\/[^/]+)?\/et\/([^/\s]+)\/([^/\s]+)/.exec(text);
  const github = /^(?:https?:\/\/github\.com\/|git@github\.com:)([^/\s]+)\/([^/\s]+)$/.exec(text);
  const githubId = github?.[2].toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  const found = entire
    ? { id: entire[2], path: `/et/${entire[1]}/${entire[2]}`, source: null, named: true }
    : github && githubId
      ? { id: githubId, path: entireProject ? `/et/${entireProject}/${githubId}` : "", source: text.startsWith("git@") ? `${text}.git` : `https://github.com/${github[1]}/${github[2]}.git`, named: false }
      : null;
  if (github && !githubRepository(text)) return notice("github-url-invalid", "Repository setup has not started.", "I could not read a GitHub repository from that link.", "Paste its repository URL and choose Set up project.");
  if (github && entireProject && !/^[a-z0-9][a-z0-9-]*$/i.test(entireProject)) return notice("entire-project-invalid", "Repository setup has not started.", "The destination project contains characters outside letters, digits and hyphens.", "Enter the Entire project name and retry setup.");
  if (!found) return notice("repository-link-invalid", "Repository setup has not started.", "I could not identify an Entire or GitHub repository.", "Paste the repository URL and choose Set up project.");
  if (!NAME.test(found.id)) return notice("project-id-invalid", "Repository setup has not started.", "The project identifier must use lowercase letters, digits and hyphens.", "Choose a repository with a supported project identifier.");
  return found;
}

/** The remote's default branch as this clone knows it, or null when it does not. */
async function defaultBranch(clone: string): Promise<string | null> {
  const head = await git(clone, "symbolic-ref", "--short", "refs/remotes/origin/HEAD");
  return head.code === 0 && head.out ? head.out.replace(/^origin\//, "") : null;
}

async function originOf(clone: string): Promise<string | null> {
  const origin = await git(clone, "remote", "get-url", "origin");
  return origin.code === 0 && origin.out ? origin.out : null;
}

function writeProjectFiles(clone: string, id: string, base: string, given: string[], desktopCommands: string[], inside = false, preview?: string, destinations?: Destination[]): string[] {
  const notes: string[] = [];
  if (!findProjectFile(clone)) {
    // The owner's test command when one was given, else what the repository's own files say. A new
    // project has neither; its first candidate sets them (Line.submit asks the agent to).
    const build = detectBuild(clone, id, desktopCommands);
    const checks = given.length ? given : detectChecks(clone);
    const project: ProjectConfig = { id, base, checks, review: {}, build };
    const recipe = preview ? { path: preview } : discoverPreview(clone, inside);
    if (inside || (recipe && !destinations)) {
      project.trial = { form: "run", inside: true, ...(recipe ? { preview: recipe } : {}) };
      notes.push(recipe ? `Inside workshop from ${recipe.path}` : "Inside workshop from the candidate’s live HTML proof");
    }
    if (destinations) project.trial = { ...project.trial, ...(recipe ? { preview: recipe } : {}), destinations };
    writeFileSync(join(clone, CONFIG_FILE), `${JSON.stringify(project, null, 2)}\n`);
    notes.push(`${CONFIG_FILE} (${build ? ("deck" in build ? "desktop build" : "phone build") : "no build"}; ${
      checks.length ? `checks: ${checks.join(" ; ")}${given.length ? "" : ", found in the repository"}` : "no checks yet"})`);
    // Agents the line cannot reach through Paseo or hooks (hermes, any other) read the repository's
    // own instructions, so the rules go there too. Only together with a new workshop.json: a project
    // already on the line changes its instructions through the line.
    const agentsFile = join(clone, "AGENTS.md");
    const present = existsSync(agentsFile) ? readFileSync(agentsFile, "utf8") : "";
    if (!present.includes(RULES_HEADING)) {
      writeFileSync(agentsFile, `${present.trimEnd()}${present.trim() ? "\n\n" : ""}${RULES_HEADING}\n\n${RULES}\n`);
      notes.push("the line's rules in AGENTS.md");
    }
  } else if (inside || preview || destinations) {
    const file = join(clone, CONFIG_FILE);
    const existing = JSON.parse(readFileSync(file, "utf8"));
    const old = existing.trial;
    const trial = { ...old };
    if (inside || preview) {
      const recipe = preview ? (old?.preview?.path === preview ? old.preview : { path: preview })
        : old?.preview ?? discoverPreview(clone, true);
      trial.form = old?.form === "looks" ? "looks" : "run";
      trial.inside = true;
      if (recipe) trial.preview = recipe;
    }
    if (destinations) trial.destinations = destinations;
    if (JSON.stringify(old) !== JSON.stringify(trial)) {
      existing.trial = trial;
      writeFileSync(file, JSON.stringify(existing, null, 2) + "\n");
      notes.push(destinations ? "Updated trial destinations" : "Review inside workshop");
    }
  }
  return notes;
}

export class Onboard {
  private config: Config;
  private dir: string;
  private active = new Set<string>();
  private trialChecks = new Map<string, Promise<void>>();

  constructor(config: Config) {
    this.config = config;
    this.dir = join(config.data, "onboarding");
    mkdirSync(this.dir, { recursive: true });
  }

  list(): Onboarding[] {
    return readdirSync(this.dir)
      .filter((name) => name.endsWith(".json"))
      .map((name) => JSON.parse(readFileSync(join(this.dir, name), "utf8")) as Onboarding)
      // A record left "running" by a process that is gone is not running.
      .map((entry) => ({ ...entry, confirmed: entry.confirmed ?? false, running: entry.running && (this.active.has(entry.id) || Date.now() - Date.parse(entry.updatedAt) < 15 * 60000) }))
      .map(entry => {
        if (entry.trialCheck?.state === "checking" && !this.active.has(entry.id) && Date.now() - Date.parse(entry.updatedAt) > 100 * 60000)
          entry.trialCheck = { ...entry.trialCheck, state: "failed", message: notice("trial-setup-interrupted",
            "The trial check has no saved result.", "The process that started it stopped.", "Choose Test trial setup to run it again.") };
        if (entry.copyToEntire || !githubRepository(entry.link)) return entry;
        const old = entry.steps.find(step => step.label === "Repository on Entire");
        const project = old?.note.match(/\/et\/([^/\s]+)\//)?.[1];
        return project ? { ...entry, copyToEntire: project } : entry;
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  private read(id: string): Onboarding | null {
    const file = join(this.dir, `${id}.json`);
    return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Onboarding) : null;
  }

  testTrial(id: string) {
    const entry = NAME.test(id) && this.read(id);
    if (!entry || this.active.has(id) || (entry.running && Date.now() - Date.parse(entry.updatedAt) < 15 * 60000))
      return { ok: false, message: notice("trial-project-busy",
        "I left the project setup as it was.", "The project is missing or setup is running.", "Open the project after setup finishes.") };
    const attempt = randomUUID();
    entry.trialCheck = { id: attempt, state: "checking", message: "Checking the committed trial in the viewer…" };
    this.active.add(id);
    this.save(entry);
    const finish = (state: "passed" | "failed", message: string) => {
      const latest = this.read(id);
      if (latest?.trialCheck?.id === attempt) {
        latest.trialCheck = { id: attempt, state, message };
        this.save(latest);
      }
    };
    const checkout = join(this.config.onboard.clones, id);
    const pending = entry.steps.some(step => step.label === "Review setup on GitHub");
    const ref = pending || !findProjectFile(checkout) ? "origin/workshop-setup" : "HEAD";
    const result = testPreviewSetup(this.config, checkout, ref).then(({ commit, result }) => {
      finish("passed", `${result} · ${commit.slice(0, 7)}`);
    }, error => {
      const message = String(error?.message ?? error);
      finish("failed", splitNotice(message).code ? message : notice("trial-setup-check",
        "I left the project and its candidates as they were.", message, "Correct the trial setup and test it again."));
    }).finally(() => {
      this.active.delete(id);
      this.trialChecks.delete(id);
    });
    this.trialChecks.set(id, result);
    return { ok: true, message: "Testing this project’s live trial." };
  }

  /** The owner's own steps (gates, hook approval) cannot be seen from here; this records their word. */
  confirm(id: string): { ok: boolean; message: string } {
    const entry = NAME.test(id) ? this.read(id) : null;
    if (!entry) return { ok: false, message: `No project ${id}.` };
    if (entry.running || entry.steps.some(step => step.url || step.state === "failed")) return { ok: false, message: notice("setup-unverified", "I left the setup record open.", "A setup step is still running or needs verification.", "Check setup again after the step finishes.") };
    entry.confirmed = true;
    this.save(entry);
    return { ok: true, message: `${id}: your steps are marked done.` };
  }

  private save(entry: Onboarding): void {
    entry.updatedAt = new Date().toISOString();
    const file = join(this.dir, `${entry.id}.json`);
    writeFileSync(`${file}.tmp`, `${JSON.stringify(entry, null, 2)}\n`);
    renameSync(`${file}.tmp`, file);
  }

  private target(link: string, copyToEntire?: string): Target | string {
    const target = parseLink(link, copyToEntire);
    if (typeof target === "string") return target;
    if (onboardGuard) {
      const blocked = onboardGuard(target.id, copyToEntire ? undefined : githubRepository(link) ? "GitHub" : "Entire", ["read", "sync", "push", "review"]);
      if (blocked !== null) return blocked;
    }
    const existing = this.read(target.id);
    const source = githubRepository(link);
    if (existing && source && githubRepository(existing.link) && githubRepository(existing.link) !== source)
      return notice("project-id-in-use", "Repository setup has not started.", `I already use ${target.id} for ${existing.link}.`, "Use the existing project or select a distinct repository name.");
    if (existing?.running && (this.active.has(target.id) || Date.now() - Date.parse(existing.updatedAt) < 15 * 60000))
      return notice("setup-running", `I left the current setup for ${target.id} running.`, "Another setup request arrived before it finished.", "Follow the current steps under Projects.");
    return target;
  }

  /** Start in the background; the record says how far it got. */
  start(link: string, checks: string[] = [], copyToEntire?: string, inside = false, preview?: string, destinations?: Destination[], mirror?: boolean): { ok: boolean; message: string } {
    const target = this.target(link, copyToEntire);
    if (typeof target === "string") return { ok: false, message: target };
    if (preview && !previewPath(preview)) return { ok: false, message: previewPathNotice };
    void this.run(link, checks, copyToEntire, inside, preview, destinations, mirror);
    return { ok: true, message: `Setting up ${target.id}. The steps appear under Projects.` };
  }

  /** Run every step to the end or to the first failure. */
  async run(link: string, checks: string[] = [], copyToEntire?: string, inside = false, preview?: string, destinations?: Destination[], mirror?: boolean): Promise<Onboarding> {
    const target = this.target(link, copyToEntire);
    if (typeof target === "string")
      return { id: "", link, running: false, confirmed: false, steps: [{ label: "Repository", state: "failed", note: target }], updatedAt: new Date().toISOString() };
    const entry: Onboarding = { id: target.id, link: link.trim(), copyToEntire, mirror, checks, inside, preview, destinations, running: true, confirmed: this.read(target.id)?.confirmed ?? false, steps: [], updatedAt: "" };
    this.active.add(target.id);
    this.save(entry);
    try {
      if (preview && !previewPath(preview)) throw new Error(previewPathNotice);
      for await (const step of this.steps(target, checks.map((check) => check.trim()).filter(Boolean), inside, preview, destinations, mirror)) {
        entry.steps.push(step);
        this.save(entry);
        if (step.state === "failed") break;
      }
    } catch (error) {
      const reason = String((error as Error).message ?? error);
      if (!splitNotice(reason).code) console.error("workshop onboarding", target.id, reason);
      entry.steps.push({ label: "Stopped", state: "failed", note: splitNotice(reason).code ? reason :
        notice("setup-stopped", `Setup stopped for ${target.id}. Completed steps are listed above.`,
          "The next setup operation did not complete. The host log has its diagnostic.",
          "Correct the failed operation and retry setup.") });
    } finally {
      this.active.delete(target.id);
      entry.running = false;
      this.save(entry);
    }
    if ((inside || preview || entry.steps.some(step => step.label === "Trial setup" && step.note.startsWith("Inside workshop"))) &&
        !entry.steps.some(step => step.state === "failed")) {
      this.testTrial(target.id);
      await this.trialChecks.get(target.id);
      return this.read(target.id) ?? entry;
    }
    return entry;
  }

  /** Keep GitHub as origin. Propose setup through a branch so repository rules still apply. */
  private async *github(clone: string, target: Target, url: string, given: string[], inside: boolean, preview?: string, destinations?: Destination[]): AsyncGenerator<Step> {
    if (!existsSync(clone)) {
      mkdirSync(this.config.onboard.clones, { recursive: true });
      const result = await run("git", ["clone", "--quiet", "--", url, clone], { timeoutMs: 900000, env: { GIT_TERMINAL_PROMPT: "0" } });
      if (result.code !== 0) throw new Error(notice("github-clone-refused", "I left the base branch as it was.", `Git could not clone ${url} on this host.`, "Check repository access from this host, then retry setup."));
    }
    const origin = await gitOut(clone, "config", "--get", "remote.origin.url");
    if (githubRepository(origin) !== githubRepository(url)) throw new Error(notice("checkout-origin-mismatch", "I left the existing checkout as it was.", `Its origin differs from the selected repository, ${url}.`, "Choose a separate managed checkout folder and retry setup."));
    yield { label: "GitHub repository", state: "already", note: origin };
    const base = (await defaultBranch(clone)) ?? await gitOut(clone, "symbolic-ref", "--short", "HEAD");
    const ref = `origin/${base}`;
    if ((await git(clone, "ls-remote", "--exit-code", "origin", `refs/heads/${base}`)).code !== 0)
      throw new Error(notice("github-base-unavailable", "I left the base branch as it was.", `I could not read the branch ${base} from GitHub.`, "Check that this host can read a first commit on that branch, then retry setup."));
    await gitOut(clone, "fetch", "--quiet", "origin", base);
    if (await gitOut(clone, "status", "--porcelain") || (await gitOut(clone, "symbolic-ref", "--short", "HEAD")) !== base ||
        (await git(clone, "merge-base", "--is-ancestor", "HEAD", ref)).code !== 0)
      throw new Error(notice("setup-checkout-not-ready", "I left the checkout and its branch as they were.", `Setup needs a clean checkout of ${base} with its commits published.`, "Prepare that checkout and choose Retry setup."));
    await gitOut(clone, "merge", "--ff-only", ref);
    const configured = readProject(clone);
    if (configured && (!destinations || JSON.stringify(configured.trial?.destinations) === JSON.stringify(destinations)) && (!(inside || preview) || (configured.trial?.inside &&
        ["run", "looks"].includes(configured.trial.form ?? "") &&
        (!preview || configured.trial.preview?.path === preview) &&
        (configured.trial.preview || !discoverPreview(clone, true))))) return;

    const setupBranch = "workshop-setup";
    const pending = await git(clone, "ls-remote", "--exit-code", "origin", `refs/heads/${setupBranch}`);
    if (pending.code !== 0 && pending.code !== 2) throw new Error(notice("setup-branch-unreadable", "I left the setup branch as it was.", "Git could not list the remote setup branch.", "Check repository access and retry setup."));
    let startRef = ref;
    if (pending.code === 0) {
      await gitOut(clone, "fetch", "--quiet", "origin", setupBranch);
      const raw = await readProjectFileAt(clone, "FETCH_HEAD");
      if (raw === null || JSON.parse(raw).id !== target.id)
        throw new Error(notice("setup-branch-occupied", "I left the base branch as it was.", `The branch ${setupBranch} already exists without this project’s configuration.`, "Review the existing branch and give setup an unused branch name by renaming the existing branch."));
      if ((await git(clone, "merge-base", "--is-ancestor", "FETCH_HEAD", ref)).code !== 0) startRef = "FETCH_HEAD";
    }
    if (pending.code !== 0 || inside || preview || destinations) {
      const temp = mkdtempSync(join(tmpdir(), "workshop-github-"));
      const tree = join(temp, "setup");
      try {
        await gitOut(clone, "worktree", "add", "--quiet", "--detach", tree, startRef);
        writeProjectFiles(tree, target.id, base, given, [], inside, preview, destinations);
        const addedFiles = [...CONFIG_FILES, "AGENTS.md"].filter((path) => existsSync(join(tree, path)));
        await gitOut(tree, "add", "--", ...addedFiles);
        if ((await git(tree, "diff", "--cached", "--quiet")).code !== 0) {
          await gitOut(tree, "commit", "--quiet", "-m", "Configure workshop checks and submission");
          await gitOut(tree, "push", "origin", `HEAD:refs/heads/${setupBranch}`);
        }
      } finally {
        if (existsSync(tree)) await git(clone, "worktree", "remove", "--force", tree);
        rmSync(temp, { recursive: true, force: true });
      }
    }
    const web = `https://github.com/${githubRepository(url)}`;
    yield { label: "Review setup on GitHub", state: "yours", url: `${web}/compare/${encodeURIComponent(base)}...${setupBranch}`, note: notice("github-setup-review", "The setup files are on a branch. The base branch is unchanged.", "The project configuration needs your review on GitHub.", "Open the setup pull request to review and merge it.") };
  }

  private async *entireRepository(target: Target, given: string[], clone: string, catalog: Record<string, Record<string, unknown>>, inside: boolean, preview?: string, destinations?: Destination[]): AsyncGenerator<Step> {
    const entire = (args: string[], cwd?: string, timeoutMs = 180000) => run("entire", args, { cwd, timeoutMs, env: { ACCESSIBLE: "1" } });
    const failed = (label: string, note: string): Step => ({ label, state: "failed", note });
    const web = `https://entire.com${target.path}`;
    // 1. The repository on Entire.
    let label = "Repository on Entire";
    const cloneUrl = async (): Promise<string | null> => {
      const shown = await entire(["repo", "view", target.path, "--json"]);
      // With more than one login the CLI names the context it used before the JSON.
      const repo = printed<{ placements?: { role?: string; cloneUrl?: string }[] }>(shown.out);
      return (repo?.placements ?? []).find((place) => place.role === "primary")?.cloneUrl ?? repo?.placements?.[0]?.cloneUrl ?? null;
    };
    let url = await cloneUrl();
    if (url) {
      yield { label, state: "already", note: web };
    } else if (target.named) {
      yield failed(label, `${target.path} does not exist on Entire, or this login cannot see it.`);
      return;
    } else {
      const [, project, name] = target.path.split("/").slice(1);
      const made = await entire(["repo", "create", name, "--project", project, "--visibility", "private"], undefined, 300000);
      url = made.code === 0 ? await cloneUrl() : null;
      if (!url) {
        yield failed(label, `could not create ${target.path}: ${tail(made.out, 6)}`);
        return;
      }
      yield { label, state: "done", note: `created private, ${web}` };
    }

    // 2. The clone, with Entire as its origin.
    label = "Clone";
    let pushBase = false;
    const existingClone = existsSync(join(clone, ".git"));
    if (existingClone) {
      const origin = await originOf(clone);
      if (origin !== url) {
        yield failed(label, `${clone} exists and its origin is ${origin ?? "not set"}, not ${url}.`);
        return;
      }
      if (await gitOut(clone, "status", "--porcelain")) { yield failed(label, notice("setup-local-edits", "I left your checkout as it was.", `The checkout for ${target.id} contains local edits.`, "Save those edits and choose Retry setup.")); return; }
      yield { label, state: "already", note: clone };
    } else if (existsSync(clone)) {
      yield failed(label, `${clone} exists and is not a git clone.`);
      return;
    } else {
      mkdirSync(this.config.onboard.clones, { recursive: true });
      const heads = await run("git", ["ls-remote", "--heads", url], { timeoutMs: 120000 });
      if (heads.code !== 0) { yield failed(label, tail(heads.out, 4)); return; }
      if (heads.out.trim()) {
        const cloned = await run("git", ["clone", "--quiet", url, clone], { timeoutMs: 900000 });
        if (cloned.code !== 0) {
          yield failed(label, `could not clone ${url}: ${tail(cloned.out, 6)}`);
          return;
        }
        yield { label, state: "done", note: `${clone}, from Entire` };
      } else {
        // Entire holds nothing yet. An Entire link means a new project: start it here. A GitHub link
        // means an existing one: copy its default branch.
        const from = target.source;
        if (!from) {
          const made = await run("git", ["init", "--quiet", "--initial-branch", "main", clone], { timeoutMs: 60000 });
          const linked = made.code === 0 ? await git(clone, "remote", "add", "origin", url) : made;
          if (linked.code !== 0) {
            yield failed(label, `could not start a repository in ${clone}: ${tail(linked.out, 6)}`);
            return;
          }
          yield { label, state: "done", note: `${clone}, started new (Entire's repository is empty)` };
        } else {
          const local = join(this.config.onboard.sources, target.id);
          let cloned = await run("git", ["clone", "--quiet", "--origin", "source", from, clone], { timeoutMs: 900000, env: { GIT_TERMINAL_PROMPT: "0" } });
          let via = from;
          if (cloned.code !== 0 && existsSync(join(local, ".git")) && githubRepository(await originOf(local) ?? "") === githubRepository(from)) {
            // No access to the remote from here: the local checkout's copy of the remote's default branch will do.
            const head = (await defaultBranch(local)) ?? "main";
            const made = await run("git", ["init", "--quiet", "--initial-branch", head, clone], { timeoutMs: 60000 });
            const fetched = made.code === 0 ? await run("git", ["-C", clone, "fetch", "--quiet", local, `refs/remotes/origin/${head}`], { timeoutMs: 900000 }) : made;
            cloned = fetched.code === 0 ? await run("git", ["-C", clone, "reset", "--quiet", "--hard", "FETCH_HEAD"], { timeoutMs: 120000 }) : fetched;
            via = `${local} (its copy of origin/${head}; the remote could not be reached)`;
          }
          if (cloned.code !== 0) {
            yield failed(label, `could not copy from ${from}: ${tail(cloned.out, 6)}`);
            return;
          }
          await git(clone, "remote", "remove", "source");
          await git(clone, "remote", "add", "origin", url);
          pushBase = true;
          yield { label, state: "done", note: `${clone}, copied from ${via}` };
        }
      }
    }
    // The branch accepted work goes to: what the project says, else the remote's default, else the one checked out.
    // symbolic-ref, not rev-parse: a new repository has a branch before it has a commit.
    const current = await gitOut(clone, "symbolic-ref", "--short", "HEAD");
    const base = readProject(clone)?.base ?? (await defaultBranch(clone)) ?? current;

    if (current !== base) { yield failed("Project files", notice("setup-wrong-branch", "I left the project files as they were.", `The checkout is on ${current}. Setup belongs on ${base}.`, `Switch to ${base} and choose Retry setup.`)); return; }
    if (existingClone) {
      await gitOut(clone, "fetch", "--quiet", "origin");
      const remote = `refs/remotes/origin/${base}`;
      if ((await git(clone, "show-ref", "--verify", "--quiet", remote)).code === 0) {
        if ((await git(clone, "merge-base", "--is-ancestor", "HEAD", remote)).code !== 0) {
          yield failed("Project files", notice("setup-unpublished-commits", "I left the base branch as it was.", "The local branch includes commits outside the remote history.", `Reconcile ${base} and choose Retry setup.`));
          return;
        }
        await gitOut(clone, "merge", "--ff-only", remote);
      } else if ((await git(clone, "rev-parse", "--verify", "HEAD")).code === 0) {
        yield failed("Project files", notice("setup-unpublished-base", "I left the base branch as it was.", "The local branch has commits and I found no remote base.", "Review those commits before publishing the branch."));
        return;
      }
    }
    // 3. What the line and Entire need inside the repository.
    label = "Project files";
    const notes: string[] = [];
    if (!existsSync(join(clone, ".entire", "settings.json"))) {
      const enabled = await entire(["enable", "--agent", "claude-code", "--telemetry=false", "--project"], clone);
      const codex = enabled.code === 0 ? await entire(["agent", "add", "codex"], clone) : enabled;
      if (codex.code !== 0) {
        yield failed(label, `Entire's hooks could not be set up: ${tail(codex.out, 6)}`);
        return;
      }
      notes.push("Entire session hooks for Claude and Codex");
    }
    notes.push(...writeProjectFiles(clone, target.id, base, given, Object.keys(catalog), inside, preview, destinations));

    const setup = [...CONFIG_FILES, "AGENTS.md", ".entire", ".claude/settings.json", ".codex/hooks.json"].filter((path) => existsSync(join(clone, path)));
    await git(clone, "add", "--", ...setup);
    const staged = (await git(clone, "diff", "--cached", "--quiet")).code !== 0;
    if (staged) {
      const committed = await git(clone, "commit", "--quiet", "-m", `Put ${target.id} in the workshop and enable Entire session hooks`, "--", ...setup);
      if (committed.code !== 0) {
        yield failed(label, `the setup could not be committed: ${tail(committed.out, 6)}`);
        return;
      }
    }
    yield { label, state: notes.length || staged ? "done" : "already", note: notes.join("; ") || (staged ? "committed" : "in place") };

    // 4. The base branch on Entire. A branch that is protected already takes the setup through a trail.
    label = `${base} on Entire`;
    await git(clone, "fetch", "--quiet", "origin");
    const remoteBase = await git(clone, "rev-parse", "--verify", "--quiet", `origin/${base}^{commit}`);
    const ahead = remoteBase.code === 0 ? Number(await gitOut(clone, "rev-list", "--count", `origin/${base}..${base}`)) : 1;
    if (!pushBase && ahead === 0) {
      yield { label, state: "already", note: "up to date" };
    } else {
      const pushed = await run("git", ["-C", clone, "push", "--quiet", "-u", "origin", base], { timeoutMs: 900000 });
      if (pushed.code === 0) {
        yield { label, state: "done", note: `pushed ${(await gitOut(clone, "rev-parse", "--short", base))}` };
      } else if (remoteBase.code === 0) {
        const branch = "workshop-setup";
        const side = await run("git", ["-C", clone, "push", "--quiet", "origin", `${base}:refs/heads/${branch}`], { timeoutMs: 900000 });
        if (side.code !== 0) {
          yield failed(label, `${base} takes no direct push and the setup branch could not be pushed: ${tail(side.out, 6)}`);
          return;
        }
        await gitOut(clone, "reset", "--quiet", "--keep", `origin/${base}`);
        yield { label, state: "yours", url: web, note: notice("entire-setup-review", `The setup is on ${branch}. The base branch is unchanged.`, `The base ${base} requires a trail. Only branches made from the setup branch have its rules.`, `Open ${web} and review the setup trail for merge.`) };
      } else {
        yield failed(label, `could not push ${base}: ${tail(pushed.out, 6)}`);
        return;
      }
    }

    // 5. Only an accepted merge moves the base branch.
    label = "Branch protection";
    const guarded = await entire(["repo", "protection", "add", target.path, base, "--server-side-merge-only"]);
    yield guarded.code === 0
      ? { label, state: "done", note: `${base} refuses direct pushes` }
      : failed(label, tail(guarded.out, 6));
    if (guarded.code !== 0) return;
  }

  private async *steps(target: Target, given: string[], inside: boolean, preview?: string, destinations?: Destination[], mirror?: boolean): AsyncGenerator<Step> {
    const entire = (args: string[], cwd?: string, timeoutMs = 180000) => run("entire", args, { cwd, timeoutMs, env: { ACCESSIBLE: "1" } });
    const failed = (label: string, note: string): Step => ({ label, state: "failed", note });
    const clone = join(this.config.onboard.clones, target.id);
    const web = `https://entire.com${target.path}`;

    const catalog = !this.config.onboard.importDeck || !target.path ? {} : JSON.parse(readFileSync(join(this.config.repo, "deck/tools/catalog.json"), "utf8")) as Record<string, Record<string, unknown>>;
    if (!target.path && target.source) {
      yield* this.github(clone, target, target.source, given, inside, preview, destinations);
    } else {
      yield* this.entireRepository(target, given, clone, catalog, inside, preview, destinations);
    }
    const project = readProject(clone);
    if (!project) return;
    let label: string;
    const recipe = project.trial?.preview;
    if (project.trial?.destinations && !project.trial.destinations.includes("workshop")) {
      yield { label: "Trial setup", state: "already", note: "Requested destinations: " + (project.trial.destinations.join(", ") || "none") };
    } else if (recipe || project.trial?.inside || inside || preview || project.trial?.destinations?.includes("workshop")) {
      const usesViewer = project.trial?.destinations?.includes("workshop") ?? project.trial?.inside ?? !!recipe;
      yield { label: "Trial setup", state: "already", note: usesViewer
        ? (recipe ? `Inside workshop · ${recipe.path}. Each live trial is checked in the viewer.` : "Inside workshop · provide a live HTML proof with the submission.")
        : "This repository already defines its setup. To make live review the default, set trial.inside in workshop.json on a branch." };
    }
    // 6. Paseo knows the clone as a project.
    label = "Paseo project";
    const listed = await run("paseo", ["project", "ls", "--json"], { timeoutMs: 60000 });
    let known = false;
    try {
      known = (printed<{ path?: string }[]>(listed.out) ?? []).some((entry) => entry.path === clone);
    } catch {
      known = false;
    }
    if (known) {
      yield { label, state: "already", note: clone };
    } else {
      const made = await run("paseo", ["project", "create", clone], { timeoutMs: 60000 });
      yield made.code === 0 ? { label, state: "done", note: clone } : failed(label, tail(made.out, 6));
      if (made.code !== 0) return;
    }

    // 7. A desktop command gets its recipe and a first build to build on. The recipe is the one the project
    // carries in workshop.json (build.recipe), else iterate's catalog entry.
    if (project.build && "deck" in project.build) {
      label = "Desktop builds";
      const command = project.build.deck;
      const file = join(this.config.repo, "deck/tools/commands.json");
      const commands = JSON.parse(readFileSync(file, "utf8")) as Record<string, Record<string, unknown>>;
      let added = false;
      if (!(command in commands)) {
        const own = await recipeAt(clone, "HEAD", command);
        if (own.kind === "invalid") {
          yield failed(label, `workshop.json: ${own.why}`);
          return;
        }
        let entry: Record<string, unknown>;
        if (own.kind === "recipe") {
          entry = own.entry;
        } else if (command in catalog) {
          const { gate: _gate, ...recipe } = catalog[command];
          entry = { ...recipe, project: clone };
        } else {
          yield failed(label, `${command} has no build recipe: put one in the project's workshop.json as "build": {"deck": "${command}", "recipe": {...}} (workshop README), commit it, then run this again.`);
          return;
        }
        // Listed by the deck tools under their lock, so a build listing another command at the same time is kept.
        const folder = mkdtempSync(join(tmpdir(), "workshop-onboard-"));
        let recorded;
        try {
          writeFileSync(join(folder, "recipe.json"), JSON.stringify(entry));
          recorded = await run("python3", ["-B", file.replace(/commands\.json$/, "collect.py"), "record", command, "--recipe", join(folder, "recipe.json")],
            { env: { COMMAND_DECK: this.config.deck }, timeoutMs: 300000 });
        } finally {
          rmSync(folder, { recursive: true, force: true });
        }
        if (recorded.code !== 0) {
          yield failed(label, tail(recorded.out, 4));
          return;
        }
        await git(this.config.repo, "commit", "--quiet", "-m", `deck: add ${command} to the commands on trial`, "--", "deck/tools/commands.json");
        added = true;
      }
      if (target.path && this.config.onboard.importDeck) {
        const seeded = await run("python3", ["-B", join(this.config.repo, "tools/onboard.py"), command, "--apply"], { env: { WORKSHOP_DECK: this.config.deck }, timeoutMs: 900000 });
        yield seeded.code === 0
          ? { label, state: added ? "done" : "already", note: tail(seeded.out, 2) }
          : failed(label, tail(seeded.out, 8));
        if (seeded.code !== 0) return;
      } else yield { label, state: "done", note: "Recipe registered for the first trial build." };
    }

    if (target.path) {
      // 8. The gate that makes Entire refuse a merge nobody approved. Entire has no command for it; this
      // uses the API its web page uses, which may change, so a failure leaves the step to the owner.
      label = "Gates";
      const byHand = `On ${web}, Settings ▸ Gates: turn on Approvals and "Count author approvals". Without them Accept is refused.`;
      if (!this.config.onboard.gates) {
        yield { label, state: "already", note: "Using the repository’s existing approval policy." };
      } else {
        const gates = "/api/v1/repos/{repo_id}/changes/gates";
        const read = await entire(["api", "--to", "cell", gates], clone, 60000);
        let gate: { id?: string; enabled?: boolean; config?: { min_reviewers?: number; allow_self_approval?: boolean } } | undefined;
        try {
          gate = (printed<{ gates?: (typeof gate & { gateKey?: string })[] }>(read.out))?.gates?.find((entry) => entry?.gateKey === "approvals");
        } catch {
          gate = undefined;
        }
        if (!gate?.id) {
          yield { label, state: "yours", note: `The gate settings could not be read from here. ${byHand}` };
        } else if (gate.enabled && gate.config?.allow_self_approval) {
          yield { label, state: "already", note: "Approvals on, your own approval counts" };
        } else {
          const body = JSON.stringify({ enabled: true, config: { min_reviewers: Math.max(1, gate.config?.min_reviewers ?? 1), allow_self_approval: true } });
          const set = await run("entire", ["api", "--to", "cell", "-X", "PATCH", `${gates}/${gate.id}`, "--input", "-"], { cwd: clone, timeoutMs: 60000, input: body });
          let now: typeof gate | undefined;
          try {
            now = printed<{ gate?: typeof gate }>(set.out)?.gate;
          } catch {
            now = undefined;
          }
          yield now?.enabled && now.config?.allow_self_approval
            ? { label, state: "done", note: "Approvals turned on, your own approval counts" }
            : { label, state: "yours", note: `The gate could not be set from here (${tail(set.out, 2)}). ${byHand}` };
        }
      }

      // 9. Codex runs a repository's hooks only once its user approved them.
      label = "Codex hooks";
      if (!this.config.onboard.codexHooks) {
        yield { label, state: "yours", note: `In a Codex session in ${clone}, approve the hooks with /hooks.` };
      } else {
        const approval = approveCodexHooks(clone, this.config.onboard.codexConfig);
        yield approval.ok
          ? { label, state: approval.added ? "done" : "already", note: approval.note }
          : { label, state: "yours", note: approval.note };
      }

      // 10. Opt-in private backup mirror to github.com/nova-slbn/<id>.
      if (mirror === true && !/miraeproof/i.test(target.id)) {
        label = "GitHub mirror";
        const entireProject = target.path.split("/")[2] ?? "";
        if (entireProject) {
          const remotes = (await git(clone, "remote")).out.split("\n").map((s) => s.trim()).filter(Boolean);
          if (!remotes.includes("github")) {
            await git(clone, "remote", "add", "github", `https://github.com/nova-slbn/${target.id}.git`);
          }
          await git(clone, "remote", "set-url", "--push", "github", "no_push");
          const tsv = process.env.REPO_MIRROR_TSV || join(homedir(), ".local/share/repo-mirror/repos.tsv");
          mkdirSync(dirname(tsv), { recursive: true, mode: 0o700 });
          const existing = existsSync(tsv)
            ? readFileSync(tsv, "utf8").split("\n").filter((line) => line.trim() && line.split("\t")[0] !== target.id)
            : [];
          existing.push(`${target.id}\t${clone}\t${entireProject}`);
          existing.sort((a, b) => a.localeCompare(b));
          const tmp = `${tsv}.${randomUUID()}.tmp`;
          writeFileSync(tmp, `${existing.join("\n")}\n`, { mode: 0o644 });
          renameSync(tmp, tsv);
          const script = join(this.config.repo, "tools/mirror.sh");
          if (existsSync(script)) {
            const synced = await run(script, ["--bootstrap", "--only", target.id], { timeoutMs: 120000 });
            yield synced.code === 0
              ? { label, state: "done", note: `private mirror synced at github.com/nova-slbn/${target.id}` }
              : { label, state: "yours", note: `registered for mirroring; first sync needs attention (${tail(synced.out, 2)})` };
          } else {
            yield { label, state: "done", note: `registered for mirroring to github.com/nova-slbn/${target.id}` };
          }
        }
      }
    }
    if (!project.checks.length && !project.untested) {
      yield { label: "Checks", state: "later", note: `none yet: the first candidate's agent is asked to add the test command${project.build ? "" : " and the build"} for what it delivers, before the line takes it.` };
    } else if (given.length && project.checks.join("\n") !== given.join("\n")) {
      yield { label: "Checks", state: "yours", note: `${CONFIG_FILE} already has checks, so the command you gave was not used; change it through a candidate.` };
    }
  }
}
