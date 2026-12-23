import { landedGitHubChange, mergeGitHubChange } from "./github.ts";
import { nativeAttachments, nativeCapture, nativeMarksDir, launchOnHost } from "./native-marks.ts";
import { permits } from "../../shared/destinations.ts";
import { buildName } from "./build-name.ts";
import { transcriptionDestination, transcribe } from "./transcribe.ts";
import { instruction, snapshotFeedback } from "./reflection.ts";
import { keep } from "./later.ts";
import { type Intent, MAX_FEEDBACK_BYTES, MAX_FEEDBACK_FILES } from "../../shared/feedback.ts";
import { tmpdir } from "node:os";
import { createHash, randomUUID } from "node:crypto";
import { MAX_MARKS, LIVE_CHUNK, MAX_LIVE_HTML, MAX_FRAME_BASE64, markupChangedCode, type LiveRequest, type LiveResult, type MarkupDraft, type MarkupRequest, type MarkupResult } from "../../shared/markup.ts";
import { closedTrial, notice } from "../../shared/notice.ts";
// The line: submit -> checks -> independent review -> trial build -> ready -> the owner's decision.
// It knows nothing about Paseo; agents are reached through the small Agents interface.
import { openSync, readSync, closeSync, copyFileSync, appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { basename, dirname, extname, join } from "node:path";
import { checkLimits, type Config } from "./config.ts";
import { missingInputs, prepareBuild, removeBuild, setupFolder } from "./setup.ts";
import { PROJECT_PREVIEW, stageProjectPreview, verifyPreview } from "./preview.ts";
import { apkProblems, buildApk } from "./apk.ts";
import { buildArtifact, keepTree } from "./artifact.ts";
import type { Deck } from "./deck.ts";
import { loadMarkupImage, renderMarkup } from "./markup.ts";
import { Media } from "./media.ts";
import { removeUnsentFeedbackFiles, type Downloads } from "./downloads.ts";
import type { Entire } from "./entire.ts";
import { detectBuild, detectChecks } from "./detect.ts";
import { CONFIG_FILE, githubRepository, gitState, isArtifact, remoteKind, parseProject, readProject, readProjectAt, readProjectFileAt, worktreeTop, type GitState, type ProjectConfig } from "./project.ts";
import { checkCommandGuard, git, gitOut, run, tail } from "./run.ts";
import { checkNotice, checkOutput, runCheck } from "./checks.ts";
import { attention, leftoverNotice, needsRepair, NEEDS, notInstalledNotice, runsSomething, stageLabel } from "./describe.ts";
export { stageLabel } from "./describe.ts";
import { candidateIdentity, slug, TERMINAL, type Candidate, type Finding, type Review, type Store } from "./store.ts";
import { claimLock, waitLine, withSlot, type Pool } from "./slots.ts";
import { chooseReviewer } from "./reviewer.ts";
import { FORM_TEXT, marksForAgent, planTrial, publishedUrls, stageProofs, hostedLiveProof, hostedProofImage, type FeedbackRecord, type Mark, type TrialInput } from "./trial.ts";

type CaptureRecord = { frame: string; changes: string; before?: boolean };
type SavedCaptures = CaptureRecord & { history?: CaptureRecord[] };

export interface Agents {
  /** Real transports can fail after dispatch, so their feedback remains pending until confirmed. */
  recordFeedbackAttempt?: boolean;
  feedbackRecipientProblem?(agentId: string): Promise<string | undefined>;
  /** Send a message to a work agent; it starts a turn. */
  send(agentId: string, text: string, images?: { data: string; mimeType: string }[]): Promise<void>;
  /** Run a separate reviewer agent to the end of its turn and return its last message. */
  review(request: { cwd: string; provider: string; mode?: string; title: string; prompt: string; timeoutMs: number }):
    Promise<{ text: string | null; error?: string }>;
  /** Provider ids that can start a reviewer now; used only when neither the project nor the config names one. */
  providers?(): Promise<string[]>;
}

export interface SubmitInput {
  agentId: string;
  agentProvider: string;
  cwd: string;
  after?: string;
  title: string;
  summary: string;
  unverified?: string;
  /** The trial form for this round, the things to try, and companion candidates (trial.ts). */
  trial?: TrialInput;
}

export interface Outcome {
  target?: ReturnType<typeof candidateIdentity>;
  retainFeedbackFiles?: boolean;
  ok: boolean;
  message: string;
  requiredInputs?: import("./project.ts").SetupInput[];
}

const DIFF_LIMIT = 120000;

export class Line {
  config: Config;
  private readLimits: () => ReturnType<typeof checkLimits>;
  store: Store;
  deck: Deck;
  entire: Entire;
  downloads: Downloads | null;
  agents: Agents;
  /** One decision at a time per candidate, so two taps cannot both merge. */
  private busy = new Map<string, Promise<unknown>>();
  async worldLease(id: string, runNumber: number): Promise<(() => Promise<void>) | null> {
    const release = this.store.lock(id);
    if (!release) return null;
    try {
      const lease = await claimLock(this.pipelineLock(id, runNumber));
      if (!lease) {
        release();
        return null;
      }
      return async () => {
        try {
          await lease.close();
        } finally {
          release();
        }
      };
    } catch (error) {
      release();
      throw error;
    }
  }
  worldBusy(id: string): boolean {
    return this.busy.has(id) || this.running.has(id) || this.removing.has(id);
  }
  /** Candidates whose trial installation is being removed before their build is cleared away. */
  private removing = new Set<string>();
  /** That work, so a process about to end can wait for it (`idle`). */
  private settling = new Set<Promise<void>>();
  /** Pipelines in flight; tests wait on these. */
  running = new Map<string, Promise<void>>();
  /** When set, a pipeline is handed to another process instead of running in this one (the command line). */
  detach: ((id: string, runNumber: number, from: "checks" | "build") => void) | null;

  constructor(parts: {
    config: Config; store: Store; deck: Deck; entire: Entire; downloads: Downloads | null; agents: Agents;
    readLimits?: () => ReturnType<typeof checkLimits>;
    detach?: (id: string, runNumber: number, from: "checks" | "build") => void;
  }) {
    this.detach = parts.detach ?? null;
    this.config = parts.config;
    this.readLimits = parts.readLimits ?? (() => checkLimits(this.config));
    this.store = parts.store;
    this.deck = parts.deck;
    this.entire = parts.entire;
    this.downloads = parts.downloads;
    this.agents = parts.agents;
  }

  // --- submit ---------------------------------------------------------------------------------

  /** Called by the work agent's submit_candidate tool. Validates, records, and starts the line. */
  /** What to tell an agent whose project does not yet say how it is tested or what it delivers. */
  private askForChecks(top: string, project: ProjectConfig): string {
    const checks = detectChecks(top);
    const build = project.build ?? detectBuild(top, project.id, this.deck.commands());
    const lines = [
      `Not recorded yet: ${CONFIG_FILE} does not say how this project is tested. This is its first deliverable, so set that now, in this branch.`,
      checks.length
        ? `Its files suggest: "checks": ${JSON.stringify(checks)}. Run that here first; use it if it passes and is the right test, otherwise put the right command(s).`
        : `Set "checks" to the command(s) that test what you built (run in the worktree; all must exit 0). If you wrote no tests, write the ones this deliverable needs first.`,
      `Only if there is truly nothing to test (documents, assets), set "untested" to one sentence saying why instead.`,
    ];
    if (!project.build) {
      lines.push(
        `Also set "build" so the owner can try this deliverable from the card, by a link, without asking you for anything:`,
        build
          ? `it looks like ${"deck" in build ? `the desktop command ${build.deck}` : "an Android app"}, so ${JSON.stringify(build)} fits;`
          : `for anything else use {"command": ["<program>", "<arg>", ...], "outputs": [{"path": "<file or folder the command leaves>", "label": "<what it is>"}], "try": "<numbered steps>"}.`,
        `The command runs at your exact commit in a sandbox with the network but without your home folder, so it must fetch or build everything itself.`,
        `A file becomes a download link, a folder with index.html opens in the browser, any other folder is zipped; add "launch": [...] if it can be started on this desktop.`,
        `Prerequisites are part of the deliverable: if trying it needs other software (a host app in the version you tested with, a runtime, sample data, a service), add each as another output or bundle it, and put the install and test steps in "try".`,
        `Run the build command yourself before submitting. Leave "build" null only when there is nothing to run or open.`,
      );
    }
    if (!project.trial) {
      lines.push(`Optionally set "trial": {"form": "<run | device | host | data | looks | words | evidence>"} to say how a change here is usually tried; each submit can still choose another.`);
    }
    lines.push(`Commit ${CONFIG_FILE} with your work and submit again.`);
    return lines.join("\n");
  }

  async submit(input: SubmitInput): Promise<Outcome> {
    const top = await worktreeTop(input.cwd);
    if (!top) return { ok: false, message: `${input.cwd} is not in a git repository.` };
    let project: ProjectConfig | null;
    let state: GitState;
    try {
      project = readProject(top);
      if (!project) return { ok: false, message: `This repository has no workshop.json or assembly.json, so it is not in the workshop.` };
      const blocked = checkCommandGuard("git", ["-C", top, "fetch"], undefined) ?? checkCommandGuard("git", ["-C", top, "push"], undefined);
      if (blocked !== null) return { ok: false, message: blocked };
      state = await gitState(top, project.base);
    } catch (error) {
      return { ok: false, message: String((error as Error).message) };
    }
    if (state.branch === project.base || state.branch === "HEAD") {
      return { ok: false, message: `Work on a branch, not on ${project.base}. Create one and commit there.` };
    }
    if (state.dirty) return { ok: false, message: "There are uncommitted changes. Commit them, then submit again." };
    if (state.ahead === 0) return { ok: false, message: `The branch has no commits beyond ${state.baseRef}.` };
    // A project put on the line before it had anything to test says how at its first deliverable.
    if (!project.checks.length && !project.untested) return { ok: false, message: this.askForChecks(top, project) };
    // The trial must be able to show the change before anything is recorded or pushed.
    const planned = await planTrial(top, state.baseRef, state.commit, project, input.trial);
    if (!planned.ok) return { ok: false, message: planned.message };
    const predecessor = input.after ? this.store.get(input.after) : null;
    if (input.after && (!predecessor || predecessor.project !== project.id || predecessor.checkout !== state.checkout ||
        predecessor.base !== project.base || predecessor.branch === state.branch || predecessor.commit === state.commit ||
        (await git(top, "merge-base", "--is-ancestor", predecessor.commit, state.commit)).code !== 0)) {
      return { ok: false, message: notice("stack-parent-invalid", "I left the line as it was.",
        `Candidate ${input.after} must be an earlier commit on another branch of this project with the same base.`,
        "Start your new branch from the predecessor's submitted commit, then submit with its candidate ID.") };
    }
    if (state.remote !== "local") {
      const pushed = await git(top, "push", "--set-upstream", "origin", state.branch);
      if (pushed.code !== 0) return { ok: false, message: `Pushing ${state.branch} failed:\n${tail(pushed.out, 8)}` };
    }

    const key = slug(`${project.id}-${state.branch}`);
    // One live candidate per project and branch: a new submit replaces it in place.
    let candidate = this.store.list().find((c) => c.project === project.id && c.branch === state.branch && !TERMINAL.has(c.stage)) ?? null;
    if (candidate?.stage === "accepting") {
      return { ok: false, message: "The owner is accepting this candidate right now; nothing more can be submitted to it." };
    }
    if (!candidate) {
      let id = key;
      for (let n = 2; this.store.get(id); n += 1) id = `${key}-${n}`;
      const now = new Date().toISOString();
      candidate = {
        id, project: project.id, title: input.title, summary: input.summary, worktree: top, checkout: state.checkout,
        branch: state.branch, base: project.base, remote: state.remote, commit: state.commit,
        agentId: input.agentId, agentProvider: input.agentProvider, round: 0, stage: "submitted", event: { code: "submitted" },
        run: 0, createdAt: now, updatedAt: now, history: [],
      };
    }
    const release = this.store.lock(candidate.id);
    if (!release) return { ok: false, message: notice("candidate-busy", "I left this candidate\u2019s record as it was.", "Another operation holds its decision lock.", "Run the same wayfinder submit command after that operation finishes.") };
    try {
      const latest = this.store.get(candidate.id);
      if (latest && (latest.run !== candidate.run || TERMINAL.has(latest.stage) || latest.stage === "accepting"))
        return { ok: false, message: notice("submission-changed", "I left the newer candidate record as it was.", "The record changed while I was preparing this submission.", "Run the same assembly submit command from your worktree.") };
      if (latest) candidate = latest;
      snapshotFeedback(candidate, state.commit, input.summary);
      candidate.unverified = input.unverified?.trim().slice(0, 1000) || undefined;
      candidate.title = input.title || candidate.title;
      candidate.summary = input.summary;
      if (candidate.round > 0 && candidate.commit !== state.commit) candidate.replaces = candidate.commit;
      candidate.sameRevision = candidate.round > 0 && candidate.commit === state.commit;
      if (predecessor) candidate.after = { id: predecessor.id, title: predecessor.title, commit: predecessor.commit };
      else if (candidate.after && (
        gitOk(top, "merge-base", "--is-ancestor", candidate.after.commit, state.baseRef) ||
        (!gitOk(top, "merge-base", "--is-ancestor", candidate.after.commit, state.commit) &&
          gitOk(top, "merge-base", "--is-ancestor", state.baseRef, state.commit))
      )) delete candidate.after;
      candidate.commit = state.commit;
      candidate.base = project.base;
      candidate.remote = state.remote;
      delete candidate.trialOnly;
      if (candidate.trail?.binding?.commit !== candidate.commit || candidate.remote !== "entire") delete candidate.trail;
      candidate.head = state.commit;
      candidate.worktree = top;
      candidate.checkout = state.checkout;
      candidate.agentId = input.agentId;
      candidate.agentProvider = input.agentProvider;
      candidate.round += 1;
      candidate.buildName = buildName(this.config.data, candidate.id, candidate.commit, candidate.round);
      candidate.run += 1;
      // The earlier round's trial installation goes before its build is replaced.
      await this.removeTrial(candidate);
      // Proofs of an earlier round are taken back; this round's are copied under the line's own data.
      for (const url of (candidate.trial?.items ?? []).flatMap((item) => [item.proofUrl, item.beforeUrl])) if (url) this.downloads?.remove(url);
      const report = candidate.checks?.reportUrl;
      delete candidate.checks;
      if (report) this.downloads?.remove(report);
      candidate.trial = stageProofs(this.config.data, candidate.id, candidate.round, planned.trial);
      this.store.move(candidate, "submitted", "submitted");
      this.start(candidate.id, candidate.run, "checks");
      return {
        ok: true,
        target: candidateIdentity(candidate),
        message:
          `Candidate ${candidate.id} recorded at ${state.commit.slice(0, 7)} (trial form: ${candidate.trial.form}${candidate.trial.declared ? "" : ", from what the build can show"}; ` +
          `${candidate.trial.items.length} thing(s) to try). Checks, an independent review and a trial build ` +
          `run now without you. End your turn. You will get a message if something has to change; do not merge and do not ` +
          `push to ${project.base}.`,
      };
    } finally { release(); }
  }

  private start(id: string, runNumber: number, from: "checks" | "build"): void {
    if (this.detach) return this.detach(id, runNumber, from);
    void this.runPipeline(id, runNumber, from);
  }

  async finishPipelines(): Promise<void> {
    while (this.running.size) await Promise.all(this.running.values());
  }

  /** Run one pipeline to its end. A failure inside it becomes the candidate's "stopped" stage. */
  runPipeline(id: string, runNumber: number, from: "checks" | "build"): Promise<void> {
    const done = this.claimPipeline(id, runNumber, from).catch(async (error) => {
      const candidate = this.store.get(id);
      if (candidate && candidate.run === runNumber) {
        const detail = String((error as Error).message ?? error).slice(0, 400);
        this.store.move(candidate, "failed", "stopped", detail);
        await this.tell(candidate, notice("pipeline-stopped", `The line stopped on ${candidate.commit.slice(0, 7)}. I left the base branch as it was.`,
          detail, `Open ${id} to see where the line stopped.`));
      }
    }).finally(() => {
      if (this.running.get(id) === done) this.running.delete(id);
    });
    this.running.set(id, done);
    return done;
  }

  private async claimPipeline(id: string, runNumber: number, from: "checks" | "build"): Promise<void> {
    const lease = await claimLock(this.pipelineLock(id, runNumber));
    if (!lease) return;
    try {
      const candidate = this.store.get(id);
      if (candidate?.run === runNumber && candidate.stage === "submitted")
        await this.pipeline(id, runNumber, from);
    } finally {
      await lease.close();
    }
  }

  private pipelineLock(id: string, runNumber: number): string {
    // IDs in this path come from Store or the queue and must stay inside the profile.
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(id) || !Number.isSafeInteger(runNumber) || runNumber < 0)
      throw new Error("Invalid pipeline identity");
    return join(this.config.data, "work", `pipeline-${id}-${runNumber}.lock`);
  }

  private async inSnapshot<T>(candidate: Candidate, work: (cwd: string) => Promise<T>): Promise<T> {
    const parent = mkdtempSync(join(this.config.data, "work", "snapshot-"));
    const tree = join(parent, "checkout");
    try {
      await gitOut(candidate.checkout, "worktree", "add", "--detach", "--quiet", tree, candidate.commit);
      return await work(tree);
    } finally {
      await git(candidate.checkout, "worktree", "remove", "--force", tree);
      rmSync(parent, { recursive: true, force: true });
    }
  }

  // --- the pipeline ---------------------------------------------------------------------------

  private async pipeline(id: string, runNumber: number, from: "checks" | "build"): Promise<void> {
    /** The candidate as stored, or null when a newer submit has taken over. */
    const mine = (): Candidate | null => {
      const candidate = this.store.get(id);
      return candidate && candidate.run === runNumber ? candidate : null;
    };
    let candidate = mine();
    if (!candidate) return;
    const limits = from === "checks" ? this.readLimits() : null;
    const project = await readProjectAt(candidate.checkout, candidate.commit);
    if (!(candidate = mine())) return;
    const baseRef = candidate.remote === "local" ? candidate.base : `origin/${candidate.base}`;

    if (limits) {
      // The recipe and the files it tests both belong to this revision.
      candidate.checkProgress = undefined;
      candidate.checkWatchdogMinutes = limits.checking;
      this.store.move(candidate, "checking", project.checks.length ? "checking" : "no-checks");
      const revision = candidate;
      const earlierReport = revision.checks?.reportUrl;
      delete candidate.checks;
      this.store.save(candidate);
      if (earlierReport) this.downloads?.remove(earlierReport);
      const checked = project.checks.length ? await this.inSnapshot(revision, async (cwd) => {
        const base = await git(cwd, "rev-parse", "--verify", baseRef + "^{commit}");
        const baseRaw = base.code === 0 ? await readProjectFileAt(cwd, base.out) : null;
        let commandsChanged: boolean | undefined;
        if (baseRaw !== null) {
          try {
            commandsChanged = JSON.stringify(parseProject(baseRaw).checks) !== JSON.stringify(project.checks);
          } catch {
            // A missing or unreadable base recipe leaves the comparison unknown.
          }
        }
        if (!mine()) return null;
        const report = join(dirname(cwd), "checks.log");
        const comparison = commandsChanged === undefined ? "Base check commands unavailable for comparison."
          : `Check commands ${commandsChanged ? "differ from" : "match"} ${baseRef} at ${base.out}.`;
        writeFileSync(report, `Assembly line checks\nCandidate: ${id}\nCommit: ${revision.commit}\nRound: ${revision.round}\nRun: ${runNumber}\nStarted: ${new Date().toISOString()}\n${comparison}\n`);
        let remaining = 8 * 1024 * 1024;
        let captureError: unknown;
        const capture = (chunk: Buffer) => {
          if (!remaining || captureError) return;
          try {
            appendFileSync(report, chunk.subarray(0, remaining));
            if (chunk.length >= remaining) appendFileSync(report, "\n[Output capped at 8 MiB. Commands and exit statuses continue below.]\n");
            remaining = Math.max(0, remaining - chunk.length);
          } catch (error) { captureError = error; }
        };
        let failure: { check: string; done: Awaited<ReturnType<typeof runCheck>> } | null = null;
        for (const check of project.checks) {
          const current = mine();
          if (!current) break;
          current.checkProgress = { startedAt: null, limitSeconds: Math.max(1, Math.round(limits.checksTimeoutMinutes * 60)) };
          this.store.save(current);
          appendFileSync(report, `\n$ ${check}\n`);
          const done = await runCheck({ ...this.config, ...limits }, check, cwd, (progress) => {
            const active = mine();
            if (active) {
              active.checkProgress = progress;
              this.store.save(active);
            }
            return active !== null;
          }, undefined, capture);
          if (captureError) throw captureError;
          appendFileSync(report, `\nExit status: ${done.code}\n${done.failure ? done.failure.cause + "\n" : ""}`);
          if (done.code !== 0) { failure = { check, done }; break; }
        }
        const current = mine();
        if (!current) return null;
        appendFileSync(report, `\nFinished: ${new Date().toISOString()}\nResult: ${failure ? "failed" : "passed"}\n`);
        const reportUrl = this.downloads && !this.downloads.problem
          ? this.downloads.publish(report, `checks-${revision.commit.slice(0, 12)}-round-${revision.round}-run-${runNumber}.log`) : undefined;
        // Register the published URL before snapshot cleanup yields to the download sweeper.
        current.checks = {
          ok: !failure, commit: current.commit, reportUrl, commandsChanged,
          output: failure ? `$ ${failure.check}\n${checkOutput(failure.done.out)}` : "",
        };
        this.store.save(current);
        return { failure, reportUrl };
      }) : null;
      if (!(candidate = mine())) {
        if (checked?.reportUrl && this.store.get(id)?.checks?.reportUrl !== checked.reportUrl) this.downloads?.remove(checked.reportUrl);
        return;
      }
      delete candidate.checkProgress;
      if (checked?.failure) {
        const { done } = checked.failure;
        const message = checkNotice(candidate.id, candidate.commit, done.failure ??
          { code: "check-failed", cause: `The check exited with status ${done.code}.` });
        this.store.move(candidate, "changes", "check-failed", message);
        await this.tell(candidate, message);
        return;
      }
      candidate.checks ??= { ok: true, output: "", commit: candidate.commit };
      this.store.save(candidate);

      // 2. an independent review by another provider
      if (project.review !== false) {
        this.store.move(candidate, "reviewing", "reviewing");
        const review = await this.inSnapshot(candidate, (cwd) => this.review(revision, project, baseRef, cwd));
        if (!(candidate = mine())) return;
        candidate.review = { ...review, commit: candidate.commit };
        const blocking = review.verdict === "changes";
        if (blocking && candidate.round <= this.config.reviewRounds) {
          this.store.move(candidate, "changes", "review-changes", String(this.config.reviewRounds));
          await this.tell(candidate, `An independent reviewer (${review.provider}) asked for changes on ${candidate.commit.slice(0, 7)}.\n\n` +
            `${review.summary}\n\n${review.findings.map(findingLine).join("\n")}\n\n` +
            `Address what is right, say briefly why for anything you leave, commit, and call submit_candidate again.`);
          return;
        }
        if (blocking) candidate.review.unresolved = true;
        this.store.save(candidate);
      }

      // 3. the record on Entire
      if (candidate.remote === "entire") {
        const body = trailBody(candidate);
        const made = await this.entire.ensureTrail(candidate.worktree, candidate.branch, candidate.base, candidate.title, body, candidate.commit);
        if (!(candidate = mine())) return;
        candidate.trail = { created: made.ok, binding: made.binding, note: made.ok ? undefined : made.notes };
        this.store.save(candidate);
      }
    }

    // 4. the trial build of exactly this commit
    if (project.build && "deck" in project.build) {
      const command = project.build.deck;
      this.store.move(candidate, "building", "building");
      const previous = candidate.build?.previous !== undefined ? candidate.build.previous : this.deck.current(command);
      const built = await this.heavy(candidate, "builds", () => this.deck.build(command, candidate!.commit, candidate!.checkout));
      if (!(candidate = mine())) return;
      candidate.build = { kind: "deck", commit: candidate.commit, command, version: built.version, launcher: this.deck.launcher(command), previous };
      if (!built.ok) return this.buildFailed(candidate, built.notes);
    } else if (project.build && "apk" in project.build) {
      this.store.move(candidate, "building", "building");
      const recipe = project.build.apk;
      const built = await this.heavy(candidate, "builds", () => buildApk(this.config, candidate!.checkout, candidate!.commit, recipe, candidate!.project));
      if (!(candidate = mine())) return;
      candidate.build = { kind: "apk", commit: candidate.commit };
      if (!built.ok || !built.file) return this.buildFailed(candidate, built.notes);
      if (!this.downloads || this.downloads.problem) {
        return this.buildFailed(candidate, "", false, this.downloads?.problem ?? "not configured");
      }
      candidate.build.url = this.downloads.publish(built.file, `${candidate.project}-${candidate.commit.slice(0, 7)}-trial.apk`);
      candidate.build.links = [{ label: "Install on this phone", url: candidate.build.url, open: false }];
    } else if (isArtifact(project.build)) {
      const recipe = project.build;
      this.store.move(candidate, "building", "building");
      const earlier = candidate.build?.links ?? [];
      // A build made again is of the same commit (a new round's submit already took the earlier trial away),
      // so a trial installed from the earlier tree is still this candidate's to remove, from the new one.
      const { leftover, trialSetup } = candidate.build ?? {};
      const built = await this.heavy(candidate, "builds", () => buildArtifact(this.config, candidate!.checkout, candidate!.commit, recipe, candidate!.id, {project:candidate!.project}));
      if (!(candidate = mine())) return;
      candidate.build = { kind: "artifact", commit: candidate.commit, try: recipe.try, ...(leftover ? { leftover } : {}), ...(trialSetup ? { trialSetup } : {}) };
      if (!built.ok || !built.tree) return this.buildFailed(candidate, built.notes);
      if (!this.downloads || this.downloads.problem) {
        return this.buildFailed(candidate, "", false, this.downloads?.problem ?? "not configured");
      }
      // Links of an earlier round would hand out an older build under the same card.
      for (const link of earlier) this.downloads.remove(link.url);
      const stamp = candidate.commit.slice(0, 7);
      candidate.build.links = built.outputs.map((output) => {
        const name = basename(output.path).replace(/^\.assembly-\d+-/, "").replace(/[^A-Za-z0-9._-]/g, "-").replace(/^[^A-Za-z0-9]+/, "") || "output";
        const url = output.open
          ? this.downloads!.publishTree(output.path, `${name}-${stamp}`)
          : this.downloads!.publish(output.path, extname(name) ? `${name.slice(0, -extname(name).length)}-${stamp}${extname(name)}` : `${name}-${stamp}`);
        return { label: output.label, url, open: output.open };
      });
      if (recipe.launch?.length || recipe.setup) {
        candidate.build.tree = keepTree(this.config, candidate.id, built.tree);
        candidate.build.launch = recipe.launch;
        candidate.build.setup = recipe.setup;
        candidate.build.dir = recipe.dir;
      }
      rmSync(join(this.config.data, "work", `${candidate.id}-${candidate.commit.slice(0, 12)}`), { recursive: true, force: true });
    }

    // Exercise requested live trials in the same offline document the card uses.
    // Project previews are prepared separately from the normal release recipe.
    let prepared: string | undefined;
    if (candidate.trial?.inside || candidate.trial?.items.some(item => item.proof === PROJECT_PREVIEW)) {
      const revision = candidate;
      const preview = project.trial?.preview;
      const sources = new Set(revision.trial!.items.map(item => item.proof).filter(Boolean));
      this.store.move(candidate, "building", "building");
      try {
        await this.heavy(revision, "builds", async () => {
          for (const source of sources) {
            let file = source!;
            if (source === PROJECT_PREVIEW && preview) {
              prepared = join(this.config.data, "proofs", revision.id, `r${revision.round}-${runNumber}-preview.html`);
              await stageProjectPreview(this.config, revision.checkout, revision.commit, preview, prepared);
              file = prepared;
            } else if (source?.startsWith("build:")) {
              const url = revision.build?.links?.find(link => link.label === source.slice(6))?.url;
              file = url && this.downloads?.fileOf(url) || "";
            }
            if (!file || !existsSync(file)) throw new Error("The trial build did not produce its HTML file.");
            await verifyPreview(this.config, file, source === PROJECT_PREVIEW ? preview?.check : undefined);
          }
        });
      } catch (error) {
        if (prepared) rmSync(prepared, { force: true });
        if ((candidate = mine())) return this.buildFailed(candidate, notice("trial-viewer-check",
          "I kept the revision and its checks.", String((error as Error).message),
          "Check the trial recipe and its browser output, then rebuild."));
        return;
      }
      if (!(candidate = mine())) {
        if (prepared) rmSync(prepared, { force: true });
        return;
      }
    }

    // 5. the trial's proofs, published beside the build
    const proofs = (candidate.trial?.items ?? []).some((item) => (item.proof && !/^https:/.test(item.proof)) || (item.before && !/^https:/.test(item.before)));
    if (proofs && candidate.trial) {
      if (!this.downloads || this.downloads.problem) return this.buildFailed(candidate, "", false, this.downloads?.problem ?? "not configured");
      const stamp = candidate.commit.slice(0, 7);
      const published = new Map<string, string>();
      const put = (file: string | undefined, url: string | undefined): string | undefined => {
        if (!file) return undefined;
        if (file === PROJECT_PREVIEW) file = prepared;
        if (!file) return undefined;
        if (/^https:/.test(file)) return file;
        if (file.startsWith("build:")) return candidate?.build?.links?.find(link => link.label === file.slice(6))?.url;
        if (url) this.downloads!.remove(url);
        const existing = published.get(file);
        if (existing) return existing;
        const name = basename(file).replace(/^r\d+-/, "").replace(/[^A-Za-z0-9._-]/g, "-");
        const result = this.downloads!.publish(file, extname(name) ? `${name.slice(0, -extname(name).length)}-${stamp}${extname(name)}` : `${name}-${stamp}`);
        published.set(file, result);
        return result;
      };
      candidate.trial.items = candidate.trial.items.map((item) => ({ ...item, proofUrl: put(item.proof, item.proofUrl), beforeUrl: put(item.before, item.beforeUrl) }));
      this.store.save(candidate);
      if (prepared) rmSync(prepared, { force: true });
    }

    // 6. ready for the owner
    this.store.move(candidate, "ready", "ready");
    if (this.config.desktopNotify && !this.config.notifyThroughAgent) {
      await run("notify-send", ["-a", "assembly", `${candidate.project}: ready for trial`, candidate.title], { timeoutMs: 5000 });
    }
    if (this.config.notifyThroughAgent) {
      await this.tell(candidate, `Candidate ${candidate.id} passed the line at ${candidate.commit.slice(0, 7)} and is ready for the owner's ${runsSomething(candidate) ? "trial" : "judgement"} (${FORM_TEXT[candidate.trial?.form ?? "run"].label.toLowerCase()}). ` +
        `Change nothing now. Reply with one short line: that it is ready, and the first thing the owner should try.`);
    }
  }

  /** `downloadsOff` is the reason the download server is not listening, when that is what failed. */
  /**
   * Heavy work (a build, a review) under the machine's limits (slots.ts). While it waits for a slot or for
   * memory, the candidate is saved about once a minute with the reason on its card: a waiting candidate is
   * alive, so its stage limit does not stop it, and one whose process died is still stopped as before.
   * A run that is superseded or decided gives its place up while it waits (NotWanted; the pipeline's handler
   * leaves a superseded run alone), and has its build stopped while it runs. `accepted`: the build of an
   * accepted merge, which always runs and goes ahead of waiting trial builds (slots.ts `first`).
   */
  private heavy<T>(candidate: Candidate, pool: Pool, act: () => Promise<T>, accepted = false): Promise<T> {
    const same = (): Candidate | null => {
      const current = this.store.get(candidate.id);
      return current && current.run === candidate.run && !TERMINAL.has(current.stage) ? current : null;
    };
    let waited = false;
    return withSlot(this.config, pool, () => {
      const current = waited ? same() : null;
      if (current) { // it has its slot now: the waiting line goes
        current.event = { code: current.event.code };
        this.store.save(current);
      }
      return act();
    }, {
      noteEveryMs: this.keepAliveMs,
      first: accepted,
      wanted: () => accepted || same() !== null,
      onWait: (note) => {
        waited = true;
        const current = same();
        if (!current) return;
        current.event = { code: current.event.code, detail: waitLine(pool, note) };
        this.store.save(current);
      },
    });
  }

  /** How often a candidate waiting for heavy work is saved (its stage limits are minutes long). */
  keepAliveMs = 60000;

  private async buildFailed(candidate: Candidate, notes: string, tellAgent = true, downloadsOff?: string): Promise<void> {
    if (notes) candidate.checks = { ...candidate.checks, ok: candidate.checks?.ok ?? true, output: notes, commit: candidate.commit };
    if (downloadsOff !== undefined) this.store.move(candidate, "failed", "downloads-off", downloadsOff);
    else this.store.move(candidate, tellAgent ? "changes" : "failed", "build-failed");
    if (tellAgent) {
      await this.tell(candidate, `The trial build of ${candidate.commit.slice(0, 7)} failed:\n\n${notes}\n\n` +
        `If the change caused this, fix it, commit, and call submit_candidate again. If it is the build machine, say so and stop.`);
    }
  }

  private async tell(candidate: Candidate, text: string): Promise<void> {
    let problem: string | undefined;
    try {
      await this.agents.send(candidate.agentId, `[assembly line] ${candidate.id} (branch ${candidate.branch}, worktree ${candidate.worktree})\n\n${text}`);
    } catch (error) {
      problem = String((error as Error).message).slice(0, 160);
    }
    const current = this.store.get(candidate.id);
    if (current?.run === candidate.run && current.untold !== problem) {
      current.untold = problem;
      this.store.save(current);
    }
  }

  // --- review ---------------------------------------------------------------------------------

  private async review(candidate: Candidate, project: ProjectConfig, baseRef: string, cwd: string): Promise<Review> {
    const named = project.review ? project.review.provider : undefined;
    const family = candidate.agentProvider.split("/")[0];
    const configured = named || this.config.reviewers[family] || this.config.reviewers.default;
    const chosen = chooseReviewer(candidate.agentProvider, named, this.config.reviewers, configured ? [] : (await this.agents.providers?.()) ?? []);
    const round = candidate.round;
    if (!chosen) {
      return {
        round, provider: "none", verdict: "unavailable", findings: [],
        summary: "No reviewer could be chosen: the project and the config name none, and Paseo reported no available provider. The candidate went on without a review.",
      };
    }
    const diff = await gitOut(cwd, "diff", `${baseRef}...${candidate.commit}`);
    const stat = await gitOut(cwd, "diff", "--stat", `${baseRef}...${candidate.commit}`);
    const prompt = [
      `You are the independent reviewer of a change another agent made in this repository (project ${candidate.project}).`,
      `You did not write it. Do not edit, create or delete any file, and do not commit: only read and report.`,
      `Reading files and read-only commands (git, grep, ls) are fine. Do not run tests, builds or the program: nobody is`,
      `there to approve them, any request for approval is refused automatically, and the line runs the checks and the build itself.`,
      ``,
      `What was asked for and what the author says they did:`,
      candidate.summary,
      ``,
      project.review && project.review.focus ? `The project asks reviewers to look especially at: ${project.review.focus}\n` : ``,
      `The change is commit ${candidate.commit} compared with ${baseRef}. You are in a clean checkout of the submitted revision.`,
      ``,
      `Changed files:\n${stat}`,
      ``,
      diff.length > DIFF_LIMIT
        ? `The diff is long; this is its start. Read the changed files for the rest.\n\n${diff.slice(0, DIFF_LIMIT)}`
        : `The diff:\n\n${diff}`,
      ``,
      `Judge whether the change does what was asked, and look for bugs, broken behaviour and anything the owner would be surprised by.`,
      `Scale the review to the change; do not ask for unrelated improvements. "high" means it must be fixed before the owner tries it.`,
      ``,
      `Write the human summary in brief, concrete observations and keep findings precise, one finding per entry.`,
      ...(this.config.writingStyle ? [this.config.writingStyle] : []),
      `End your reply with exactly one JSON object in a \`\`\`json block, and nothing after it:`,
      `{"verdict": "pass" | "changes", "summary": "two or three sentences", "findings": [{"severity": "high" | "medium" | "low", "where": "file:line", "text": "what is wrong and why"}]}`,
      `Use "changes" only when there is at least one high finding.`,
    ].join("\n");
    const result = await this.heavy(candidate, "reviews", () => this.agents.review({
      cwd: cwd, provider: chosen, mode: this.config.reviewerModes[chosen.split("/")[0]],
      title: `Review: ${candidate.title}`.slice(0, 80), prompt, timeoutMs: this.config.reviewTimeoutMinutes * 60000,
    }));
    const parsed = result.text ? parseReview(result.text) : null;
    if (!parsed) {
      return {
        round, provider: chosen, verdict: "unavailable", findings: [],
        summary: `No usable review came back${result.error ? `: ${result.error}` : ""}. The candidate went on without one.`,
      };
    }
    // A reviewer must not have touched the worktree.
    const dirty = await gitOut(cwd, "status", "--porcelain");
    const head = await gitOut(cwd, "rev-parse", "HEAD");
    if (dirty !== "" || head !== candidate.commit) {
      parsed.summary += " (Note: the worktree changed during the review; look before you accept.)";
    }
    return { round, provider: chosen, ...parsed };
  }

  // --- the owner's decisions ------------------------------------------------------------------

  act(id: string, action: string, text = "", files: string[] = [], revision?: string, marks: Mark[] = [], images?: { data: string; mimeType: string }[], expected?: { round: number; lastFeedback: string; valid?: () => boolean; agentId?: string; run?: number; project?: string }, intent: Intent = "change"): Promise<Outcome> {
    return this.decideLocked(id, async () => {
      const candidate = this.store.get(id);
      if (expected && (!candidate ||
          (expected.valid && (!expected.valid() || candidate.stage !== "ready" ||
            candidate.agentId !== expected.agentId || candidate.run !== expected.run ||
            candidate.project !== expected.project)) ||
          candidate.commit !== revision || candidate.round !== expected.round ||
          (candidate.feedback?.at(-1)?.at ?? "") !== expected.lastFeedback)) return { ok: false, message: closedTrial };
      if (revision && candidate?.commit !== revision &&
          !(action === "feedback" && candidate?.replaces === revision))
        return { ok: false, message: notice("trial-revision-changed", "I left the trial record as it was.", "The card has moved past this revision.", "Open the current card and tell the agent which revision you tried.") };
      if (action === "keep") {
        if (!candidate || !expected || !text.trim() || text.length > 4000 || files.length || marks.length || images?.length)
          return { ok: false, message: ["Things left as they were", "I kept the draft.", "Each memo holds one text note of up to 4,000 characters.", "Choose the words to keep.", "later-text-only"].join("\n\n") };
        keep(this.config.data, candidate, text.trim());
        return { ok: true, message: "Saved to memos." };
      }
      return this.decide(id, action, text, files, revision, marks, images, intent);
    });
  }

  settleFeedback(id: string, token: string, delivered: boolean): Promise<Outcome> {
    return this.decideLocked(id, async () => {
      const candidate = this.store.get(id);
      const pending = candidate?.pendingFeedback;
      if (!candidate || !pending || pending.token !== token) return {
        ok: false, message: ["Things left as they were", "I kept the feedback records as they were.",
          "The supplied receipt does not match the unresolved send.",
          `Check ${id} with wayfinder show ${id} --json.`, "feedback-receipt-changed"].join("\n\n"),
      };
      if (!delivered) removeUnsentFeedbackFiles(this.config.data, id, pending.attachments ?? []);
      delete candidate.pendingFeedback;
      if (delivered && !pending.historical) this.recordFeedback(candidate, pending.target);
      else this.store.save(candidate);
      return { ok: true, message: delivered ? "Delivery recorded." : "The draft can be sent again." };
    });
  }

  private recordFeedback(candidate: Candidate, record: FeedbackRecord): void {
    candidate.feedback = [...(candidate.feedback ?? []), record].slice(-50);
    if ((record.intent ?? "change") === "change" && candidate.round === record.round && candidate.commit === record.commit && !TERMINAL.has(candidate.stage)) {
      candidate.run += 1;
      this.store.move(candidate, "working", "feedback");
    } else {
      this.store.save(candidate);
    }
  }

  private pendingFeedback(candidate: Candidate): Outcome {
    const pending = candidate.pendingFeedback!;
    return {
      ok: false, message: ["Things that did not answer",
        `I kept the feedback for ${candidate.id} at round ${pending.target.round}.`,
        `Delivery to agent ${pending.agentId} is unconfirmed. Receipt ${pending.token}.`,
        `Open the agent conversation, then use wayfinder feedback-recover ${candidate.id} ${pending.token} delivered|unsent.`,
        "feedback-delivery-unconfirmed"].join("\n\n"),
    };
  }

  live(request: LiveRequest): Promise<LiveResult> {
    const { id, revision, round, item, side } = request.target;
    return this.decideLocked(id, async () => {
      const candidate = this.store.get(id);
      const url = hostedLiveProof(candidate?.trial?.items[item - 1], side);
      const file = url && this.downloads?.fileOf(url);
      const unavailable = (cause: string) => ({ ok: false, message: notice("live-proof-unavailable",
        "I left the saved proof as it was.", cause, "Open the current proof on its card.") });
      if (!candidate || !permits(candidate.trial?.destinations, "assembly") || candidate.commit !== revision || candidate.round !== round || !file || candidate.stage === "rejected")
        return unavailable("This revision no longer has that live proof.");
      const folder = join(this.config.data, "proofs", id);
      const prefix = join(folder, `live-${round}-${item}-${side}`);
      const pointer = prefix + ".json";
      const saved: SavedCaptures | null = existsSync(pointer) ? JSON.parse(readFileSync(pointer, "utf8")) : null;
      if (request.action !== "capture") {
        const size = statSync(file).size;
        if (!size || size > MAX_LIVE_HTML) return unavailable("The web build is empty or exceeds 64 MiB.");
        const fileKey = createHash("sha256").update(url!).digest("hex");
        if (request.action === "open") {
          const html = size <= LIVE_CHUNK ? readFileSync(file, "utf8") : undefined;
          let header = html;
          if (!header) {
            const fd = openSync(file, "r");
            try {
              const bytes = Buffer.alloc(180000);
              const length = readSync(fd, bytes, 0, bytes.length, 0);
              header = bytes.toString("utf8", 0, length);
            } finally { closeSync(fd); }
          }
          const poster = /<meta name="assembly-poster" content="(data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]*)">/.exec(header.slice(0, 180000))?.[1];
          return { ok: true, message: "", html, poster, size, fileKey, frame: saved?.frame, frames: saved ? [...(saved.history ?? []).map(f => f.frame), saved.frame] : [] };
        }
        if (request.fileKey !== fileKey || request.offset >= size || request.offset % LIVE_CHUNK !== 0)
          return unavailable("The requested section does not belong to this build.");
        const buffer = Buffer.alloc(Math.min(LIVE_CHUNK, size - request.offset));
        const fd = openSync(file, "r");
        try {
          const length = readSync(fd, buffer, 0, buffer.length, request.offset);
          if (length !== buffer.length) return unavailable("The build changed while it was being read.");
          return { ok: true, message: "", data: buffer.toString("base64") };
        } finally { closeSync(fd); }
      }
      if (!actionsFor(candidate).includes("feedback") || request.previous !== saved?.frame)
        return unavailable("The proof was closed or another capture was saved.");
      const history = saved?.history?.slice() ?? [];
      if (request.preserve && saved) history.push({ frame: saved.frame, changes: saved.changes, before: saved.before });
      if (history.length >= 32) return unavailable("This proof already contains 32 captured views.");
      const validPng = (encoded: string) => {
        const png = Buffer.from(encoded, "base64");
        if (encoded.length > MAX_FRAME_BASE64 || png.length < 33 || png.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
          png.toString("ascii", 12, 16) !== "IHDR" || ![16, 20].every(offset => png.readUInt32BE(offset) > 0 && png.readUInt32BE(offset) <= 2048))
          return null;
        return png;
      };
      const png = validPng(request.png), before = request.before ? validPng(request.before) : null;
      if (!png || (request.before && !before)) return unavailable("The captured image exceeds the supported PNG size or dimensions.");
      mkdirSync(folder, { recursive: true });
      const frame = randomUUID();
      writeFileSync(prefix + "-" + frame + ".png", png);
      if (before) writeFileSync(prefix + "-" + frame + "-before.png", before);
      try {
        const media = new Media(this.config.data);
        await media.markupImage(prefix + "-" + frame + ".png");
        if (before) await media.markupImage(prefix + "-" + frame + "-before.png");
      } catch {
        rmSync(prefix + "-" + frame + ".png", { force: true });
        rmSync(prefix + "-" + frame + "-before.png", { force: true });
        return unavailable("The host could not decode the captured picture.");
      }
      writeFileSync(pointer + ".tmp", JSON.stringify({ frame, changes: request.changes, before: !!before, history }));
      renameSync(pointer + ".tmp", pointer);
      if (saved && !request.preserve) {
        rmSync(prefix + "-" + saved.frame + "-before.png", { force: true });
        rmSync(prefix + "-" + saved.frame + ".png", { force: true });
        rmSync(join(folder, `markup-${round}-${item}-${side}-${saved.frame}.json`), { force: true });
      }
      return { ok: true, message: "Captured.", frame, frames: [...history.map(f => f.frame), frame] };
    });
  }

  /** Markup uses the same decision lock and recipient as feedback from the card. */
  markup(input: MarkupRequest, media: Media): Promise<MarkupResult> {
    // One round identity for the entire set. Old clients still send one target.
    const selected = input.action === "sendSavedBatch" ? input.captures : [];
    const unavailable = () => ({ok:false, message:[
      "Things left as they were", "I kept the saved marks and sent nothing.",
      "The selection does not match the marks available in this round.",
      "Choose the marks again on the current card.", markupChangedCode
    ].join("\n\n")});
    if (input.action === "sendSavedBatch" && (!selected.length || selected.length > MAX_MARKS || new Set(selected).size !== selected.length))
      return Promise.resolve(unavailable());
    const request = input.action === "sendSavedBatch" ? {
      ...input, action: "sendSaved" as const,
      target: { ...input.target, item: 0, side: "proof", capture: selected[0], frame: undefined } as const,
    } : input;
    const { id, revision, round, item, side } = request.target;
    return this.decideLocked(id, async () => {
      const candidate = this.store.get(id);
      if (input.action === "sendSavedBatch" && input.lastFeedback !== undefined &&
          (candidate?.feedback?.at(-1)?.at ?? "") !== input.lastFeedback) return unavailable();
      const trialItem = candidate?.trial?.items[item - 1];
      const url = hostedProofImage(trialItem, side);
      const frame = request.target.frame;
      const folder = join(this.config.data, "proofs", id);
      const prefix = join(folder, `live-${round}-${item}-${side}`);
      const latest = frame && hostedLiveProof(trialItem, side) && existsSync(prefix + ".json")
        ? JSON.parse(readFileSync(prefix + ".json", "utf8")) as SavedCaptures : null;
      const snapshot = latest?.frame === frame ? latest : latest?.history?.find(old => old.frame === frame);
      const capture = request.target.capture;
      const active = candidate?.commit === revision && candidate.round === round && actionsFor(candidate).includes("feedback");
      const native = candidate && item === 0 && side === "proof" && capture && (active || request.action === "load")
        ? nativeCapture(nativeMarksDir(this.config.data, id, revision, round), capture, revision, round, candidate.project) : null;
      // Submission replaces the proof folder. A captured frame and its owner's edits belong to their original round.
      const draftFolder = native ? join(this.config.data, "native-drafts", id, revision, String(round)) : folder;
      let proof = url ? this.downloads?.fileOf(url) : null;
      if (frame) proof = snapshot ? prefix + "-" + frame + ".png" : null;
      const imagePath = (image: Buffer) => join(draftFolder, createHash("sha256").update(image).digest("hex") + ".png");
      if (native) proof = imagePath(native.image);
      if (!candidate || !proof || (!native && (!trialItem || !active)) || (!active && request.action !== "load")) {
        return { ok: false, message: notice(markupChangedCode, "I left the trial record as it was.",
          "This proof is no longer taking markup.", "Open the current proof on the workshop card.") };
      }
      const draftFile = native ? join(draftFolder, capture + ".json") : join(folder, `markup-${round}-${item}-${side}${frame ? "-" + frame : ""}.json`);
      let saved = false;
      try {
        const cacheImage = (proof: string, image: Buffer) => {
          if (existsSync(proof)) return;
          mkdirSync(draftFolder, { recursive: true, mode: 0o700 });
          const staging = proof + "." + randomUUID();
          try {
            writeFileSync(staging, image, {mode: 0o600});
            renameSync(staging, proof);
          } finally { rmSync(staging, {force:true}); }
        }
        if (native) cacheImage(proof, native.image);
        const destination = transcriptionDestination(this.config);
        if (request.action === "transcribe") {
          const problem = (cause: string) => ({ ok: false, message: notice("proof-transcription-unavailable",
            "Your recording stays in the editor.", cause, "Type the comment or retry transcription.") });
          if (!destination || destination !== request.destination) return problem("The selected transcription destination is unavailable.");
          const dir = mkdtempSync(join(tmpdir(), "assembly-voice-"));
          try {
            const file = join(dir, "take." + request.format);
            writeFileSync(file, Buffer.from(request.audio, "base64"), { mode: 0o600 });
            const heard = await transcribe(this.config, file);
            return heard.text ? { ok: true, message: "", transcript: heard.text } : problem(heard.problem || "The recording produced no words.");
          } finally { rmSync(dir, { recursive: true, force: true }); }
        }
        const savedDraft = (draftFile: string, capture: string | undefined, native: ReturnType<typeof nativeCapture>): MarkupDraft => {
          if (existsSync(draftFile)) return JSON.parse(readFileSync(draftFile, "utf8"));
          if (!native || !capture) return {marks:[], note:""};
          const files = nativeAttachments(nativeMarksDir(this.config.data, id, revision, round), capture);
          return {marks:[{kind:"comment", at:{x:native.x, y:native.y}, text:native.note, color:"#ffd579"}],
            note:native.remainder, ...(files.length ? {files} : {})};
        };
        if (request.action === "load") {
          const draft = savedDraft(draftFile, capture, native);
          const image = loadMarkupImage(await media.markupImage(proof));
          return { ok: true, message: "", draft, image, destination };
        }
        const fromCard = request.action === "sendSaved";
        if (fromCard && !native) return {ok:false, message:notice(markupChangedCode, "Nothing was sent.", "This item has no native capture.", "Choose a saved mark on the current card.")};
        const draft = fromCard ? savedDraft(draftFile, capture, native) : request.draft;
        const parts = [{draft, draftFile, proof, capture}];
        const attachments = fromCard ? [...request.files] : [];
        let bytes = attachments.reduce((n,f) => n + Buffer.byteLength(f.base64, "base64"), 0);
        // Read only explicitly named captures, under the decision lock. Reject the whole
        // set if any member is stale, invalid, or pushes the combined files over budget.
        for (let i = 0; i < Math.max(1, selected.length); i++) {
          if (i > 0) {
            const key = selected[i];
            const extra = nativeCapture(nativeMarksDir(this.config.data, id, revision, round), key, revision, round, candidate.project);
            if (!extra) return unavailable();
            const file = join(draftFolder, key + ".json");
            const path = imagePath(extra.image);
            cacheImage(path, extra.image);
            parts.push({draft: savedDraft(file, key, extra), draftFile:file, proof:path, capture:key});
          }
          for (const file of parts[i].draft.files ?? []) {
            bytes += Buffer.byteLength(file.base64, "base64");
            attachments.push(selected.length > 1 ? {...file, name:`mark-${i+1}-${basename(file.name)}`} : file);
          }
          if (attachments.length > MAX_FEEDBACK_FILES || bytes > MAX_FEEDBACK_BYTES)
            return { ok: false, message: [
              "Things left as they were", "I kept your feedback and sent nothing.",
              "The combined attachments exceed eight files or 8 MiB.",
              "Remove a file or a saved mark and try again.", "feedback-file-limit"
            ].join("\n\n") };
        }
        if (request.action === "send" && !frame && !native && !draft.marks.length && !draft.note.trim() && !draft.files?.length)
          return { ok: false, message: notice("markup-empty", "I sent nothing.",
            "The proof has no new marks or comment.", "Add a mark or comment and send it from the card.") };
        if (!fromCard) {
          mkdirSync(draftFolder, { recursive: true });
          const staging = `${draftFile}.${randomUUID()}.tmp`;
          try {
            writeFileSync(staging, JSON.stringify(draft), { mode: 0o600 });
            renameSync(staging, draftFile);
          } finally {
            rmSync(staging, { force: true });
          }
          saved = true;
        }
        if (request.action === "save") return { ok: true, message: "Draft saved." };

        const attached = join(this.config.data, "feedback", id);
        mkdirSync(attached, { recursive: true });
        const feedbackDir = (frame || native || draft.marks.length) ? mkdtempSync(join(attached, "markup-")) : null;
        let delivered = false;
        let retainFiles = false;
        try {
          const sections = fromCard ? [request.text.trim()] : [];
          const files: string[] = [];
          const images: {data:string; mimeType:string}[] = [];
          for (const [index, {draft, proof, capture}] of parts.entries()) {
            const tag = parts.length > 1 ? `mark-${index+1}-` : "";
            const partFiles = feedbackDir && draft.marks.length ? [await renderMarkup(await media.markupImage(proof), feedbackDir,
              native ? tag + "native-markup.png" : `item-${item}-${side}-markup.png`, draft.marks)] : [];
            if ((frame || native) && feedbackDir && !partFiles.length) {
              partFiles.push(join(feedbackDir, native ? tag + "native-capture.png" : "live-proof.png"));
              copyFileSync(await media.markupImage(proof), partFiles[0]);
            }
            if (feedbackDir) rmSync(join(feedbackDir, "markup-layer.svg"), { force: true });
            const imageName = side === "before" ? "before" : trialItem?.before ? "after" : "proof";
            const textOnImage = draft.marks.flatMap((mark) => mark.kind === "text" ? [mark.text] : []);
            const comments = draft.marks.filter((mark) => mark.kind === "comment").map((mark, index) => `${index + 1}. ${mark.subject ? mark.subject + " — " : ""}${mark.text}`);
            sections.push([native ? `${tag}Native capture · ${revision.slice(0,7)} · round ${round} · ${capture}` : `Markup on item ${item} · ${trialItem!.title} (${frame ? "live capture" : imageName}).`, snapshot?.changes ?? "", draft.note.trim(),
              textOnImage.length ? `Text on the image\n${textOnImage.join("\n")}` : "",
              comments.length ? `Pinned comments\n${comments.join("\n")}` : ""].filter(Boolean).join("\n\n"));
            if (frame && snapshot?.before && feedbackDir) {
              const before = join(feedbackDir, "before-adjustment.png");
              copyFileSync(await media.markupImage(prefix + "-" + frame + "-before.png"), before);
              partFiles.unshift(before);
            }
            for (const file of partFiles) {
              const result = await media.image(file);
              images.push({ data: result.base64, mimeType: result.mime });
            }
            if (feedbackDir) {
              const pins = draft.marks.filter(mark => mark.kind === "comment");
              pins.forEach((pin, index) => {
                if (!pin.take || !pin.includeAudio) return;
                const audio = join(feedbackDir, `${tag}pin-${index + 1}.${pin.take.format}`);
                writeFileSync(audio, Buffer.from(pin.take.audio, "base64"), { mode: 0o600 });
                partFiles.push(audio);
              });
            }
            files.push(...partFiles);
          }
          const words = sections.filter(Boolean).join("\n\n");
          const send = (extra: string[]) => this.decide(id, "feedback", words, [...files, ...extra], revision, fromCard ? request.verdicts : [], images.length ? images : undefined, request.intent);
          const outcome = attachments.length
            ? await this.downloads!.withFeedbackFiles(id, attachments.map(file =>
                new File([Buffer.from(file.base64, "base64")], file.name, { type: file.mime })), send)
            : await send([]);
          delivered = outcome.ok;
          retainFiles = outcome.retainFeedbackFiles === true;
          if (delivered && (request.intent ?? "change") === "change") for (const {draftFile} of parts) {
            try { rmSync(draftFile, { force: true }); }
            catch (error) { console.error("assembly markup draft cleanup:", error); }
          }
          return delivered ? { ok: true, message: "Markup sent to the agent." } : outcome;
        } finally {
          if (feedbackDir && !delivered && !retainFiles) rmSync(feedbackDir, { recursive: true, force: true });
        }
      } catch (error) {
        console.error("assembly markup:", error);
        return { ok: false, message: notice("markup-unavailable",
          saved ? "I saved your markup draft on the host." : "The draft remains as it was.",
          "The workshop host could not confirm the markup request.", "Open the proof on the workshop card to check the draft.") };
      }
    });
  }

  private decideLocked<T extends Outcome>(id: string, action: () => Promise<T>): Promise<T | Outcome> {
    const previous = this.busy.get(id) ?? Promise.resolve();
    const next = previous.then(async () => {
      const release = this.store.lock(id);
      if (!release) return { ok: false, message: "Another decision on this candidate is in progress. Try again in a moment." };
      try { return await action(); }
      finally { release(); }
    }).catch((error) => ({ ok: false, message: String((error as Error).message ?? error) }));
    this.busy.set(id, next);
    return next.finally(() => {
      if (this.busy.get(id) === next) this.busy.delete(id);
    });
  }

  private async decide(id: string, action: string, text: string, files: string[] = [], revision?: string, marks: Mark[] = [],
    images?: { data: string; mimeType: string }[], intent: Intent = "change"): Promise<Outcome> {
    const candidate = this.store.get(id);
    if (!candidate) return { ok: false, message: "That candidate is not known." };
    if (!actionsFor(candidate).includes(action)) {
      if (action === "accept" && candidate.stage === "deployed") {
        return { ok: true, message: `Already accepted: ${candidate.deployed?.commit.slice(0, 7)} is deployed. Nothing was built.` };
      }
      return { ok: false, message: `"${action}" is not possible while the candidate is ${stageLabel(candidate)}.` };
    }
    switch (action) {
      case "feedback": {
        if (candidate.pendingFeedback) return this.pendingFeedback(candidate);
        const count = candidate.trial?.items.length ?? 0;
        const kept = marks.filter((mark) => Number.isInteger(mark.item) && mark.item >= 1 && mark.item <= count && (mark.verdict === "works" || mark.verdict === "fails"))
          .map((mark) => ({ item: mark.item, verdict: mark.verdict, ...(mark.note?.trim() ? { note: mark.note.trim().slice(0, 4000) } : {}) }));
        if (kept.length !== marks.length) return { ok: false, message: notice("marks-unknown", "Nothing was sent to the agent.", `This card has ${count} thing(s) to try, and a mark named another or had no verdict.`, "Mark items by their number on the card, as works or fails.") };
        if (!text.trim() && !files.length && !kept.length) return { ok: false, message: "Write the feedback, mark an item or attach a file first." };
        const marked = marksForAgent(candidate.trial, kept);
        const said = [text.trim() ? `says:\n\n${text.trim()}` : kept.length ? "marked the things to try." : "sent files without a note.", marked].filter(Boolean).join("\n\n");
        const attached = files.length
          ? `\n\nThe owner attached ${files.length === 1 ? "this file" : "these files"} (on the assembly host; read images directly, use ffmpeg for video or audio):\n${files.map((file) => `- ${file}`).join("\n")}`
          : "";
        const tested = revision ?? candidate.commit;
        if (tested !== candidate.commit && kept.length) {
          return { ok: false, message: notice("marks-earlier-revision", "Nothing was sent to the agent.", "The marks name the things to try on the current revision, and this feedback is for an earlier one.", "Send words for the earlier revision, or mark the current card.") };
        }
        const recipientProblem = await this.agents.feedbackRecipientProblem?.(candidate.agentId).catch(() => "Paseo did not answer the recipient check.");
        if (recipientProblem) return { ok: false, message: [
          "Things left as they were", `I did not send feedback for ${id}.`, recipientProblem,
          "Check the candidate’s agent session, then send the draft again.", "feedback-recipient-unavailable",
        ].join("\n\n") };
        const historical = tested !== candidate.commit;
        const prompt = historical
          ? `[assembly line] Feedback for ${candidate.id} at ${tested}, before revision ${candidate.commit}, in ${candidate.worktree}:\n\nThe owner ${said}${attached}${intent === "change" ? "" : "\n\n" + instruction(intent, candidate)}`
          : `[assembly line] The owner tried candidate ${candidate.id} at ${tested} and ${said}${attached}\n\n` +
            instruction(intent, candidate);
        const record: FeedbackRecord = { agentId: candidate.agentId, intent, round: candidate.round, commit: tested, at: new Date().toISOString(), text: text.trim(), marks: kept, files: files.length };
        const token = this.agents.recordFeedbackAttempt ? randomUUID() : undefined;
        if (token) {
          candidate.pendingFeedback = { token, agentId: candidate.agentId, target: record, historical, attachments: files };
          this.store.save(candidate, false);
        }
        try {
          await this.agents.send(candidate.agentId, token ? `${prompt}\n\nFeedback receipt ${token}` : prompt, images);
        } catch (error) {
          if (!token) throw error;
          return { ...this.pendingFeedback(candidate), retainFeedbackFiles: true };
        }
        delete candidate.pendingFeedback;
        if (!historical) this.recordFeedback(candidate, record);
        else if (token) this.store.save(candidate, false);
        return { ok: true, message: historical ? "Sent feedback for the earlier revision." : "Sent to the agent." };
      }
      case "resolve":
        await this.agents.send(candidate.agentId, `[assembly line] Entire confirmed a conflict between ${candidate.branch} and ${candidate.base} for ${candidate.commit}. Resolve the conflict in ${candidate.worktree}, then submit the revised commit from that worktree.`);
        candidate.run++;
        this.store.move(candidate, "working", "resolve-requested");
        return { ok: true, message: "Sent to the agent. The revised commit will come back for trial." };
      case "file":
        return this.finishAccept(candidate, candidate.deployed!.commit);
      case "cleared":
        delete candidate.build!.leftover;
        if (this.occupant(candidate.project) === candidate.id) this.vacate(candidate.project);
        this.store.save(candidate);
        this.prune();
        return { ok: true, message: "Noted: the trial installation is gone." };
      case "repair":
        return this.repair(candidate);
      case "retry":
        candidate.run += 1;
        this.store.move(candidate, "submitted", "rerun");
        this.start(candidate.id, candidate.run, "checks");
        return { ok: true, message: "Running again." };
      case "rebuild":
        candidate.run += 1;
        this.store.move(candidate, "submitted", "rebuild");
        this.start(candidate.id, candidate.run, "build");
        return { ok: true, message: "Building again." };
      case "reject":
        return this.reject(candidate);
      case "accept":
        return this.acceptJoined(candidate);
      default:
        return { ok: false, message: `Unknown action ${action}.` };
    }
  }

  /**
   * The open candidates that make up one change with this one: those it names in its trial's "with", and
   * those that name it. A ref is a candidate id or "project:branch".
   */
  joined(candidate: Candidate): { found: Candidate[]; missing: string[] } {
    const all = this.store.list();
    const live = all.filter((other) => other.id !== candidate.id && !TERMINAL.has(other.stage));
    const names = (c: Candidate, ref: string) => ref === c.id || ref === `${c.project}:${c.branch}`;
    const found = new Map<string, Candidate>();
    const missing: string[] = [];
    for (const ref of candidate.trial?.with ?? []) {
      const match = live.find((other) => names(other, ref)) ?? all.find((other) => other.id !== candidate.id && names(other, ref));
      if (match) found.set(match.id, match);
      else missing.push(ref);
    }
    for (const other of live) if ((other.trial?.with ?? []).some((ref) => names(candidate, ref))) found.set(other.id, other);
    return { found: [...found.values()], missing };
  }

  /** Accept a candidate and every candidate joined to it, or none of them when one of them is not ready. */
  private async acceptJoined(candidate: Candidate): Promise<Outcome> {
    const { found, missing } = this.joined(candidate);
    if (!found.length && !missing.length) return this.accept(candidate);
    const waiting = found.filter((other) => other.stage !== "deployed" && !(actionsFor(other).includes("accept") && other.stage === "ready"));
    if (missing.length || waiting.length) {
      const names = [...missing.map((ref) => `${ref} (not found)`), ...waiting.map((other) => `${other.id} (${stageLabel(other)})`)];
      return { ok: false, message: notice("joined-not-ready", "Nothing was merged.",
        `This change is joined with ${names.join(", ")}, and they are accepted together.`,
        "Accept when every joined candidate is ready for trial, or reject the one that should not go ahead.") };
    }
    // A candidate that merged but whose installation or filing stopped is accepted all the same: the rest
    // still merge, and the message says what each still needs.
    const landed = (id: string) => this.store.get(id)?.stage === "deployed";
    const unfinished: string[] = [];
    const note = (id: string) => {
      const event = this.store.get(id)?.event.code;
      unfinished.push(`${id} (${event === "merged-not-installed" ? "not installed; choose Install accepted version"
        : event === "merged-build-failed" ? "its build failed; choose Retry filing" : "see its card"})`);
    };
    const first = await this.accept(candidate);
    if (!first.ok && !landed(candidate.id)) return first;
    if (!first.ok) note(candidate.id);
    const done = [candidate.id];
    for (const other of found.filter((one) => one.stage !== "deployed")) {
      const release = this.store.lock(other.id);
      const outcome = release ? await this.accept(this.store.get(other.id)!).finally(release) : { ok: false, message: "Another decision on it is in progress." };
      if (!outcome.ok && !landed(other.id)) {
        return { ok: false, message: notice("joined-half-accepted", `Accepted ${done.join(", ")}. ${other.id} was not merged.`,
          `${other.id} said: ${outcome.message.split("\n\n")[0]}`, `Open ${other.id} and accept it once its card allows, or ask its agent to put it right.`) };
      }
      if (!outcome.ok) note(other.id);
      done.push(other.id);
    }
    if (unfinished.length) {
      return { ok: false, message: notice("joined-not-finished", `Merged ${done.join(", ")}.`,
        `Not finished after the merge: ${unfinished.join("; ")}.`, "Open each of those cards and take the step it names.") };
    }
    return { ok: true, message: `${first.message} Accepted with it: ${done.slice(1).join(", ")}.` };
  }

  private async reject(candidate: Candidate): Promise<Outcome> {
    candidate.run += 1;
    const notes: string[] = [];
    if (candidate.remote === "entire" && candidate.trail?.binding) {
      const closed = await this.entire.closeTrail(candidate.worktree, candidate.branch, candidate.trail?.binding);
      if (!closed.ok) notes.push(`the trail could not be closed: ${closed.notes}`);
    }
    const build = candidate.build;
    if (build?.kind === "deck" && build.command && build.previous && this.deck.current(build.command) === build.version) {
      const back = await this.deck.use(build.command, build.previous);
      if (!back.ok) notes.push(`could not go back to ${build.previous}: ${back.notes}`);
    } else if (build?.kind === "deck" && build.command && build.version && build.previous === null) {
      // The command's first trial: there is nothing to go back to, so it is left with nothing selected.
      this.deck.unselect(build.command, build.version);
    }
    const left = await this.removeTrial(candidate);
    if (build?.kind !== "deck") this.dropBuild(candidate);
    this.store.move(candidate, "rejected", "rejected", notes.length ? `${notes.join("; ")}.` : undefined);
    this.prune();
    const done = `Rejected.${notes.length ? ` ${notes.join("; ")}.` : ""} The branch and worktree are left as they are.`;
    return { ok: true, message: left ? leftoverNotice(done, left) : done };
  }

  private async landed(candidate: Candidate): Promise<string | null> {
    const cwd = candidate.checkout;
    const baseRef = `refs/remotes/origin/${candidate.base}`;
    await gitOut(cwd, "fetch", "--quiet", "origin", `+refs/heads/${candidate.base}:${baseRef}`);
    const head = await gitOut(cwd, "rev-parse", baseRef);
    if (gitOk(cwd, "merge-base", "--is-ancestor", candidate.commit, head)) return head;
    // A squash can change the commit ID while preserving the complete reviewed tree.
    const tree = await gitOut(cwd, "rev-parse", `${candidate.commit}^{tree}`);
    const baseTree = await gitOut(cwd, "rev-parse", `${head}^{tree}`);
    if (tree === baseTree) return head;
    // With unrelated changes on the base, a clean virtual merge must add no files or edits.
    const comparison = await git(cwd, "merge-tree", "--write-tree", head, candidate.commit);
    return comparison.code === 0 && comparison.out === baseTree ? head : null;
  }

  private async repair(candidate: Candidate): Promise<Outcome> {
    const landed = await this.landed(candidate);
    if (landed) return this.finishAccept(candidate, landed);
    const made = await this.entire.ensureTrail(candidate.worktree, candidate.branch, candidate.base,
      candidate.title, trailBody(candidate), candidate.commit);
    if (!made.ok || !made.binding) {
      this.store.move(candidate, "ready", "repair-needed", made.notes);
      return { ok: false, message: made.notes === "The working branch moved after review."
        ? "The branch moved. Ask the agent to submit the new revision for review and trial."
        : "The trial is saved. Submission repair could not finish. See details." };
    }
    candidate.trail = { created: true, binding: made.binding };
    this.store.move(candidate, "ready", "repaired");
    return { ok: true, message: "Submission repaired. You can accept this tested build." };
  }

  private async acceptOnGitHub(candidate: Candidate, repo: string): Promise<Outcome> {
    const cwd = candidate.checkout;
    const base = `refs/remotes/origin/${candidate.base}`;
    const fetch = () => git(cwd, "fetch", "--quiet", "origin", `+refs/heads/${candidate.base}:${base}`);
    const contains = (sha: string) => gitOk(cwd, "merge-base", "--is-ancestor", sha, base);
    if ((await fetch()).code !== 0) return { ok: false, message: notice("github-base-unavailable",
      "I left the candidate open.", `I could not fetch ${candidate.base} from GitHub.`, "Choose Accept when GitHub answers.") };
    if (contains(candidate.commit)) return this.finishAccept(candidate, await gitOut(cwd, "rev-parse", base));

    const change = { repo, branch: candidate.branch, base: candidate.base, commit: candidate.commit };
    if (candidate.event.code === "github-review") {
      const landed = await landedGitHubChange(cwd, change);
      if (landed && contains(landed)) return this.finishAccept(candidate, landed);
    }
    const head = await git(cwd, "ls-remote", "origin", `refs/heads/${candidate.branch}`);
    if (head.code !== 0) return { ok: false, message: notice("github-head-unavailable",
      "I left the candidate open.", "GitHub did not return the head of the submitted branch.", "Choose Accept when GitHub answers.") };
    if (head.out.split(/\s/)[0] !== candidate.commit) return { ok: false, message: notice("github-head-changed",
      "I left the candidate open.", `The published branch does not point to ${candidate.commit.slice(0, 7)}.`,
      "Check the pull request and submit the current revision for review if the branch has moved.") };

    const compare = `https://github.com/${repo}/compare/${encodeURIComponent(candidate.base)}...${encodeURIComponent(candidate.branch)}`;
    // Persist the handoff before any remote write so a retry can recognize a landed squash.
    this.store.move(candidate, "ready", "github-review", compare);
    const result = await mergeGitHubChange(cwd, change, candidate.title, trailBody(candidate));
    if (result.merged && (await fetch()).code === 0 && contains(result.merged))
      return this.finishAccept(candidate, result.merged);

    const url = result.pull ? `https://github.com/${repo}/pull/${result.pull}` : compare;
    this.store.move(candidate, "ready", "github-review", url);
    return { ok: false, message: result.merged
      ? notice("github-merge-unverified", "I kept the candidate open.", "GitHub reported a merge that I could not verify on the base branch.", "Choose Accept again to verify the merge.")
      : notice("github-review", "I kept the candidate open.", "GitHub did not confirm a merge of the reviewed revision.", `Check the pull request at ${url}, then choose Accept again.`) };
  }

  /** Project a dependency from the locally known base. Accept still refreshes under its lock. */
  async dependency(candidate: Candidate): Promise<{ id: string; revision: string; state: "pending" | "unverified" | "diverged" } | undefined> {
    if (!candidate.after) return;
    const { id, commit } = candidate.after;
    const result = (state: "pending" | "unverified" | "diverged") => ({ id, revision: commit, state });
    const base = candidate.remote === "local" ? candidate.base : `origin/${candidate.base}`;
    const check = (...args: string[]) => run("git", ["-C", candidate.checkout, ...args], { timeoutMs: 3000, keep: 1000 });
    const onBase = await check("merge-base", "--is-ancestor", commit, base);
    if (onBase.code === 0) return;
    const parent = this.store.get(id);
    if (onBase.code !== 1 || candidate.remote !== "local" || !parent) return result("unverified");
    if (parent.commit === commit && !TERMINAL.has(parent.stage)) return result("pending");
    const included = await check("merge-base", "--is-ancestor", commit, parent.commit);
    if (included.code === 1 || TERMINAL.has(parent.stage)) return result("diverged");
    return result("unverified");
  }

  private async accept(candidate: Candidate): Promise<Outcome> {
    const blocked = checkCommandGuard("git", ["-C", candidate.checkout, "push", "origin", "HEAD:refs/heads/" + candidate.base], undefined)
      ?? checkCommandGuard("git", ["-C", candidate.checkout, "fetch"], undefined)
      ?? checkCommandGuard("git", ["-C", candidate.checkout, "merge"], undefined);
    if (blocked !== null) return { ok: false, message: blocked };
    if (candidate.trialOnly) {
      // A record from the removed trial-only mode: publish its branch as its submission would have, then
      // accept it the way its checkout's origin calls for.
      const remote = await remoteKind(candidate.checkout);
      if (remote !== "local") {
        const pushed = await git(candidate.checkout, "push", "origin", `${candidate.commit}:refs/heads/${candidate.branch}`);
        if (pushed.code !== 0) return { ok: false, message: notice("branch-unpublished", `I left ${candidate.base} and the candidate as they were.`,
          `The branch ${candidate.branch} was never published, and the remote refused it now.`, "Ask the agent to submit this revision again, then accept the new card.") };
      }
      if (remote === "entire") {
        // The removed mode never opened the change on Entire that Accept merges; open it as review would have.
        // The mark stays on the record until the change is saved with it, so a stop in between is resumed by Accept.
        const made = await this.entire.ensureTrail(candidate.worktree, candidate.branch, candidate.base,
          candidate.title, trailBody(candidate), candidate.commit);
        if (!made.ok || !made.binding) return { ok: false, message: notice("entire-change-unopened", `I left ${candidate.base} and the candidate as they were.`,
          "Entire did not open a change for this revision.", "Choose Accept again when Entire answers.") };
        candidate.trail = { created: true, binding: made.binding };
      }
      candidate.remote = remote;
      delete candidate.trialOnly;
      this.store.save(candidate);
    }
    if (candidate.after) {
      const { id, commit } = candidate.after;
      const base = candidate.remote === "local" ? candidate.base : `origin/${candidate.base}`;
      const refreshed = candidate.remote === "local" || (await git(candidate.checkout, "fetch", "--quiet", "origin", candidate.base)).code === 0;
      if (!refreshed) return { ok: false, message: notice("stack-base-unavailable", "I left the candidate open.",
        `I could not fetch ${candidate.base} to check the predecessor.`, "Try Accept again when the remote answers.") };
      if ((await git(candidate.checkout, "merge-base", "--is-ancestor", commit, base)).code !== 0) {
        const message = ["Things left as they were", "I did not merge the candidate.",
          `Its pinned parent ${id} at ${commit.slice(0, 7)} is absent from ${candidate.base}.`,
          "Open the parent trial to check the revision that needs to land.", "stack-parent-pending"].join("\n\n");
        candidate.acceptRefusal = { revision: candidate.commit, round: candidate.round, message };
        this.store.save(candidate, false);
        return { ok: false, message };
      }
    }
    // What is accepted is the commit on the card, not whatever the branch has become since.
    if (candidate.remote === "git") {
      const repo = githubRepository(await gitOut(candidate.checkout, "config", "--get", "remote.origin.url"));
      if (repo) return this.acceptOnGitHub(candidate, repo);
    }
    const tip = candidate.remote === "local"
      ? await gitOut(candidate.checkout, "rev-parse", candidate.branch)
      : (await gitOut(candidate.checkout, "ls-remote", "origin", `refs/heads/${candidate.branch}`)).split(/\s/)[0];
    if (tip !== candidate.commit) {
      return { ok: false, message: `The branch moved to ${tip.slice(0, 7)} after this candidate (${candidate.commit.slice(0, 7)}) was reviewed. Nothing was merged; wait for the new candidate.` };
    }
    candidate.run += 1;
    this.store.move(candidate, "accepting", "accepting");
    const back = (detail: string): Outcome => {
      this.store.move(candidate, "ready", "accept-refused", detail);
      return { ok: false, message: `Not merged. ${detail}` };
    };

    let merged: string;
    if (candidate.remote === "entire") {
      const binding = candidate.trail?.binding;
      if (!binding || binding.commit !== candidate.commit || binding.base !== candidate.base) {
        this.store.move(candidate, "ready", "repair-needed", "This trial has no matching Entire change ID.");
        return { ok: false, message: "The trial is saved. Repair its submission to continue." };
      }
      const done = await this.entire.approveAndMerge(candidate.worktree, binding);
      if (done.stale) {
        this.store.move(candidate, "ready", "repair-needed", done.details || done.notes);
        return { ok: false, message: "The trial is saved. Entire’s change no longer matches it. Choose Repair submission." };
      }
      if (!done.ok && done.details) {
        candidate.trail!.note = done.details;
      }
      if (done.conflict) {
        this.store.move(candidate, "ready", "base-conflict", done.details);
        return { ok: false, message: "Entire confirmed a conflict. Choose Send conflict to agent." };
      }
      if (!done.ok) return back(`Entire said: ${done.notes}`);
      const verified = await this.landed(candidate);
      if (!verified) {
        this.store.move(candidate, "ready", "repair-needed", "Entire reported a merge, but the fetched base does not contain the reviewed changes.");
        return { ok: false, message: "Assembly could not verify the merge. Repair the submission before continuing." };
      }
      merged = verified;
    } else if (candidate.remote === "git") {
      const pushed = await git(candidate.checkout, "push", "origin", `${candidate.commit}:refs/heads/${candidate.base}`);
      if (pushed.code !== 0) return back(`${candidate.base} could not be moved forward to this commit: ${tail(pushed.out, 4)}`);
      await git(candidate.checkout, "fetch", "--quiet", "origin", candidate.base);
      merged = await gitOut(candidate.checkout, "rev-parse", `origin/${candidate.base}`);
    } else {
      const forward = await git(candidate.checkout, "merge-base", "--is-ancestor", candidate.base, candidate.commit);
      if (forward.code !== 0) return back(`${candidate.base} has moved on; ask the agent to bring the branch up to date.`);
      const on = await gitOut(candidate.checkout, "rev-parse", "--abbrev-ref", "HEAD");
      const moved = on === candidate.base
        ? await git(candidate.checkout, "merge", "--ff-only", candidate.commit)
        : await git(candidate.checkout, "branch", "-f", candidate.base, candidate.commit);
      if (moved.code !== 0) return back(tail(moved.out, 4));
      merged = await gitOut(candidate.checkout, "rev-parse", candidate.base);
    }

    return this.finishAccept(candidate, merged);
  }

  /** After the merge: build what was accepted, record it, and tidy up. Also used to finish an interrupted Accept. */
  private async finishAccept(candidate: Candidate, merged: string): Promise<Outcome> {
    // Deploy only what was approved: the merge result must hold exactly the candidate's files.
    const same = (await gitOut(candidate.checkout, "rev-parse", `${merged}^{tree}`)) === (await gitOut(candidate.checkout, "rev-parse", `${candidate.commit}^{tree}`));
    candidate.deployed = { commit: merged };
    const build = candidate.build && candidate.build.commit === candidate.commit ? candidate.build : undefined;
    // The trial is over either way. Its installation goes first, so a project that installs both modes
    // in one place still ends with the accepted version.
    await this.removeTrial(candidate);
    // An earlier accepted revision still waiting to be installed must not be installed over this one.
    for (const older of this.store.list()) {
      const theirs = older.deployed?.commit;
      if (older.id === candidate.id || older.project !== candidate.project || older.event.code !== "merged-not-installed" || !theirs) continue;
      if ((await git(candidate.checkout, "merge-base", "--is-ancestor", theirs, merged)).code === 0) {
        this.store.move(older, "deployed", "install-passed-over", merged.slice(0, 7));
      }
    }
    if (!same) {
      this.store.move(candidate, "deployed", "merged-not-built");
    } else if (build?.kind === "deck" && build.command) {
      const built = await this.heavy(candidate, "builds", () => this.deck.build(build.command!, merged, candidate.checkout, true), true);
      if (!built.ok) {
        this.store.move(candidate, "deployed", "merged-build-failed", tail(built.notes, 3));
        this.prune();
        return { ok: false, message: `Merged as ${merged.slice(0, 7)}, but its build failed.` };
      }
      candidate.deployed = { commit: merged, version: built.version, already: built.already };
      candidate.build = { ...build, version: built.version };
      this.store.move(candidate, "deployed", "merged");
    } else if (build?.kind === "artifact" && build.setup && build.setupCompleted !== `${merged}:accepted`) {
      // An installed build is accepted only once the accepted version is installed, as a desktop build is filed.
      // Inputs the daemon does not hold wait for the owner; nothing is asked in the middle of a merge.
      candidate.deployed = { commit: merged, already: !!build.links?.length };
      const prepared = await this.installAccepted(candidate, {});
      if (prepared.passed) {
        // A later Accept finished while this one was on its way: its revision holds this one and is installed.
        this.store.move(candidate, "deployed", "install-passed-over", prepared.passed.slice(0, 7));
      } else if (prepared.ok) {
        build.setupCompleted = `${merged}:accepted`;
        this.store.move(candidate, "deployed", "merged");
      } else {
        const detail = prepared.requiredInputs?.length
          ? `${NEEDS}${prepared.requiredInputs.map((input) => input.label).join(", ")}`
          : tail(prepared.diagnostic ?? prepared.message, 3);
        this.store.move(candidate, "deployed", "merged-not-installed", detail);
        this.settleOthers(candidate);
        this.prune();
        return { ok: false, message: notInstalledNotice(candidate) };
      }
    } else {
      // An artifact or phone build: the merge holds exactly the files built for the trial, so those links are the accepted build.
      candidate.deployed = { commit: merged, already: !!build?.links?.length };
      this.store.move(candidate, "deployed", "merged");
    }
    this.settleOthers(candidate);
    this.prune();
    return { ok: true, message: `Merged as ${merged.slice(0, 7)}.` };
  }

  /** Start the candidate's build on this machine's desktop: the deck's launcher, or the project's own launch command. */
  async launch(id: string, revision?: string, values: Record<string, string> = {}): Promise<Outcome> {
    const release = this.store.lock(id);
    if (!release) return { ok: false, message: "This trial is already being prepared. A moment, please." };
    try {
      return await this.launchLocked(id, revision, values);
    } finally { release(); }
  }

  private async launchLocked(id: string, revision: string | undefined, values: Record<string, string>): Promise<Outcome> {
    const candidate = this.store.get(id);
    const build = candidate?.build;
    if (!candidate || !build) return { ok: false, message: "Nothing has been built for this candidate." };
    if (revision && revision !== candidate.commit) return { ok: false, message: "A newer revision arrived. Read its card before opening it." };
    if (candidate.event?.code === "merged-not-built" || candidate.event?.code === "merged-build-failed" ||
        candidate.event?.code === "install-passed-over" ||
        candidate.stage === "rejected" || (build.commit && build.commit !== candidate.commit))
      return { ok: false, message: notice("build-unavailable", "I left the installation as it was.", "This build is no longer available for the selected revision.", "Open the current candidate to see its available builds.") };
    if (candidate.stage !== "deployed" && !permits(candidate.trial?.destinations, "host") &&
        !(build.kind === "artifact" && build.setup && !build.launch?.length))
      return { ok: false, message: notice("trial-host-excluded", "I left the trial as it was.", "This round did not request a host launch.", "Open the current card to see its destinations.") };
    if (build.kind === "artifact" && build.tree && build.setup) {
      const identity = `${candidate.deployed?.commit ?? candidate.commit}:${candidate.stage === "deployed" ? "accepted" : "trial"}`;
      // A trial counts as set up only while the project's trial place is still this candidate's.
      const inPlace = candidate.stage === "deployed" || this.occupant(candidate.project) === candidate.id;
      if (build.setupCompleted !== identity || !inPlace) {
        const accepted = candidate.stage === "deployed";
        const { tree, dir, setup } = build;
        let prepared: Awaited<ReturnType<typeof prepareBuild>> & { passed?: string };
        if (accepted) {
          prepared = await this.installAccepted(candidate, values);
          if (prepared.passed) this.store.move(candidate, "deployed", "install-passed-over", prepared.passed.slice(0, 7));
        } else {
          const turn = await this.inPlace(candidate.project, async () => {
            // Recorded before the command runs, since one that stops partway has still left something to take
            // away; but only when it will run: one that waits for a value, or whose folder is not there, has
            // put nothing anywhere. The record says how to remove it, whatever becomes of the build record.
            if (setupFolder(tree, dir) && !missingInputs(setup, values).length) {
              build.trialSetup = { commit: candidate.commit, at: new Date().toISOString(), tree, dir, setup };
              this.store.save(candidate, false);
              this.occupy(candidate.project, candidate.id);
            }
            return prepareBuild(tree, dir, setup, values, {
              WORKSHOP_COMMIT: candidate.commit, WORKSHOP_MODE: "trial", WORKSHOP_CANDIDATE: candidate.id,
              ASSEMBLY_COMMIT: candidate.commit, ASSEMBLY_MODE: "trial", ASSEMBLY_CANDIDATE: candidate.id,
            });
          });
          prepared = turn === BUSY ? { ok: false, message: busyNotice() } : turn;
        }
        if (!prepared.ok) return prepared;
        build.setupCompleted = identity;
        // The retry of an installation Accept could not finish: the card now says it is installed.
        if (candidate.event?.code === "merged-not-installed") this.store.move(candidate, "deployed", "merged");
        else this.store.save(candidate);
      }
      if (!build.launch?.length) return { ok: true, message: "All is prepared. The installation is complete." };
    }
    if (build.kind === "deck" && build.command && build.version) {
      const commit = candidate.stage === "deployed" ? candidate.deployed?.commit : candidate.commit;
      const command = commit && this.deck.launchVersion(build.command, build.version, commit);
      if (!command) return { ok: false, message: notice("trial-version-missing", "I left the desktop selection as it was.", "The deck does not have this version at the revision shown on the card.", "Open the current card and build the trial again if available.") };
      return launchOnHost(this.config, candidate, this.config.deck, command, `Requested launch of ${build.command} ${build.version}.`);
    }
    if (build.kind === "artifact" && build.tree && build.launch?.length && existsSync(build.tree)) {
      return launchOnHost(this.config, candidate, join(build.tree, build.dir ?? "."), build.launch, `Started on this machine: ${build.launch.join(" ")}`);
    }
    return { ok: false, message: "This build has nothing to launch here; use its links." };
  }

  // --- lifecycle --------------------------------------------------------------------------------

  /** Other open candidates of the project whose commit the accepted merge already holds are superseded by it. */
  private settleOthers(accepted: Candidate): void {
    const merged = accepted.deployed?.commit;
    if (!merged) return;
    for (const other of this.store.list()) {
      if (other.id === accepted.id || other.project !== accepted.project || TERMINAL.has(other.stage)) continue;
      const contained = gitOk(other.checkout, "merge-base", "--is-ancestor", other.commit, merged);
      if (contained) {
        other.run += 1;
        this.store.move(other, "superseded", "superseded", accepted.title);
      }
    }
  }

  /**
   * Bring every open candidate in line with git and Entire. `startup` is the first call in a process that
   * runs pipelines: whatever was in motion before it started is not running any more, so it is started
   * again or settled. Later calls stop stages that ran past their time limit.
   */
  async reconcile(startup = false): Promise<void> {
    const limits = this.config.stageLimitsMinutes as Record<string, number>;
    // Interrupted accepts are finished after every other candidate is settled: their build can wait for the
    // build slot, and the candidates after them in the list must not wait for that.
    const finishLater: { id: string; merged: string }[] = [];
    for (const listed of this.store.list()) {
      if (TERMINAL.has(listed.stage)) continue;
      if (this.running.has(listed.id) || this.busy.has(listed.id)) continue;
      const release = this.store.lock(listed.id);
      if (!release) continue; // a decision is being made on it elsewhere
      let pipelineLease;
      try {
        const candidate = this.store.get(listed.id);
        if (!candidate || TERMINAL.has(candidate.stage)) continue;
        pipelineLease = await claimLock(this.pipelineLock(candidate.id, candidate.run));
        if (!pipelineLease) continue;
        const where = existsSync(candidate.checkout) ? candidate.checkout : null;
        if (!where) {
          candidate.run += 1;
          this.store.move(candidate, "abandoned", "abandoned", `its repository ${candidate.checkout} is gone`);
          continue;
        }
        const baseRef = candidate.remote === "local" ? candidate.base : `origin/${candidate.base}`;
        if (candidate.remote !== "local" && (await git(where, "fetch", "--quiet", "origin", candidate.base)).code !== 0) continue;
        const baseKnown = candidate.after && gitOk(where, "merge-base", "--is-ancestor", candidate.after.commit, baseRef);
        if (candidate.acceptRefusal && baseKnown) {
          delete candidate.acceptRefusal;
          this.store.save(candidate, false);
        }
        const tip = candidate.remote === "local"
          ? (await git(where, "rev-parse", "--verify", "--quiet", `refs/heads/${candidate.branch}`)).out.trim()
          : (await git(where, "ls-remote", "origin", `refs/heads/${candidate.branch}`)).out.split(/\s/)[0];

        // This card owns the pending acceptance, including a squash whose branch GitHub deleted.
        if (candidate.remote === "git" && candidate.stage === "ready" && candidate.event.code === "github-review") {
          if (gitOk(where, "merge-base", "--is-ancestor", candidate.commit, baseRef)) {
            this.store.move(candidate, "accepting", "accepting");
            finishLater.push({ id: candidate.id, merged: await gitOut(where, "rev-parse", baseRef) });
          }
          continue;
        }
        // Settled outside the line: the commit is in the base, or the branch is gone.
        if (candidate.stage !== "accepting" && gitOk(where, "merge-base", "--is-ancestor", candidate.commit, baseRef)) {
          const by = this.store.list().find((other) => other.project === candidate.project && other.stage === "deployed"
            && other.deployed?.commit && gitOk(where, "merge-base", "--is-ancestor", candidate.commit, other.deployed.commit));
          candidate.run += 1;
          if (by) this.store.move(candidate, "superseded", "superseded", by.title);
          else this.store.move(candidate, "abandoned", "abandoned", `${short(candidate.commit)} reached ${candidate.base} outside the line`);
          continue;
        }
        if (startup && candidate.stage === "accepting" && candidate.remote === "entire") {
          const landed = await this.landed(candidate);
          if (landed) finishLater.push({ id: candidate.id, merged: landed });
          else this.store.move(candidate, "ready", "repair-needed", "Acceptance was interrupted.");
          continue;
        }
        if (!tip) {
          candidate.run += 1;
          this.store.move(candidate, "abandoned", "abandoned", `the branch ${candidate.branch} was deleted`);
          continue;
        }
        if (candidate.head !== tip) {
          candidate.head = tip;
          this.store.save(candidate, false);
        }

        if (startup && candidate.stage === "accepting") {
          // The merge either happened or it did not; finish it or put the card back.
          if (gitOk(where, "merge-base", "--is-ancestor", candidate.commit, baseRef)) {
            finishLater.push({ id: candidate.id, merged: await gitOut(where, "rev-parse", baseRef) });
          } else {
            this.store.move(candidate, "ready", "accept-interrupted");
          }
          continue;
        }
        if (startup && ["submitted", "checking", "reviewing", "building"].includes(candidate.stage)) {
          const checked = candidate.stage === "building" && candidate.checks?.ok && candidate.checks.commit === candidate.commit;
          candidate.run += 1;
          this.store.move(candidate, "submitted", "resumed");
          this.start(candidate.id, candidate.run, checked ? "build" : "checks");
          continue;
        }
        const limit = candidate.stage === "checking" ? (candidate.checkWatchdogMinutes ?? this.readLimits().checking) : limits[candidate.stage];
        const age = (Date.now() - Date.parse(candidate.updatedAt)) / 60000;
        if (limit && age > limit) {
          candidate.run += 1;
          this.store.move(candidate, "failed", "stopped", `the step "${stageLabel(candidate)}" did not finish within ${limit} minutes`);
        }
      } finally {
        await pipelineLease?.close();
        release();
      }
    }
    for (const { id, merged } of finishLater) {
      const release = this.store.lock(id);
      if (!release) continue; // someone else is deciding it now
      try {
        const candidate = this.store.get(id);
        if (candidate?.stage === "accepting") await this.finishAccept(candidate, merged);
      } finally {
        release();
      }
    }
    this.prune();
  }

  /**
   * Keep only what the retention rule allows. Candidates: the last `decidedPerProject` decided ones per
   * project; an older one is removed only when Entire holds its record (its trail), otherwise it stays.
   * Builds: each project's last `acceptedBuilds` accepted builds and those of open candidates.
   */
  prune(): { candidates: number; builds: number; kept: number } {
    const { decidedPerProject, acceptedBuilds } = this.config.retention;
    const trialBuilds = Number.isFinite(this.config.retention.trialBuilds) ? Math.max(0, Math.floor(this.config.retention.trialBuilds)) : 2;
    const all = this.store.list(); // newest first
    let candidates = 0;
    let builds = 0;
    let kept = 0;
    const byProject = new Map<string, Candidate[]>();
    for (const candidate of all) byProject.set(candidate.project, [...(byProject.get(candidate.project) ?? []), candidate]);

    const keepBuild = new Set<string>();
    const deckKeep = new Map<string, Set<string>>();
    /** Builds open cards are being tried from: they count toward the trial builds kept per command. */
    const onTrial = new Map<string, Set<string>>();
    const keepVersion = (command: string | undefined, version: string | null | undefined) => {
      if (!command || !version) return;
      deckKeep.set(command, (deckKeep.get(command) ?? new Set()).add(version));
    };
    for (const [, list] of byProject) {
      const decided = list.filter((candidate) => TERMINAL.has(candidate.stage));
      for (const old of decided.slice(decidedPerProject)) {
        // A card that still asks something of the owner stays, however old.
        if (old.event.code === "merged-not-installed" || old.build?.leftover) { kept += 1; continue; }
        if (old.remote === "entire" && old.trail?.created) {
          if (!this.retire(old)) continue; // its trial installation is being removed; the next pass takes it
          this.store.remove(old.id);
          candidates += 1;
        } else kept += 1;
      }
      for (const open of list.filter((candidate) => !TERMINAL.has(candidate.stage))) {
        keepBuild.add(open.id);
        keepVersion(open.build?.command, open.build?.version);
        keepVersion(open.build?.command, open.build?.previous);
        if (open.build?.command && open.build.version) onTrial.set(open.build.command, (onTrial.get(open.build.command) ?? new Set()).add(open.build.version));
      }
      // An accepted revision still waiting to be installed keeps the build it installs from, beside the limit.
      for (const waiting of decided.filter((candidate) => candidate.event.code === "merged-not-installed")) keepBuild.add(waiting.id);
      const accepted = decided.filter((candidate) => candidate.stage === "deployed").slice(0, acceptedBuilds);
      for (const one of accepted) {
        keepBuild.add(one.id);
        keepVersion(one.build?.command, one.deployed?.version ?? one.build?.version);
      }
      // The build before the oldest accepted one kept, so there is always one to go back to.
      if (accepted.length && accepted.length < acceptedBuilds) {
        const oldest = accepted[accepted.length - 1];
        keepVersion(oldest.build?.command, oldest.build?.previous);
      }
    }
    for (const candidate of this.store.list()) {
      if (!keepBuild.has(candidate.id) && (candidate.build?.links?.length || candidate.build?.tree)) {
        if (this.retire(candidate)) builds += 1;
      }
    }
    // Downloads and launch trees nothing refers to any more.
    const live = this.store.list().flatMap((candidate) => publishedUrls(candidate));
    if (this.downloads) builds += this.downloads.sweep(live);
    // Proof copies of candidates whose records are gone.
    const proofs = join(this.config.data, "proofs");
    if (existsSync(proofs)) {
      const known = new Set(this.store.list().map((candidate) => candidate.id));
      for (const name of readdirSync(proofs)) if (!known.has(name)) rmSync(join(proofs, name), { recursive: true, force: true });
    }
    const trees = join(this.config.data, "builds");
    if (existsSync(trees)) {
      const used = new Set(this.store.list().flatMap((candidate) => [candidate.build?.tree, candidate.build?.trialSetup?.tree]).filter(Boolean));
      for (const name of readdirSync(trees)) {
        if (!used.has(join(trees, name))) {
          rmSync(join(trees, name), { recursive: true, force: true });
          builds += 1;
        }
      }
    }
    // Desktop builds: only for commands a card on record was built for, and never a version that runs.
    // Beside the builds of open cards, the newest earlier trial builds stay, up to `trialBuilds` in all.
    // A command whose last card was rejected has nothing to keep, and is still brought down to the limit.
    // Without a card that says what to keep, only builds of revisions the cards themselves submitted go:
    // releases filed by hand or brought in from elsewhere are not trial builds.
    const submitted = new Map<string, Set<string>>();
    for (const candidate of all) {
      if (candidate.build?.kind !== "deck" || !candidate.build.command) continue;
      const revisions = submitted.get(candidate.build.command) ?? new Set<string>();
      for (const revision of [candidate.commit, candidate.replaces, ...candidate.history.map((entry) => entry.submission?.revision)]) if (revision) revisions.add(revision);
      submitted.set(candidate.build.command, revisions);
    }
    for (const [command, revisions] of submitted) {
      this.deck.clearRemoved(command);
      const keep = deckKeep.get(command);
      let spare = Math.max(0, trialBuilds - (onTrial.get(command)?.size ?? 0));
      for (const version of this.deck.versions(command)) { // newest first
        if (keep?.has(version)) continue;
        if (!keep && !revisions.has(this.deck.revision(command, version) ?? "")) continue;
        if (spare > 0) { spare -= 1; continue; }
        if (this.deck.remove(command, version)) builds += 1;
      }
    }
    return { candidates, builds, kept };
  }

  /**
   * Undo the trial installation this candidate's setup made or began, with the recipe's removal command, run
   * from the build that installed it. The caller holds the candidate's lock. Returns what stopped it, or
   * null. It never blocks a decision: a failed removal is kept on the record (`leftover`) for the card, and
   * only a removal that ran to its end, or the owner, takes that away. When another candidate of the project
   * has set up in the trial place since, the place is theirs and nothing is removed.
   */
  private async removeTrial(candidate: Candidate): Promise<string | null> {
    const build = candidate.build;
    const made = build?.trialSetup;
    if (!build || !made) return null;
    delete build.trialSetup;
    const tree = made.tree ?? build.tree, dir = made.dir ?? build.dir, setup = made.setup ?? build.setup;
    let problem: string | null = null;
    if (setup?.remove?.length) {
      // Whose the place is, and its removal, are settled in one turn: no other candidate sets up in between.
      const turn = await this.inPlace(candidate.project, async (): Promise<"removed" | "theirs" | { notes: string }> => {
        const holder = this.occupant(candidate.project);
        if (holder && holder !== candidate.id) return "theirs";
        const removed = tree
          ? await removeBuild(tree, dir, setup, {
              WORKSHOP_COMMIT: made.commit, WORKSHOP_MODE: "trial", WORKSHOP_CANDIDATE: candidate.id,
              ASSEMBLY_COMMIT: made.commit, ASSEMBLY_MODE: "trial", ASSEMBLY_CANDIDATE: candidate.id,
            })
          : { ok: false, notes: "The built files it would run from are gone." };
        if (!removed.ok) return { notes: removed.notes };
        this.vacate(candidate.project);
        return "removed";
      });
      if (turn === BUSY) problem = "Another installation or removal for this project did not finish, so this removal never had its turn.";
      else if (turn === "removed") delete build.leftover;
      else if (turn !== "theirs") problem = turn.notes;
    }
    if (problem) build.leftover = { commit: made.commit, notes: problem };
    if (build.setupCompleted === `${made.commit}:trial`) delete build.setupCompleted;
    if (this.store.get(candidate.id)) this.store.save(candidate, false);
    return problem;
  }

  /**
   * Install the accepted version from the candidate's build, in the project's turn. An older accepted
   * revision is never installed over a newer one: `passed` is the newer merge when there is one.
   */
  private async installAccepted(candidate: Candidate, values: Record<string, string>): Promise<Awaited<ReturnType<typeof prepareBuild>> & { passed?: string }> {
    const build = candidate.build;
    const merged = candidate.deployed?.commit;
    if (!build?.setup || !build.tree || !merged) return { ok: false, message: "The built files are gone.", diagnostic: "The built files are gone." };
    const { tree, dir, setup } = build;
    const turn = await this.inPlace(candidate.project, async () => {
      const newer = await this.acceptedSince(candidate);
      if (newer) {
        return { ok: false, passed: newer, message: notice("build-unavailable", "I left the installation as it was.", `A newer revision, ${newer.slice(0, 7)}, was accepted after this one.`, "Open that candidate to install the accepted version.") };
      }
      return prepareBuild(tree, dir, setup, values, {
        WORKSHOP_COMMIT: merged, WORKSHOP_MODE: "accepted", WORKSHOP_CANDIDATE: candidate.id,
        ASSEMBLY_COMMIT: merged, ASSEMBLY_MODE: "accepted", ASSEMBLY_CANDIDATE: candidate.id,
      });
    });
    return turn === BUSY ? { ok: false, message: busyNotice(), diagnostic: "Another installation or removal for this project had not finished." } : turn;
  }

  /**
   * One project's installations are set up and removed one at a time, across the screen and the command
   * line: every candidate of a project shares its trial destination. Waits its turn, longer than any holder
   * may run and than a dead holder's lock lasts; without the turn, nothing is run (BUSY).
   */
  private async inPlace<T>(project: string, work: () => Promise<T>): Promise<T | typeof BUSY> {
    let release = this.store.lock(`place-${project}`);
    for (let waited = 0; !release && waited < this.placeWaitMs; waited += 250) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      release = this.store.lock(`place-${project}`);
    }
    if (!release) return BUSY;
    try { return await work(); } finally { release(); }
  }
  /** How long a setup or removal waits for its project's turn. */
  placeWaitMs = 31 * 60000;

  // Which candidate's trial is in a project's trial place: written when its setup command is about to run,
  // taken away when its removal has run to its end. Read and written in the project's turn.
  private placeFile(project: string): string { return join(this.config.data, "places", `${project}.json`); }
  private occupant(project: string): string | null {
    try { return (JSON.parse(readFileSync(this.placeFile(project), "utf8")) as { candidate?: string }).candidate ?? null; } catch { return null; }
  }
  private occupy(project: string, id: string): void {
    mkdirSync(join(this.config.data, "places"), { recursive: true });
    writeFileSync(this.placeFile(project), `${JSON.stringify({ candidate: id })}\n`);
  }
  private vacate(project: string): void { rmSync(this.placeFile(project), { force: true }); }

  /** The merge commit of a candidate of this project accepted after this one, if there is one. */
  private async acceptedSince(candidate: Candidate): Promise<string | null> {
    const mine = candidate.deployed?.commit;
    if (!mine) return null;
    for (const other of this.store.list()) {
      const theirs = other.deployed?.commit;
      if (other.id === candidate.id || other.project !== candidate.project || other.stage !== "deployed" || !theirs || theirs === mine) continue;
      if ((await git(candidate.checkout, "merge-base", "--is-ancestor", mine, theirs)).code === 0) return theirs;
    }
    return null;
  }

  /**
   * Clear a candidate's build away, in a pass that cannot wait (prune). One whose trial installation is still
   * in place is first removed in the background, under the candidate's lock, and cleared by the pass after.
   */
  private retire(candidate: Candidate): boolean {
    const build = candidate.build;
    const made = build?.trialSetup;
    if (!build || !made || !(made.setup ?? build.setup)?.remove?.length) {
      this.dropBuild(candidate);
      return true;
    }
    if (this.removing.has(candidate.id)) return false;
    const release = this.store.lock(candidate.id);
    if (!release) return false; // being decided now; a later pass finds it
    this.removing.add(candidate.id);
    const work = (async () => {
      try {
        const fresh = this.store.get(candidate.id);
        if (fresh) await this.removeTrial(fresh);
      } catch {
        // A removal that could not even start leaves the mark; the next pass tries again.
      } finally {
        release();
        this.removing.delete(candidate.id);
      }
      if (!this.store.get(candidate.id)?.build?.trialSetup) this.prune();
    })();
    this.settling.add(work);
    void work.finally(() => this.settling.delete(work));
    return false;
  }

  /** Resolves when no removal started by retention is still running; a process waits for this before it ends. */
  async idle(): Promise<void> {
    while (this.settling.size) await Promise.allSettled([...this.settling]);
  }

  /** Take back a candidate's downloads and launch tree and forget them on its record. */
  private dropBuild(candidate: Candidate): void {
    const build = candidate.build;
    if (!build) return;
    for (const link of build.links ?? []) this.downloads?.remove(link.url);
    if (build.tree) rmSync(build.tree, { recursive: true, force: true });
    if (build.links?.length || build.tree) {
      delete build.links;
      delete build.tree;
      delete build.url;
      if (this.store.get(candidate.id)) this.store.save(candidate, false);
    }
  }

  /**
   * Everything outstanding that the line might have missed: it first settles open candidates, then looks
   * at every project's branches and worktrees for work no candidate covers. Read-only apart from settling.
   */
  async outstanding(): Promise<{ project: string; what: string; where: string }[]> {
    await this.reconcile();
    const found: { project: string; what: string; where: string }[] = [];
    const clones = this.config.onboard.clones;
    if (!existsSync(clones)) return found;
    const candidates = this.store.list();
    for (const name of readdirSync(clones).sort()) {
      const checkout = join(clones, name);
      let project: ProjectConfig | null = null;
      try {
        project = readProject(checkout);
      } catch {
        project = null;
      }
      // Main checkouts only: a worktree has a .git file, and its work is found through its checkout.
      if (!project || !existsSync(join(checkout, ".git")) || !statSync(join(checkout, ".git")).isDirectory()) continue;
      const remote = (await git(checkout, "remote", "get-url", "origin")).code === 0;
      if (remote) await git(checkout, "fetch", "--quiet", "--prune", "origin");
      const baseRef = remote ? `origin/${project.base}` : project.base;
      const refs = (await gitOut(checkout, "for-each-ref", "--format=%(refname:short) %(objectname)", "refs/heads", ...(remote ? ["refs/remotes/origin"] : [])))
        .split("\n").filter(Boolean).map((line) => line.split(" ") as [string, string]);
      const seen = new Set<string>();
      for (const [ref, tip] of refs) {
        const branch = ref.replace(/^origin\//, "");
        if (/^assembly-trials\/.+\/[0-9a-f]{40}(?:-[A-Za-z0-9-]+)?$/.test(branch)) continue;
        if (branch === project.base || branch === "HEAD" || ref === "origin" || seen.has(`${branch} ${tip}`)) continue;
        seen.add(`${branch} ${tip}`);
        if (gitOk(checkout, "merge-base", "--is-ancestor", tip, baseRef)) continue; // nothing beyond the base
        const mine = candidates.filter((c) => c.project === project!.id && c.branch === branch);
        if (mine.some((c) => c.commit === tip)) continue; // a candidate has this exact commit, open or decided
        const ahead = (await gitOut(checkout, "rev-list", "--count", `${baseRef}..${tip}`)).trim();
        const last = mine[0];
        found.push({
          project: project.id,
          where: `${branch} at ${short(tip)}`,
          what: last
            ? `${ahead} commit(s) beyond ${project.base}, changed since its candidate (${stageLabel(last)} at ${short(last.commit)}); not submitted`
            : `${ahead} commit(s) beyond ${project.base}, never submitted to the line`,
        });
      }
      // Work that was never committed.
      const trees = (await gitOut(checkout, "worktree", "list", "--porcelain")).split("\n")
        .filter((line) => line.startsWith("worktree ")).map((line) => line.slice(9));
      for (const tree of trees) {
        if (!existsSync(tree)) continue;
        const dirty = (await gitOut(tree, "status", "--porcelain", "--untracked-files=normal")).split("\n").filter(Boolean);
        if (dirty.length) {
          const branch = (await gitOut(tree, "rev-parse", "--abbrev-ref", "HEAD")).trim();
          found.push({ project: project.id, where: tree, what: `${dirty.length} uncommitted change(s) on ${branch}` });
        }
      }
    }
    return found;
  }

  // --- status ---------------------------------------------------------------------------------

  async status(): Promise<{ label: string; value: string; tone: "ok" | "warn" }[]> {
    const rows: { label: string; value: string; tone: "ok" | "warn" }[] = [];
    const limits = this.readLimits();
    rows.push({ label: "Checks", value: `${limits.checksTimeoutMinutes} min per command, ${limits.checking} min without a heartbeat. Read at the start of each run.`, tone: "ok" });
    const login = await this.entire.login();
    rows.push({ label: "Entire login", value: login.ok ? (login.notes.trim().split("\n")[0] ?? "").replace(/^\W+/, "") : "not logged in", tone: login.ok ? "ok" : "warn" });
    const check = await this.deck.check();
    rows.push({ label: "Assembly deck", value: check.ok ? tail(check.notes, 1) : check.notes, tone: check.ok ? "ok" : "warn" });
    const apk = apkProblems(this.config);
    const off = this.downloads?.problem;
    rows.push({ label: "Phone builds", value: [...apk, ...(off ? [`downloads: ${off}`] : [])].join("; ") || "ready", tone: apk.length || off ? "warn" : "ok" });
    const disk = await run("df", ["-h", "--output=avail", this.config.data], { timeoutMs: 5000 });
    rows.push({ label: "Free space", value: disk.out.trim().split("\n").pop()?.trim() ?? "?", tone: "ok" });
    return rows;
  }
}

