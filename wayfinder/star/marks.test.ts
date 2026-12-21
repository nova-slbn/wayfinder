import { describe, expect, it } from "vitest";
import { request, type Destination, type Media, type Response } from "../evidence/contract";
import { LIMITS, WARNINGS, areaOf, bytes, context, fits, full, late, persist, picture, pinOf, recipient, record, remember, restore, saved, summary, type Draft } from "./marks-draft";

const png = (chars = 8): Media => ({ type: "image/png", base64: "A".repeat(chars) });
const draft = (text = "it stalls", files: Media[] = []): Draft => ({ text, files, include: true });
const target: Destination = { id: "sample-case", project: "sleight", agentId: "fixture", revision: "a".repeat(40), round: 2, run: 0, lastFeedback: "" };
const uid = "3b241101-e2bb-4255-8caf-4136c566a962";
const map = (over: object = {}): Response => ({ kind: "map", id: "daily", title: "", basis: "b".repeat(64), freshness: "", revision: "", page: "", labels: {}, entries: [], ...over });
const entry = { uid, kind: "friction" as const, text: "it stalls", context: "Board · conversation fixture", build: "", station: "sketches", basis: "", at: "", label: "", revision: "" };

describe("a mark draft", () => {
  it("is summarised by its words, or by the kinds of its attachments", () => {
    expect(summary(draft(" it stalls "))).toBe("it stalls");
    expect(summary(draft("", [png(), { type: "audio/webm", base64: "AAAA" }]))).toBe("image · audio");
    expect(summary(draft(""))).toBe("");
    expect(context("Board", "fixture")).toBe("Board · conversation fixture");
    expect(context("x".repeat(600))).toHaveLength(500);
  });
  it("holds up to eight files and 6 MiB", () => {
    const eight = Array.from({ length: 8 }, () => png());
    expect(fits(eight.slice(1), png())).toBe(true);
    expect(fits(eight, png())).toBe(false);
    expect(full(eight)).toBe(true);
    const big = png(LIMITS.media * 4 / 3 - 4);
    expect(bytes([big])).toBe(LIMITS.media - 3);
    expect(fits([big], png(4))).toBe(true);
    expect(fits([big], png(8))).toBe(false);
    expect(full([big])).toBe(false);
  });
  it("accepts only a whole PNG of a size it can hold", () => {
    expect(picture("data:image/png;base64,iVBORw0KGgoAAAA=")).toBe(true);
    expect(picture("data:image/jpeg;base64,iVBORw0KGgoAAAA=")).toBe(false);
    expect(picture("data:image/png;base64,iVBORw0KGgo" + "A".repeat(LIMITS.picture))).toBe(false);
    expect(picture(undefined)).toBe(false);
  });
  it("keeps at most 48 drafts in memory, the newest first to stay", () => {
    const drafts = new Map<string, Draft>();
    for (let i = 0; i < 50; i++) remember(drafts, "k" + i, draft("n" + i));
    expect(drafts.size).toBe(48);
    expect(drafts.has("k0")).toBe(false);
    expect(drafts.has("k49")).toBe(true);
    remember(drafts, "k49");
    expect(drafts.has("k49")).toBe(false);
    remember(drafts, "k48", draft(""));
    expect(drafts.has("k48")).toBe(false);
  });
  it("keeps at most 16 MiB of drafts in memory", () => {
    const drafts = new Map<string, Draft>();
    const heavy = () => draft("x", [png(7 * 1024 * 1024)]);
    remember(drafts, "a", heavy());
    remember(drafts, "b", heavy());
    expect([...drafts.keys()]).toEqual(["a", "b"]);
    remember(drafts, "c", heavy());
    expect([...drafts.keys()]).toEqual(["b", "c"]);
  });
  it("keeps a draft in the tab and says when the tab cannot hold it", () => {
    const kept = new Map<string, string>();
    const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
    expect(persist(storage, "k", draft())).toBe(true);
    expect(restore(storage, "k")).toEqual(draft());
    expect(persist(storage, "k", draft(""))).toBe(true);
    expect(restore(storage, "k")).toBeUndefined();
    expect(persist({ ...storage, setItem: () => { throw Error("quota"); } }, "k", draft())).toBe(false);
    expect(persist(undefined, "k", draft())).toBe(false);
    expect(WARNINGS.storage).toMatch(/WF-DRAFT-STORAGE$/);
  });
});

