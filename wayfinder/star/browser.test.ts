import { describe, expect, it, vi } from "vitest";
import type { Destination } from "../evidence/contract";
import { CLOSED, DISCARD, NOTICES, SIZES, draftKey, facts, followed, layout, leave, opened, panes, shown, start, type Entry } from "./browser-trial";

const commit = "a".repeat(40);
const entry = (over: Partial<Entry> = {}): Entry => ({ title: "demo · example", subject: ["fixture", commit, "round 2", "item 1", "proof"].join(" · "), ...over });
const target = (over: Partial<Destination> = {}): Destination => ({ id: "fixture", project: "demo", agentId: "agent", revision: commit, round: 2, run: 1, lastFeedback: "", ...over });
const store = (held: Record<string, string> = {}) => ({ held, getItem: (k: string) => held[k] ?? null, removeItem: (k: string) => void delete held[k] });

describe("the private trial page", () => {
  it("keeps its messages and their codes", () => {
    expect(NOTICES.follow).toBe("I couldn’t match the revised proof.\nOpen the candidate’s history in workshop.\nWF-FOLLOW");
    expect(NOTICES.view).toBe("I couldn't reach this trial.\nThe link expired or the source changed. Run wayfinder open again.\nWF-OPEN-VIEW");
    expect(CLOSED).toBe("Trial closed.");
    expect(DISCARD).toBe("Discard the unsaved mark?");
  });
  it("keeps a draft under the link, the proof as read and the trial", () => {
    expect(draftKey("#secret", "h1", "last note · abc")).toBe("#secret.h1.last note · abc");
  });
  it("begins on the trial the tab last showed while the list still holds it", () => {
    expect(start(2, 3)).toBe(2);
    expect(start(3, 3)).toBe(0);
    expect(start(undefined, 3)).toBe(0);
    expect(start("x", 3)).toBe(0);
    expect(start(-1, 3)).toBe(0);
  });
  it("shows the facts after the name, with a commit cut to twelve characters", () => {
    expect(facts(entry().subject)).toBe("aaaaaaaaaaaa · round 2 · item 1 · proof");
    expect(facts("last note · 0123456789ab")).toBe("0123456789ab");
    expect(facts("alone")).toBe("");
  });
  it("offers feedback, the trial's answer and the source as panes", () => {
    expect(panes(entry())).toEqual([]);
    expect(panes(entry({ detail: "Expect the note to hold." }))).toEqual([{ word: "trial", text: "Expect the note to hold.", also: undefined }]);
    const full = panes(entry({ round: 2, request: "Hold the last note.", prior: "fixture · item 1 · proof", reply: "The note holds.", detail: "Expect the note to hold." }));
    expect(full.map((p) => p.word)).toEqual(["your feedback", "trial 2", "source"]);
    expect(full[1]).toEqual({ word: "trial 2", text: "The note holds.", also: "Expect the note to hold." });
    expect(full[2]).toEqual({ word: "source", text: "fixture · item 1 · proof", exact: true });
    // What the trial expects is not said twice when the answer is the same words.
    expect(panes(entry({ round: 2, request: "Hold it.", reply: "Same.", detail: "Same." }))[1].also).toBeUndefined();
    // A request with nothing to compare it to is not shown as a comparison.
    expect(panes(entry({ request: "Hold it." }))).toEqual([]);
    expect(panes(entry({ request: "Hold it.", detail: "Expect it." })).map((p) => p.word)).toEqual(["your feedback", "trial"]);
  });
  it("keeps the chosen pane only while it is offered", () => {
    expect(shown(["your feedback", "trial 2"], "trial 2")).toBe("trial 2");
    expect(shown(["trial 3"], "trial 2")).toBe("trial 3");
    expect(shown([], "trial 2")).toBeUndefined();
  });
  it("opens a trial only from a whole answer", () => {
    expect(opened({ kind: "changed" }, 0)).toBeUndefined();
    expect(opened(undefined, 0)).toBeUndefined();
    expect(opened({ html: "<b>x</b>" }, 0)).toBeUndefined();
    expect(opened({ html: "<b>x</b>", hash: "h", basis: "b", targets: [target()] }, 1)).toEqual({ html: "<b>x</b>", hash: "h", basis: "b", targets: [target()], index: 1 });
    expect(opened({ html: "", hash: "h" }, 0)?.targets).toEqual([]);
  });
  it("follows a sent mark to the revised trial, or says where the work stands", () => {
    expect(followed({ index: 3 })).toEqual({ next: 3 });
    expect(followed({ index: 0 })).toEqual({ next: 0 });
    expect(followed({ stage: "working" })).toEqual({ stage: "working" });
    expect(followed({ kind: "changed" })).toEqual({ stage: "changed" });
    expect(followed(undefined)).toEqual({ stage: "changed" });
  });
  it("asks before leaving an unsaved mark and drops the draft only on yes", () => {
    const tab = store({ k: "{}" });
    const no = vi.fn(() => false);
    expect(leave(false, no, tab, "k")).toBe(true);
    expect(no).not.toHaveBeenCalled();
    expect(leave(true, no, tab, "k")).toBe(false);
    expect(no).toHaveBeenCalledWith("Discard the unsaved mark?");
    expect(tab.held).toEqual({ k: "{}" });
    expect(leave(true, () => true, tab, "k")).toBe(true);
    expect(tab.held).toEqual({});
  });
});

