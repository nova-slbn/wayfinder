// A trial looked up from the sketches point. Answers can arrive late or for a
// trial that has since moved on; these rules decide what may be shown.
import type { Lookup, TrialCard } from "./sketches-lookup";

/** One line of readers: only the newest question may write its answer. */
export function turns() {
  let now = 0;
  return { take: () => ++now, holds: (turn: number) => turn === now };
}
const print = (r: Lookup | undefined) => (r?.kind === "card" ? r.fingerprint : undefined);
/**
 * What an answer does to the room. A trial that appears, leaves or changes
 * fingerprint clears the chosen sketch and the conversation list, because
 * they belonged to another revision. Only a change between two trials is
 * announced. A list answer opens the browser; any other answer closes it.
 */
export function arrive(shown: Lookup | undefined, next: Lookup) {
  const was = print(shown), now = print(next);
  return { cleared: was !== now, changed: was !== undefined && now !== undefined && was !== now, browsing: next.kind === "list" };
}
/** The conversation a trial's sketches are read from, and the scope their view state lives in. */
export const trialScope = (host: string, card: TrialCard, fingerprint: string) => JSON.stringify([host, card.agentId, fingerprint]);
export const cardFacts = (c: TrialCard) => [c.project, c.commit.slice(0, 9), "round " + c.round, c.stage].join(" · ");
export const cardEvidence = (c: TrialCard) =>
  (c.build?.commit === c.commit ? "Build matches this revision" : "Build match unverified") +
  " · " +
  (c.checks?.commit === c.commit ? (c.checks.ok ? "Checks passed" : "Checks failed") : "Checks unverified");
export const TRIAL = {
  changed: "I cleared the old preview.\nThe trial changed. Check the revision and round before choosing a sketch.\nwayfinder-target-changed",
  unavailable: "I left the trial as it was.\nThe host did not return its record. Open Browse trials again.\nwayfinder-line-read",
  history: "I could not read this conversation.\nChoose sketches to try again.\nwayfinder-history",
} as const;
