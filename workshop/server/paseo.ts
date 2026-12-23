import { enqueue, takeJobs } from "./core/queue.ts";
import { captureHistory, nativeMarksDir, supportsNativeMarks } from "./core/native-marks.ts";
import { DESTINATIONS, permits } from "../shared/destinations.ts";
import { buildName } from "./core/build-name.ts";
import { MAX_FEEDBACK_BYTES } from "../shared/feedback.ts";
import { closedTrial, notice } from "../shared/notice.ts";
// The only file that talks to Paseo: the agent tool, the hook that hands it out, and the RPC handlers.
import { rmSync, writeFileSync } from "node:fs";
import { claimLock } from "./core/slots.ts";
import { hostname } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { defineAgentTool, type PluginServerContext } from "@getpaseo/plugin/server";
import { later, dismiss } from "./core/later.ts";
import { feedbackHistory, openQuestions } from "./core/reflection.ts";
import { historyRpc, laterRpc, testTrialRpc, actRpc, compactWindowRpc, confirmProjectRpc, launchRpc, listRpc, liveRpc, markupRpc, mediaRpc, onboardRpc, outstandingRpc, statusRpc, settleFeedbackRpc, useVersionRpc, type Card } from "../shared/contracts.ts";
import { checkLimits, ensureDirs, loadConfig } from "./core/config.ts";
import { availableProviders } from "./core/reviewer.ts";
import { FORM_TEXT, FORMS, hostedLiveProof, hostedProofImage, type Mark } from "./core/trial.ts";
import { publishedUrls } from "./core/trial.ts";
import { Deck } from "./core/deck.ts";
import { launchDetached } from "./core/artifact.ts";
import { compactCommand } from "./core/compact-window.ts";
import { Downloads } from "./core/downloads.ts";
import { Media, mediaKind } from "./core/media.ts";
import { entireCli } from "./core/entire.ts";
import { attention, describe, type View } from "./core/describe.ts";
import { actionsFor, Line, stageLabel, type Agents } from "./core/line.ts";
import { Onboard } from "./core/onboard.ts";
import { readProject, worktreeTop } from "./core/project.ts";
import { Store, TERMINAL, type Candidate } from "./core/store.ts";

type Paseo = Parameters<Parameters<PluginServerContext["addHook"]>[1]>[1]["paseo"];

const REVIEWER = "reviewer";
const REFUSAL = "Refused automatically: a reviewer only reads. Do not run tests, builds or anything that needs approval; finish the review from the diff and the files.";
const GUIDE = [
  "This project uses Wayfinder Workshop. Follow its repository instructions. Work in your assigned worktree.",
  "Submit changes from your branch. The owner decides whether to merge them into the configured base branch.",
  "The initiating agent translates explicit destination requests into trial.destinations with add, exclude or only. Omit the edit to inherit project defaults. The CLI accepts --trial JSON.",
  "Write each trial item as an action and its expectation as one observable result. Name actual UI controls in backticks. Skip repeated setup and status text.",
  "Use concise titles. Explain what changed and how the owner can try it.",
  "Make setup automatic from the first click: for artifacts add build.setup.command (an idempotent installer) and",
  "build.launch where applicable. Obtain configuration automatically; declare setup.inputs only for values that",
  "cannot be obtained otherwise. Use WORKSHOP_MODE (or ASSEMBLY_MODE, trial or accepted) to keep trials separate from accepted installs.",
  "When the change is complete and committed, submit it once with a short title and a summary of what was asked,",
  "what you did and what the owner should try: call the submit_candidate tool if you have it, otherwise run",
  "`wayfinder submit --title \"...\" --summary \"...\"` in this worktree. The workshop then runs the project's checks, an",
  "independent review and a trial build, and the owner decides. Resubmit for requested changes and failed checks.",
  "Answer questions, observations and experiments in chat. State significant limits with --unverified.",
  "The owner tries a candidate from its card alone, through the links the project's `build` in workshop.json (or assembly.json)",
  "produces: whatever else is needed to try your work (a host app in the version you tested with, a runtime, sample",
  "data) is part of the deliverable, so add it to the build's outputs and put the steps in its `try`.",
  "Say how the owner should try it: a trial form (run, device, host, data, looks, words or evidence; the project's",
  "`trial.form` in workshop.json or assembly.json is the default) and the things to try, each with what should happen. The owner marks",
  "each one works or fails. A change that acts on the owner's own data uses the data form with a dry run as proof,",
  "never a trial that cannot show it; a change to looks gives pictures; a change with nothing to run gives evidence.",
  "For a runnable web proof, attach a self-contained HTML build or set proof to build:LABEL for a declared single-file HTML output. A single looks item automatically uses the only labeled HTML output. The first small live scene opens on the card; larger scenes have a Try button.",
  "When a proof is a test result, attach the runner’s original report or link the CI run.",
  "A change spread over repositories names the others in `with` so they are accepted together. With the command:",
  "`wayfinder submit --title ... --summary ... --form looks --item \"Title => what should happen\" --proof after.png`.",
  "For a follow-up on another branch in the same repository, use wayfinder submit --worktree PATH --after CANDIDATE-ID.",
  "If the workshop says the project does not yet record how it is tested, add that to workshop.json (or assembly.json) in your branch",
  "as it tells you and submit again. Never run `wayfinder accept` or `wayfinder reject` unless the owner tells you to in",
  "this conversation.",
].join(" ");

