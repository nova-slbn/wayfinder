import { setTimeout as delay } from "node:timers/promises";
import { enqueue, takeJobs } from "../server/core/queue.ts";
import { claimLock } from "../server/core/slots.ts";
import { capabilities, failure, result } from "./contract.ts";
import { destinationList } from "../shared/destinations.ts";
import { testPreviewSetup, previewPathNotice } from "../server/core/preview.ts";
import { notice, splitNotice } from "../shared/notice.ts";
// The line from a terminal: the same core as the plugin, with agents reached through the `paseo` command.
import { intents, type Intent } from "../shared/feedback.ts";
// Agents can call it (`assembly submit`), and so can the owner (`assembly list`, `assembly accept <id>`).
import { spawn } from "node:child_process";
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ensureDirs, loadConfig, type Config } from "../server/core/config.ts";
import { availableProviders } from "../server/core/reviewer.ts";
import { parseMark, trialFromArgs, type Mark } from "../server/core/trial.ts";
import { Deck } from "../server/core/deck.ts";
import { Downloads } from "../server/core/downloads.ts";
import { entireCli } from "../server/core/entire.ts";
import { Onboard, type Onboarding } from "../server/core/onboard.ts";
import { attention, describe } from "../server/core/describe.ts";
import { actionsFor, Line, stageLabel, type Agents } from "../server/core/line.ts";
import { run } from "../server/core/run.ts";
import { candidateIdentity, Store } from "../server/core/store.ts";

const USAGE = `assembly: the workshop (same trials as in Paseo)

  assembly submit --title "..." --summary "..."   hand the committed work in this worktree to the workshop (for agents)
      [--native-marks qt|none] [--surface inside|auto] [--form run|device|host|data|looks|words|evidence]
      [--item "what to try => what should happen" [--proof FILE] [--before FILE]]...  [--with PROJECT:BRANCH]...
      [--worktree PATH] [--after CANDIDATE-ID] [--agent ID]
  assembly list                                   candidates and what can be done with each
  assembly show ID                                one candidate in full
  assembly accept ID                              merge it and file the build of the merge (the owner's decision)
  assembly repair ID                              reconnect the tested revision to Entire after a submission problem
  assembly reject ID                              close it and put the previous build back
  assembly file ID                                retry filing after a merge
  assembly cleared ID                             say a trial installation left behind has been removed by hand
  submit --unverified "..."                      name consequential behavior still untested
  feedback --intent change|observe|understand|experiment
  assembly feedback ID "what should change"       send the owner's feedback to its agent
      [--mark N=works|fails[:note]]...             mark the card's things to try by number
  assembly retry ID | assembly rebuild ID         retry the full submission, or only the build, again on the same commit
  assembly check                                  settle open candidates, then list work no candidate covers
  assembly launch ID                              start a candidate's build on this machine's desktop
  assembly status                                 check limits, Entire login, deck check, phone builds, free space
  assembly test-preview [--worktree PATH]          build and test the committed trial for this world in the workshop viewer
  assembly onboard LINK [--destinations assembly,host,android] [--inside] [--preview FILE] [--check "command"] [--copy-to-entire PROJECT]       add a world to the workshop from its entire.com or github.com link;
                                                  the test command is found in the repository when not given
  assembly projects                               the worlds set up so far and what is left for the owner

An agent must not run accept, reject or onboard on its own; they are the owner's.`;

const PROMPT_LIMIT = 100000; // one command-line argument holds 128 KiB at most

let config: ReturnType<typeof loadConfig>;
let store: Store;
let executable = "assembly";
let json = false;
let activeCommand = "help";
const self = resolve(process.argv[1] ?? fileURLToPath(import.meta.url));

async function paseo(args: string[], timeoutMs = 60000) {
  return run("paseo", args, { timeoutMs, keep: 400000 });
}

