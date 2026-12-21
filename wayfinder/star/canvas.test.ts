import { describe, expect, it } from "vitest";
import { LIMITS, MESSAGES, addPath, blank, compose, createStore, draftKey, idle, keep, photoFits, point, refusal, region, repairWords, resumable, revision, stopped, undo, words, type Ask, type Draft, type Point } from "./canvas-draft";
import { begin, settle } from "./canvas-receipt";

const ask = (over: Partial<Ask> = {}): Ask => ({ agentId: "fixture", action: "send", label: "Board", selection: "<b>x</b>", draft: { ...blank(), text: "closer" }, ...over });
const line: Point[] = [point(0.1, 0.1, 0), point(0.2, 0.2, 12)];
let n = 0;
const id = () => "op_" + String(++n).padStart(8, "0");

describe("a canvas draft", () => {
  it("is filed under the conversation, the work's name and the identity of its source", () => {
    expect(revision("")).toBe("811c9dc5-0");
    expect(revision("a")).toBe("e40c292c-1");
    expect(draftKey("fixture", "Board", "a")).toBe('["fixture","Board","e40c292c-1"]');
    expect(draftKey("fixture", "Board", "b")).not.toBe(draftKey("fixture", "Board", "a"));
  });
  it("is kept while it holds anything and forgotten when emptied", () => {
    const s = createStore();
    keep(s, "k", { ...blank(), time: "0:12" });
    expect(s.drafts.has("k")).toBe(true);
    expect(resumable(s.drafts.get("k")!)).toBe(false);
    keep(s, "k", blank());
    expect(s.drafts.has("k")).toBe(false);
  });
  it("clamps points to the work and closes a region into a box", () => {
    expect(point(-1, 2, 5)).toEqual([0, 1, 5, 0.5]);
    const box = region(point(0.1, 0.2, 0), point(0.5, 0.6, 40));
    expect(box.map((p) => [p[0], p[1]])).toEqual([[0.1, 0.2], [0.5, 0.2], [0.5, 0.6], [0.1, 0.6], [0.1, 0.2]]);
  });
  it("refuses a line that would pass 50,000 characters of ink and keeps the earlier lines", () => {
    let d: Draft = blank();
    const long: Point[] = Array.from({ length: 1500 }, (_, i) => point(i / 1500, 0.5, i));
    for (;;) {
      const next = addPath(d, long, "draw");
      if ("message" in next) {
        expect(next.message).toBe(MESSAGES.ink);
        break;
      }
      d = next.draft;
      expect(JSON.stringify(d.paths).length).toBeLessThanOrEqual(LIMITS.ink);
    }
    expect(d.paths.length).toBeGreaterThan(0);
    expect(undo(d).paths.length).toBe(d.paths.length - 1);
    expect(undo(d).methods!.length).toBe(d.methods!.length - 1);
  });
  it("refuses a line when the gesture description is full", () => {
    const d = { ...blank(), time: "x".repeat(896) };
    expect(addPath(d, line, "draw")).toEqual({ message: MESSAGES.ink });
    expect("draft" in addPath({ ...blank(), time: "x".repeat(890) }, line, "draw")).toBe(true);
  });
  it("takes JPEG or PNG photos up to 1.49 MB", () => {
    expect(photoFits({ size: 1490000, type: "image/png" })).toBe(true);
    expect(photoFits({ size: 1490001, type: "image/jpeg" })).toBe(false);
    expect(photoFits({ size: 10, type: "image/gif" })).toBe(false);
  });
});