describe("the page's layout", () => {
  const inside = (a: { x: number; y: number; w: number; h: number }, b: typeof a) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
  it("hangs the leaf under the strip on a phone, with room for a mark below the proof", () => {
    const at = layout(384, 832);
    expect(at.paired).toBe(false);
    expect(at.height).toBe(832);
    expect(at.strip.y).toBe(at.proof.y + at.proof.h);
    expect(at.leaf.y).toBe(at.strip.y + at.strip.h);
    // A mark's slip needs 280 px under the strip.
    expect(832 - at.leaf.y).toBeGreaterThanOrEqual(SIZES.hang);
    expect(at.proof.h).toBeGreaterThan(360);
    expect(at.proof.w).toBe(384 - 28);
  });
  it("stands the strip and the leaf beside the proof on a wide window, the strip level with the name", () => {
    const at = layout(1280, 850);
    expect(at.paired).toBe(true);
    expect(at.leaf.x).toBeGreaterThanOrEqual(at.proof.x + at.proof.w);
    expect(at.leaf.w).toBe(SIZES.leaf);
    expect(at.strip).toEqual({ x: at.leaf.x, y: at.cap.y, w: at.leaf.w, h: at.cap.h });
    expect(at.leaf.y).toBe(at.strip.y + at.strip.h);
    // A mark's slip needs 300 px clear under the strip.
    expect(850 - at.leaf.y).toBeGreaterThanOrEqual(320);
    expect(at.proof.w).toBeGreaterThan(1280 / 2);
    expect(at.proof.h).toBeGreaterThan(650);
    for (const part of [at.cap, at.proof, at.strip, at.leaf]) expect(inside(part, at.sheet)).toBe(true);
  });
  it("leaves a wider slip its room on a window between a phone and a desk", () => {
    const at = layout(768, 1024);
    expect(at.paired).toBe(false);
    expect(1024 - at.leaf.y).toBeGreaterThanOrEqual(320);
  });
  it("never squeezes the proof away: a short window scrolls instead", () => {
    for (const [w, h] of [[320, 400], [700, 300], [900, 300]]) {
      const at = layout(w, h);
      expect(at.proof.h).toBeGreaterThanOrEqual(180);
      expect(at.proof.w).toBeGreaterThan(200);
      expect(at.height).toBeGreaterThanOrEqual(h);
    }
  });
});