const agents: Agents = {
  recordFeedbackAttempt: true,
  providers: availableProviders,
  async feedbackRecipientProblem(agentId) {
    const checked = await paseo(["inspect", agentId, "--json"]);
    if (checked.code !== 0) return "Paseo could not verify the candidate’s agent.";
    const agent = JSON.parse(checked.out) as { Archived?: boolean; ArchivedAt?: string | null };
    if (agent.Archived || agent.ArchivedAt) return "The candidate’s agent session is archived.";
  },
  async send(agentId, text) {
    const file = join(config.data, "work", `message-${process.pid}-${Date.now()}.txt`);
    writeFileSync(file, text);
    try {
      const sent = await paseo(["send", agentId, "--prompt-file", file, "--behavior", "queue", "--no-wait"]);
      if (sent.code !== 0) throw new Error(sent.out.trim().slice(-300) || "paseo send failed");
    } finally {
      rmSync(file, { force: true });
    }
  },
  async review(request) {
    let prompt = request.prompt;
    if (prompt.length > PROMPT_LIMIT) {
      const cut = prompt.lastIndexOf("\nJudge whether the change");
      prompt = `${prompt.slice(0, PROMPT_LIMIT - 4000)}\n\n[The diff is cut here. Read the changed files for the rest.]\n${cut > 0 ? prompt.slice(cut) : ""}`;
    }
    const minutes = Math.max(1, Math.round(request.timeoutMs / 60000));
    const started = await paseo([
      "run", "--provider", request.provider, ...(request.mode ? ["--mode", request.mode] : []),
      "--cwd", request.cwd, "--title", request.title, "--label", "assembly=reviewer",
      "--wait-timeout", `${minutes}m`, "--json", prompt,
    ], request.timeoutMs + 60000);
    const id = /"agentId":\s*"([^"]+)"/.exec(started.out)?.[1];
    if (!id) return { text: null, error: `the reviewer could not be started: ${started.out.trim().slice(-300)}` };
    try {
      let status = /"status":\s*"([^"]+)"/.exec(started.out)?.[1];
      // Anything the reviewer needs approval for is refused, never allowed; then it carries on.
      for (let refusals = 0; status !== "completed" && refusals < 12; refusals += 1) {
        const pending = await paseo(["permit", "ls", "--json"]);
        if (!pending.out.includes(id.slice(0, 7))) break;
        await paseo(["permit", "deny", id, "--all"]);
        const waited = await paseo(["wait", id, "--timeout", String(minutes * 60), "--json"], request.timeoutMs + 60000);
        status = /"status":\s*"idle"/.test(waited.out) ? "completed" : status;
      }
      const logs = await paseo(["logs", id, "--filter", "text", "--tail", "3", "--json"]);
      let text: string | null = null;
      try {
        const items = (JSON.parse(logs.out) as { items: { type: string; text: string }[] }).items;
        text = items.filter((item) => item.type === "assistant_message").pop()?.text ?? null;
      } catch {
        text = null;
      }
      return status === "completed" ? { text } : { text, error: `the reviewer ended as ${status ?? "unknown"}` };
    } finally {
      await paseo(["archive", id]);
    }
  },
};

/** Lines this command made, so it can wait for removals they started before it ends. */
const lines: Line[] = [];
function makeLine(withDownloads: boolean): Line {
  const made = newLine(withDownloads);
  lines.push(made);
  return made;
}
export function browserLine(profile: Config, records: Store): Line {
  config = profile;
  store = records;
  return newLine(false);
}
function newLine(withDownloads: boolean): Line {
  // The plugin, when it is running, owns the download port; a second listener here would only fail.
  const downloads = withDownloads ? new Downloads(config.data, config.downloads.host, config.downloads.port, config) : null;
  return new Line({
    config, store, deck: new Deck(config), entire: entireCli, downloads, agents,
    detach(id, runNumber, from) {
      enqueue(config.data, id, runNumber, from);
      if (workerActive()) return;
      mkdirSync(join(config.data, "logs"), { recursive: true });
      const log = openSync(join(config.data, "logs", `${id}.log`), "a");
      spawn(process.execPath, [self, "_worker"], { detached: true, stdio: ["ignore", log, log] }).unref();
      closeSync(log);
    },
  });
}