function agentsOf(paseo: Paseo): Agents {
  return {
    recordFeedbackAttempt: true,
    async feedbackRecipientProblem(agentId) {
      const found = await paseo.agents.ref(agentId).refresh();
      if (!found?.agent) return "I could not find the candidate’s agent on this host.";
      if (found.agent.status === "closed") return "The candidate’s agent session is closed.";
    },
    async send(agentId, text, images) {
      await paseo.agents.ref(agentId).send(text, { activeTurnBehavior: "queue", ...(images ? { images } : {}) });
    },
    providers: availableProviders,
    async review(request) {
      let handle;
      try {
        handle = await paseo.agents.create({
          config: { provider: request.provider, ...(request.mode ? { modeId: request.mode } : {}) },
          cwd: request.cwd,
          title: request.title,
          prompt: request.prompt,
          background: true,
          labels: { assembly: REVIEWER },
        });
      } catch (error) {
        return { text: null, error: `the reviewer could not be started: ${String((error as Error).message)}` };
      }
      try {
        // Nobody watches a background reviewer, so anything it needs approval for is refused, never
        // allowed, and it carries on with what it may do unasked (reading files, read-only commands).
        const deadline = Date.now() + request.timeoutMs;
        let done = await handle.waitForFinish(request.timeoutMs);
        for (let refusals = 0; done.status === "permission" && refusals < 12; refusals += 1) {
          for (const pending of done.final?.pendingPermissions ?? []) {
            await handle.respondToPermission({ requestId: pending.id, response: { behavior: "deny", message: REFUSAL } });
          }
          done = await handle.waitForFinish(Math.max(1000, deadline - Date.now()));
        }
        if (done.status === "permission") return { text: null, error: "the reviewer kept asking for permissions and was stopped" };
        if (done.status !== "idle") return { text: done.lastMessage, error: done.error ?? `the reviewer ended as ${done.status}` };
        return { text: done.lastMessage };
      } finally {
        await handle.archive().catch(() => undefined);
      }
    },
  };
}

const ORDER = { waiting: 0, running: 1, decided: 2 } as const;

function trialCard(candidate: Candidate, joined: Candidate[], canMarkup: boolean): Card["trial"] {
  const trial = candidate.trial;
  if (!trial) return null;
  const text = FORM_TEXT[trial.form];
  const shown = (url: string | undefined, published: boolean, markup: boolean, live: boolean) => {
    if (!url || (live && !permits(trial.destinations, "assembly")) || candidate.stage === "rejected") return null;
    const media = published ? mediaKind(url) : null;
    return { url, media, live, markup: canMarkup && markup };
  };
  return {
    form: trial.form, label: text.label, intro: text.intro, works: text.works, fails: text.fails,
    items: trial.items.map((item) => ({
      title: item.title, expect: item.expect,
      proof: shown(item.proofUrl ?? (/^https:/.test(item.proof ?? "") ? item.proof : undefined), !!item.proofUrl && item.proofUrl !== item.proof, !!hostedProofImage(item, "proof"), !!hostedLiveProof(item, "proof")),
      before: shown(item.beforeUrl ?? (/^https:/.test(item.before ?? "") ? item.before : undefined), !!item.beforeUrl && item.beforeUrl !== item.before, !!hostedProofImage(item, "before"), !!hostedLiveProof(item, "before")),
      passage: item.passage ?? null,
    })),
    joined: joined.map((other) => ({ id: other.id, title: other.title, stage: stageLabel(other) })),
  };
}

