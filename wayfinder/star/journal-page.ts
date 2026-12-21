// What the journal and an open map hold between visits: the sheet last read,
// the station in hand, the page being written and what may be done with it.
// Kept apart from any view so a leaf can fold away without losing a draft.
import type { Request, Response } from "../evidence/contract";
import { journalArea, journalKinds } from "../evidence/terms";

export type Sheet = Extract<Response, { kind: "map" }>;
export type Index = Extract<Response, { kind: "list" }>;
export type Note = Sheet["entries"][number];
export type Kind = Note["kind"];
export type Selection = { key: string; mode: string };
export type History = "entries" | "memories" | false;
export type Memory = Map<string, Selection>;

export const messages = {
  changed:
    "I kept your draft here.\nThe map or its trial has changed.\n\nCopy any words you want to keep, then discard the draft and refresh the map.\n\nwayfinder-map-changed",
  unavailable:
    "I could not confirm the map request.\nTrial decisions are unchanged.\n\nReopen maps or journal to check your saved entries.\n\nwayfinder-map-read",
};
export type Trouble = keyof typeof messages;
export const KINDS: Kind[] = ["tried", "friction", "changed", "retested", "challenge"];
export const LIMITS = { note: 4000, context: 450 };
const MODES = ["method", "source", "revealed"];
const REMEMBERED = 60;

export type Page = {
  index?: Index;
  sheet?: Sheet;
  selection?: Selection;
  /** The station a draft was started on. It holds while the person looks elsewhere. */
  pinned?: Selection;
  /** Where a map document starts when it is next drawn. */
  resume?: Selection;
  note: string;
  context: string;
  kind: Kind;
  follows?: string;
  /** Text prepared for a conversation. Nothing is inserted until asked. */
  preview: string;
  history: History;
  error?: Trouble;
  /** The entry the last private save wrote. */
  saved?: string;
  /** A map's entry form is open. */
  writing: boolean;
  scroll: number;
  /** How tall the entry had grown, so the page is the same height when it returns. */
  tall: number;
  /** What is known of each map from reading it. */
  known: Record<string, { revision: string; freshness: string }>;
};
export const blank = (): Page => ({ note: "", context: "", kind: "tried", preview: "", history: false, writing: false, scroll: 0, tall: 72, known: {} });

export const daily = (sheet?: Sheet) => sheet?.id === "daily";
export const anchor = (page: Page) => page.pinned ?? page.selection;
/** A changed trial blocks new notes against the earlier trial. */
export const blocked = (sheet?: Sheet) => sheet?.freshness === "trial changed";
export const memories = (sheet: Sheet) => sheet.entries.filter((e) => e.basis !== sheet.basis);
export const newestFirst = (entries: Note[]) => entries.slice().reverse();

/** The last station looked at on each map basis, a bounded number of them. */
export function remember(memory: Memory, basis: string, point: Selection) {
  memory.set(basis, point);
  if (memory.size > REMEMBERED) memory.delete(memory.keys().next().value!);
}

/** Empty the page being written. The kind and the station stay as they were. */
export const discard = (page: Page): Page => ({ ...page, note: "", context: "", pinned: undefined, preview: "", follows: undefined, saved: undefined });

/** Take the host's answer to `op`. A pinned draft is never moved to another basis. */
export function accept(page: Page, response: Response, op: Request, memory: Memory): Page {
  if (response.kind === "unavailable" || response.kind === "changed") return { ...page, preview: "", error: response.kind };
  if (response.kind === "list") return { ...page, preview: "", index: response, sheet: undefined };
  let next = page;
  if (response.basis !== page.sheet?.basis) {
    if (page.pinned) return { ...page, preview: "", error: "changed" };
    const saved = memory.get(response.basis);
    next = { ...next, selection: saved, follows: undefined, resume: saved, history: response.id === "daily" ? "entries" : false, writing: false };
  }
  next = { ...next, sheet: response, preview: "", known: { ...next.known, [response.id]: { revision: response.revision, freshness: response.freshness } } };
  return op.op === "record" ? { ...discard(next), saved: response.recorded } : next;
}

/** Writing pins the page to its station; emptying an unlinked page releases it. */
export function write(page: Page, field: "note" | "context", value: string): Page {
  const next = { ...page, [field]: value.slice(0, LIMITS[field]), preview: "", saved: undefined };
  return { ...next, pinned: next.note || next.context || next.follows ? anchor(page) : undefined };
}

/** Choose a journal area, or put it back. A pinned draft keeps its area. */
export function chooseArea(page: Page, key: string): Page {
  if (page.pinned || !page.sheet || !Object.hasOwn(page.sheet.labels, key)) return page;
  return { ...page, selection: anchor(page)?.key === key ? undefined : { key, mode: "daily" }, preview: "" };
}