function option(args: string[], name: string): string {
  const at = args.indexOf(`--${name}`);
  return at >= 0 && args[at + 1] ? args[at + 1] : "";
}

function workerActive(): boolean {
  try { return Date.now() - statSync(join(config.data, "plugin.alive")).mtimeMs < 10000; }
  catch { return false; }
}

async function doctor(): Promise<number> {
  const commands = { git: ["--version"], flock: ["--version"], paseo: ["status", "--json"] };
  const probes = await Promise.all(Object.entries(commands).map(async ([name, args]) =>
    ({ name, available: (await run(name, args, { timeoutMs: 4000 })).code === 0 })));
  const worker = workerActive();
  const data = { node: process.version, dataDirectory: config.data, deckDirectory: config.deck, worker,
    probes, optional: ["Entire", "GitHub CLI", "Android SDK", "desktop build recipes"] };
  return emit(data, [`Node ${data.node}`, `Records: ${data.dataDirectory}`, `Paseo worker: ${worker ? "active" : "idle"}`,
    ...probes.map(probe => `${probe.name}  ${probe.available ? "ready" : "unavailable"}`)].join("\n"));
}

async function drainWorker(recover = false): Promise<void> {
  const line = makeLine(true);
  line.detach = null;
  try {
    await line.downloads?.start();
    // Start a recorded run from its queue entry before looking for orphaned work.
    const runQueued = () => {
      for (const job of takeJobs(config.data)) void line.runPipeline(job.id, job.run, job.from);
    };
    runQueued();
    if (recover) await line.reconcile(true);
    do {
      runQueued();
      await delay(200);
    } while (line.running.size);
    await line.finishPipelines();
  } finally {
    await line.downloads?.stop();
  }
}

