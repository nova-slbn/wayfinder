// What a person has written or drawn on one work and not yet sent, and the
// request it becomes. Kept apart from any view so the slip can close, or the
// floor change, without losing it.
import type { CanvasReceipt, CanvasRequest } from "../../shared/canvas-rpc";

/** x, y from the upper left as 0..1, elapsed ms, pressure. */
export type Point = [number, number, number, number];
export type Draft = { text: string; paths: Point[][]; methods?: string[]; photos: string[]; time: string };
export type Action = CanvasRequest["action"];
/** A request waiting for its receipt, with what the draft and note were when it left. */
export type Held = { request: CanvasRequest; draft: string; note: string };
export type Store = {
  drafts: Map<string, Draft>;
  pending: Map<string, Held>;
  repairs: Map<string, string>;
  recipients: Map<string, string>;
  productNotes: Map<string, string>;
};

export const LIMITS = { selection: 2000000, label: 512, text: 8000, gesture: 900, ink: 50000, photos: 3, photoBytes: 1490000, edit: 8000, title: 120 };
export const PHOTO_TYPES = ["image/jpeg", "image/png"];
export const MESSAGES = {
  libraryMedia: "The photos stayed here.\nThe library only saves source or text. Remove the photos to continue.\nWF-LIBRARY-MEDIA",
  photoUnsupported: "I kept the photos here.\nThe recipient cannot accept them. Remove the photos to send the rest.\nWF-PHOTO-UNSUPPORTED",
  editLength: "I kept the edit here.\nShorten the entry to 8,000 characters.\nWF-EDIT-LENGTH",
  selection: "I kept the draft.\nThe source or note exceeds the request limit. Shorten it before sending.\nWF-SELECTION",
  productSession: "Things left as they were\nI kept your note. I could not reach the selected wayfinder session.\nCopy the note here.\nWF-PRODUCT-SESSION",
  photosRefused: "The recipient couldn’t accept photos.\nI kept the draft. Remove the photos to continue.\nWF-PHOTO-UNSUPPORTED",
  private: "I left this out of the library.\nIt may contain private material. Save a description of the quality instead.\nWF-PRIVATE",
  stopped: "The request stopped.\nI kept your material here. Check the selected action.\n",
  receipt: "Delivery is uncertain.\nI kept this request. Check its receipt before sending again.\nWF-RECEIPT",
  repairStatus: "No repair update.\nCheck the receipt again.\nWF-REPAIR-STATUS",
  voice: "No transcript.\nI couldn’t hear speech. Check microphone access.\nWF-VOICE",
  mic: "Dictation stayed off.\nCheck microphone access.\nWF-MIC",
  photo: "I left the photo out.\nChoose a JPEG or PNG under 1.49 MB.\nWF-PHOTO",
  ink: "The last line didn’t fit.\nI kept the earlier lines. Undo one to make room.\nWF-INK",
  noteCopy: "Things left as they were\nwayfinder could not copy the note. Select the text above to copy it.\nWF-NOTE-COPY",
  noSession: "Things I could not find\nwayfinder found no available sessions. I kept your note.\nWF-NO-SESSION",
};
export const WORDS: Record<string, string> = {
  product: "Sent to wayfinder feedback · ",
  repair: "Repair session ",
  redo: "Requested another version in this chat",
  keep: "Saved interaction",
  technique: "Saved technique",
  remove: "Removed from library",
  edit: "Saved changes",
  feedback: "Feedback received",
};

export const createStore = (): Store => ({ drafts: new Map(), pending: new Map(), repairs: new Map(), recipients: new Map(), productNotes: new Map() });
/** One store for the life of the page, as before. */
export const store = createStore();

/** FNV-1a over UTF-16 units, with the length: the identity of a selection. */
export function revision(s: string) {
  let n = 2166136261;
  for (let i = 0; i < s.length; i++) n = Math.imul(n ^ s.charCodeAt(i), 16777619);
  return (n >>> 0).toString(16) + "-" + s.length;
}
export const draftKey = (agentId: string, label: string, selection: string) => JSON.stringify([agentId, label, revision(selection)]);
export const blank = (): Draft => ({ text: "", paths: [], photos: [], time: "" });
/** Anything worth keeping. A moment alone is kept but does not offer "resume". */
export const written = (d: Draft) => !!(d.text || d.time || d.paths.length || d.photos.length);
export const resumable = (d: Draft) => !!(d.text || d.paths.length || d.photos.length);
export function keep(s: Store, key: string, draft: Draft) {
  if (written(draft)) s.drafts.set(key, draft);
  else s.drafts.delete(key);
}
export const operationId = () => Date.now().toString(36) + "_" + Math.random().toString(36).slice(2);

const unit = (a: number) => Math.round(Math.max(0, Math.min(1, a)) * 10000) / 10000;
export const point = (x: number, y: number, elapsed: number, pressure = 0.5): Point => [unit(x), unit(y), elapsed, pressure];
/** A region is drawn as the closed box between where the pointer went down and came up. */
export const region = (a: Point, b: Point): Point[] => [a, [b[0], a[1], 0, 0.5], b, [a[0], b[1], b[2], 0.5], a];

