import type { FeedbackFile } from "./feedback.ts";
/** Markup coordinates are fractions of the unzoomed proof. Client size never enters a saved draft. */
export type VoiceTake = { format: "webm" | "ogg" | "mp4"; audio: string };
export type Point = { x: number; y: number };
export type MarkupMark = { color: string } & (
  { kind: "draw"; points: Point[] } |
  { kind: "fill"; start: Point; end: Point } |
  { kind: "text"; at: Point; text: string } |
  { kind: "comment"; at: Point; text: string; take?: VoiceTake; includeAudio?: boolean; subject?: string }
);
export type MarkupDraft = { intent?: import("./feedback.ts").Intent; marks: MarkupMark[]; note: string; files?: FeedbackFile[] };
/** Identity shared by a proof and any live review of the same submitted trial. */
export type ReviewRevision = { id: string; revision: string; round: number };
export type MarkupTarget = ReviewRevision & { item: number; side: "proof" | "before"; frame?: string; capture?: string };
type CardFeedback = { text: string; files: FeedbackFile[]; verdicts: {item:number; verdict:"works"|"fails"; note?:string}[] };
export type SavedBatch = CardFeedback & { action: "sendSavedBatch"; target: ReviewRevision; captures: string[]; lastFeedback?: string };
export type MarkupRequest = { intent?: import("./feedback.ts").Intent } & (SavedBatch | ({ target: MarkupTarget } & ({ action: "load" } | ({ action: "sendSaved" } & CardFeedback) | { action: "transcribe"; audio: string; format: "webm" | "mp4" | "ogg"; destination: string } | { action: "save" | "send"; draft: MarkupDraft })));
export type MarkupImage = { mime: string; base64: string; width: number; height: number };
export type MarkupResult = { ok: boolean; message: string; draft?: MarkupDraft; image?: MarkupImage; destination?: string; transcript?: string };

export const MAX_MARKS = 32;
export const MAX_POINTS = 80;
export const MAX_TEXT = 240;
export const MAX_NOTE = 4000;
export const markupChangedCode = "markup-proof-changed";

export function markupText(at: Point, text: string) {
  const fontRatio = 1 / 36;
  const columns = Math.max(3, Math.floor((0.99 - at.x) / (fontRatio * 0.63)));
  const lines = text.split("\n").flatMap((line) => {
    const parts: string[] = [];
    while (line.length > columns) {
      const space = line.lastIndexOf(" ", columns);
      const split = space > 0 ? space : columns;
      parts.push(line.slice(0, split));
      line = line.slice(split).trimStart();
    }
    return [...parts, line];
  });
  return { lines, fontRatio };
}

export type LiveRequest = { target: MarkupTarget } & ({ action: "open" } | { action: "chunk"; fileKey: string; offset: number } |
  { action: "capture"; png: string; before?: string; changes: string; preserve?: boolean; previous?: string });
export type LiveResult = { ok: boolean; message: string; html?: string; poster?: string; frames?: string[]; frame?: string; size?: number; fileKey?: string; data?: string };
export const MAX_LIVE_HTML = 64 * 1024 * 1024;
export const LIVE_CHUNK = 384 * 1024;
export const MAX_FRAME_BASE64 = 4 * 1024 * 1024;