async function main(args: string[]): Promise<number> {
  const [command, ...rest] = args;
  if (command === "capabilities") return emit(capabilities, JSON.stringify(capabilities, null, 2));
  if (!command || ["help", "--help", "-h"].includes(command) || (executable === "wayfinder" && rest.includes("--help"))) {
    const extra = executable === "wayfinder" ? `

  wayfinder capabilities                      discover the command contract
  wayfinder doctor                            inspect prerequisites and the delivery worker
  wayfinder recover                           resume interrupted work when the worker is offline
  wayfinder --json show ID                    inspect a candidate and its feedback target
  wayfinder feedback ID --revision SHA --round N --last-feedback TIME "note"
  Use --last-feedback= when show reports an empty lastFeedback.
  wayfinder feedback-recover ID TOKEN delivered|unsent   record an observed outcome
  Add --json before a command for the protocol-1 response.
  Existing assembly records and assembly.json keep their names alongside workshop.json.
` : "";
    const usage = (executable === "wayfinder" ? USAGE.replaceAll(/\bassembly(?=[: ])/g, "wayfinder") : USAGE) + extra;
    return emit({ usage }, usage);
  }
  config = loadConfig();
  if (command === "doctor") return doctor();
  ensureDirs(config);
  store = new Store(config.data);
  switch (command) {
    case "submit": {
      const title = option(rest, "title");
      const summary = option(rest, "summary");
      const agentId = option(rest, "agent") || process.env.PASEO_AGENT_ID || "";
      if (!title || !summary) return fail('submit needs --title "..." and --summary "..."');
      if (!agentId) return fail("I have no Paseo agent to receive updates.", "agent-required",
        `Open a Paseo agent in the worktree or use a known recipient with ${executable} submit --agent ID --title "..." --summary "...".`);
      const seen = await paseo(["inspect", agentId, "--json"]);
      let provider = "unknown";
      try {
        const info = JSON.parse(seen.out) as { Provider?: string; Model?: string };
        if (seen.code !== 0 || !info.Provider) throw new Error();
        provider = `${info.Provider ?? "unknown"}/${info.Model ?? ""}`;
      } catch {
        return fail(`Paseo did not identify agent ${agentId}.`, "agent-unverified", `Check the selected host with paseo inspect ${agentId} --json.`);
      }
      const trial = trialFromArgs(rest, (path) => readFileSync(path, "utf8"));
      if ("error" in trial) return fail(trial.error);
      const outcome = await makeLine(false).submit({ agentId, agentProvider: provider, cwd: resolve(option(rest, "worktree") || "."), title, summary, unverified: option(rest, "unverified"), trial, after: option(rest, "after") || undefined });
      return emitOutcome(outcome, outcome.target && { target: outcome.target });
    }
    case "_worker": {
      const started = Date.now();
      while (!workerActive() && Date.now() - started < 4000) {
        const lock = await claimLock(join(config.data, "work", "delivery-worker.lock"));
        if (!lock) {
          await delay(200);
          continue;
        }
        try {
          await drainWorker();
        } finally {
          await lock.close();
        }
        return 0;
      }
      return 0;
    }
    case "_pipeline": {
      // Jobs started by the legacy command before a switch use the same queue.
      enqueue(config.data, rest[0], Number(rest[1]), rest[2] === "build" ? "build" : "checks");
      return main(["_worker"]);
    }
    case "list": {
      const order = { waiting: 0, running: 1, decided: 2 } as const;
      const all = store.list().sort((a, b) => order[attention(a)] - order[attention(b)] || b.updatedAt.localeCompare(a.updatedAt));
      if (json) return emit({ candidates: all.map(c => ({ ...candidateIdentity(c), stage: c.stage, title: c.title, branch: c.branch, actions: actionsFor(c), attention: attention(c) })) });
      if (!all.some((c) => attention(c) === "waiting")) console.log("Nothing is waiting for you.");
      // One candidate per physical line; full evidence remains in `assembly show ID`.
      for (const c of all.slice(0, 40)) {
        const title = c.title.replaceAll(/\s+/g, " ");
        console.log(`${c.id}  [${stageLabel(c)}]  ${c.project}  ${c.branch}  ${c.commit.slice(0, 7)}  round ${c.round}  "${title}"`);
      }
      return 0;
    }
    case "show": {
      const c = rest[0] ? store.get(rest[0]) : null;
      if (!c) return fail("I could not find the requested candidate.", "candidate-not-found", `Find an ID with ${executable} list.`);
      if (json) return emit({ candidate: c, target: candidateIdentity(c), actions: actionsFor(c), attention: attention(c) });
      console.log(JSON.stringify(c, null, 2));
      return 0;
    }
    case "feedback-recover": {
      const [id, token, outcome] = rest;
      if (!id || !token || (outcome !== "delivered" && outcome !== "unsent"))
        return fail("I need the candidate, the receipt and the observed delivery outcome.", "feedback-recovery-arguments",
          `Use ${executable} feedback-recover ID TOKEN delivered|unsent after inspecting the agent conversation.`);
      return emitOutcome(await makeLine(false).settleFeedback(id, token, outcome === "delivered"));
    }
    case "file":
    case "cleared":
    case "resolve":
    case "repair":
    case "accept":
    case "reject":
    case "retry":
    case "rebuild":
    case "feedback": {
      if (!rest[0]) return fail(`${command} needs a candidate id (assembly list)`);
      const words: string[] = [];
      const marks: Mark[] = [];
      let intent: Intent = "change";
      const target = new Map<string, string>();
      for (let at = 1; at < rest.length; at += 1) {
        const arg = rest[at];
        if (arg === "--") { words.push(...rest.slice(at + 1)); break; }
        if (command === "feedback" && arg === "--intent") {
          const choice = rest[++at] as Intent;
          if (!intents.includes(choice)) return fail(failure("feedback-intent-invalid", "I sent nothing.", "The feedback intent is unknown.", "Choose --intent change, observe, understand or experiment.")[0]);
          intent = choice;
        } else if (command === "feedback" && arg === "--mark") {
          const mark = parseMark(rest[++at] ?? "");
          if (!mark) return fail("An item mark needs N=works or N=fails and may end with :note.", "invalid-mark");
          marks.push(mark);
        } else if (arg === "--revision" || arg === "--round" || arg === "--last-feedback") {
          target.set(arg, rest[++at] ?? "");
        } else if (arg === "--last-feedback=") {
          target.set("--last-feedback", "");
        } else {
          words.push(arg);
        }
      }
      const revision = target.get("--revision");
      const round = Number(target.get("--round"));
      const lastFeedback = target.get("--last-feedback");
      const invalid = !revision || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(revision) ||
        !Number.isSafeInteger(round) || round < 1 || lastFeedback === undefined;
      if ((target.size || (executable === "wayfinder" && command === "feedback")) && invalid)
        return fail("I need the revision, round and last feedback time from the trial you inspected.", "target-required",
          `Read the target with ${executable} show ${rest[0]} --json.`);
      const outcome = await makeLine(false).act(rest[0], command, words.join(" "), [], revision, marks, undefined,
        invalid ? undefined : { round, lastFeedback }, intent);
      return emitOutcome(outcome);
    }
    case "launch": {
      const outcome = await makeLine(false).launch(rest[0] ?? "");
      if (json) return emitOutcome(outcome, { requiredInputs: outcome.requiredInputs });
      console.log(outcome.message);
      // The card's Continue setup has no place here: from a terminal the values come by the environment.
      if (outcome.requiredInputs?.length) {
        console.log(`\nFrom a terminal, give them in the environment: ${outcome.requiredInputs.map((input) => `${input.name}=...`).join(" ")} assembly launch ${rest[0]}`);
      }
      return outcome.ok ? 0 : 1;
    }
    case "recover": {
      const worker = workerActive() ? null : await claimLock(join(config.data, "work", "delivery-worker.lock"));
      if (!worker) return fail("The worker lock for this profile is unavailable.", "worker-active",
        `Check the worker and flock with ${executable} doctor before retrying.`);
      try {
        await drainWorker(true);
      } finally {
        await worker.close();
      }
      return emit({ candidates: store.list().map(candidateIdentity) }, "Recovery pass completed.");
    }
    case "check": {
      const items = await makeLine(false).outstanding();
      if (json) return emit({ items });
      if (!items.length) console.log("Nothing outstanding: every branch beyond its base has a candidate, and no worktree has uncommitted work.");
      for (const item of items) console.log(`${item.project}  ${item.where}  ${item.what.replaceAll("\n", " ")}`);
      return 0;
    }
    case "status": {
      const rows = await makeLine(false).status();
      if (json) return emit({ rows });
      for (const row of rows) console.log(`${row.tone === "ok" ? "ok  " : "WARN"} ${row.label}: ${row.value}`);
      return 0;
    }
    case "test-preview": {
      try {
        const path = resolve(option(rest, "worktree") || process.cwd());
        const { commit, result } = await testPreviewSetup(config, path);
        return emit({ result, commit }, `${result} · ${commit.slice(0, 7)}`);
      } catch (error) {
        const message = String((error as Error).message);
        return fail(splitNotice(message).code ? message : notice("trial-setup-check",
          "I left the project as it was.", message, "Correct the trial setup and run assembly test-preview again."));
      }
    }
    case "onboard": {
      if (!rest[0]) return fail("give the repository link");
      ensureDirs(config);
      const checks = rest.flatMap((arg, at) => (arg === "--check" && rest[at + 1] ? [rest[at + 1]] : []));
      const at = rest.indexOf("--copy-to-entire");
      const destination = at < 0 ? undefined : rest[at + 1] || config.onboard.entireProject;
      if (at >= 0 && (!destination || destination.startsWith("--"))) return fail(notice("entire-destination-missing", "Repository setup has not started.", "The copy option needs an Entire project.", "Run assembly onboard LINK --copy-to-entire PROJECT."));
      const pos = rest.indexOf("--preview");
      const preview = pos < 0 ? undefined : rest[pos + 1];
      if (pos >= 0 && (!preview || preview.startsWith("--"))) return fail(previewPathNotice);
      const index = rest.indexOf("--destinations");
      const destinations = index < 0 ? undefined : rest[index + 1]?.split(",");
      if (index >= 0 && !destinationList(destinations)) return fail("--destinations needs distinct assembly, host or android entries");
      const defaults = destinationList(destinations) ? destinations : undefined;
      const done = await new Onboard(config).run(rest[0], checks, destination, rest.includes("--inside") || !!preview || defaults?.includes("assembly"), preview, defaults);
      const stopped = done.trialCheck?.state === "failed" || done.steps.some(step => step.state === "failed");
      if (json) return emit(done, undefined, stopped ? 1 : 0, "project-setup-incomplete");
      printSetup(done);
      return stopped ? 1 : 0;
    }
    case "projects": {
      ensureDirs(config);
      const projects = new Onboard(config).list();
      if (json) return emit({ projects });
      for (const entry of projects) printSetup(entry);
      return 0;
    }
    default:
      return fail(`I do not have a command called ${command}.`, "unknown-command", `List commands with ${executable} help.`, 2);
  }
}