describe("where a mark goes", () => {
  it("reads the trial from the workshop's subject", () => {
    expect(pinOf("sample-case · " + "a".repeat(40) + " · round 2")).toEqual({ id: "sample-case", revision: "a".repeat(40), round: 2 });
    expect(pinOf("whole session")).toBeUndefined();
    expect(areaOf(pinOf("whole session"), "fixture")).toBe("conversation");
    expect(areaOf(undefined, undefined)).toBe("sketches");
    expect(areaOf({ id: "a", revision: "", round: 1 })).toBe("trials");
  });
  it("offers the agent only while it is the trial, round and conversation in view", () => {
    const pin = { id: target.id, revision: target.revision, round: 2 };
    const reply = map({ destination: target });
    expect(recipient(reply, pin, "fixture")).toBe(target);
    expect(recipient(reply, pin, "fixture", "sleight")).toBe(target);
    expect(recipient(reply, pin, "fixture", "other")).toBeUndefined();
    expect(recipient(reply, { ...pin, round: 3 }, "fixture")).toBeUndefined();
    expect(recipient(reply, { ...pin, revision: "c".repeat(40) }, "fixture")).toBeUndefined();
    expect(recipient(reply, pin, "someone-else")).toBeUndefined();
    // A page with no conversation of its own is answered for the trial alone.
    expect(recipient(reply, pin)).toBe(target);
    expect(recipient(reply, pin, undefined, "other")).toBeUndefined();
    expect(recipient(reply, { ...pin, round: 3 })).toBeUndefined();
    expect(recipient(reply, undefined)).toBeUndefined();
    expect(recipient(reply, undefined, "fixture")).toBeUndefined();
    expect(recipient({ kind: "unavailable" }, pin, "fixture")).toBeUndefined();
  });
  it("records privately unless a recipient was chosen", () => {
    const at = { basis: "b".repeat(64), area: "sketches" as const, subject: "Board", agentId: "fixture" };
    const quiet = record(draft(), at);
    expect(quiet).toEqual({ op: "record", id: "daily", basis: at.basis, station: "sketches", entry: { kind: "friction", text: "it stalls", context: "Board · conversation fixture" }, send: undefined, media: [] });
    expect(request.safeParse(quiet).success).toBe(true);
    expect(record({ ...draft(), include: false }, at).entry.context).toBeUndefined();
    const sent = record(draft("", [png()]), at, { target, intent: "observe" });
    expect(sent).toMatchObject({ entry: { text: "image" }, send: { target, intent: "observe" }, media: [png()] });
    expect(request.safeParse(sent).success).toBe(true);
  });
});

describe("what a save says", () => {
  const ok = map({ recorded: uid, entries: [entry] });
  it("says saved in the journal, with what was written down", () => {
    expect(saved(ok, "sketches")).toEqual({ kind: "saved", text: "wayfinder · sketches\nBoard · conversation fixture\nit stalls" });
    expect(saved(ok, "delivery")).toMatchObject({ text: expect.stringMatching(/^wayfinder · workshop\n/) });
  });
  it("says sent only when delivery was confirmed", () => {
    expect(saved(map({ recorded: uid, entries: [entry], delivery: "sent" }), "trials", target)).toMatchObject({ kind: "saved", sent: "fixture" });
    expect(saved(map({ recorded: uid, entries: [entry], delivery: "unsent" }), "trials", target)).toEqual({ kind: "saved", text: expect.any(String), warning: "unsent" });
    expect(saved(map({ recorded: uid, entries: [entry], delivery: "unknown" }), "trials", target)).toMatchObject({ kind: "saved", warning: "unknown" });
    expect(saved(ok, "trials", target)).toMatchObject({ kind: "saved", warning: "unknown" });
    expect(saved(map({ recorded: uid, entries: [entry], delivery: "sent" }), "trials")).not.toHaveProperty("sent");
  });
  it("keeps the draft when the save is unconfirmed or the trial changed", () => {
    expect(saved({ kind: "changed" }, "trials", target)).toEqual({ kind: "changed" });
    expect(saved(undefined, "sketches")).toEqual({ kind: "failed", warning: "save" });
    expect(saved(undefined, "trials", target)).toEqual({ kind: "failed", warning: "unknown" });
    expect(saved(map({ recorded: uid }), "sketches")).toEqual({ kind: "failed", warning: "save" });
    expect(saved({ kind: "unavailable" }, "sketches")).toEqual({ kind: "failed", warning: "save" });
  });
  it("does not let an answer for an earlier draft mark a later one", () => {
    expect(late(3, 3)).toBe(false);
    expect(late(3, 4)).toBe(true);
  });
});

import { adoptPictures, framePicture, offerPicture, pictureScript } from "./marks-pictures";
import { mapDocument } from "./maps-route";
import { vi } from "vitest";

