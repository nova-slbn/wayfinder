// What a person has said about one trial and not yet sent. Kept apart from
// any view so a leaf can fold away, or the star close, without losing it.
import type { Card } from "../../workshop/shared/contracts.ts";
import { MAX_FEEDBACK_BYTES, MAX_FEEDBACK_FILES, type FeedbackFile, type Intent } from "../../workshop/shared/feedback.ts";
import { MAX_MARKS } from "../../workshop/shared/markup.ts";
import { notice } from "../../workshop/shared/notice.ts";

export type Verdict = "works" | "fails";
export type Mark = { item: number; verdict: Verdict; note?: string };
export type Basis = { revision: string; round: number; lastFeedback: string };
/** A chosen file as far as the rules care. The view holds real files; nothing here reads or stores one. */
export type Attached = { readonly name: string; readonly size: number };
export type Draft = Basis & {
  text: string;
  marks: Record<number, Mark>;
  sending: boolean;
  intent: Intent;
  files: Attached[];
  /** Saved trial marks (capture keys) to send with this feedback. */
  captures: string[];
};
type Trial = Pick<Card, "id" | "revision" | "round" | "lastFeedbackAt" | "actions">;

export const basis = (card: Trial): Basis => ({
  revision: card.revision,
  round: card.round,
  lastFeedback: card.lastFeedbackAt ?? "",
});
export const blank = (card: Trial): Draft => ({ ...basis(card), text: "", marks: {}, sending: false, intent: "change", files: [], captures: [] });
export const written = (draft: Draft) => !!(draft.text.trim() || Object.keys(draft.marks).length || draft.files.length || draft.captures.length);
/** A draft belongs to the revision, round and earlier feedback it was written against. */
export const stale = (card: Trial, draft: Draft) => {
  const now = basis(card);
  return draft.revision !== now.revision || draft.round !== now.round || draft.lastFeedback !== now.lastFeedback;
};

/** The draft to show for a card, and an older one that must be dealt with before a new one starts. */
export function current(card: Trial, kept?: Draft): { draft: Draft; earlier?: Draft } {
  if (!kept || !stale(card, kept)) return { draft: kept ?? blank(card) };
  return written(kept) ? { draft: blank(card), earlier: kept } : { draft: blank(card) };
}

/** Choosing the same verdict twice takes it back, and its note with it. */
export function judge(draft: Draft, item: number, verdict: Verdict): Draft {
  const marks = { ...draft.marks };
  if (marks[item]?.verdict === verdict) delete marks[item];
  else marks[item] = { ...marks[item], item, verdict };
  return { ...draft, marks };
}
export function annotate(draft: Draft, item: number, note: string): Draft {
  const mark = draft.marks[item];
  if (!mark) return draft;
  const next = { ...mark };
  if (note) next.note = note;
  else delete next.note;
  return { ...draft, marks: { ...draft.marks, [item]: next } };
}

export const canJudge = (card: Trial) => card.actions.includes("feedback");
/** The request that delivers a draft. Refused by the host if the trial moved on since `expected`. */
export function delivery(card: Trial, draft: Draft, attachments: FeedbackFile[] = []) {
  const marks = verdicts(draft);
  return {
    id: card.id,
    action: "feedback",
    text: draft.text.trim(),
    revision: draft.revision,
    ...(marks.length ? { marks } : {}),
    expected: { round: draft.round, lastFeedback: draft.lastFeedback },
    intent: draft.intent,
    ...(attachments.length ? { attachments } : {}),
  };
}
const verdicts = (draft: Draft) => Object.values(draft.marks).sort((a, b) => a.item - b.item);
/** Feedback that takes saved trial marks with it goes as one batch through the marks route. */
export const savedBatch = (card: Trial, draft: Draft, files: FeedbackFile[] = []) => ({
  action: "sendSavedBatch" as const,
  target: { id: card.id, revision: card.revision, round: card.round },
  captures: draft.captures,
  intent: draft.intent,
  lastFeedback: draft.lastFeedback,
  text: draft.text,
  files,
  verdicts: verdicts(draft),
});
/** A private note for later: the text only, never the marks, files or captures. */
export const LATER_MAX = 4000;
export const canKeep = (draft: Draft) => !!draft.text.trim() && draft.text.length <= LATER_MAX && !draft.sending;
export const keeping = (card: Trial, draft: Draft) => ({
  id: card.id,
  action: "keep",
  text: draft.text,
  revision: draft.revision,
  expected: { round: draft.round, lastFeedback: draft.lastFeedback },
});
/** An unconfirmed earlier delivery must be settled before anything else is sent. */
export const canSend = (card: Pick<Card, "pendingFeedback">, draft: Draft) => !card.pendingFeedback && !draft.sending && written(draft);
export function sendWord(draft: Draft, destination: string) {
  const saved = draft.captures.length;
  if (draft.intent !== "change") return "send to chat · " + destination + (saved ? " · " + saved + " saved" : "");
  return "send to " + destination + (saved ? " with " + saved + " saved mark" + (saved === 1 ? "" : "s") : "");
}
export const ask = (draft: Draft) => (draft.intent === "change" ? "What should change?" : "What did you notice?");

