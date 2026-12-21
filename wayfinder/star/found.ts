// Which sketches a conversation holds. Newest first, each one once.
import { segmentMessage } from "../../shared/segment";
import { sketchTitle } from "../../shared/logic/preview";

export type Sketch = { id: string; title: string; kind: "app" | "ui"; source: string };
type Entry = { item: { type: string; text?: string } };

export function sketchesIn(entries: readonly Entry[]): Sketch[] {
  const found = new Map<string, Sketch>();
  for (const { item } of [...entries].reverse()) {
    if (item.type !== "assistant_message" || !item.text) continue;
    const parts = segmentMessage(item.text, "complete").filter((p) => p.kind === "fence" && p.complete);
    for (const part of [...parts].reverse()) {
      if (part.kind !== "fence" || (part.language !== "ui" && part.language !== "app")) continue;
      const id = part.language + ":" + part.code;
      if (found.has(id)) continue;
      found.set(id, {
        id,
        kind: part.language,
        source: part.code,
        title: part.language === "ui" ? part.code.trim().split("\n")[0].slice(0, 48) : sketchTitle(part.code),
      });
    }
  }
  return [...found.values()];
}

/** The other app sketches a conversation holds, newest first, for comparing against `html`. */
export function versionsIn(entries: readonly Entry[], html: string): string[] {
  const found = new Set<string>();
  for (const { item } of [...entries].reverse()) {
    if (item.type !== "assistant_message" || !item.text) continue;
    for (const part of segmentMessage(item.text, "complete"))
      if (part.kind === "fence" && part.language === "app" && part.complete && part.code !== html) found.add(part.code);
  }
  return [...found];
}

/**
 * Sketches whose closing fence has not arrived. While a reply is still being
 * written (`writing`), the open fence at the very end of the page is one being
 * received: it keeps one name while it grows. Every other one stopped, is kept
 * as source and never run.
 */
export function fragmentsIn(entries: readonly Entry[], writing = false): Sketch[] {
  const found = new Map<string, Sketch>();
  const last = entries.length - 1;
  for (let at = last; at >= 0; at--) {
    const { item } = entries[at];
    if (item.type !== "assistant_message" || !item.text) continue;
    for (const part of segmentMessage(item.text, "complete")) {
      if (part.kind !== "fence" || part.complete) continue;
      const id = (writing && at === last ? RECEIVING : "fragment:" + part.language + ":") + (writing && at === last ? part.language : part.code);
      if (!found.has(id)) found.set(id, { id, kind: part.language, source: part.code, title: part.language === "ui" ? part.code.trim().split("\n")[0].slice(0, 48) || "untitled" : sketchTitle(part.code) });
    }
  }
  return [...found.values()];
}
const RECEIVING = "receiving:";
/** Not a sketch to run: its fence is still open, or never closed. */
export const isFragment = (s: Sketch) => s.id.startsWith("fragment:") || isReceiving(s);
export const isReceiving = (s: Sketch) => s.id.startsWith(RECEIVING);
/** The word a sketch's state is listed under; a finished one needs none. */
export const stateWord = (s: Sketch) => (isReceiving(s) ? "receiving" : isFragment(s) ? "incomplete" : "");
/**
 * Where the choice goes when the sketch that was being received is no longer
 * listed: to what it became, the finished sketch or the fragment that begins
 * with what had arrived.
 */
export function settled(was: Sketch | undefined, now: readonly Sketch[]) {
  if (!was || !isReceiving(was) || now.some((s) => s.id === was.id)) return was?.id ?? "";
  return now.find((s) => s.kind === was.kind && s.source.startsWith(was.source.trimEnd()))?.id ?? "";
}

type Live = { type: string; item?: { type: string } };
/**
 * What one live event from the conversation means for the list. `writing` is
 * set when the event says a reply started or grew, cleared when it ended;
 * `reread` asks for the page again, and `ended` asks for it at once.
 */
export function heard(event: Live): { writing?: boolean; reread: boolean; ended?: boolean } {
  switch (event.type) {
    case "turn_started":
      return { writing: true, reread: false };
    case "timeline":
      return event.item?.type === "assistant_message" ? { writing: true, reread: true } : { reread: false };
    case "turn_completed":
    case "turn_failed":
    case "turn_canceled":
    case "error":
      return { writing: false, reread: true, ended: true };
    case "replacement":
    case "rewind":
    case "subscription_restored":
      return { reread: true };
    default:
      return { reread: false };
  }
}
/** A growing reply is read again no more often than this. */
export const CALM = 600;
