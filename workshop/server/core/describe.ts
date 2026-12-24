import { notice, splitNotice } from "../../shared/notice.ts";
// Everything the owner reads about a candidate is rendered here, from its current facts, at the moment
// it is read. Nothing rendered is stored, so nothing shown can be out of date.
import { TERMINAL, type Candidate, type Stage } from "./store.ts";
import { duration } from "./checks.ts";
import { FORM_TEXT } from "./trial.ts";

/** Whether the owner gets something to open, or judges from what the card shows. */
export function runsSomething(candidate: Candidate): boolean {
  const form = candidate.trial?.form;
  if (form) return form === "run" || form === "device" || form === "host";
  return !!candidate.build;
}

export interface View {
  /** The version a deck command runs now, to say whether an accepted build is the one running. */
  /** The card shows routine status and revision history in their own fields. */
  card?: boolean;
  deckCurrent(command: string): string | null;
}

const short = (sha?: string) => (sha ?? "").slice(0, 7);

export function needsRepair(candidate: Candidate): boolean {
  return candidate.remote === "entire" && candidate.stage === "ready" &&
    (!candidate.trail?.binding || candidate.event.code === "repair-needed");
}

export function stageLabel(candidate: Candidate): string {
  if (candidate.stage === "ready" && candidate.event.code === "base-conflict") return "merge conflict";
  if (candidate.event.code === "github-review") return "GitHub merge pending";
  if (needsRepair(candidate)) return "submission needs repair";
  if (candidate.event.code === "merged-not-installed") return "merged, not installed";
  if (candidate.stage === "ready" && !runsSomething(candidate)) return "ready to judge";
  return ({
    submitted: "submitted", checking: "running checks", reviewing: "in review", building: "building",
    ready: "trial ready", changes: "back with the agent", working: "agent working on your feedback",
    accepting: "merging", deployed: "accepted", rejected: "rejected", superseded: "superseded",
    abandoned: "abandoned", failed: "stopped",
  } as const satisfies Record<Stage, string>)[candidate.stage];
}

/** Where a candidate belongs on the screen: the owner's turn, in motion, or decided. */
export function attention(candidate: Candidate): "waiting" | "running" | "decided" {
  if (candidate.event.code === "merged-not-installed") return "waiting"; // merged, and one step is left for the owner
  if (TERMINAL.has(candidate.stage)) return "decided";
  return candidate.stage === "ready" || candidate.stage === "failed" ? "waiting" : "running";
}

/** True when a result recorded against `commit` describes the candidate as it is now. */
export function current(candidate: Candidate, commit: string | undefined): boolean {
  return !!commit && commit === candidate.commit;
}

/** The one sentence under the stage, from the last event and the present state. */
/** Event codes under which a candidate may be waiting for a build or review slot, or for memory. */
const WAITING = new Set(["building", "reviewing", "accepting", "rebuild", "rerun"]);