// --- helpers ------------------------------------------------------------------------------------

/** A setup or removal that never had its project's turn. */
const BUSY = Symbol("busy");
const busyNotice = () => notice("place-busy", "I started nothing.",
  "Another installation or removal for this project has not finished.", "Try again when it has.");

export function actionsFor(candidate: Candidate): string[] {
  // A trial installation its removal left behind: once the owner has cleared it, they say so and the card may go.
  if (TERMINAL.has(candidate.stage) && candidate.build?.leftover) {
    return [...(candidate.event.code === "merged-build-failed" && candidate.deployed?.commit ? ["file"] : []), "cleared"];
  }
  switch (candidate.stage) {
    case "ready":
      if (candidate.event.code === "base-conflict") return ["resolve", "feedback", "reject"];
      if (needsRepair(candidate)) return ["repair", "feedback", "reject"];
      return [
        "accept", "feedback", "reject", ...(candidate.build ? ["rebuild"] : []),
        ...(candidate.review?.verdict === "unavailable" ? ["retry"] : []),
      ];
    case "deployed":
      return candidate.event.code === "merged-build-failed" && candidate.deployed?.commit ? ["file"] : [];
    case "changes":
    case "working":
      return ["feedback", "reject"];
    case "failed":
      return ["retry", "feedback", "reject"];
    case "submitted":
    case "checking":
    case "reviewing":
    case "building":
      return ["reject"];
    default:
      return [];
  }
}