function printSetup(entry: Onboarding): void {
  console.log(`${entry.id || entry.link}${entry.running ? "  (setting up)" : ""}`);
  if (entry.trialCheck) console.log(entry.trialCheck.message);
  for (const step of entry.steps) {
    const { body, code } = splitNotice(step.note);
    if (code) {
      const paragraphs = body.split("\n\n");
      const quote = (arg: string) => "'" + arg.replaceAll("'", "'\\''") + "'";
      const args = [entry.link, ...(entry.destinations?.length ? ["--destinations", entry.destinations.join(",")] : []), ...(entry.inside ? ["--inside"] : []), ...(entry.preview ? ["--preview", entry.preview] : []), ...(entry.copyToEntire ? ["--copy-to-entire", entry.copyToEntire] : []),
        ...(entry.checks ?? []).flatMap(check => ["--check", check])];
      console.log([...paragraphs, ...(step.url ? [step.url] : []), "assembly onboard " + args.map(quote).join(" "), code].join("\n\n"));
    } else console.log(`  ${step.state.padEnd(7)} ${step.label}: ${step.note}`);
  }
}

function emit(value: unknown, message?: string, code = 0, errorCode?: string): number {
  if (json) console.log(JSON.stringify(result(activeCommand, code, value, message, errorCode)));
  else if (message !== undefined) (code ? console.error : console.log)(message);
  return code;
}