function card(candidate: Candidate, name: string, view: View & { data: string; feedbackUrl?: (id: string, revision: string) => string; compactUrl?: (id: string, revision: string, round: number) => string; joined?: (candidate: Candidate) => Candidate[]; dependency?: Awaited<ReturnType<Line["dependency"]>> }): Card {
  const actions = actionsFor(candidate);
  // A result belongs to the commit it ran on; one for another commit is not shown as this candidate's.
  const decided = TERMINAL.has(candidate.stage);
  const fits = (commit?: string) => (commit ? commit === candidate.commit : decided);
  const review = candidate.review && fits(candidate.review.commit) ? candidate.review : undefined;
  const checks = candidate.checks && fits(candidate.checks.commit) ? candidate.checks : undefined;
  const build = candidate.build && fits(candidate.build.commit) ? candidate.build : undefined;
  const intent = candidate.trial?.destinations;
  const setupOnly = build?.kind === "artifact" && !!build.setup && !build.launch?.length;
  const native = candidate.event.code !== "merged-not-built" && candidate.event.code !== "merged-build-failed" && candidate.event.code !== "install-passed-over" && candidate.stage !== "rejected" && !!build && (
      (build.kind === "deck" && !!build.command && !!build.version) ||
      (build.kind === "artifact" && !!(build.launch?.length || build.setup) && !!build.tree));
  const canCapture = permits(intent, "host") && actions.includes("feedback") && supportsNativeMarks(candidate);
  const launchable = native && (decided || setupOnly || permits(intent, "host"));
  const compactUrl = permits(intent, "assembly") && actions.includes("feedback") &&
    candidate.trial?.items.some(item => hostedLiveProof(item, "proof"))
    ? view.compactUrl?.(candidate.id, candidate.commit, candidate.round) : undefined;
  const unavailableDestinations = !intent?.automatic && (candidate.stage === "ready" || candidate.stage === "failed")
    ? intent?.requested.filter(d => !(d === "assembly" && compactUrl) && !(d === "host" && native && !setupOnly)) : undefined;
  const tone: Card["tone"] =
    candidate.stage === "ready" ? "ready"
    : candidate.event.code === "merged-not-installed" ? "warn"
    : decided ? "done"
    : candidate.stage === "failed" || candidate.stage === "changes" ? "warn"
    : candidate.stage === "working" ? "idle" : "busy";
  return {
    gaps: openQuestions(candidate),
    dependency: view.dependency,
    acceptRefusal: candidate.acceptRefusal?.revision === candidate.commit && candidate.acceptRefusal.round === candidate.round
      ? candidate.acceptRefusal.message : undefined,
    previousRevision: candidate.replaces, sameRevision: candidate.sameRevision,
    buildName: name, id: candidate.id, project: candidate.project, title: candidate.title, summary: candidate.summary,
    branch: candidate.branch, revision: candidate.commit, commit: candidate.commit.slice(0, 7), round: candidate.round,
    stage: candidate.stage, stageLabel: stageLabel(candidate), tone, note: describe(candidate, { ...view, card: true }), updatedAt: candidate.updatedAt,
    attention: attention(candidate),
    checkEvidence: candidate.stage !== "rejected" && checks?.commit === candidate.commit && checks.reportUrl
      ? { ok: checks.ok, url: checks.reportUrl, commandsChanged: checks.commandsChanged } : undefined,
    review: review ? `${review.provider}: ${review.verdict}${review.unresolved ? " (open findings)" : ""}. ${review.summary}` : null,
    findings: (review?.findings ?? []).map((f) => `[${f.severity}]${f.where ? ` ${f.where}:` : ""} ${f.text}`),
    detail: (actions.includes("repair") || actions.includes("resolve") ? candidate.event.detail || candidate.trail?.note : candidate.event.code === "accept-refused" ? candidate.trail?.note : undefined) || checks?.output || null,
    build: build?.version ?? null,
    launcher: build?.kind === "deck" && build.version ? (build.launcher ?? null) : null,
    url: build?.url ?? null,
    links: candidate.stage === "rejected" ? [] : (build?.links ?? []).filter(link => permits(intent, "assembly") || !candidate.trial?.items.some(item => hostedLiveProof(item, "proof") === link.url || hostedLiveProof(item, "before") === link.url)).map((link) => ({ ...link, media: link.open ? null : mediaKind(link.url) })),
    githubReview: candidate.event.code === "github-review" ? candidate.event.detail : undefined,
    compactUrl,
    canCapture, nativeFrames: captureHistory(view.data, candidate.id),
    marksUrl: canCapture
      ? view.compactUrl?.(candidate.id, candidate.commit, candidate.round) : undefined,
    feedbackUrl: actions.includes("feedback") && view.feedbackUrl ? view.feedbackUrl(candidate.id, candidate.commit) : null,
    launchable, setupOnly, unavailableDestinations,
    installPending: candidate.event.code === "merged-not-installed",
    tryIt: build?.try ?? null,
    trial: trialCard(candidate, view.joined?.(candidate) ?? [], actions.includes("feedback")),
    pendingFeedback: candidate.pendingFeedback ? {
      token: candidate.pendingFeedback.token,
      agentId: candidate.pendingFeedback.agentId,
      round: candidate.pendingFeedback.target.round,
    } : undefined,
    lastFeedbackAt: candidate.feedback?.at(-1)?.at ?? "",
    lastFeedback: (() => {
      const last = candidate.feedback?.at(-1);
      return last ? { round: last.round, text: last.text, marks: last.marks } : null;
    })(),
    agentId: candidate.agentId,
    actions,
  };
}