export const FILE_LIMIT = notice("feedback-file-limit", "I kept the current draft.", "One feedback message holds up to eight files totalling 8 MiB.", "Choose fewer or smaller files.");
/** Add files, or refuse the whole addition when the message would pass eight files or 8 MiB. */
export function attach(draft: Draft, added: Attached[]): { draft: Draft; refused?: string } {
  if (!added.length) return { draft };
  const files = [...draft.files, ...added];
  if (files.length > MAX_FEEDBACK_FILES || files.reduce((sum, f) => sum + f.size, 0) > MAX_FEEDBACK_BYTES) return { draft, refused: FILE_LIMIT };
  return { draft: { ...draft, files } };
}
export const detach = (draft: Draft, index: number): Draft => ({ ...draft, files: draft.files.filter((_, i) => i !== index) });

/** The saved marks that belong to the trial in view; older ones are archived and cannot be sent. */
export const sendable = (card: Pick<Card, "nativeFrames" | "revision" | "round">) =>
  (card.nativeFrames ?? []).filter((f) => f.revision === card.revision && f.round === card.round);
export function include(card: Trial, draft: Draft, key: string): Draft {
  if (draft.sending || stale(card, draft)) return draft;
  if (draft.captures.includes(key)) return { ...draft, captures: draft.captures.filter((k) => k !== key) };
  return draft.captures.length >= MAX_MARKS ? draft : { ...draft, captures: [...draft.captures, key] };
}
/** Moving an earlier draft to the current trial keeps its words, intent and files; verdicts and saved marks were about the old proof. */
export const carry = (card: Trial, earlier: Draft): Draft => ({ ...blank(card), intent: earlier.intent, text: earlier.text, files: earlier.files });
/** Drafts for trials that have been decided are dropped, unless one is on its way. */
export function prune<T extends { sending: boolean }>(drafts: Map<string, T>, cards: readonly Pick<Card, "id" | "attention">[]) {
  for (const [id, draft] of drafts) if (!draft.sending && cards.find((c) => c.id === id)?.attention === "decided") drafts.delete(id);
}

/** A delivery the host could not confirm. Null when the card has none. */
export const receipt = (card: Pick<Card, "pendingFeedback">) =>
  card.pendingFeedback
    ? [
        "Things that did not answer",
        "Delivery of the round " + card.pendingFeedback.round + " feedback is unconfirmed.",
        "Receipt " + card.pendingFeedback.token,
        "Open the agent conversation and record the outcome once you can verify it.",
        "feedback-delivery-unconfirmed",
      ].join("\n\n")
    : null;
export const settlement = (card: Pick<Card, "id" | "pendingFeedback">, outcome: "delivered" | "unsent") =>
  card.pendingFeedback ? { id: card.id, token: card.pendingFeedback.token, outcome } : null;
/** Accepting, rejecting and the rest act on the revision in view, never on a newer one. */
export const decision = (card: Trial, action: string) => ({
  id: card.id,
  action,
  revision: card.revision,
  expected: { round: card.round, lastFeedback: card.lastFeedbackAt ?? "" },
});
/** Actions that end a trial ask twice. */
export const asksTwice = (action: string) => action === "accept" || action === "reject";

export type Words = { works: string; fails: string };
const PLAIN: Words = { works: "works", fails: "still open" };
/** A trial may name its two verdicts in its own words. They are shown lowercase; what is stored stays "works" and "fails". */
export const verdictWords = (trial?: { works?: string; fails?: string } | null): Words => ({
  works: trial?.works?.trim().toLowerCase() || PLAIN.works,
  fails: trial?.fails?.trim().toLowerCase() || PLAIN.fails,
});
export const word = (verdict?: Verdict, words: Words = PLAIN) => (verdict === "fails" ? words.fails : verdict === "works" ? words.works : "");