/** Add a line, or say that it did not fit and leave the draft alone. */
export function addPath(d: Draft, path: Point[], mode: string): { draft: Draft } | { message: string } {
  const paths = [...d.paths, path];
  const methods = [...(d.methods ?? []), mode];
  if (JSON.stringify(paths).length <= LIMITS.ink && methods.join(",").length + d.time.length < LIMITS.gesture) return { draft: { ...d, paths, methods } };
  return { message: MESSAGES.ink };
}
export const undo = (d: Draft): Draft => ({ ...d, paths: d.paths.slice(0, -1), methods: d.methods?.slice(0, -1) });
export const photoFits = (file: { size: number; type: string }) => file.size <= LIMITS.photoBytes && PHOTO_TYPES.includes(file.type);
export const photoRoom = (d: Draft) => d.photos.length < LIMITS.photos;

export type Ask = {
  agentId: string;
  action: Action;
  /** The name of the work. */
  label: string;
  /** Its source. */
  selection: string;
  draft: Draft;
  /** A title typed for the library. */
  title?: string;
  /** Whether the recipient said it takes photos. */
  photos?: boolean;
  /** The note for wayfinder feedback, and the session chosen for it. */
  note?: string;
  destination?: string;
  /** A library entry being changed. */
  entry?: { id: string; title: string; sample: string; source: string; revision: string };
  itemId?: string;
};

/** Why this cannot be asked, in the words a person reads. Nothing is changed. */
export function refusal(a: Ask): string | undefined {
  const d = a.draft;
  if (d.photos.length && ["keep", "technique", "feedback"].includes(a.action)) return MESSAGES.libraryMedia;
  if (d.photos.length && ["send", "adapt", "redo", "repair"].includes(a.action) && !a.photos) return MESSAGES.photoUnsupported;
  if (a.action === "edit" && (a.entry?.sample.length ?? 0) > LIMITS.edit) return MESSAGES.editLength;
  if (
    !["product", "status", "remove", "edit"].includes(a.action) &&
    (a.selection.length > LIMITS.selection || a.label.length > LIMITS.label || d.text.length > LIMITS.text || d.time.length + (d.methods?.join(",").length ?? 0) > LIMITS.gesture)
  )
    return MESSAGES.selection;
}
/** A verb that has nothing to carry yet. */
export function idle(a: Ask): boolean {
  if (a.action === "product") return !a.destination || !a.note?.trim();
  if (a.action === "technique" || a.action === "feedback") return !a.draft.text.trim();
  return false;
}

/** The request, exactly as it was always sent. */
export function compose(a: Ask, id: string): CanvasRequest {
  const d = a.draft;
  const typed = a.title?.trim();
  const title =
    a.action === "edit"
      ? a.entry?.title.trim() || undefined
      : a.action === "keep"
        ? typed || (a.label.length <= LIMITS.title ? a.label : "Saved interaction")
        : a.action === "technique"
          ? typed || (d.text.trim().length <= LIMITS.title ? d.text.trim() : "Saved quality")
          : undefined;
  const mark =
    a.action === "product"
      ? { source: "wayfinder", revision: "note", selection: "", text: (a.note ?? "").trim() }
      : a.action === "edit" && a.entry
        ? { source: a.entry.source, revision: a.entry.revision, selection: "", text: a.entry.sample }
        : a.action === "remove"
          ? undefined
          : {
              source: a.label,
              revision: revision(a.selection),
              selection: a.selection,
              text: d.text || undefined,
              photos: d.photos.length ? d.photos : undefined,
              ink: d.paths.length ? JSON.stringify(d.paths) : undefined,
              gesture: d.paths.length ? "Paths [x,y,elapsed ms,pressure], normalized from upper left. " + d.methods?.join(",") + " · " + d.time : d.time || undefined,
            };
  return { agentId: a.agentId, action: a.action, operationId: id, destination: a.action === "product" ? a.destination : undefined, itemId: a.itemId, title, mark };
}

/** What a finished request says. */
export function words(action: Action, r: Pick<CanvasReceipt, "code" | "targetAgentId">) {
  if (r.code === "unmatched") return "No matching lesson";
  if (action === "product" || action === "repair") return WORDS[action] + r.targetAgentId;
  return WORDS[action] ?? "Sent to this chat";
}
/** What a refused request says. The draft and the note stay. */
export function stopped(action: Action, r: Pick<CanvasReceipt, "code">) {
  if (action === "product") return MESSAGES.productSession;
  if (r.code === "photos") return MESSAGES.photosRefused;
  if (r.code === "private") return MESSAGES.private;
  return MESSAGES.stopped + (r.code ?? "WF-REQUEST");
}
export const repairWords = (r: Pick<CanvasReceipt, "verification" | "status" | "commit" | "targetAgentId">) =>
  ["Repair", r.verification ?? r.status, r.commit?.slice(0, 10), r.targetAgentId].filter(Boolean).join(" · ");