export function describe(candidate: Candidate, view: View): string {
  const { code, detail } = candidate.event;
  const c = short(candidate.commit);
  const build = candidate.build && current(candidate, candidate.build.commit) ? candidate.build : undefined;
  const lines: string[] = [];
  if (needsRepair(candidate)) return "Your trial is saved. Repair the submission to check whether this revision landed or needs a fresh Entire record.";
  switch (code) {
    case "base-conflict": lines.push("The tested revision conflicts with its base. Send it to the agent to resolve and submit for another trial."); break;
    case "resolve-requested": lines.push("The agent has the conflict and will submit the revised commit for trial."); break;
    case "repaired": lines.push("Submission repaired. This is the build you tried. Accept when you’re ready."); break;
    case "submitted": lines.push(`Round ${candidate.round}: ${c} submitted.`); break;
    case "rerun": lines.push(`Running the line again on ${c}.`); break;
    case "rebuild": lines.push(`Building ${c} again.`); break;
    case "checking": {
      const progress = candidate.checkProgress;
      const elapsed = progress?.startedAt ? Math.max(0, (Date.now() - progress.startedAt) / 1000) : null;
      lines.push(!progress ? "Preparing project checks." : elapsed === null ? "Waiting for a check slot."
        : `Running project checks. ${duration(elapsed)} elapsed of ${duration(progress.limitSeconds)} for this command.`);
      break;
    }
    case "no-checks": lines.push("This project has no checks."); break;
    case "check-failed": lines.push(splitNotice(detail ?? "").code ? detail! : `A check failed: ${detail ?? ""}`.trim()); break;
    case "worktree-changed": lines.push("The worktree changed while the checks ran; sent back to the agent."); break;
    case "reviewing": lines.push("An independent reviewer is reading the change."); break;
    case "review-changes": lines.push(`The reviewer asked for changes (round ${candidate.round} of ${detail ?? "?"}).`); break;
    case "building": lines.push(`Building ${c}.`); break;
    case "build-failed": lines.push(`The trial build of ${c} failed.`); break;
    case "downloads-off": lines.push(`Built, but downloads are off: ${detail ?? ""}`.trim()); break;
    case "ready":
      lines.push(candidate.review?.unresolved && current(candidate, candidate.review.commit)
        ? notice("review-findings-open", `I left ${candidate.base} at its previous revision.`, "The reviewer left findings open.", "Read the findings before acceptance.")
        : readyLine(candidate, view.card));
      break;
    case "feedback": lines.push("Feedback sent to the agent."); break;
    case "accepting": lines.push("Merging."); break;
    case "github-review": lines.push(notice("github-review", "I kept the candidate open.", `I could not confirm that ${c} landed on ${candidate.base}.`, "Choose Accept again, or open GitHub to see what the pull request requires.")); break;
    case "accept-refused": lines.push(`Not merged. ${detail ?? ""}`.trim()); break;
    case "accept-interrupted": lines.push("A merge was interrupted and did not happen; Accept again if you still want it."); break;
    case "merged": {
      const merged = short(candidate.deployed?.commit);
      if (build?.kind === "deck" && build.command && candidate.deployed?.version) {
        const now = view.deckCurrent(build.command);
        lines.push(`Merged as ${merged}; ${build.command} ${candidate.deployed.version}${now === candidate.deployed.version ? " is running" : ` was filed (${now ?? "nothing"} runs now)`}.`);
      } else if (build?.kind === "artifact" && build.setup && build.setupCompleted === `${candidate.deployed?.commit}:accepted`) {
        lines.push(`Merged as ${merged}; the accepted version is installed.`);
      } else lines.push(`Merged as ${merged}.`);
      break;
    }
    case "merged-not-installed": lines.push(notInstalledNotice(candidate)); break;
    case "install-passed-over": lines.push(`Merged as ${short(candidate.deployed?.commit)}. Its installation was passed over: ${detail ?? "a newer revision"} was accepted after it.`); break;
    case "merged-not-built": lines.push(`Merged as ${short(candidate.deployed?.commit)}, but ${candidate.base} held more than this candidate, so nothing was built.`); break;
    case "merged-build-failed": lines.push(`Merged as ${short(candidate.deployed?.commit)}, but its build failed: ${detail ?? ""}`.trim()); break;
    case "rejected": lines.push(`Rejected.${detail ? ` ${detail}` : ""}`); break;
    case "superseded": lines.push(`Superseded: its commit reached ${candidate.base} through ${detail ?? "another candidate"}.`); break;
    case "abandoned": lines.push(`Abandoned: ${detail ?? "its branch is gone"}.`); break;
    case "stopped": lines.push(`Stopped: ${detail ?? "unknown reason"}`); break;
    case "resumed": lines.push(`Started again on ${c} after the line itself restarted.`); break;
    default: lines.push("");
  }
  // Heavy work waiting its turn on this machine (slots.ts) says why, whatever the stage's own sentence is.
  if (WAITING.has(candidate.event.code) && candidate.event.detail?.startsWith("waiting for")) lines.push(`${candidate.event.detail[0].toUpperCase()}${candidate.event.detail.slice(1)}.`);
  // Facts that change what the card means, whatever the last event was.
  if (!TERMINAL.has(candidate.stage) && candidate.head && candidate.head !== candidate.commit) {
    lines.push(`The branch has moved to ${short(candidate.head)}; everything here is for ${c}.`);
  }
  if (candidate.untold && !TERMINAL.has(candidate.stage)) lines.push(`The agent could not be told: ${candidate.untold}`);
  if (!view.card && candidate.sameRevision) lines.push(`Revision ${c} is unchanged from the previous round.`);
  else if (!view.card && candidate.replaces && !TERMINAL.has(candidate.stage)) lines.push(`Replaces ${short(candidate.replaces)}.`);
  if (candidate.after) lines.push(`Depends on ${candidate.after.title} (${candidate.after.id}, ${short(candidate.after.commit)}). This candidate is accepted after that revision.`);
  // A trial installation its removal command left behind is the owner's to clear, whatever else the card says.
  const left = candidate.build?.leftover;
  if (left && !splitNotice(lines[0] ?? "").code) lines[0] = leftoverNotice(lines[0] ?? "", left.notes);
  else if (left) lines.push(`The trial installation is still in place; its removal command stopped: ${lastLine(left.notes)}`);
  const message = splitNotice(lines[0] ?? "");
  return [message.body, ...lines.slice(1), message.code].filter(Boolean).join("\n\n");
}

/** Marks an event detail that lists what the installer still needs from the owner. */
export const NEEDS = "needs: ";

const lastLine = (text: string) => text.trim().split("\n").pop()?.trim() ?? "";

/** Accept merged, but the accepted version is not installed: why, and the one thing that finishes it. */
export function notInstalledNotice(candidate: Candidate): string {
  const detail = candidate.event.detail ?? "";
  const cause = detail.startsWith(NEEDS)
    ? `The installer needs ${detail.slice(NEEDS.length)}.`
    : `The installer stopped at: ${lastLine(detail) || "nothing"}`;
  return notice("merged-not-installed",
    `Merged as ${short(candidate.deployed?.commit)}. The accepted version is not installed.`, cause,
    `Choose Install accepted version on the card, or run wayfinder launch ${candidate.id}.`);
}

/** A decision went through, but the trial installation is still where its setup put it. */
export function leftoverNotice(done: string, notes: string): string {
  return notice("trial-removal-failed",
    `${done || "The decision stands."} The trial installation is still in place.`,
    `Removal stopped at: ${lastLine(notes) || "nothing"}`,
    "Remove the trial installation by hand, then choose I removed it.");
}

/** What "ready" means for this candidate: a trial to run, or a judgement from what the card shows. */
function readyLine(candidate: Candidate, card = false): string {
  const trial = candidate.trial;
  const with_ = trial?.with.length ? ` It is joined with ${trial.with.join(", ")}; they are accepted together.` : "";
  const ready = card ? "" : "Trial ready.";
  const judge = card ? "" : "Ready to judge.";
  if (!trial) return candidate.build ? ready : (judge + " Nothing was built to try. Read the summary and review.").trim();
  // The card's trial section names the form and how to try it; this line only says whose turn it is.
  if (runsSomething(candidate)) return (ready + with_).trim();
  const none = trial.items.length ? "" : ` Nothing was named to try; judge it by its summary and the review (${FORM_TEXT[trial.form].label.toLowerCase()}).`;
  return (judge + none + with_).trim();
}
