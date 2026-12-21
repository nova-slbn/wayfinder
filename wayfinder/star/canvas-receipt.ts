// One request per work at a time, each with an id it keeps until its receipt
// is known. An uncertain request is held, never sent twice, and a receipt that
// arrives late leaves alone whatever was written after it left.
import type { CanvasReceipt, CanvasRequest } from "../../shared/canvas-rpc";
import { MESSAGES, blank, operationId, stopped, words, type Action, type Held, type Store } from "./canvas-draft";

export type Outcome =
  | { state: "uncertain"; message: string }
  | { state: "stopped"; action: Action; message: string }
  | { state: "done"; action: Action; words: string; draftCleared: boolean; noteCleared: boolean; itemId?: string }
  /** Another answer for the same request was already taken. Nothing changes. */
  | { state: "settled" };

/**
 * Take the turn for this work. "status" asks again about the held request under
 * its own id; anything else is refused while a request is held.
 */
export function begin(s: Store, key: string, action: Action, make: (id: string) => CanvasRequest, id: () => string = operationId): { request: CanvasRequest; held: Held } | undefined {
  const prior = s.pending.get(key);
  if (action === "status") return prior && { request: { agentId: prior.request.agentId, action, operationId: prior.request.operationId }, held: prior };
  if (prior) return;
  const held: Held = { request: make(id()), draft: JSON.stringify(s.drafts.get(key) ?? blank()), note: s.productNotes.get(key) ?? "" };
  s.pending.set(key, held);
  return { request: held.request, held };
}

/**
 * Apply an answer (or none, when the call itself failed) to the store.
 * `persistent` is canvas mode: a sent draft stays for the next send.
 */
export function settle(s: Store, key: string, held: Held, receipt: CanvasReceipt | undefined, persistent = false): Outcome {
  if (s.pending.get(key) !== held) return { state: "settled" };
  if (!receipt || receipt.status === "pending" || receipt.status === "unknown") return { state: "uncertain", message: MESSAGES.receipt };
  s.pending.delete(key);
  const done = held.request;
  if (receipt.status !== "done") return { state: "stopped", action: done.action, message: stopped(done.action, receipt) };
  let draftCleared = false,
    noteCleared = false;
  if (done.action === "product" && (s.productNotes.get(key) ?? "") === held.note) {
    s.productNotes.delete(key);
    noteCleared = true;
  }
  if (done.action === "repair") s.repairs.set(key, done.operationId);
  // Only the draft that was sent is spent. One edited since stays unsent.
  if (!persistent && ["send", "redo", "repair"].includes(done.action) && JSON.stringify(s.drafts.get(key) ?? blank()) === held.draft) {
    s.drafts.delete(key);
    draftCleared = true;
  }
  return { state: "done", action: done.action, words: words(done.action, receipt), draftCleared, noteCleared, itemId: done.itemId };
}