describe("a canvas request", () => {
  it("carries the note, ink and moment exactly as before", () => {
    const draft = { text: "closer", paths: [line], methods: ["draw"], photos: [], time: "0:12" };
    expect(compose(ask({ draft }), "op_00000001")).toEqual({
      agentId: "fixture",
      action: "send",
      operationId: "op_00000001",
      destination: undefined,
      itemId: undefined,
      title: undefined,
      mark: {
        source: "Board",
        revision: revision("<b>x</b>"),
        selection: "<b>x</b>",
        text: "closer",
        photos: undefined,
        ink: JSON.stringify([line]),
        gesture: "Paths [x,y,elapsed ms,pressure], normalized from upper left. draw · 0:12",
      },
    });
    expect(compose(ask({ draft: { ...blank(), time: "0:12" } }), "x").mark).toMatchObject({ gesture: "0:12", text: undefined, ink: undefined });
  });
  it("sends only the note to wayfinder feedback, never the work", () => {
    const r = compose(ask({ action: "product", note: " louder ", destination: "first-session", draft: { ...blank(), text: "private draft" } }), "x");
    expect(r.destination).toBe("first-session");
    expect(r.mark).toEqual({ source: "wayfinder", revision: "note", selection: "", text: "louder" });
  });
  it("titles what it saves", () => {
    expect(compose(ask({ action: "keep" }), "x").title).toBe("Board");
    expect(compose(ask({ action: "keep", label: "L".repeat(121) }), "x").title).toBe("Saved interaction");
    expect(compose(ask({ action: "keep", title: " Mine " }), "x").title).toBe("Mine");
    expect(compose(ask({ action: "technique" }), "x").title).toBe("closer");
    expect(compose(ask({ action: "technique", draft: { ...blank(), text: "q".repeat(121) } }), "x").title).toBe("Saved quality");
  });
  it("holds back what cannot be sent, with the reason", () => {
    const photos = { ...blank(), text: "see", photos: ["data:image/png;base64,AAAA"] };
    expect(refusal(ask({ action: "keep", draft: photos }))).toBe(MESSAGES.libraryMedia);
    expect(refusal(ask({ action: "send", draft: photos }))).toBe(MESSAGES.photoUnsupported);
    expect(refusal(ask({ action: "send", draft: photos, photos: true }))).toBeUndefined();
    expect(refusal(ask({ draft: { ...blank(), text: "t".repeat(8001) } }))).toBe(MESSAGES.selection);
    expect(refusal(ask({ draft: { ...blank(), text: "t".repeat(8000) } }))).toBeUndefined();
    expect(refusal(ask({ label: "L".repeat(513) }))).toBe(MESSAGES.selection);
    expect(refusal(ask({ selection: "s".repeat(2000001) }))).toBe(MESSAGES.selection);
    expect(refusal(ask({ draft: { ...blank(), time: "t".repeat(901) } }))).toBe(MESSAGES.selection);
    expect(refusal(ask({ action: "product", note: "n", draft: { ...blank(), text: "t".repeat(9000) } }))).toBeUndefined();
    expect(refusal(ask({ action: "edit", entry: { id: "i", title: "t", sample: "s".repeat(8001), source: "s", revision: "r" } }))).toBe(MESSAGES.editLength);
  });
  it("leaves a verb idle until it has something to carry", () => {
    expect(idle(ask({ action: "product", note: "n" }))).toBe(true);
    expect(idle(ask({ action: "product", note: " ", destination: "a" }))).toBe(true);
    expect(idle(ask({ action: "product", note: "n", destination: "a" }))).toBe(false);
    expect(idle(ask({ action: "technique", draft: blank() }))).toBe(true);
    expect(idle(ask({ action: "send", draft: blank() }))).toBe(false);
  });
  it("names each outcome with its own words", () => {
    expect(words("send", {})).toBe("Sent to this chat");
    expect(words("redo", {})).toBe("Requested another version in this chat");
    expect(words("keep", {})).toBe("Saved interaction");
    expect(words("technique", {})).toBe("Saved technique");
    expect(words("feedback", {})).toBe("Feedback received");
    expect(words("product", { targetAgentId: "first-session" })).toBe("Sent to wayfinder feedback · first-session");
    expect(words("repair", { targetAgentId: "r1" })).toBe("Repair session r1");
    expect(words("adapt", { code: "unmatched" })).toBe("No matching lesson");
    expect(stopped("send", { code: "photos" })).toMatch(/WF-PHOTO-UNSUPPORTED$/);
    expect(stopped("keep", { code: "private" })).toMatch(/WF-PRIVATE$/);
    expect(stopped("send", {})).toMatch(/WF-REQUEST$/);
    expect(stopped("send", { code: "WF-OTHER" })).toMatch(/WF-OTHER$/);
    expect(stopped("product", { code: "photos" })).toMatch(/WF-PRODUCT-SESSION$/);
    expect(repairWords({ status: "done", verification: "checking", commit: "abcdef0123456789", targetAgentId: "r1" })).toBe("Repair · checking · abcdef0123 · r1");
  });
});