const short = (sha: string) => sha.slice(0, 7);

/** A git question answered by its exit status. */
function gitOk(cwd: string, ...args: string[]): boolean {
  return spawnSync("git", ["-C", cwd, ...args], { stdio: "ignore", timeout: 60000 }).status === 0;
}

function findingLine(finding: Finding): string {
  return `- [${finding.severity}]${finding.where ? ` ${finding.where}:` : ""} ${finding.text}`;
}

function trailBody(candidate: Candidate): string {
  const review = candidate.review;
  return [
    candidate.summary,
    "",
    `Candidate ${candidate.id}, commit ${candidate.commit}, round ${candidate.round}.`,
    review ? `Independent review (${review.provider}): ${review.verdict}. ${review.summary}` : "No independent review.",
    ...(review?.findings ?? []).map(findingLine),
  ].join("\n");
}

/** The last JSON object in the reviewer's reply that looks like a verdict. */
export function parseReview(text: string): Pick<Review, "verdict" | "summary" | "findings"> | null {
  const starts = [...text.matchAll(/\{/g)].map((match) => match.index!).reverse();
  for (const start of starts) {
    for (let end = text.lastIndexOf("}"); end > start; end = text.lastIndexOf("}", end - 1)) {
      let value: unknown;
      try {
        value = JSON.parse(text.slice(start, end + 1));
      } catch {
        continue;
      }
      const object = value as { verdict?: unknown; summary?: unknown; findings?: unknown };
      if (object && (object.verdict === "pass" || object.verdict === "changes")) {
        const findings: Finding[] = (Array.isArray(object.findings) ? object.findings : [])
          .filter((item): item is { severity?: unknown; where?: unknown; text?: unknown } => !!item && typeof item === "object")
          .filter((item) => typeof item.text === "string")
          .map((item) => ({
            severity: item.severity === "high" || item.severity === "low" ? item.severity : "medium",
            where: typeof item.where === "string" ? item.where : undefined,
            text: String(item.text),
          }));
        // "changes" needs a high finding to stand; a reviewer that only has remarks has passed it.
        const verdict = object.verdict === "changes" && findings.some((finding) => finding.severity === "high") ? "changes" : "pass";
        return { verdict, summary: typeof object.summary === "string" ? object.summary : "", findings };
      }
      break;
    }
  }
  return null;
}
