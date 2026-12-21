// Marks on one frame of a trial proof: lines, filled areas, words on the
// picture and numbered pins. Everything here is a fraction of the frame, so
// no screen size enters a saved draft. No view, no host: the session is given
// the one call it may make.
import { MAX_FEEDBACK_BYTES, MAX_FEEDBACK_FILES, type FeedbackFile, type Intent } from "../../workshop/shared/feedback.ts";
import { MAX_FRAME_BASE64, MAX_MARKS, MAX_NOTE, MAX_POINTS, MAX_TEXT, type LiveRequest, type MarkupDraft, type MarkupImage, type MarkupMark, type MarkupRequest, type MarkupResult, type MarkupTarget, type Point, type VoiceTake } from "../../workshop/shared/markup.ts";
import { notice } from "../../workshop/shared/notice.ts";

export type Tool = "pin" | "draw" | "write" | "fill" | "pan";
export const TOOLS: Tool[] = ["pin", "draw", "write", "fill", "pan"];
export const COLOURS = [
  { word: "coral", value: "#ff5858" },
  { word: "gold", value: "#ffd579" },
  { word: "blue", value: "#4e8ae0" },
  { word: "purple", value: "#674a9f" },
  { word: "white", value: "#ffffff" },
  { word: "black", value: "#171717" },
];
export const PIN = "#ffd579";
/** Words being written on the picture, or a pin's comment, before "done". */
export type Entry = { kind: "text" | "comment"; at: Point; text: string; color: string; index?: number; subject?: string; take?: VoiceTake; includeAudio?: boolean };
export type Stroke = Extract<MarkupMark, { kind: "draw" | "fill" }>;
export type Size = { w: number; h: number };

export const UNANSWERED = notice("markup-request-unanswered", "The editor kept its current marks.", "The host did not return a result.", "Check the Line card before sending again.");
export const live = (cause: string) => notice("live-preview-unavailable", "I left the saved proof as it was.", cause, "Reopen the trial on its current card.");
export const voice = (cause: string) => notice("proof-voice-unavailable", "Your typed feedback stays in the editor.", cause, "Type the comment or try recording again.");
export const NOT_CAPTURED = live("The app could not capture this view.");
export const NO_FRAME = live("The app did not return a frame.");
export const FILE_LIMIT = notice("feedback-file-limit", "I kept your attachments.", "One message holds eight files totalling 8 MiB.", "Choose fewer or smaller files.");

