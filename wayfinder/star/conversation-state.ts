// What a reply in a conversation remembers and decides, apart from any view:
// where a block keeps its values and its answer, whether it is still arriving,
// which section of a reply the canvas concerns, and how an HTML file is read.
import type { Value } from "../../shared/core/types";
import { exceedsLimit, previewLimits } from "../../shared/preview-limits";
import type { MessageSegment } from "../../shared/segment";
import { targetLabel } from "../../shared/target-label";

/** One block's changed values live under this key in local storage, as they always have. */
export const stateKey = (agentId: string, message: string | number, fence: number) => `paseo.genui:${agentId}:${message}:${fence}`;
/** The answer a block was sent with, or the mark that it was dismissed. */
export const answerKey = (key: string) => key + ":answer";
/** A rehearsal keeps nothing: its values and its answer last only while it is shown. */
export const rehearsal = (key: string) => key.startsWith("paseo.genui.playground:");
/** A message without an id is known by the time it arrived. */
export const messageOf = (messageId: string | undefined, at: Date) => messageId ?? at.getTime();

/** Only a stored object of values is believed; anything else starts fresh. */
export function storedValues(raw: string | null): Record<string, Value> {
  if (raw === null) return {};
  try {
    const saved: unknown = JSON.parse(raw);
    if (typeof saved !== "object" || saved === null || Array.isArray(saved)) return {};
    return { ...(saved as Record<string, Value>) };
  } catch {
    return {};
  }
}
/** The program's own values, each replaced by what the person changed. A value the program no longer has is dropped. */
export const current = (initial: Readonly<Record<string, Value>>, changed: Readonly<Record<string, Value>>) =>
  Object.fromEntries(Object.entries(initial).map(([name, value]) => [name, Object.hasOwn(changed, name) ? changed[name]! : value]));

export type Showing = "waiting" | "kept" | "live";
/**
 * A block still arriving waits until something compiles. A stopped block, or a
 * finished one whose source never closed, is kept as source and never run.
 */
export function showing(b: { complete: boolean; stopped: boolean; closed: boolean; drawn: boolean }): Showing {
  if (b.stopped || (b.complete && !b.closed) || !b.drawn) return !b.complete && !b.stopped ? "waiting" : "kept";
  return "live";
}
/** Files are read only for a block that will be drawn. */
export const reads = (b: { complete: boolean; stopped: boolean; closed: boolean }) => !(b.stopped || (b.complete && !b.closed));
/** A queue button keeps one entry per block and text; pressing it again takes the entry back. */
export const queueEntry = (text: string) => "queue:" + text;
export const queueId = (prefix: string, entry: string) => prefix + ":" + entry;

type Loaded = ReadonlyMap<string, { ok: boolean; error?: string; tail?: unknown }>;
/** A load that failed with a readable end is told once, by its own notice, and not again as a diagnostic. */
export function toldElsewhere(message: string, data: Loaded | undefined) {
  if (!data) return false;
  for (const [key, result] of data) if (!result.ok && result.tail && message === "Couldn't load " + key.slice(5) + ": " + result.error) return true;
  return false;
}
export const sourceWord = (open: boolean, files: number) => (open ? "hide source" : "source") + (files ? " · " + files + " files" : "");

/** What the canvas and the journal call a reply and one block of it. */
export const replyName = (message: string | number) => "reply " + message;
export const blockName = (message: string | number, fence: number) => replyName(message) + " · block " + (fence + 1);
/** The scope a sketch's view state lives in. */
export const sketchScope = (host: string, agentId: string, message: string | number, fence: number) => JSON.stringify([host, agentId, message, fence]);

export type Section = { label: string; title: string; source: string; kind: "app" | "ui" };
/**
 * The parts of a reply a note can be about, then the whole reply. Each keeps
 * the name the canvas has always sent, so a draft begun on one stays with it.
 */
export function sections(parts: readonly MessageSegment[], base: string, whole: string): Section[] {
  const each = parts.map((part, i): Section => {
    const label = targetLabel(part);
    return { label, title: base + " · " + (i + 1) + " · " + label, source: part.kind === "text" ? part.text : part.code, kind: part.kind === "fence" && part.language === "app" ? "app" : "ui" };
  });
  return [...each, { label: "whole reply", title: base, source: whole, kind: "ui" }];
}
/** A reply opens on its last interactive part; text is chosen only when nothing else is there. */
export const firstSection = (all: readonly Section[]) => Math.max(0, all.slice(0, -1).findLastIndex((s) => !s.label.startsWith("text")));
export const turnSection = (at: number, count: number, by: 1 | -1) => (at + count + by) % count;
/** Only a reply of several parts has anything to choose between. */
export const choosable = (all: readonly Section[]) => all.length > 2;
export const sectionWord = (at: number, all: readonly Section[]) => (at === all.length - 1 ? "whole reply" : at + 1 + " / " + (all.length - 1) + " sections · " + all[at].label);

export type FileState = { busy: boolean; failed: "" | "size" | "read"; loaded: boolean; hidden: boolean };
export const fileWord = (f: FileState) => (f.busy ? "reading…" : f.failed ? "retry file" : !f.loaded ? "preview HTML" : f.hidden ? "reopen snapshot" : "hide snapshot");
export const utf8Bytes = (source: string) => new TextEncoder().encode(source).length;
export const oversize = (source: string) => utf8Bytes(source) > previewLimits.html;
/** Only the reader's own size refusal counts as size; every other failure is a failed read. */
export const fileFailure = (reason: unknown): "size" | "read" => {
  const message = reason instanceof Error ? reason.message : "";
  return message === "size" || exceedsLimit(message) ? "size" : "read";
};
export const pathWord = (copied: boolean) => (copied ? "path copied" : "copy original path");

export const SAID = {
  size: `Things left as they were\nThis HTML exceeds the ${previewLimits.html / 1048576} MiB wayfinder preview limit. Open the original from its folder if you trust it.\nWF-HTML-SIZE`,
  read: "Things I could not read\nwayfinder left the HTML unopened. Check that the file is in an allowed folder, then retry.\nWF-HTML-READ",
  original: "Things left as they were\nwayfinder kept the source. Use the file in its folder.\nWF-ORIGINAL",
  trust: "Open the downloaded HTML in a browser only if you trust it.",
} as const;
