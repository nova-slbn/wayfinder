// What the library point knows about saved entries: how one reads, what a
// request for it carries, and what the store's answer means for the page.
import type { CanvasItem, CanvasReceipt, CanvasRequest } from "../../shared/canvas-rpc";
import { compileStreaming } from "../../shared/core";

export const EDIT_LIMIT = 8000;
export const TITLE_LIMIT = 120;
export const UNREAD = "The library stayed closed.\nI couldn’t read the collection. Reopen the library.\nWF-LIST";
export const TOO_LONG = "I kept the edit here.\nShorten the entry to 8,000 characters.\nWF-EDIT-LENGTH";
export const PRIVATE = "I left this out of the library.\nIt may contain private material. Save a description of the quality instead.\nWF-PRIVATE";
export const STOPPED = "The request stopped.\nI kept your material here. Check the selected action.\n";
export const UNCERTAIN = "Delivery is uncertain.\nI kept this request. Check its receipt before sending again.\nWF-RECEIPT";
export const COPY_FAILED = "Things left as they were\nwayfinder could not copy the source. Select the text to copy it.\nWF-PREVIEW-COPY";
const DONE: Record<string, string> = { remove: "Removed from library", edit: "Saved changes" };

export type LibraryAction = "edit" | "remove" | "adapt";
/** The library has no conversation of its own; the store knows it by this name. */
export const LIBRARY = "library";

/** The same content mark the earlier page sent for whatever was in front of it. */
export function revision(s: string) {
  let n = 2166136261;
  for (let i = 0; i < s.length; i++) n = Math.imul(n ^ s.charCodeAt(i), 16777619);
  return (n >>> 0).toString(16) + "-" + s.length;
}
export const operation = () => Date.now().toString(36) + "_" + Math.random().toString(36).slice(2);
export const facts = (item: Pick<CanvasItem, "kind" | "revision">) => item.kind + " · " + item.revision.slice(0, 8);
export const editable = (item: Pick<CanvasItem, "sample">) => item.sample.length <= EDIT_LIMIT;
/**
 * A whole interaction saved from an app sketch runs, one saved from a `ui`
 * sketch is drawn, and everything else reads.
 */
export function form(item: Pick<CanvasItem, "kind" | "sample">): "app" | "ui" | "text" {
  if (item.kind !== "whole") return "text";
  const { fence, code } = unfenced(item.sample);
  return fence === "app" || (!fence && runs(code)) ? "app" : fence === "ui" || draws(code) ? "ui" : "text";
}
/**
 * A sketch collected from a reply is kept as the reply wrote it, inside its ```app or ```ui fence.
 * This is the sketch itself, and which kind the fence said it was.
 */
export function unfenced(sample: string): { fence?: "app" | "ui"; code: string } {
  const m = /^\s*```(app|ui)[^\n]*\n([\s\S]*?)\n?```\s*$/.exec(sample);
  return m ? { fence: m[1] as "app" | "ui", code: m[2] } : { code: sample };
}
export const runs = (source: string) => /^\s*(?:<!--[\s\S]*?-->\s*)*<(?:!doctype\b|[a-z][\w-]*[\s>/])/i.test(source);
/** `ui` source the renderer draws: all of it compiles. Prose never does, and source with a slip is kept as text. */
export const draws = (source: string) => compileStreaming(source).complete;
/** The key the earlier editor kept a sketch's values under; "restart preview" names the next one. */
export const editorKey = (generation: number) => "wayfinder.editor:" + generation;
/** A saved sample keeps nothing: its values last while it is on the floor. */
export const sampleKey = (id: string) => "paseo.genui.playground:library:" + id;
export const altered = (edit: CanvasItem, saved?: CanvasItem) => !saved || edit.title !== saved.title || edit.sample !== saved.sample;
export const count = (n: number) => n + " saved";

/** The request for one action, or the words that stop it before it leaves. */
export function request(agentId: string | undefined, action: LibraryAction, operationId: string, entry: CanvasItem): { request: CanvasRequest } | { refusal: string } {
  const base = { agentId: agentId ?? LIBRARY, action, operationId, itemId: entry.id };
  if (action === "remove") return { request: base };
  if (action === "adapt") return { request: { ...base, mark: { source: LIBRARY, revision: revision(""), selection: "" } } };
  if (entry.sample.length > EDIT_LIMIT) return { refusal: TOO_LONG };
  return {
    request: {
      ...base,
      title: entry.title.trim() || undefined,
      mark: { source: entry.source, revision: entry.revision, selection: "", text: entry.sample },
    },
  };
}
export const receiptCheck = (prior: CanvasRequest): CanvasRequest => ({ agentId: prior.agentId, action: "status", operationId: prior.operationId });

export type Outcome = { state: "done" | "stopped" | "uncertain"; receipt: string };
/** `action` is the one first asked for, also when a later receipt check answers. */
export function settle(action: CanvasRequest["action"], answer: CanvasReceipt | undefined): Outcome {
  if (!answer || answer.status === "pending" || answer.status === "unknown") return { state: "uncertain", receipt: UNCERTAIN };
  if (answer.status !== "done") return { state: "stopped", receipt: answer.code === "private" ? PRIVATE : STOPPED + (answer.code ?? "WF-REQUEST") };
  return { state: "done", receipt: DONE[action] ?? "Sent to this chat" };
}

// A request whose delivery is uncertain outlives the page, as it did before.
const pending = new Map<string, CanvasRequest>();
export const held = (scope: string) => pending.get(scope);
export function hold(scope: string, request?: CanvasRequest) {
  if (request) pending.set(scope, request);
  else pending.delete(scope);
}