const unit = (n: number) => Math.max(0, Math.min(1, n));
export const point = (x: number, y: number, size: Size): Point => ({ x: unit(x / (size.w || 1)), y: unit(y / (size.h || 1)) });
export const full = (draft: MarkupDraft) => draft.marks.length >= MAX_MARKS;
/** A six-digit hex colour, or nothing. */
export const colourOf = (text: string) => (/^#[0-9a-f]{6}$/i.test(text) ? text : undefined);

/** A line or an area begins where the pointer goes down; the other tools place something on release. */
export const begin = (tool: Tool, color: string, at: Point): Stroke | null =>
  tool === "draw" ? { kind: "draw", color, points: [at] } : tool === "fill" ? { kind: "fill", color, start: at, end: at } : null;
/** Follow the pointer. A line keeps at most 80 points: when it is full, every second one goes. */
export function extend(stroke: Stroke, at: Point, size: Size, last = false): Stroke {
  if (stroke.kind === "fill") return { ...stroke, end: at };
  const prior = stroke.points[stroke.points.length - 1];
  if (!last && Math.hypot((at.x - prior.x) * size.w, (at.y - prior.y) * size.h) < 2) return stroke;
  const points = stroke.points.length >= MAX_POINTS ? stroke.points.filter((_, i) => i % 2 === 0) : stroke.points;
  return { ...stroke, points: [...points, at] };
}
/** The mark a finished gesture leaves. An area thinner than two pixels is no area. */
export function finished(stroke: Stroke, size: Size): MarkupMark | null {
  if (stroke.kind === "draw") return stroke;
  return Math.abs(stroke.end.x - stroke.start.x) * size.w >= 2 && Math.abs(stroke.end.y - stroke.start.y) * size.h >= 2 ? stroke : null;
}
/** A tap with the pin or the writing tool. With an entry open, the tap moves it instead. */
export function placed(tool: Tool, at: Point, color: string, entry: Entry | null): Entry | null {
  // Words start far enough from the right and lower edges to be read.
  const words = { x: Math.min(at.x, 0.84), y: Math.min(at.y, 0.85) };
  if (entry) return entry.kind === "text" ? { ...entry, at: words } : { ...entry, at, subject: undefined };
  if (tool === "pan") return null;
  if (tool === "pin") return { kind: "comment", at, color: PIN, text: "" };
  if (tool === "write") return { kind: "text", at: words, color, text: "" };
  return null;
}
export const typed = (entry: Entry, text: string): Entry => ({ ...entry, text: text.slice(0, MAX_TEXT) });
export const worth = (entry: Entry | null) => !!entry && !!(entry.text.trim() || entry.take);
/** The draft with the open entry written into it. */
export function withEntry(draft: MarkupDraft, entry: Entry | null): MarkupDraft {
  if (!entry) return draft;
  const { kind, at, color, take } = entry;
  const mark = { kind, at, text: entry.text.trim(), color, ...(kind === "comment" ? { subject: entry.subject, take, includeAudio: !!take && !!entry.includeAudio } : {}) } as MarkupMark;
  return { ...draft, marks: entry.index === undefined ? [...draft.marks, mark] : draft.marks.map((old, i) => (i === entry.index ? mark : old)) };
}
/** Open a pin or words already on the picture. */
export function entryOf(draft: MarkupDraft, index: number): Entry | null {
  const mark = draft.marks[index];
  return mark && (mark.kind === "comment" || mark.kind === "text") ? { ...mark, index } : null;
}
export const undo = (draft: MarkupDraft): MarkupDraft => ({ ...draft, marks: draft.marks.slice(0, -1) });
export const noted = (draft: MarkupDraft, note: string): MarkupDraft => ({ ...draft, note: note.slice(0, MAX_NOTE) });
/** Pins are numbered in the order they were placed. */
export const pinNumber = (draft: MarkupDraft, index: number) => draft.marks.slice(0, index + 1).filter((m) => m.kind === "comment").length;
export const pinCount = (draft: MarkupDraft) => draft.marks.filter((m) => m.kind === "comment").length;
export const guide = (tool: Tool, draft: MarkupDraft) =>
  full(draft) && tool !== "pan"
    ? `Undo a mark before adding more. This proof holds ${MAX_MARKS} marks.`
    : tool === "pin"
      ? "Tap the proof to place a pin. Open a pin and tap again to move it."
      : tool === "write"
        ? "Tap or click where the new text belongs."
        : tool === "draw"
          ? "Draw directly on the proof."
          : tool === "fill"
            ? "Drag over the area to fill with this color."
            : "Scroll the proof or change its zoom.";
export const sendWord = (draft: MarkupDraft) => (draft.intent && draft.intent !== "change" ? "send to chat" : "send to agent");
/** Whether there is anything to send, and nothing in the way. */
export function canSend(s: Pick<State, "draft" | "entry" | "pending" | "recording" | "sent">, target: MarkupTarget) {
  const { draft, entry } = s;
  if (s.pending || s.recording || (s.sent && !entry)) return false;
  if (entry) return !!(entry.text.trim() || entry.includeAudio || draft.files?.length);
  return !!(target.frame || target.capture || draft.note.trim() || draft.marks.length || draft.files?.length);
}
/** The picture as large as its room allows, in its own proportions. */
export function fit(image: { width: number; height: number }, room: Size, zoom = 1): Size {
  const ratio = image.width / image.height || 1;
  const w = Math.max(1, Math.round(Math.min(room.w, room.h * ratio) * zoom));
  return { w, h: Math.max(1, Math.round(w / ratio)) };
}
/** How far a picture has been slid from the middle of its room. */
export type Offset = { x: number; y: number };
/** A picture larger than its room can be slid until an edge meets the room's edge; a smaller one stays in the middle. */
export function held(offset: Offset, size: Size, room: Size): Offset {
  const reach = (picture: number, space: number) => Math.max(0, (picture - space) / 2);
  const within = (n: number, most: number) => Math.max(-most, Math.min(most, n)) || 0;
  return { x: within(offset.x, reach(size.w, room.w)), y: within(offset.y, reach(size.h, room.h)) };
}
export const slid = (offset: Offset, dx: number, dy: number, size: Size, room: Size) => held({ x: offset.x + dx, y: offset.y + dy }, size, room);
/** Whether there is anything to slide. */
export const slides = (size: Size, room: Size) => size.w > room.w || size.h > room.h;
/** The same slide told as the place on the picture that sits in the middle of the room, so it survives a change of zoom. */
export const middle = (offset: Offset, size: Size): Point => ({ x: 0.5 - offset.x / (size.w || 1), y: 0.5 - offset.y / (size.h || 1) });
export const offsetOf = (view: Point, size: Size, room: Size): Offset => held({ x: (0.5 - view.x) * size.w, y: (0.5 - view.y) * size.h }, size, room);
/**
 * A pin dragged to a new place. The open one moves as it is; any other is set down where it was
 * dropped, after whatever was being written is kept. What the pin pointed at is no longer known.
 */
export function moved(draft: MarkupDraft, entry: Entry | null, index: number | undefined, at: Point): { draft: MarkupDraft; entry: Entry | null } | null {
  const to = { x: unit(at.x), y: unit(at.y) };
  if (entry && entry.kind === "comment" && entry.index === index) return { draft, entry: { ...entry, at: to, subject: undefined } };
  const kept = worth(entry) ? withEntry(draft, entry) : draft;
  const mark = index === undefined ? undefined : kept.marks[index];
  if (!mark || mark.kind !== "comment") return null;
  return { draft: { ...kept, marks: kept.marks.map((m, i) => (i === index ? { ...mark, at: to, subject: undefined } : m)) }, entry: null };
}
/** Why these files cannot join the ones a mark already carries, if they cannot. */
export function fileRefusal(draft: MarkupDraft, added: readonly { size: number }[]): string | undefined {
  const kept = draft.files ?? [];
  const used = kept.reduce((n, f) => n + Math.floor((f.base64.replace(/=+$/, "").length * 3) / 4), 0);
  return kept.length + added.length > MAX_FEEDBACK_FILES || used + added.reduce((n, f) => n + f.size, 0) > MAX_FEEDBACK_BYTES ? FILE_LIMIT : undefined;
}
/** What was said on a saved mark, for a reader who only reads. */
export const words = (draft: MarkupDraft) => [...draft.marks.flatMap((m, i) => (m.kind === "comment" && m.text ? [pinNumber(draft, i) + ". " + m.text] : [])), draft.note].filter(Boolean);

export type Shot = { png: string; before?: string; changes?: string };
/** A frame the proof handed over is kept only when it is whole and within the frame limit. */
export const shotOk = (shot: { png?: unknown; before?: unknown }): shot is Shot =>
  typeof shot.png === "string" && shot.png.length >= 32 && shot.png.length <= MAX_FRAME_BASE64 && (shot.before === undefined || (typeof shot.before === "string" && shot.before.length <= MAX_FRAME_BASE64));
export const captureRequest = (target: MarkupTarget, frames: readonly string[], shot: Shot): LiveRequest => ({
  action: "capture",
  target,
  previous: frames[frames.length - 1],
  preserve: true,
  png: shot.png,
  before: shot.before,
  changes: String(shot.changes || "").slice(0, MAX_NOTE),
});

/** Saves follow the writing a moment behind, one at a time, and only the newest answer is reported. */
export function saver(write: (draft: MarkupDraft) => Promise<{ ok: boolean; message?: string }>, say: (status: string) => void, wait = 350) {
  let queued: MarkupDraft | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let chain: Promise<void> = Promise.resolve();
  let open = true;
  const flush = () => {
    clearTimeout(timer);
    const next = queued;
    queued = null;
    if (next)
      chain = chain.then(async () => {
        try {
          const result = await write(next);
          if (open && !queued) say(result.ok ? "saved" : result.message || UNANSWERED);
        } catch {
          if (open) say(UNANSWERED);
        }
      });
    return chain;
  };
  return {
    soon(draft: MarkupDraft) {
      queued = draft;
      clearTimeout(timer);
      say("saving…");
      timer = setTimeout(flush, wait);
    },
    flush,
    /** The last words are still written; nobody is told. */
    end() {
      open = false;
      return flush();
    },
  };
}

export type State = {
  image?: MarkupImage;
  /** Why the frame could not be opened. */
  problem?: string;
  draft: MarkupDraft;
  destination?: string;
  entry: Entry | null;
  tool: Tool;
  colour: string;
  /** "saved", "saving…", or a message from the host. */
  status: string;
  pending: boolean;
  recording: boolean;
  sent: boolean;
  /** The place on the picture in the middle of the floor, and whether the picture is large enough to slide. */
  view: Point;
  loose: boolean;
};
export type Session = ReturnType<typeof session>;
type Call = (request: MarkupRequest) => Promise<MarkupResult>;

/** One frame being marked. It outlives the views that draw it, and ends when another frame takes the floor. */
export function session(target: MarkupTarget, call: Call, start: { tool?: Tool; pin?: Point & { subject?: string }; wait?: number } = {}) {
  let state: State = {
    draft: { marks: [], note: "" },
    entry: start.pin ? { kind: "comment", at: { x: start.pin.x, y: start.pin.y }, subject: start.pin.subject, text: "", color: PIN } : null,
    tool: start.tool ?? "pin",
    colour: COLOURS[0].value,
    status: "",
    pending: false,
    recording: false,
    sent: false,
    view: { x: 0.5, y: 0.5 },
    loose: false,
  };
  const watchers = new Set<() => void>();
  let open = true;
  const set = (next: Partial<State>) => {
    if (!open) return;
    state = { ...state, ...next };
    watchers.forEach((w) => w());
  };
  const save = saver((draft) => call({ action: "save", target, intent: draft.intent, draft }), (status) => set({ status }), start.wait);
  const edit = (draft: MarkupDraft, more: Partial<State> = {}) => {
    set({ draft, sent: false, ...more });
    save.soon(draft);
  };
  const entered = (entry: Entry) => {
    set({ entry, sent: false });
    save.soon(worth(entry) ? withEntry(state.draft, entry) : state.draft);
  };
  const busy = () => state.pending || !state.image;
  const api = {
    target,
    get state() {
      return state;
    },
    subscribe(w: () => void) {
      watchers.add(w);
      return () => void watchers.delete(w);
    },
    async load() {
      try {
        const result = await call({ action: "load", target });
        if (result.ok && result.image && result.draft) set({ image: result.image, draft: result.draft, destination: result.destination });
        else set({ problem: result.message || UNANSWERED });
      } catch {
        set({ problem: UNANSWERED });
      }
    },
    tool: (tool: Tool) => !state.entry && set({ tool }),
    colour: (colour: string) => !state.entry && set({ colour }),
    /** A finished line or area. */
    add(mark: MarkupMark) {
      if (busy() || state.entry || full(state.draft)) return;
      edit({ ...state.draft, marks: [...state.draft.marks, mark] });
    },
    /** A tap on the picture. */
    place(at: Point) {
      if (busy() || state.recording) return;
      if (!state.entry && full(state.draft)) return;
      const entry = placed(state.tool, at, state.colour, state.entry);
      if (!entry) return;
      if (state.entry) entered(entry);
      else set({ entry });
    },
    /** For a hand that cannot point: the pin or the words begin in the middle, and are moved from there. */
    centre() {
      if (busy() || state.recording || state.entry || full(state.draft)) return;
      const entry = placed(state.tool, { x: 0.5, y: 0.5 }, state.colour, null);
      if (entry) set({ entry });
    },
    /** Move the open entry a step, for the arrow keys. */
    nudge(dx: number, dy: number) {
      const entry = state.entry;
      if (!entry || state.pending || state.recording) return;
      const unit = (n: number) => Math.max(0, Math.min(1, n));
      entered(placed(state.tool, { x: unit(entry.at.x + dx), y: unit(entry.at.y + dy) }, state.colour, entry)!);
    },
    write: (text: string) => state.entry && entered(typed(state.entry, text)),
    openMark(index: number) {
      if (busy() || state.recording || state.entry?.index === index) return;
      const draft = worth(state.entry) && state.entry!.text.trim() ? withEntry(state.draft, state.entry) : state.draft;
      const entry = entryOf(draft, index);
      if (!entry) return;
      if (draft !== state.draft) edit(draft, { entry });
      else set({ entry });
    },
    done() {
      if (!worth(state.entry) || state.pending || state.recording) return;
      edit(withEntry(state.draft, state.entry), { entry: null });
    },
    cancel() {
      if (state.pending || state.recording) return;
      save.soon(state.draft);
      set({ entry: null });
    },
    undo: () => !state.entry && !state.pending && state.draft.marks.length && edit(undo(state.draft)),
    note: (note: string) => edit(noted(state.draft, note)),
    intent(intent: Intent) {
      const draft = { ...state.draft, intent };
      set({ draft, sent: false });
      save.soon(worth(state.entry) ? withEntry(draft, state.entry) : draft);
    },
    /** Where the floor is looking, as the floor found it after keeping the picture over its room. */
    look(view: Point, loose: boolean) {
      if (view.x !== state.view.x || view.y !== state.view.y || loose !== state.loose) set({ view, loose });
    },
    /** Slide the picture a step, for the arrow verbs. */
    glide: (dx: number, dy: number) => set({ view: { x: unit(state.view.x + dx), y: unit(state.view.y + dy) } }),
    /** A pin dragged on the picture. */
    move(index: number | undefined, at: Point) {
      if (busy() || state.recording) return;
      const next = moved(state.draft, state.entry, index, at);
      if (!next) return;
      if (next.entry) entered(next.entry);
      else edit(next.draft, { entry: null });
    },
    /** Files chosen or pasted for this mark. Too many, or too much, and none of them is taken. */
    async attach<T extends { size: number }>(files: T[], encode: (file: T) => Promise<FeedbackFile>) {
      if (!files.length || busy() || state.recording) return;
      const refused = fileRefusal(state.draft, files);
      if (refused) return set({ status: refused });
      set({ pending: true });
      try {
        const encoded = await Promise.all(files.map(encode));
        // Read the draft again: words may have been written while the files were read.
        const draft = { ...state.draft, files: [...(state.draft.files ?? []), ...encoded] };
        edit(draft);
        if (worth(state.entry)) save.soon(withEntry(draft, state.entry));
      } catch {
        set({ status: UNANSWERED });
      } finally {
        set({ pending: false });
      }
    },
    removeFile(index: number) {
      const draft = { ...state.draft, files: state.draft.files?.filter((_, i) => i !== index) };
      edit(draft);
      if (worth(state.entry)) save.soon(withEntry(draft, state.entry));
    },
    recording: (recording: boolean) => set({ recording }),
    /** Keep, replace or remove the spoken take on the open pin. A pin left with neither words nor a take is taken off. */
    async take(take?: VoiceTake) {
      const entry = state.entry;
      if (!entry || entry.kind !== "comment") return;
      const updated = { ...entry, take, includeAudio: take ? entry.includeAudio : false };
      const empty = !take && !entry.text.trim();
      const draft = empty ? { ...state.draft, marks: state.draft.marks.filter((_, i) => i !== entry.index) } : withEntry(state.draft, updated);
      edit(draft, { entry: { ...updated, index: empty ? undefined : (entry.index ?? state.draft.marks.length) }, pending: true });
      try {
        await save.flush();
      } finally {
        set({ pending: false });
      }
    },
    includeAudio: () => state.entry?.take && entered({ ...state.entry, includeAudio: !state.entry.includeAudio }),
    async transcribe(): Promise<{ words?: string; message?: string }> {
      const take = state.entry?.take;
      if (!take || !state.destination) return {};
      try {
        const result = await call({ action: "transcribe", target, destination: state.destination, ...take });
        return result.ok && result.transcript ? { words: result.transcript } : { message: result.message };
      } catch {
        return { message: voice("The transcription request did not finish.") };
      }
    },
    /** Save now, or send the frame with its marks. An entry with nothing in it is left out. */
    async deliver(action: "save" | "send") {
      if (state.pending || (action === "send" && !canSend(state, target))) return;
      const draft = state.entry && !worth(state.entry) ? state.draft : withEntry(state.draft, state.entry);
      set({ pending: true, draft, entry: null });
      try {
        await save.flush();
        const result = await call({ action, target, intent: draft.intent, draft });
        set({ status: result.message || (result.ok ? (action === "send" ? "sent" : "saved") : UNANSWERED), sent: result.ok && action === "send" });
      } catch {
        set({ status: UNANSWERED });
      } finally {
        set({ pending: false });
      }
    },
    end() {
      const last = save.end();
      open = false;
      return last;
    },
  };
  return api;
}