/** Start a page that follows an earlier entry. The original stays intact. */
export function continueFrom(page: Page, entry: Note, next?: Kind): Page {
  const sheet = page.sheet;
  if (!sheet || page.pinned || blocked(sheet) || !Object.hasOwn(sheet.labels, entry.station)) return page;
  const point = { key: entry.station, mode: daily(sheet) ? "daily" : "history" };
  return {
    ...page,
    follows: entry.uid,
    selection: point,
    pinned: point,
    kind: next ?? (entry.kind === "changed" ? "retested" : "changed"),
    history: daily(sheet) ? page.history : false,
    preview: "",
    saved: undefined,
    writing: true,
  };
}

/** A map document reports the station in hand. Anything else is ignored. */
export function heard(page: Page, message: unknown, memory: Memory): Page {
  const sheet = page.sheet;
  if (!sheet || !message || typeof message !== "object") return page;
  const { type, key, mode } = message as Record<string, unknown>;
  if (type !== "wayfinder.selection" || typeof key !== "string" || typeof mode !== "string" || !Object.hasOwn(sheet.labels, key) || !MODES.includes(mode)) return page;
  const point = { key, mode };
  remember(memory, sheet.basis, point);
  return { ...page, selection: point, preview: page.pinned ? page.preview : "" };
}

/** The private save for the page as written, or nothing when it may not be saved. */
export function recordRequest(page: Page): Extract<Request, { op: "record" }> | undefined {
  const at = anchor(page);
  const sheet = page.sheet;
  if (!sheet || !at || blocked(sheet) || !page.note.trim()) return;
  return {
    op: "record",
    id: sheet.id,
    station: at.key,
    basis: sheet.basis,
    entry: { kind: page.kind, text: page.note, context: [daily(sheet) ? "" : at.mode, page.context].filter(Boolean).join(" · "), follows: page.follows },
  };
}

/** Who a prepared entry would be drafted for: the map's agent, or this conversation in the journal. */
export const recipient = (sheet: Sheet | undefined, agentId?: string) => sheet?.agentId ?? (daily(sheet) ? agentId : undefined);
/** A pending receipt and an earlier basis both withhold the conversation preview. */
export const canPreview = (sheet: Sheet, entry: Note, agentId?: string) => !!recipient(sheet, agentId) && !sheet.awaitingReceipt && entry.basis === sheet.basis;
export const area = (sheet: Sheet, entry: Note) => (daily(sheet) ? journalArea(entry.station) : entry.label);
export function previewOf(sheet: Sheet, entry: Note) {
  return [
    sheet.title + " / " + area(sheet, entry),
    entry.revision,
    sheet.candidate && sheet.candidate + " · round " + sheet.round,
    "wayfinder map show " + sheet.id + " " + entry.station,
    "basis " + entry.basis,
    journalKinds[entry.kind],
    entry.text,
    entry.context,
    ...(entry.files ?? []),
  ]
    .filter(Boolean)
    .join("\n");
}
/** The map is read again before a preview enters a conversation draft. */
export function mayInsert(sheet: Sheet, again: Response | undefined): Trouble | undefined {
  if (again?.kind !== "map") return "unavailable";
  if (again.basis !== sheet.basis || blocked(again)) return "changed";
}

/** On return, pick up private marks made elsewhere without disturbing a draft, an open map or a prepared preview. */
export const shouldReread = (page: Page, active: boolean, directory: boolean) => active && !page.pinned && !page.preview && !(directory && !!page.sheet);

export function sheetFacts(sheet: Sheet) {
  return [
    sheet.freshness,
    !daily(sheet) && sheet.revision.slice(0, 12),
    sheet.stage && "at import · " + sheet.stage,
    sheet.agentId && "agent " + sheet.agentId,
    sheet.entire && "Entire " + sheet.entire.id + " · " + sheet.entire.change,
    sheet.awaitingReceipt && "feedback receipt pending at import",
    sheet.candidate && sheet.candidate + " · round " + sheet.round,
  ].filter(Boolean) as string[];
}
export function entryFacts(sheet: Sheet, entry: Note, when = (at: string) => new Date(at).toLocaleString()) {
  return [
    area(sheet, entry),
    journalKinds[entry.kind],
    entry.author,
    when(entry.at),
    entry.build
      .split(":")
      .map((x) => x.slice(0, 7))
      .join(" / "),
    entry.basis !== sheet.basis ? (daily(sheet) ? "earlier build" : "earlier map") : null,
  ].filter(Boolean) as string[];
}
export const continued = (sheet: Sheet, uid?: string) => (uid ? sheet.entries.find((e) => e.uid === uid)?.text : undefined);
export const count = (n: number, one: string, many: string) => n + " " + (n === 1 ? one : many);
export const journalFact = (page: Page) => (page.pinned ? "draft pinned" : page.sheet ? count(page.sheet.entries.length, "entry", "entries") : "");
export const mapsFact = (page: Page) => (page.pinned ? "draft pinned" : page.index ? count(page.index.maps.length, "map", "maps") : "");