function emitOutcome(outcome: Awaited<ReturnType<Line["act"]>>, value?: unknown): number {
  if (!json && executable === "assembly") {
    console.log(outcome.message);
    return outcome.ok ? 0 : 1;
  }
  return emit(value ?? { message: outcome.message }, outcome.message, outcome.ok ? 0 : 1);
}

function fail(message: string, code = "invalid-request", action = `Read ${executable} help for the command's arguments.`, exitCode = 1): number {
  const supplied = splitNotice(message).code;
  if (json || supplied) return emit(undefined, message, exitCode, supplied ?? code);
  if (executable === "assembly") return emit(undefined, `assembly: ${message}`, exitCode);
  const [text] = failure(code, "I left the delivery records as they were.", message, action);
  return emit(undefined, text, exitCode, code);
}

export function launch(name: "assembly" | "wayfinder"): void {
  executable = name;
  const args = process.argv.slice(2);
  json = args[0] === "--json" || (name === "wayfinder" && !args.includes("--") && args.at(-1) === "--json");
  if (json) args.splice(args[0] === "--json" ? 0 : -1, 1);
  activeCommand = args[0]?.startsWith("-") ? "help" : args[0] ?? "help";
  void main(args).then(async code => {
    await Promise.all(lines.map(line => line.idle()));
    process.exitCode = code;
  }).catch(error => {
    const detail = String((error as Error).message ?? error);
    process.exitCode = json ? emit(undefined, detail, 1, "operation-failed") :
      emit(undefined, failure("operation-failed", "I could not confirm the operation's result.", detail,
        `Check ${executable} list before repeating a write.`, "Things that did not answer")[0], 1);
  });
}