describe("a canvas receipt", () => {
  const done = (operationId: string, more = {}) => ({ operationId, status: "done" as const, ...more });
  const setup = (text = "closer") => {
    const s = createStore();
    keep(s, "k", { ...blank(), text });
    return s;
  };
  it("gives a request one id and refuses a second while the first is unanswered", () => {
    const s = setup();
    const first = begin(s, "k", "send", (i) => compose(ask(), i), id)!;
    expect(first.request.operationId).toMatch(/^[a-zA-Z0-9_-]{8,128}$/);
    expect(begin(s, "k", "redo", (i) => compose(ask({ action: "redo" }), i), id)).toBeUndefined();
    expect(begin(s, "other", "send", (i) => compose(ask(), i), id)).toBeDefined();
  });
  it("holds an uncertain request and asks about it again under the same id", () => {
    const s = setup();
    const first = begin(s, "k", "send", (i) => compose(ask(), i), id)!;
    expect(settle(s, "k", first.held, undefined)).toEqual({ state: "uncertain", message: MESSAGES.receipt });
    expect(settle(s, "k", first.held, { operationId: "x", status: "unknown" }).state).toBe("uncertain");
    expect(s.pending.has("k")).toBe(true);
    expect(s.drafts.get("k")!.text).toBe("closer");
    const check = begin(s, "k", "status", () => {
      throw Error("never composed again");
    })!;
    expect(check.request).toEqual({ agentId: "fixture", action: "status", operationId: first.request.operationId });
    expect(settle(s, "k", check.held, done(first.request.operationId))).toMatchObject({ state: "done", action: "send", words: "Sent to this chat", draftCleared: true });
    expect(s.pending.has("k")).toBe(false);
    expect(s.drafts.has("k")).toBe(false);
    expect(begin(s, "k", "status", (i) => compose(ask(), i))).toBeUndefined();
  });
  it("never marks a newer draft as sent when the receipt is late", () => {
    const s = setup();
    const first = begin(s, "k", "send", (i) => compose(ask(), i), id)!;
    settle(s, "k", first.held, undefined);
    keep(s, "k", { ...blank(), text: "closer, and slower" });
    const out = settle(s, "k", first.held, done(first.request.operationId));
    expect(out).toMatchObject({ state: "done", draftCleared: false });
    expect(s.drafts.get("k")!.text).toBe("closer, and slower");
  });
  it("takes one answer per request", () => {
    const s = setup();
    const first = begin(s, "k", "send", (i) => compose(ask(), i), id)!;
    settle(s, "k", first.held, undefined);
    const check = begin(s, "k", "status", (i) => compose(ask(), i))!;
    expect(settle(s, "k", check.held, done("x")).state).toBe("done");
    keep(s, "k", { ...blank(), text: "next" });
    const second = begin(s, "k", "send", (i) => compose(ask(), i), id)!;
    expect(settle(s, "k", first.held, done("x"))).toEqual({ state: "settled" });
    expect(s.pending.get("k")).toBe(second.held);
    expect(s.drafts.get("k")!.text).toBe("next");
  });
  it("keeps the draft when the request is refused, and after saving to the library", () => {
    const s = setup();
    const a = begin(s, "k", "send", (i) => compose(ask(), i), id)!;
    expect(settle(s, "k", a.held, { operationId: "x", status: "failed", code: "photos" })).toMatchObject({ state: "stopped", message: MESSAGES.photosRefused });
    expect(s.drafts.get("k")!.text).toBe("closer");
    const b = begin(s, "k", "keep", (i) => compose(ask({ action: "keep" }), i), id)!;
    expect(settle(s, "k", b.held, done("x"))).toMatchObject({ words: "Saved interaction", draftCleared: false });
    expect(s.drafts.get("k")!.text).toBe("closer");
  });
  it("keeps the draft in canvas mode", () => {
    const s = setup();
    const a = begin(s, "k", "send", (i) => compose(ask(), i), id)!;
    expect(settle(s, "k", a.held, done("x"), true)).toMatchObject({ draftCleared: false });
    expect(s.drafts.has("k")).toBe(true);
  });
  it("clears a delivered feedback note, keeps a refused or rewritten one, and never touches the canvas draft", () => {
    const s = setup();
    const send = () => begin(s, "k", "product", (i) => compose(ask({ action: "product", note: s.productNotes.get("k"), destination: "first-session" }), i), id)!;
    s.productNotes.set("k", "louder");
    let a = send();
    expect(settle(s, "k", a.held, { operationId: "x", status: "failed" })).toMatchObject({ state: "stopped", message: MESSAGES.productSession });
    expect(s.productNotes.get("k")).toBe("louder");
    a = send();
    s.productNotes.set("k", "louder, later");
    expect(settle(s, "k", a.held, done("x", { targetAgentId: "first-session" }))).toMatchObject({ words: "Sent to wayfinder feedback · first-session", noteCleared: false });
    expect(s.productNotes.get("k")).toBe("louder, later");
    a = send();
    expect(settle(s, "k", a.held, done("x", { targetAgentId: "first-session" }))).toMatchObject({ noteCleared: true, draftCleared: false });
    expect(s.productNotes.has("k")).toBe(false);
    expect(s.drafts.get("k")!.text).toBe("closer");
  });
  it("remembers a repair so it can be checked", () => {
    const s = setup();
    const a = begin(s, "k", "repair", (i) => compose(ask({ action: "repair" }), i), id)!;
    expect(settle(s, "k", a.held, done("x", { targetAgentId: "r1" }))).toMatchObject({ words: "Repair session r1", draftCleared: true });
    expect(s.repairs.get("k")).toBe(a.request.operationId);
  });
});

