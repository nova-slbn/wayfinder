import { formats } from "../evidence/attachments";
// A mark: what happened, with its drawings and takes, before it is saved.
// Saving in the journal, adding to the conversation draft and sending to a
// trial's agent are three outcomes; this module keeps them apart.
import { maxMedia, type Destination, type Intent, type Media, type Request, type Response } from "../evidence/contract";

export type Draft = { text: string; files: Media[]; include: boolean };
export type Area = "maps" | "conversation" | "sketches" | "trials" | "delivery";
export type Pin = Pick<Destination, "id" | "revision" | "round">;
export type Warning = keyof typeof WARNINGS;

export const LIMITS = { entries: 48, memory: 16 * 1024 * 1024, files: 8, media: maxMedia, text: 4000, context: 500, picture: 3900000 };
export const INTENTS: Intent[] = ["change", "observe", "understand", "experiment"];
export const WARNINGS = {
  storage: "I kept this draft in the open view.\nTab storage is full or unavailable. Save in journal before leaving.\nWF-DRAFT-STORAGE",
  unknown: "I couldn’t confirm delivery.\nCheck the agent conversation and the receipt in workshop before sending anything else.\nWF-MARK-RECEIPT",
  unsent: "I saved the mark without sending it.\nThe workshop could not confirm the trial or recipient. Open the current trial in workshop.\nWF-MARK-UNSENT",
  screen: "A screen I couldn’t see\nI received no usable picture or recording. The mark is unchanged.\nChoose a screenshot or clip with ‘use a file’.\nWF-MARK-SCREEN",
  file: "A file I couldn’t open\nI left the mark unchanged.\nAttach text, a document, an image, audio, WebM or MP4. Check the file format.\nWF-MARK-FILE",
  picture: "I left the drawing out.\nI couldn't capture this view. Try again after it loads, or record the screen instead.\nWF-MARK-PICTURE",
  capture: "I left the recording out.\nI couldn’t read a complete take within the space left in this mark. Check capture permissions or try a shorter take.\nWF-CAPTURE",
  limit: "I left that attachment out.\nA mark holds up to eight files and 6 MiB in all. Remove one or try a smaller take.\nWF-MARK-SIZE",
  save: "I couldn’t confirm the save.\nYour draft is still here. Check the journal before you try again.\nWF-MARK-SAVE",
  changed: "I kept the mark here.\nThe trial or wayfinder changed while the editor was open. Copy your note before reopening this session.\nWF-MARK-CHANGED",
};

export const written = (d: Pick<Draft, "text" | "files">) => !!(d.text || d.files.length);
export const bytes = (files: Media[]) => files.reduce((n, f) => n + (f.base64.length / 4) * 3, 0);
/** No room to begin another drawing or take. */
export const full = (files: Media[]) => files.length >= LIMITS.files || bytes(files) >= LIMITS.media;
export const fits = (files: Media[], file: Media) => !(bytes(files) + file.base64.length * 0.75 > LIMITS.media || files.length >= LIMITS.files);
export const room = (files: Media[]) => LIMITS.media - bytes(files);
/** The words of the mark, or the kinds of its attachments when there are none. */
export const summary = (d: Pick<Draft, "text" | "files">) => d.text.trim() || d.files.map((f) => f.type.startsWith("application/") ? formats[f.type] : f.type.split("/")[0]).join(" · ");
export const context = (subject: string, agentId?: string) => [subject, agentId && "conversation " + agentId].filter(Boolean).join(" · ").slice(0, LIMITS.context);
/** A picture from a view is kept only as a whole PNG of a size a mark can hold. */
export const picture = (data: unknown): data is string => typeof data === "string" && data.length < LIMITS.picture && /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(data);

/** Drafts held in memory: at most 48, newest kept, 16 MiB in all. */
export function remember(drafts: Map<string, Draft>, key: string, draft?: Draft) {
  drafts.delete(key);
  if (draft && written(draft)) drafts.set(key, draft);
  if (drafts.size > LIMITS.entries) drafts.delete(drafts.keys().next().value!);
  let remaining = LIMITS.memory;
  for (const [k, d] of [...drafts].reverse()) {
    remaining -= d.text.length + d.files.reduce((n, f) => n + f.base64.length, 0);
    if (remaining < 0) drafts.delete(k);
  }
}
type Storage = { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void };
export function restore(storage: Storage | undefined, key?: string): Draft | undefined {
  try {
    if (key && storage) return JSON.parse(storage.getItem(key) ?? "null") ?? undefined;
  } catch {
    /* an unreadable draft is no draft */
  }
}
/** Keep the draft in the tab, or clear it. False when the tab could not hold it. */
export function persist(storage: Storage | undefined, key: string, draft?: Draft): boolean {
  try {
    if (!storage) throw Error();
    if (!draft || !written(draft)) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

/** A trial named as "id · commit · round n", the way the workshop names its subject. */
export function pinOf(subject: string): Pin | undefined {
  const m = /^([a-z0-9][a-z0-9._-]*) · ([a-f0-9]{40}|[a-f0-9]{64}) · round ([1-9]\d*)$/.exec(subject);
  return m ? { id: m[1], revision: m[2], round: Number(m[3]) } : undefined;
}
/**
 * The recipient is offered only while it is still the trial and round in view.
 * Where the mark stands in a conversation, it must be that conversation's agent
 * too; a page with no conversation of its own is answered for the trial alone.
 */
export function recipient(reply: Response, pin?: Pin, agentId?: string, project?: string): Destination | undefined {
  if (reply.kind !== "map") return;
  const t = reply.destination;
  if (pin && t && pin.id === t.id && pin.revision === t.revision && pin.round === t.round && (agentId === undefined || agentId === t.agentId) && (!project || project === t.project)) return t;
}
export const areaOf = (pin?: Pin, agentId?: string): Area => (pin ? "trials" : agentId ? "conversation" : "sketches");

export function record(d: Draft, at: { basis: string; area: Area; subject: string; agentId?: string }, send?: { target: Destination; intent: Intent }): Request {
  return {
    op: "record",
    id: "daily",
    basis: at.basis,
    station: at.area,
    entry: { kind: "friction", text: summary(d), context: d.include ? context(at.subject, at.agentId) : undefined },
    send,
    media: d.files,
  };
}

export type Saved =
  | { kind: "changed" }
  | { kind: "failed"; warning: Warning }
  /** In the journal. `sent` names the agent only when delivery was confirmed. */
  | { kind: "saved"; text: string; sent?: string; warning?: Warning };

/** Read the answer to a record. Without an answer, pass nothing. */
export function saved(result: Response | undefined, area: Area, target?: Destination): Saved {
  if (result?.kind === "changed") return { kind: "changed" };
  const note = result?.kind === "map" && result.recorded ? result.entries.find((e) => e.uid === result.recorded) : undefined;
  if (!result || result.kind !== "map" || !note) return { kind: "failed", warning: target ? "unknown" : "save" };
  const text = ["wayfinder · " + (area === "delivery" ? "workshop" : area), note.context, note.text, ...(note.files ?? [])].filter(Boolean).join("\n");
  if (!target) return { kind: "saved", text };
  if (result.delivery === "sent") return { kind: "saved", text, sent: target.agentId };
  return { kind: "saved", text, warning: result.delivery === "unsent" ? "unsent" : "unknown" };
}
/** An answer belongs to the draft it was asked for. A later draft is not marked saved by it. */
export const late = (asked: number, now: number) => asked !== now;
