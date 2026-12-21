// The private trial page: one trial at a time, opened from a link on a
// person's own device. What it shows, where each part lies and when a mark
// would be lost are decided here, apart from the view.
import type { Destination } from "../evidence/contract";

/** One trial in the session's list. */
export type Entry = { title: string; subject: string; detail?: string; request?: string; round?: number; prior?: string; reply?: string };
/** A trial as it was read: the proof, its hash, the journal it would be saved against and who a mark may go to. */
export type Opened = { html: string; hash: string; basis: string; targets: Destination[]; index: number };

export const NOTICES = {
  follow: "I couldn’t match the revised proof.\nOpen the candidate’s history in workshop.\nWF-FOLLOW",
  view: "I couldn't reach this trial.\nThe link expired or the source changed. Run wayfinder open again.\nWF-OPEN-VIEW",
};
export const CLOSED = "Trial closed.";
export const DISCARD = "Discard the unsaved mark?";

/** A draft belongs to this link, this proof as it was read, and this trial. */
export const draftKey = (link: string, hash: string, subject: string) => link + "." + hash + "." + subject;

/** The trial to begin on: the one this tab last showed, while the list still holds it. */
export function start(remembered: unknown, count: number) {
  const index = Number(remembered) || 0;
  return Number.isInteger(index) && index >= 0 && index < count ? index : 0;
}

/** The exact facts after the trial's name. A full commit is shown by its first twelve characters. */
export const facts = (subject: string) =>
  subject
    .split(" · ")
    .slice(1)
    .map((part) => (/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(part) ? part.slice(0, 12) : part))
    .join(" · ");

/** `exact` text is a fact to be read character by character, not prose. */
export type Pane = { word: string; text: string; also?: string; exact?: boolean };
/** What can be read beside the proof: what was asked, what the trial answers, and what the request was about. */
export function panes(entry: Entry): Pane[] {
  const trial = entry.round ? "trial " + entry.round : "trial";
  const answer: Pane | undefined =
    entry.reply || entry.detail
      ? { word: trial, text: (entry.reply || entry.detail)!, also: entry.reply && entry.detail && entry.detail !== entry.reply ? entry.detail : undefined }
      : undefined;
  if (!entry.request || !entry.detail) return entry.detail ? [answer!] : [];
  return [{ word: "your feedback", text: entry.request }, answer!, ...(entry.prior ? [{ word: "source", text: entry.prior, exact: true }] : [])];
}
/** The pane in view: the chosen word while it is still offered, otherwise the first. */
export const shown = (words: string[], chosen?: string) => (chosen && words.includes(chosen) ? chosen : words[0]);

/** A read answer is a trial only when the source is still what the link opened. */
export function opened(reply: unknown, index: number): Opened | undefined {
  const v = reply as Partial<Opened> & { kind?: string };
  if (!v || v.kind === "changed" || typeof v.html !== "string" || typeof v.hash !== "string") return;
  return { html: v.html, hash: v.hash, basis: String(v.basis ?? ""), targets: Array.isArray(v.targets) ? v.targets : [], index };
}

export type Followed = { next: number } | { stage: string };
/** After a mark was sent: the revised trial to move to, the stage the work is at, or "changed" when neither can be told. */
export function followed(reply: unknown): Followed {
  const r = reply as { index?: unknown; stage?: unknown } | undefined;
  if (Number.isInteger(r?.index)) return { next: r!.index as number };
  return { stage: typeof r?.stage === "string" && r.stage ? r.stage : "changed" };
}

type Tab = { getItem(key: string): string | null; removeItem(key: string): void };
/** Leaving a trial with an unsaved mark needs a yes. With it, the draft is dropped. */
export function leave(dirty: boolean, confirm: (question: string) => boolean, tab: Tab | undefined, key: string | undefined) {
  if (!dirty) return true;
  if (!confirm(DISCARD)) return false;
  try {
    if (key) tab?.removeItem(key);
  } catch {
    /* nothing was kept there */
  }
  return true;
}

export type Rect = { x: number; y: number; w: number; h: number };
export const SIZES = { head: 44, cap: 52, strip: 64, inset: 14, leaf: 420, hang: 284, paired: 860 };
/**
 * Where each part lies. A mark's slip hangs under the strip, so the leaf is
 * always what lies under the strip, with room for the slip: the proof stays
 * whole and clear while a mark is written. On a wide window the strip and the
 * leaf stand beside the proof, the strip level with the trial's name; otherwise
 * the strip runs under the proof and the leaf below it.
 */
export function layout(w: number, h: number) {
  const { head, cap, strip, inset, leaf } = SIZES;
  const paired = w >= SIZES.paired;
  if (paired) {
    const height = Math.max(h, head + strip + 340 + 20);
    const sheet = { x: 24, y: head, w: w - 48, h: height - head - 20 };
    const side = sheet.w - leaf;
    return {
      paired,
      height,
      sheet,
      cap: { x: sheet.x, y: sheet.y, w: side, h: strip },
      proof: { x: sheet.x + inset, y: sheet.y + strip, w: side - inset * 2, h: sheet.h - strip - inset },
      strip: { x: sheet.x + side, y: sheet.y, w: leaf, h: strip },
      leaf: { x: sheet.x + side, y: sheet.y + strip, w: leaf, h: sheet.h - strip },
    };
  }
  // A phone's slip takes the lowest 280 px; a wider window's needs 300 clear under the strip.
  const hang = w < 700 ? SIZES.hang : 324;
  const floor = Math.max(cap + 180 + strip, h - head - hang);
  const under = Math.max(hang, h - head - floor);
  return {
    paired,
    height: head + floor + under,
    sheet: { x: 0, y: head, w, h: floor },
    cap: { x: 0, y: head, w, h: cap },
    proof: { x: inset, y: head + cap, w: w - inset * 2, h: floor - cap - strip },
    strip: { x: 0, y: head + floor - strip, w, h: strip },
    leaf: { x: 0, y: head + floor, w, h: under },
  };
}