describe("a frame's picture of itself", () => {
  const whole = (tail: string) => "data:image/png;base64,iVBORw0KGgo" + tail;
  type Asked = { type: string; id: number; ground?: string };
  it("answers the request it was asked, once, and refuses anything else", async () => {
    const posted: Asked[] = [];
    const camera = framePicture((m) => posted.push(m as Asked), 50);
    const first = camera.take();
    const second = camera.take();
    await expect(first).rejects.toThrow();
    // The earlier request's number no longer answers the later one.
    expect(camera.hear({ type: "wayfinder.pictured", id: posted[0].id, png: whole("old") })).toBe(false);
    expect(camera.hear({ type: "wayfinder.selection", key: "a" })).toBe(false);
    expect(camera.hear({ genui: true })).toBe(false);
    expect(camera.hear({ type: "wayfinder.pictured", id: posted[1].id, png: whole("new") })).toBe(true);
    await expect(second).resolves.toBe(whole("new"));
    // The request is closed: the same answer again is not for anyone.
    expect(camera.hear({ type: "wayfinder.pictured", id: posted[1].id, png: whole("new") })).toBe(false);
    const failed = camera.take();
    camera.hear({ type: "wayfinder.pictured", id: posted[2].id, png: null });
    await expect(failed).rejects.toThrow();
    await expect(camera.take()).rejects.toThrow();
    expect(posted.every((m) => m.type === "wayfinder.picture" && m.ground === undefined)).toBe(true);
  });
  it("keeps only a whole PNG of a size a mark can hold", async () => {
    const posted: Asked[] = [];
    const camera = framePicture((m) => posted.push(m as Asked), 50, "#e4e8f2");
    const html = camera.take();
    camera.hear({ type: "wayfinder.pictured", id: posted[0].id, png: "data:text/html;base64,AAAA" });
    await expect(html).rejects.toThrow();
    const cut = camera.take();
    camera.hear({ type: "wayfinder.pictured", id: posted[1].id, png: "data:image/png;base64,old" });
    await expect(cut).rejects.toThrow();
    const large = camera.take();
    camera.hear({ type: "wayfinder.pictured", id: posted[2].id, png: whole("A".repeat(LIMITS.picture)) });
    await expect(large).rejects.toThrow();
    // The asker says what paper lies under a see-through frame.
    expect(posted[0]).toEqual({ type: "wayfinder.picture", id: posted[0].id, ground: "#e4e8f2" });
  });
  it("gives no picture for silence, a frame that is gone or one that cannot be reached", async () => {
    vi.useFakeTimers();
    try {
      const camera = framePicture(() => {}, 7000);
      const silent = camera.take();
      const lost = expect(silent).rejects.toThrow();
      vi.advanceTimersByTime(7000);
      await lost;
      const gone = camera.take();
      camera.drop();
      await expect(gone).rejects.toThrow();
      const closed = framePicture(() => { throw Error("closed"); });
      await expect(closed.take()).rejects.toThrow();
    } finally {
      vi.useRealTimers();
    }
  });
  it("carries the drawing library once, answers in view and on the paper it is given, and cannot end its own script early", () => {
    expect(pictureScript.match(/<script>/g)).toHaveLength(2);
    expect(pictureScript.match(/<\/script>/g)).toHaveLength(2);
    expect(pictureScript).toContain("-scrollX");
    expect(pictureScript).toContain("fillRect");
    expect(pictureScript).toContain("out.length<" + LIMITS.picture);
    expect(pictureScript).toContain("wayfinder.pictured");
  });
  it("is carried by a map document, whose policy then allows the image it is drawn through", () => {
    const page = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'"><script>const dataset = {"stations":{}};</script>`;
    const made = mapDocument(page);
    expect(made).toContain(pictureScript);
    expect(made).toContain("style-src 'unsafe-inline'; img-src data: blob:\">");
    expect(made).not.toContain("connect-src");
  });
});

describe("pictures offered to a mark", () => {
  it("keeps a reply's pictures to that reply, and withdraws exactly what was offered", async () => {
    // The store is read the way a mark reads it: by where the mark stands.
    const { renderToString } = await import("react-dom/server");
    const React = await import("react");
    const { PictureScope, usePictures } = await import("./marks-pictures");
    const seen = (scope?: string) => {
      let names: string[] = [];
      const Read = () => ((names = usePictures().map((p) => p.name)), null);
      renderToString(React.createElement(PictureScope.Provider, { value: scope }, React.createElement(Read)));
      return names;
    };
    const take = async () => "";
    const board = offerPicture({ name: "Board", take });
    adoptPictures("reply 1", "Board");
    const again = offerPicture({ name: "Board", take });
    adoptPictures("reply 2", "Board");
    const map = offerPicture({ name: "map", take });
    const given = offerPicture({ name: "proof", take }, "reply 2");
    expect(seen("reply 1")).toEqual(["Board"]);
    expect(seen("reply 2")).toEqual(["Board", "proof"]);
    expect(seen()).toEqual(["map"]);
    expect(seen("reply 3")).toEqual([]);
    board();
    expect(seen("reply 1")).toEqual([]);
    expect(seen("reply 2")).toEqual(["Board", "proof"]);
    again();
    map();
    given();
    expect(seen("reply 2")).toEqual([]);
    expect(seen()).toEqual([]);
  });
});
