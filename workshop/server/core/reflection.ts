import type { Candidate } from "./store.ts";
import type { FeedbackRecord } from "./trial.ts";
import type { Intent } from "../../shared/feedback.ts";

export function instruction(intent: Intent, candidate: Candidate): string {
  switch (intent) {
    case "change": return `Make the changes on ${candidate.branch} in ${candidate.worktree}. Commit and submit again from that worktree. In the summary explain what changed, why, and how you checked the feedback. Identify consequential limits with --unverified.`;
    case "observe": return "Observation only. Acknowledge what you understand, including uncertainty. Do not change files, commit or resubmit.";
    case "understand": return "Explain the marked behavior at this exact revision in chat. Trace it through the relevant source locations, state and failure paths. Link the project map if available. Separate evidence from inference. Do not change files, commit or resubmit.";
    case "experiment": return "Investigate in isolation. Test a prediction with a disposable comparison if feasible. Report observations and limits in chat. Leave the project and running installation untouched. Do not commit or resubmit.";
  }
}

function evidence(c: Candidate) {
  return {
    checks: c.checks?.commit === c.commit && c.checks.reportUrl ? (c.checks.ok ? "passed" : "failed") : "no report",
    review: c.review?.commit === c.commit && c.review.round === c.round ? c.review.verdict : "no review",
    unverified: c.unverified,
  };
}

// Keep the next submission as context, never infer that it resolved a specific request.
export function snapshotFeedback(c: Candidate, nextCommit: string, summary: string) {
  for (const item of c.feedback ?? []) {
    if (item.next?.round === c.round && item.next.commit === c.commit)
      item.next.evidence = evidence(c);
    if (!item.next && item.round === c.round && item.commit === c.commit && (item.intent ?? "change") === "change")
      item.next = { round: c.round + 1, commit: nextCommit, summary };
  }
}

export function feedbackHistory(c: Candidate): FeedbackRecord[] {
  return (c.feedback ?? []).slice().reverse().map(item =>
    item.next?.round === c.round && item.next.commit === c.commit
      ? { ...item, next: { ...item.next, evidence: evidence(c) } } : item);
}

export function openQuestions(c: Candidate): string[] {
  if (c.stage !== "ready") return [];
  const gaps = [];
  if (c.unverified) gaps.push(c.unverified);
  const current = evidence(c);
  if (current.checks === "no report") gaps.push("No check report for this revision");
  if (current.review === "no review") gaps.push("No independent review for this round");
  else if (current.review === "unavailable") gaps.push("Reviewer unavailable");
  else if (c.review?.unresolved || current.review === "changes") gaps.push("Review findings remain open");
  return gaps;
}