export function contributeServer(server: PluginServerContext, options?: {
  packagedRepo?: string;
  exposeStore?(store: Store, lineFor: (paseo: Paseo) => Line, currentVersion: (command: string) => string | null): void;
  filterRecords?(data: string, store: Store, paseo: Paseo, active: Line, candidate?: string): Promise<Candidate[]>;
}): () => Promise<void> {
  const config = loadConfig(undefined, options?.packagedRepo);
  ensureDirs(config);
  const store = new Store(config.data);
  const deck = new Deck(config);
  const downloads = new Downloads(config.data, config.downloads.host, config.downloads.port, config);
  void downloads.start().then(() => {
    if (downloads.problem) console.error(`workshop: ${downloads.problem}`);
  });
  const media = new Media(config.data);
  // The feedback page reaches the line the screen made; until the screen has been opened there is none.
  downloads.feedbackTitle = (id) => {
    const candidate = store.get(id);
    return candidate && actionsFor(candidate).includes("feedback") ? { title: candidate.title, revision: candidate.commit } : null;
  };
  downloads.compactTrial = id => {
    const candidate = store.get(id);
    if (!candidate?.trial || !actionsFor(candidate).includes("feedback")) return null;
    const canPreview = permits(candidate.trial.destinations, "assembly");
    const native = supportsNativeMarks(candidate) && permits(candidate.trial.destinations, "host");
    if (!canPreview && !native) return null;
    const { works, fails } = FORM_TEXT[candidate.trial.form];
    return { title: candidate.title, project: candidate.project, revision: candidate.commit, round: candidate.round,
      nativeMarks: native ? nativeMarksDir(config.data, id, candidate.commit, candidate.round) : undefined,
      lastFeedback: candidate.feedback?.at(-1)?.at ?? "", works, fails, items: candidate.trial.items.map(item => {
        const url = canPreview ? hostedLiveProof(item, "proof") : undefined;
        return { title: item.title, expect: item.expect, proofPath: url ? "/offline" + new URL(url).pathname : undefined };
      }) };
  };
  downloads.onFeedback = async (id, text, files, revision, marks, expected, intent) =>
    line ? line.act(id, "feedback", text, files, revision, marks, undefined, expected, intent) : { ok: false, message: "I could not send feedback. The delivery worker has not started.\n\nOpen workshop in Paseo and try again.\n\nwayfinder-worker-inactive" };
  const onboard = new Onboard(config);
  let line: Line | null = null;
  const lineFor = (paseo: Paseo): Line => {
    if (!line) {
      line = new Line({ config, store, deck, entire: entireCli, downloads, agents: agentsOf(paseo),
        readLimits: () => checkLimits(loadConfig()),
        detach: (id, run, from) => enqueue(config.data, id, run, from),
      });
    }
    return line;
  };
  options?.exposeStore?.(store, lineFor, command => deck.current(command));

  // The command line hands its pipelines to this process while it is alive, so reviewers run as
  // background agents. `alive` says so; `queue/` holds what is waiting.
  const alive = join(config.data, "plugin.alive");
  let ticks = 0;
  let worker: Awaited<ReturnType<typeof claimLock>> = null;
  let stopping = false;
  let activePass: Promise<void> | undefined;
  let reconciliation: Promise<void> | undefined;
  function reconcile(active: Line, startup: boolean): void {
    if (reconciliation) return;
    reconciliation = active.reconcile(startup)
      .catch(error => console.error("assembly reconciliation:", error))
      .finally(() => { reconciliation = undefined; });
  }
  const pass = async () => {
    if (!line) return;
    if (!worker) {
      worker = await claimLock(join(config.data, "work", "delivery-worker.lock"));
      if (!worker || stopping) return;
      writeFileSync(alive, `${process.pid}\n`);
      for (const job of takeJobs(config.data)) void line.runPipeline(job.id, job.run, job.from);
      reconcile(line, true);
    }
    if (stopping) return;
    ticks += 1;
    writeFileSync(alive, `${process.pid}\n`);
    for (const job of takeJobs(config.data)) {
      void line.runPipeline(job.id, job.run, job.from);
    }
    if (ticks % 1800 === 0) {
      const listed = store.list();
      media.sweep(listed.flatMap(candidate => publishedUrls(candidate)).map(url => downloads.fileOf(url)).filter((file): file is string => !!file));
      downloads.sweepFeedback(listed.map(candidate => candidate.id));
    }
    if (ticks % 30 === 0) reconcile(line, false);
  };
  const tick = setInterval(() => {
    if (stopping || activePass) return;
    activePass = pass().catch(error => console.error("assembly worker:", error)).finally(() => { activePass = undefined; });
  }, 2000);

  const submit = defineAgentTool({
    name: "submit_candidate",
    title: "Submit candidate",
    description:
      "Hand your committed work to the owner's assembly line: project checks, an independent review by another agent, " +
      "a trial build, then the owner's decision. Call it once the change is complete and committed on your branch. " +
      "It returns at once; results arrive later as a message.",
    input: z.object({
      title: z.string().min(3).max(100).describe("A short name for the change, as the owner would say it"),
      unverified: z.string().max(1000).optional().describe("Consequential behavior still unverified on this revision"),
      summary: z.string().min(10).max(4000).describe("What was asked, what you changed, and what the owner should try"),
      nativeMarks: z.enum(["qt", "none"]).optional().describe("Override native trial marking for this round. Omit to inherit the project setting."),
      destinations: z.object({ only: z.array(z.enum(DESTINATIONS)).optional(), add: z.array(z.enum(DESTINATIONS)).optional(), exclude: z.array(z.enum(DESTINATIONS)).optional() }).strict().optional().describe("Translate explicit destination requests from the initiating prompt. Omit to inherit project defaults. Also on Android adds android. Android only replaces the default list."),
      inside: z.boolean().optional().describe("Require an interactive trial in the line. Set false for the ordinary form on this submission."),
      form: z.enum(FORMS).optional().describe(
        "How the owner tries this change; defaults to the project's. run: open the build. device: put it on a phone, watch or other device. " +
        "host: open it inside its host app on a spare profile. data: show what it will write to the owner's own data, without writing it. " +
        "looks: before and after pictures. words: the changed passages, found from the diff. evidence: claims beside their proof, nothing to run."),
      items: z.array(z.object({
        title: z.string().min(2).max(300).describe("One thing to try, or one effect, scene or claim"),
        expect: z.string().min(2).max(1000).describe("What should happen"),
        proof: z.string().max(2000).optional().describe("A file (absolute, or in the worktree) or https link showing it: a picture or recording for looks, the dry-run output for data, the source artifact for a claim, such as a raw test report or CI run"),
        before: z.string().max(2000).optional().describe("For looks: the same scene before the change"),
      })).max(40).optional().describe("The things to try, numbered on the card; the owner marks each works or fails"),
      after: z.string().max(200).optional().describe("Candidate ID this branch builds on. Its submitted revision must land first."),
      with: z.array(z.string().max(200)).max(8).optional().describe("Candidates in other repositories that are one change with this one (\"project:branch\" or candidate id); they are accepted together"),
    }),
    async execute(input, { agent, paseo }) {
      const outcome = await lineFor(paseo).submit({
        agentId: agent.id, agentProvider: agent.provider, cwd: agent.cwd, title: input.title, summary: input.summary, unverified: input.unverified, after: input.after,
        trial: { nativeMarks: input.nativeMarks, destinations: input.destinations, inside: input.inside, form: input.form, items: input.items, with: input.with },
      });
      return { text: outcome.message, isError: !outcome.ok };
    },
  });

  server.addHook("agent.open.before", async ({ request }, { paseo }) => {
    lineFor(paseo);
    if (request.labels?.assembly === REVIEWER || request.purpose !== "interactive") return;
    try {
      const top = await worktreeTop(request.cwd);
      if (!top || !readProject(top)) return;
    } catch (error) {
      console.error(`assembly: ${request.cwd}: ${String((error as Error).message)}`);
      return;
    }
    return {
      ...request,
      tools: [...request.tools, submit],
      appendSystemPrompt: [...(request.appendSystemPrompt ?? []), GUIDE, ...(config.writingStyle ? [config.writingStyle] : [])],
    };
  });

  server.handle(listRpc, async (input, { paseo }) => {
    const active = lineFor(paseo);
    const baseRecords = options?.filterRecords
      ? await options.filterRecords(config.data, store, paseo, active, input.candidate)
      : store.list();
    const records = baseRecords.sort((a, b) => ORDER[attention(a)] - ORDER[attention(b)] || b.updatedAt.localeCompare(a.updatedAt));
    const listed = records.slice(0, 60);
    const requested = records.find(record => record.id === input.candidate);
    if (requested && !listed.includes(requested)) listed.push(requested);
    return {
      cards: await Promise.all(listed.map(async (candidate) => card(candidate, candidate.buildName ?? buildName(config.data, candidate.id, candidate.commit, candidate.round), {
          data: config.data, deckCurrent: (command) => deck.current(command), compactUrl: downloads.problem ? undefined : downloads.compactUrl.bind(downloads), feedbackUrl: (id, revision) => downloads.feedbackUrl(id, revision),
          joined: (one) => active.joined(one).found,
          dependency: actionsFor(candidate).includes("accept") ? await active.dependency(candidate) : undefined,
        }))),
      decks: deck.commands().map((command) => ({
        command, current: deck.current(command), versions: deck.versions(command).slice(0, 8),
      })).filter(deck => deck.current || deck.versions.length),
      projects: onboard.list(),
    };
  });
  server.handle(mediaRpc, async (input) => {
    // Only files the line published for a card that is still listed.
    const listed = store.list().some((candidate) => publishedUrls(candidate).includes(input.url));
    const file = listed ? downloads.fileOf(input.url) : null;
    if (!file || !mediaKind(file)) throw new Error("That file is not available any more.");
    const kind = mediaKind(file);
    if ((input.part === "text") !== (kind === "text") || (input.part === "image" && kind !== "image")) throw new Error("That file cannot be shown this way.");
    if (input.part === "text") return { items: [{ at: null, mime: "text/plain", base64: "", text: media.text(file) }] };
    if (input.part === "image") return { items: [{ at: null, ...(await media.image(file)) }] };
    if (input.part === "video") return { items: [{ at: null, ...(await media.video(file)) }] };
    return { items: (await media.stills(file)).map((still) => ({ at: still.at, ...still.image })) };
  });
  server.handle(liveRpc, (input, { paseo }) => lineFor(paseo).live(input));
  server.handle(historyRpc, async ({id}) => {
    const candidate = store.get(id);
    return candidate ? feedbackHistory(candidate) : [];
  });
  server.handle(laterRpc, async input => {
    if (input.dismiss) dismiss(config.data, input.dismiss);
    return later(config.data);
  });
  server.handle(markupRpc, (input, { paseo }) => lineFor(paseo).markup(input, media));
  server.handle(outstandingRpc, async (_input, { paseo }) => ({ items: await lineFor(paseo).outstanding() }));
  server.handle(launchRpc, (input, { paseo }) => {
    if (input.round !== undefined && store.get(input.id)?.round !== input.round) return { ok: false, message: closedTrial };
    return lineFor(paseo).launch(input.id, input.revision, input.values);
  });
  server.handle(compactWindowRpc, async (input, { paseo }) => {
    lineFor(paseo);
    const trial = downloads.compactTrial?.(input.id);
    if (!trial || trial.revision !== input.revision || trial.round !== input.round || !trial.items.some(item => item.proofPath))
      return { ok: false, message: closedTrial };
    const url = await downloads.desktopUrl(input.id, trial.revision, trial.round);
    const command = compactCommand(url, join(config.data, "compact-browser"));
    const result = await launchDetached(input.id, config.data, command);
    return { ok: result.ok, message: result.ok ? "Compact window opened on the host." : notice("compact-launch-failed",
      "I left the trial as it was.", "The desktop did not start its browser window.",
      "Check the desktop session and open the trial again.") };
  });
  server.handle(actRpc, async (input, { paseo }) => {
    const attachments = input.attachments ?? [];
    const bytes = attachments.reduce((total, item) => total + Buffer.byteLength(item.base64, "base64"), 0);
    if (attachments.length && (input.action !== "feedback" || bytes > MAX_FEEDBACK_BYTES)) {
      return { ok: false, message: notice("feedback-files-refused", "Nothing was sent.",
        "Attachments belong to feedback and may total up to 8 MiB.", "Remove files until the message fits and choose Send feedback.") };
    }
    const uploads = attachments.map(item => ({ name: item.name, arrayBuffer: async () => Uint8Array.from(Buffer.from(item.base64, "base64")).buffer }));
    const images = attachments.filter(item => ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(item.mime))
      .map(item => ({ mimeType: item.mime, data: item.base64 }));
    return downloads.withFeedbackFiles(input.id, uploads, paths =>
      lineFor(paseo).act(input.id, input.action, input.text ?? "", paths, input.revision, (input.marks ?? []) as Mark[], images.length ? images : undefined, input.expected, input.intent));
  });
  server.handle(settleFeedbackRpc, (input, { paseo }) =>
    lineFor(paseo).settleFeedback(input.id, input.token, input.outcome === "delivered"));
  server.handle(onboardRpc, (input) => onboard.start(input.link, input.check ? [input.check] : [], input.copyToEntire, input.inside || input.destinations?.includes("assembly"), input.preview, input.destinations));
  server.handle(testTrialRpc, input => onboard.testTrial(input.id));
  server.handle(confirmProjectRpc, (input) => onboard.confirm(input.id));
  server.handle(useVersionRpc, async (input) => {
    const done = await deck.use(input.command, input.version);
    return { ok: done.ok, message: done.notes || (done.ok ? "Switched." : "Could not switch.") };
  });
  server.handle(statusRpc, async (_input, { paseo }) => ({ host: hostname(), rows: await lineFor(paseo).status() }));

  return async () => {
    stopping = true;
    clearInterval(tick);
    await activePass;
    await reconciliation;
    if (line) await line.idle();
    if (worker) {
      rmSync(alive, { force: true });
      await worker.close();
    }
    await downloads.stop();
  };
}