import { inWindow, overlaps, sheetPlace, slipPlace, stripLike } from "./canvas-place";

describe("where a slip opens", () => {
  // The floor is the work the star laid above the strip; it is given, never guessed from the strip.
  const cases = [
    { name: "one leaf, 1280 x 850", strip: { x: 192, y: 540, w: 603, h: 64 }, floor: { x: 192, y: 195, w: 603, h: 339 }, window: { width: 1280, height: 850 } },
    { name: "two leaves", strip: { x: 485, y: 400, w: 310, h: 64 }, floor: { x: 485, y: 220, w: 310, h: 174 }, window: { width: 1280, height: 850 } },
    { name: "a tall window", strip: { x: 300, y: 500, w: 600, h: 64 }, floor: { x: 300, y: 156, w: 600, h: 338 }, window: { width: 1200, height: 1100 } },
    { name: "a small window", strip: { x: 60, y: 420, w: 640, h: 64 }, floor: { x: 60, y: 54, w: 640, h: 360 }, window: { width: 760, height: 560 } },
    { name: "a work that is not 16:9", strip: { x: 400, y: 620, w: 500, h: 64 }, floor: { x: 400, y: 100, w: 500, h: 514 }, window: { width: 1280, height: 850 } },
  ];
  it("never lies over the floor, on either side of the strip", () => {
    for (const c of cases)
      for (const side of ["left", "right"] as const) {
        const p = slipPlace(c.strip, c.floor, c.window, side);
        expect(overlaps({ x: p.left, y: p.top, w: p.width, h: p.maxHeight }, c.floor), c.name + " " + side).toBe(false);
        expect(p.left >= 0 && p.left + p.width <= c.window.width, c.name).toBe(true);
        expect(p.width).toBeGreaterThanOrEqual(220);
      }
  });
  it("hangs below the strip when the window is tall, and stands over a leaf when it is not", () => {
    expect(slipPlace(cases[2].strip, cases[2].floor, cases[2].window, "right")).toMatchObject({ where: "below", top: 572, left: 480, width: 420 });
    expect(slipPlace(cases[0].strip, cases[0].floor, cases[0].window, "left")).toMatchObject({ where: "beside", left: 1280 - 22 - 420, top: 84, width: 420 });
    expect(slipPlace(cases[3].strip, cases[3].floor, cases[3].window, "left").where).toBe("below");
    expect(slipPlace(cases[4].strip, cases[4].floor, cases[4].window, "left")).toMatchObject({ where: "beside", left: 22, width: 370 });
  });
  it("hangs below a strip that has no known floor, however little room there is", () => {
    expect(slipPlace(cases[0].strip, undefined, cases[0].window, "left")).toMatchObject({ where: "below", top: 612, left: 192, maxHeight: 226 });
    expect(slipPlace({ x: 0, y: 500, w: 600, h: 64 }, undefined, { width: 800, height: 600 }, "right")).toMatchObject({ where: "below", left: 180, maxHeight: 120 });
  });
  it("puts a star's own rects where the star lies in the window", () => {
    expect(inWindow({ x: 192, y: 540, w: 603, h: 64 }, { x: 260, y: 48 })).toEqual({ x: 452, y: 588, w: 603, h: 64 });
  });
  it("knows a strip from the other boxes on the page", () => {
    expect(stripLike({ x: 0, y: 0, w: 603, h: 64 })).toBe(true);
    expect(stripLike({ x: 0, y: 0, w: 352, h: 30 })).toBe(true);
    expect(stripLike({ x: 0, y: 0, w: 603, h: 339 })).toBe(false);
    expect(stripLike({ x: 0, y: 0, w: 60, h: 30 })).toBe(false);
  });
});

