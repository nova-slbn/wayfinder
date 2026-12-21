import { MAX_FEEDBACK_BYTES, MAX_FEEDBACK_FILES, type FeedbackFile } from "../../shared/feedback.ts";

export type TrialPin = { id: number; item: number; x: number; y: number; note: string };
export type TrialFile = FeedbackFile & { target: string };
export type CompactMedia = { pins: TrialPin[]; files: TrialFile[] };

export function readCompactMedia(raw: string, items: number): CompactMedia | null {
  let value;
  try { value = JSON.parse(raw); } catch { return null; }
  if (!value || !Array.isArray(value.pins) || !Array.isArray(value.files) ||
      value.pins.length > 32 || value.files.length > MAX_FEEDBACK_FILES) return null;
  const ids = new Set<number>();
  for (const pin of value.pins) {
    if (!pin || !Number.isSafeInteger(pin.id) || pin.id < 1 || ids.has(pin.id) ||
        !Number.isInteger(pin.item) || pin.item < 1 || pin.item > items ||
        ![pin.x, pin.y].every(n => Number.isFinite(n) && n >= 0 && n <= 1) ||
        typeof pin.note !== "string" || pin.note.length > 4000) return null;
    ids.add(pin.id);
  }
  const targets = new Set(["general", ...Array.from({ length: items }, (_, i) => "item-" + (i + 1)), ...Array.from(ids, id => "pin-" + id)]);
  let total = 0;
  for (const f of value.files) {
    if (!f || typeof f.name !== "string" || !f.name || f.name.length > 255 ||
        typeof f.mime !== "string" || f.mime.length > 160 || typeof f.base64 !== "string" ||
        !/^[A-Za-z0-9+/]*={0,2}$/.test(f.base64) || f.base64.length % 4 !== 0 ||
        !targets.has(f.target)) return null;
    total += Buffer.byteLength(f.base64, "base64");
    if (total > MAX_FEEDBACK_BYTES) return null;
  }
  return value;
}

export function pinFeedback(text: string, media: CompactMedia) {
  const lines = media.pins.map(p => `Item ${p.item}, pin ${p.id} at ${Math.round(p.x * 100)}% across, ${Math.round(p.y * 100)}% down${p.note ? ": " + p.note : ""}`);
  media.files.forEach((file, i) => {
    lines.push(`Attachment ${i + 1} (${file.name}) · ${file.target.replace("-", " ")}`);
  });
  return [text, ...lines].filter(Boolean).join("\n");
}