describe("a sheet hung from its verb on a host's page", () => {
  const desk = { width: 1280, height: 850 };
  const phone = { width: 384, height: 832 };
  const inside = (s: ReturnType<typeof sheetPlace>, w: { width: number; height: number }, keys = w.height) => {
    const top = s.top ?? w.height - s.bottom! - s.maxHeight;
    const bottom = s.top !== undefined ? s.top + s.maxHeight : w.height - s.bottom!;
    return top >= 0 && bottom <= keys && s.left >= 0 && s.left + s.width <= w.width;
  };
  it("hangs under the verb, at the verb's left edge, where there is room", () => {
    expect(sheetPlace({ x: 265, y: 300, w: 60, h: 30 }, desk)).toEqual({ where: "under", left: 265, width: 420, top: 338, maxHeight: 460 });
    expect(sheetPlace({ x: 265, y: 560, w: 60, h: 30 }, desk)).toMatchObject({ where: "under", top: 598, maxHeight: 244 });
  });
  it("stands on the verb and grows upward when the reply is at the foot of the window", () => {
    expect(sheetPlace({ x: 265, y: 760, w: 60, h: 30 }, desk)).toEqual({ where: "over", left: 265, width: 420, bottom: 850 - 752, maxHeight: 460 });
    expect(sheetPlace({ x: 265, y: 700, w: 60, h: 30 }, { width: 1280, height: 760 })).toMatchObject({ where: "over", bottom: 68 });
  });
  it("takes the whole width of a phone and stays above its keyboard", () => {
    expect(sheetPlace({ x: 21, y: 300, w: 60, h: 30 }, phone)).toMatchObject({ where: "under", left: 0, width: 384, top: 338 });
    const typing = sheetPlace({ x: 21, y: 300, w: 60, h: 30 }, phone, 520);
    expect(typing).toMatchObject({ where: "over", left: 0, width: 384 });
    expect(inside(typing, phone, 520)).toBe(true);
  });
  it("follows its verb but never leaves the window", () => {
    for (const w of [desk, phone, { width: 680, height: 320 }, { width: 360, height: 350 }])
      for (const y of [-900, -40, 0, 120, w.height / 2, w.height - 30, w.height + 400])
        for (const x of [-50, 12, w.width - 70, w.width + 200]) {
          const s = sheetPlace({ x, y, w: 60, h: 30 }, w);
          expect(inside(s, w), JSON.stringify([w, x, y, s])).toBe(true);
          expect(s.maxHeight).toBeGreaterThanOrEqual(120);
        }
    // Not pinned in the middle: a verb that moved 100 px moved its sheet 100 px.
    expect(sheetPlace({ x: 265, y: 200, w: 60, h: 30 }, desk).top! - sheetPlace({ x: 265, y: 300, w: 60, h: 30 }, desk).top!).toBe(-100);
  });
  it("keeps to the window's right edge", () => {
    expect(sheetPlace({ x: 1200, y: 300, w: 60, h: 30 }, desk).left).toBe(1280 - 8 - 420);
  });
});
