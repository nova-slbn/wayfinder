import { describe, expect, it } from "vitest";
import type { Card } from "../../workshop/shared/contracts.ts";
import { MAX_FEEDBACK_BYTES } from "../../workshop/shared/feedback.ts";
import { MAX_MARKS } from "../../workshop/shared/markup.ts";
import { FILE_LIMIT, attach, blank, canKeep, canSend, carry, current, delivery, detach, include, judge, keeping, prune, receipt, savedBatch, sendWord, sendable, settlement, stale, written } from "./review";
import { blocks, clock, dependencyLine, evidence, facts, frameLine, groups, headline, historyEntry, outside, parts, pick, reports, shortName, unavailable, ways, launching, windowing, acceptBlocked, otherVersions, ago } from "./workshop-words";

import { CHANGES_MAX, QUIET as STILL, SPACING_MAX, changesLine, compare, dragCancel, dragMove, dragStart, dragged, finish, heard, labelled, pick as pickControl, relabel, space, spacingTyped, tint, undone } from "./workshop-adjust";
import { grounded } from "./proof";
const rev = "a".repeat(40);
const base = {
  id: "sample", project: "sleight", title: "last note", summary: "", branch: "b", commit: rev, revision: rev, round: 2, stage: "ready", stageLabel: "Ready",
  tone: "ready", note: "", updatedAt: "2026-12-17T10:00:00Z", attention: "waiting", review: null, findings: [], detail: null, build: null, launcher: null, url: null,
  links: [], feedbackUrl: null, launchable: false, installPending: false, tryIt: null, trial: null, lastFeedback: null, lastFeedbackAt: "t1", agentId: "agent", actions: ["feedback", "accept"],
} as Card;
const card = (over: Partial<Card> = {}): Card => ({ ...base, ...over });
const file = (name: string, size: number) => ({ name, size });

describe("a feedback draft", () => {
  it("says what kind of feedback it is and carries files only when there are some", () => {
    const d = { ...blank(base), text: "why does B drift?", intent: "understand" as const };
    expect(delivery(base, d)).toEqual({ id: "sample", action: "feedback", text: "why does B drift?", revision: rev, intent: "understand", expected: { round: 2, lastFeedback: "t1" } });
    const sent = delivery(base, d, [{ name: "a.png", mime: "image/png", base64: "AA==" }]);
    expect(sent.attachments).toEqual([{ name: "a.png", mime: "image/png", base64: "AA==" }]);
    expect(sendWord(d, "form · abc1234")).toBe("send to chat · form · abc1234");
    expect(sendWord({ ...d, intent: "change" }, "form · abc1234")).toBe("send to form · abc1234");
  });
  it("refuses a whole addition past eight files or 8 MiB and keeps what was there", () => {
    const seven = attach(blank(base), Array.from({ length: 7 }, (_, i) => file("f" + i, 10))).draft;
    expect(seven.files).toHaveLength(7);
    const over = attach(seven, [file("g", 1), file("h", 1)]);
    expect(over.refused).toBe(FILE_LIMIT);
    expect(over.refused).toContain("One feedback message holds up to eight files totalling 8 MiB.");
    expect(over.refused?.endsWith("feedback-file-limit")).toBe(true);
    expect(over.draft).toBe(seven);
    expect(attach(seven, [file("g", 1)]).draft.files).toHaveLength(8);
    expect(attach(blank(base), [file("big", MAX_FEEDBACK_BYTES + 1)]).refused).toBe(FILE_LIMIT);
    expect(attach(blank(base), [file("fits", MAX_FEEDBACK_BYTES)]).refused).toBeUndefined();
    expect(detach(seven, 0).files.map((f) => f.name)).toEqual(["f1", "f2", "f3", "f4", "f5", "f6"]);
    expect(written(attach(blank(base), [file("only", 1)]).draft)).toBe(true);
  });
  it("sends saved marks as one batch against the trial in view", () => {
    const frames = [{ key: "20261217-101112-000-abcdef12", revision: rev, round: 2 }, { key: "20261216-101112-000-abcdef12", revision: rev, round: 1 }];
    const c = card({ nativeFrames: frames });
    expect(sendable(c).map((f) => f.key)).toEqual([frames[0].key]);
    let d = include(c, judge(blank(c), 1, "works"), frames[0].key);
    expect(written(d)).toBe(true);
    expect(sendWord(d, "form · abc1234")).toBe("send to form · abc1234 with 1 saved mark");
    expect(sendWord({ ...d, intent: "observe" }, "form · abc1234")).toBe("send to chat · form · abc1234 · 1 saved");
    expect(savedBatch(c, { ...d, text: "see mark" })).toEqual({
      action: "sendSavedBatch", target: { id: "sample", revision: rev, round: 2 }, captures: [frames[0].key], intent: "change", lastFeedback: "t1", text: "see mark", files: [], verdicts: [{ item: 1, verdict: "works" }],
    });
    d = include(c, d, frames[0].key);
    expect(d.captures).toEqual([]);
    expect(include(c, { ...d, sending: true }, frames[0].key).captures).toEqual([]);
    expect(include(card({ round: 3 }), d, frames[0].key)).toBe(d);
    const full = { ...d, captures: Array.from({ length: MAX_MARKS }, (_, i) => "k" + i) };
    expect(include(c, full, "one-more")).toBe(full);
  });
  it("holds a draft with only files or saved marks back when the trial moves on, and carries words, intent and files forward", () => {
    const d = { ...attach(blank(base), [file("a.png", 3)]).draft, text: "keep A", intent: "observe" as const, captures: ["k"], marks: { 1: { item: 1, verdict: "fails" as const } } };
    const next = card({ round: 3, lastFeedbackAt: "t2" });
    expect(stale(next, d)).toBe(true);
    expect(current(next, attach(blank(base), [file("a.png", 3)]).draft).earlier).toBeDefined();
    expect(current(next, d).draft).toEqual(blank(next));
    expect(carry(next, d)).toEqual({ ...blank(next), text: "keep A", intent: "observe", files: [file("a.png", 3)] });
    expect(stale(next, carry(next, d))).toBe(false);
  });
  it("keeps only the text for later, against the round it was written for", () => {
    const d = { ...blank(base), text: "later: try a slower tempo", files: [file("a", 1)] };
    expect(keeping(card({ round: 7 }), d)).toEqual({ id: "sample", action: "keep", text: "later: try a slower tempo", revision: rev, expected: { round: 2, lastFeedback: "t1" } });
    expect(canKeep(d)).toBe(true);
    expect(canKeep({ ...d, text: "x".repeat(4001) })).toBe(false);
    expect(canKeep({ ...d, text: "  " })).toBe(false);
  });
  it("cannot send while an earlier delivery is unconfirmed, and settles it by its receipt", () => {
    const token = "0b8f6f0e-1111-4222-8333-444455556666";
    const c = card({ pendingFeedback: { token, agentId: "agent-2", round: 2 } });
    const d = { ...blank(c), text: "again" };
    expect(canSend(c, d)).toBe(false);
    expect(canSend(base, d)).toBe(true);
    expect(canSend(base, blank(base))).toBe(false);
    expect(receipt(c)).toBe(["Things that did not answer", "Delivery of the round 2 feedback is unconfirmed.", "Receipt " + token, "Open the agent conversation and record the outcome once you can verify it.", "feedback-delivery-unconfirmed"].join("\n\n"));
    expect(receipt(base)).toBeNull();
    expect(settlement(c, "unsent")).toEqual({ id: "sample", token, outcome: "unsent" });
    expect(settlement(base, "delivered")).toBeNull();
  });
  it("drops drafts of decided trials but never one on its way, nor one whose card is only out of sight", () => {
    const drafts = new Map([["done", blank(base)], ["going", { ...blank(base), sending: true }], ["hidden", blank(base)], ["open", blank(base)]]);
    prune(drafts, [card({ id: "done", attention: "decided" }), card({ id: "going", attention: "decided" }), card({ id: "open" })]);
    expect([...drafts.keys()]).toEqual(["going", "hidden", "open"]);
  });
});

describe("the workshop's words", () => {
  it("groups cards by whose turn it is and opens the one asked for, else the first that waits", () => {
    const cards = [card({ id: "r", attention: "running" }), card({ id: "w1" }), card({ id: "d", attention: "decided" }), card({ id: "w2" })];
    const g = groups(cards);
    expect([g.waiting.map((c) => c.id), g.running.map((c) => c.id), g.decided.map((c) => c.id)]).toEqual([["w1", "w2"], ["r"], ["d"]]);
    expect(pick(cards)?.id).toBe("w1");
    expect(pick(cards, "d")?.id).toBe("d");
    expect(pick(cards, "gone")?.id).toBe("w1");
    expect(pick([cards[0]])?.id).toBe("r");
    expect(pick([])).toBeUndefined();
    expect([headline(), headline(cards), headline([cards[1]]), headline([cards[0]])]).toEqual(["", "2 trials ready", "1 trial ready", "nothing waiting"]);
  });
  it("keeps build and time separate from the project heading", () => {
    const now = Date.parse("2026-12-17T12:00:00Z");
    expect(facts(card({ buildName: "v3" }), now)).toBe("v3 · 2 h ago");
    expect(facts(card({ title: "sleight last note" }), now)).toBe("2 h ago");
    expect([ago("2026-12-17T11:59:50Z", now), ago("2026-12-17T11:30:00Z", now), ago("2026-12-14T12:00:00Z", now)]).toEqual(["just now", "30 min ago", "3 d ago"]);
  });
  it("offers the ways a trial opens in the project's order, with the launch payloads unchanged", () => {
    const c = card({ compactUrl: "https://example.invalid/compact", launchable: true, links: [{ label: "build", url: "https://example.invalid/app.apk?x=1", open: true, media: null }] });
    expect(ways(c, true).map((w) => w.word)).toEqual(["workshop preview", "browser preview", "open on host", "android download", "reports", "compact window"]);
    expect(ways(c, false).map((w) => w.id)).toEqual(["Browser", "Host", "Android", "Evidence"]);
    expect(ways(c, true, { first: "Host", fallback: "Android" }).map((w) => w.id).slice(0, 3)).toEqual(["Host", "Android", "Workshop"]);
    expect(ways(c, true, undefined, "Things\n\nnative-marks-required").find((w) => w.id === "Host")?.word).toBe("retry open on host");
    expect(ways(card(), true).map((w) => w.id)).toEqual(["Evidence"]);
    expect(ways(card({ launchable: true, installPending: true }), true).map((w) => w.word)).toEqual(["reports", "install accepted version"]);
    expect(ways(card({ launchable: true, setupOnly: true }), true).map((w) => w.word)).toEqual(["reports", "set up on host"]);
    expect(launching(c, { TOKEN: "x" })).toEqual({ id: "sample", revision: rev, round: 2, values: { TOKEN: "x" } });
    expect(windowing(c)).toEqual({ id: "sample", revision: rev, round: 2 });
    expect(unavailable("android")).toBe("On Android · Device launch unavailable. An APK download is separate.");
  });
  it("lists the run log and every shown link as reports, and the rest as links that open elsewhere", () => {
    const c = card({
      checkEvidence: { ok: false, url: "https://example.invalid/run.log", commandsChanged: true },
      links: [
        { label: "Recording of the quiz", url: "https://example.invalid/files/reversetrainer-live-quiz-recording-60534f7.mp4?sig=1", open: false, media: "video" },
        { label: "shot", url: "https://example.invalid/shot_one.png", open: false, media: "image" },
        { label: "installer", url: "https://example.invalid/app.apk", open: false, media: null },
        { label: "preview", url: "https://example.invalid/live", open: true, media: null },
        { label: "notes", url: "https://example.invalid/notes.pdf", open: false, media: null },
      ],
      trial: { form: "", label: "", intro: "", works: "", fails: "", joined: [], items: [{ title: "t", expect: "", proof: { url: "https://example.invalid/live", media: null, live: true }, before: null, passage: null }] },
    });
    expect(reports(c).map((r) => [r.name, r.kind])).toEqual([["Workshop checks failed · " + rev.slice(0, 12), "commands changed"], ["Reversetrainer live quiz recording", "video"], ["Shot one", "picture"]]);
    expect(outside(c).map((l) => l.word)).toEqual(["download apk", "download: notes"]);
    expect(shortName("https://example.invalid/a/plain")).toBe("Plain");
    expect(evidence(card({ previousRevision: "b".repeat(40), review: "Reviewed", findings: ["one"], detail: "d" }))).toEqual({ fact: ["b · " + rev + " · round 2", "Replaces bbbbbbb"], text: ["Reviewed", "one"], quiet: ["d"] });
  });
  it("says why accepting waits on a parent", () => {
    expect(dependencyLine({ id: "p", revision: "c".repeat(40), state: "pending" })).toBe("Waiting for parent revision ccccccc");
    expect(dependencyLine({ id: "p", revision: "c".repeat(40), state: "diverged" })).toBe("The parent changed after revision ccccccc");
    expect(dependencyLine({ id: "p", revision: "c".repeat(40), state: "unverified" })).toBe("Parent revision ccccccc awaits a base check");
    expect([acceptBlocked(card({ dependency: { id: "p", revision: rev, state: "pending" } })), acceptBlocked(card({ dependency: { id: "p", revision: rev, state: "unverified" } })), acceptBlocked(card())]).toEqual([true, false, false]);
  });
  it("reads a history entry, a saved mark and a filed deck", () => {
    const e = historyEntry({ intent: "observe", round: 1, commit: rev, text: "Keep A", files: 2, marks: [{ item: 1, verdict: "fails", note: "early" }], next: { round: 2, commit: "d".repeat(40), summary: "Moved B", evidence: { checks: "passed", review: "clean", unverified: "audio" } } });
    expect(e).toEqual({ head: "observation · aaaaaaa · round 1", body: "Keep A\nItem 1 · fails early\nAttachments · 2", next: { head: "next submission · ddddddd · round 2", summary: "Moved B" }, checks: "Checks · passed · Review · clean\nUnverified · audio" });
    expect(historyEntry({ round: 1, commit: rev, text: "", files: 0, marks: [] })).toEqual({ head: "request changes · aaaaaaa · round 1", body: "", next: undefined, checks: "" });
    const c = card();
    expect(frameLine(c, { key: "20261217-101112-000-abcdef12", revision: rev, round: 2 })).toEqual({ archived: false, line: "10:11:12 UTC · aaaaaaa · round 2" });
    expect(frameLine(c, { key: "20261217-101112-000-abcdef12", revision: rev, round: 1 }).line).toBe("10:11:12 UTC · aaaaaaa · round 1 · archived");
    expect(frameLine(card({ actions: [] }), { key: "20261217-101112-000-abcdef12", revision: rev, round: 2 }).archived).toBe(true);
    expect(otherVersions({ current: "v3", versions: ["v3", "v2", "v1"] })).toEqual(["v2", "v1"]);
  });
  it("splits a message into its observations and its code, cuts long text into blocks and counts a recording's time", () => {
    expect(parts("Things that did not answer\n\nI kept it.\n\nsome-code")).toEqual({ lines: ["Things that did not answer", "I kept it."], code: "some-code" });
    expect(parts("Preparing build…")).toEqual({ lines: ["Preparing build…"] });
    expect(parts("")).toEqual({ lines: [] });
    expect(blocks("a\r\nb\nc", 2)).toEqual(["a\nb", "c"]);
    expect([clock(0), clock(65.9), clock(600)]).toEqual(["0:00", "1:05", "10:00"]);
  });
});

import { vi } from "vitest";
import { verdictWords, word } from "./review";
import { stripWays, wordWidth, type Way } from "./workshop-words";
import { MAX_FRAME_BASE64, MAX_NOTE, MAX_POINTS, MAX_TEXT, type MarkupDraft, type MarkupRequest, type MarkupTarget } from "../../workshop/shared/markup.ts";
import { COLOURS, FILE_LIMIT as MARK_FILE_LIMIT, NOT_CAPTURED, PIN, UNANSWERED, fileRefusal, held as heldOffset, middle, moved, offsetOf, slid, slides, begin, canSend as canSendMark, captureRequest, colourOf, entryOf, extend, finished, fit, full, guide, noted, pinNumber, placed, point, saver, sendWord as markSendWord, session, shotOk, typed, undo, withEntry, words, type Stroke } from "./workshop-markup";

describe("a trial's own verdict words", () => {
  it("are shown lowercase, default to works and still open, and never change what is stored", () => {
    expect(verdictWords({ works: "Works", fails: "Needs work" })).toEqual({ works: "works", fails: "needs work" });
    expect(verdictWords({ works: " ", fails: "" })).toEqual({ works: "works", fails: "still open" });
    expect(verdictWords(null)).toEqual({ works: "works", fails: "still open" });
    expect(word("fails", verdictWords({ works: "Keeps time", fails: "Drifts" }))).toBe("drifts");
    expect(word("fails")).toBe("still open");
    expect(word(undefined, verdictWords({ works: "a", fails: "b" }))).toBe("");
    const d = judge(blank(base), 1, "fails");
    expect(delivery(base, d).marks).toEqual([{ item: 1, verdict: "fails" }]);
  });
});

describe("the ways on the floor's strip", () => {
  const list: Way[] = [
    { id: "Workshop", word: "workshop preview" },
    { id: "Browser", word: "browser preview" },
    { id: "Host", word: "open on host" },
    { id: "Android", word: "android download" },
    { id: "Evidence", word: "reports" },
    { id: "Window", word: "compact window" },
  ];
  it("keeps the first few that fit and puts the rest, in order, behind more", () => {
    const wide = stripWays(list, 520);
    expect(wide.shown.map((w) => w.id)).toEqual(["Workshop", "Browser", "Host"]);
    expect(wide.more.map((w) => w.id)).toEqual(["Android", "Evidence", "Window"]);
    const tight = stripWays(list, 200, 1);
    expect(tight.shown.map((w) => w.id)).toEqual(["Workshop"]);
    expect(tight.more).toHaveLength(5);
    expect(stripWays(list, 0).shown).toEqual([]);
    expect(stripWays(list, 0).more).toEqual(list);
  });
  it("never shows more than its room holds, and needs no more when everything fits", () => {
    for (const room of [0, 90, 180, 239, 310, 480, 603, 2000]) {
      const { shown, more } = stripWays(list, room);
      const used = shown.reduce((n, w) => n + wordWidth(w.word), 0) + (more.length ? wordWidth("more") : 0);
      expect(shown.length === 0 || used <= room).toBe(true);
      expect([...shown, ...more]).toEqual(list);
    }
    expect(stripWays(list.slice(0, 2), 400)).toEqual({ shown: list.slice(0, 2), more: [] });
  });
});

describe("marks on a trial frame", () => {
  const size = { w: 400, h: 200 };
  const target: MarkupTarget = { id: "sample", revision: rev, round: 2, item: 1, side: "proof", frame: "one" };
  const empty: MarkupDraft = { marks: [], note: "" };
  const image = { mime: "image/png", base64: "AAAA", width: 320, height: 160 };
  it("keeps every coordinate a fraction of the frame", () => {
    expect(point(100, 50, size)).toEqual({ x: 0.25, y: 0.25 });
    expect(point(-20, 900, size)).toEqual({ x: 0, y: 1 });
    expect(fit(image, { w: 600, h: 200 })).toEqual({ w: 400, h: 200 });
    expect(fit(image, { w: 300, h: 400 }, 2)).toEqual({ w: 600, h: 300 });
  });
  it("draws a line of at most 80 points and drops moves under two pixels", () => {
    let line = begin("draw", "#ff5858", { x: 0, y: 0 }) as Stroke;
    expect(extend(line, { x: 0.001, y: 0 }, size)).toBe(line);
    for (let i = 1; i <= 300; i++) line = extend(line, { x: i / 300, y: 0.5 }, size);
    expect(line.kind === "draw" && line.points.length).toBeLessThanOrEqual(MAX_POINTS);
    const last = extend(line, { x: 1, y: 0.5 }, size, true);
    expect(last.kind === "draw" && last.points[last.points.length - 1]).toEqual({ x: 1, y: 0.5 });
    expect(finished(last, size)).toBe(last);
    expect(begin("pin", "#ff5858", { x: 0, y: 0 })).toBeNull();
  });
  it("keeps a filled area only when it has an area", () => {
    const area = begin("fill", "#4e8ae0", { x: 0.1, y: 0.1 }) as Stroke;
    expect(finished(extend(area, { x: 0.102, y: 0.5 }, size), size)).toBeNull();
    expect(finished(extend(area, { x: 0.5, y: 0.5 }, size), size)).toEqual({ kind: "fill", color: "#4e8ae0", start: { x: 0.1, y: 0.1 }, end: { x: 0.5, y: 0.5 } });
  });
  it("places pins and words, moves an open entry, and numbers pins in order", () => {
    const pin = placed("pin", { x: 0.9, y: 0.9 }, "#ffffff", null)!;
    expect(pin).toEqual({ kind: "comment", at: { x: 0.9, y: 0.9 }, color: PIN, text: "" });
    expect(placed("write", { x: 0.95, y: 0.95 }, "#ffffff", null)).toEqual({ kind: "text", at: { x: 0.84, y: 0.85 }, color: "#ffffff", text: "" });
    expect(placed("draw", { x: 0.5, y: 0.5 }, "#ffffff", null)).toBeNull();
    expect(placed("draw", { x: 0.2, y: 0.3 }, "#ffffff", { ...pin, subject: "button · play" })).toEqual({ ...pin, at: { x: 0.2, y: 0.3 }, subject: undefined });
    expect(typed(pin, "x".repeat(MAX_TEXT + 9)).text).toHaveLength(MAX_TEXT);
    const one = withEntry(empty, { ...pin, text: "  early  " });
    const two = withEntry({ ...one, marks: [...one.marks, { kind: "fill", color: "#171717", start: { x: 0, y: 0 }, end: { x: 1, y: 1 } }] }, { ...pin, text: "late" });
    expect(two.marks.map((m) => m.kind)).toEqual(["comment", "fill", "comment"]);
    expect(one.marks[0]).toMatchObject({ text: "early", includeAudio: false });
    expect(pinNumber(two, 2)).toBe(2);
    expect(words({ ...two, note: "see both" })).toEqual(["1. early", "2. late", "see both"]);
    const edited = withEntry(two, { ...entryOf(two, 2)!, text: "later" });
    expect(edited.marks).toHaveLength(3);
    expect(edited.marks[2]).toMatchObject({ kind: "comment", text: "later" });
    expect(entryOf(two, 1)).toBeNull();
    expect(undo(two).marks).toHaveLength(2);
    expect(noted(empty, "n".repeat(MAX_NOTE + 1)).note).toHaveLength(MAX_NOTE);
  });
  it("holds 32 marks, says so, and accepts only whole hex colours", () => {
    const many = { ...empty, marks: Array.from({ length: 32 }, () => ({ kind: "draw" as const, color: "#ffffff", points: [{ x: 0, y: 0 }] })) };
    expect(full(many)).toBe(true);
    expect(guide("draw", many)).toBe("Undo a mark before adding more. This proof holds 32 marks.");
    expect(guide("draw", empty)).toBe("Draw directly on the proof.");
    expect(colourOf("#A1b2C3")).toBe("#A1b2C3");
    expect(colourOf("#a1b2c")).toBeUndefined();
    expect(COLOURS.map((c) => c.value)).toEqual(["#ff5858", "#ffd579", "#4e8ae0", "#674a9f", "#ffffff", "#171717"]);
  });
  it("sends a captured frame as it is, and an open entry only when it says something", () => {
    const idle = { draft: empty, entry: null, pending: false, recording: false, sent: false };
    expect(canSendMark(idle, target)).toBe(true);
    expect(canSendMark(idle, { ...target, frame: undefined })).toBe(false);
    expect(canSendMark({ ...idle, sent: true }, target)).toBe(false);
    expect(canSendMark({ ...idle, recording: true }, target)).toBe(false);
    const pin = placed("pin", { x: 0.5, y: 0.5 }, "", null)!;
    expect(canSendMark({ ...idle, entry: pin }, target)).toBe(false);
    expect(canSendMark({ ...idle, entry: { ...pin, text: "here" }, sent: true }, target)).toBe(true);
    expect(markSendWord(empty)).toBe("send to agent");
    expect(markSendWord({ ...empty, intent: "observe" })).toBe("send to chat");
  });
  it("keeps a frame only when it is whole and within the frame limit", () => {
    const png = "A".repeat(64);
    expect(shotOk({ png })).toBe(true);
    expect(shotOk({ png: "short" })).toBe(false);
    expect(shotOk({ png: "A".repeat(MAX_FRAME_BASE64 + 1) })).toBe(false);
    expect(shotOk({ png, before: 7 })).toBe(false);
    expect(captureRequest(target, ["a", "b"], { png, changes: "c".repeat(5000) })).toEqual({ action: "capture", target, previous: "b", preserve: true, png, before: undefined, changes: "c".repeat(4000) });
    expect(NOT_CAPTURED.endsWith("live-preview-unavailable")).toBe(true);
  });
  it("saves a moment behind the writing, one at a time, and reports only the newest answer", async () => {
    vi.useFakeTimers();
    const written: string[] = [];
    const said: string[] = [];
    let release: (() => void) | undefined;
    const save = saver(
      (draft) =>
        new Promise((resolve) => {
          written.push(draft.note);
          release = () => resolve({ ok: true });
        }),
      (s) => said.push(s),
    );
    save.soon({ ...empty, note: "a" });
    save.soon({ ...empty, note: "ab" });
    await vi.advanceTimersByTimeAsync(350);
    expect(written).toEqual(["ab"]);
    save.soon({ ...empty, note: "abc" });
    release!();
    await vi.advanceTimersByTimeAsync(0);
    // The answer for "ab" is not reported: a newer draft is waiting.
    expect(said.filter((s) => s === "saved")).toEqual([]);
    await vi.advanceTimersByTimeAsync(350);
    release!();
    await vi.advanceTimersByTimeAsync(0);
    expect(written).toEqual(["ab", "abc"]);
    expect(said[said.length - 1]).toBe("saved");
    vi.useRealTimers();
  });
  it("runs a session: load, mark, write a pin, send, and write its last words on leaving", async () => {
    const calls: MarkupRequest[] = [];
    const call = async (request: MarkupRequest) => {
      calls.push(request);
      if (request.action === "load") return { ok: true, message: "", image, draft: empty, destination: "whisper" };
      return { ok: true, message: request.action === "send" ? "Feedback sent" : "" };
    };
    const s = session(target, call, { wait: 0 });
    s.add({ kind: "draw", color: "#ffffff", points: [{ x: 0, y: 0 }] });
    expect(s.state.draft.marks).toHaveLength(0);
    await s.load();
    expect(s.state.image).toEqual(image);
    s.tool("draw");
    s.add({ kind: "draw", color: "#ffffff", points: [{ x: 0, y: 0 }] });
    s.tool("pin");
    s.place({ x: 0.5, y: 0.5 });
    s.done();
    expect(s.state.entry).not.toBeNull();
    s.write("B lands early");
    s.place({ x: 0.25, y: 0.75 });
    s.done();
    expect(s.state.entry).toBeNull();
    expect(s.state.draft.marks[1]).toMatchObject({ kind: "comment", text: "B lands early", at: { x: 0.25, y: 0.75 } });
    s.intent("observe");
    await s.deliver("send");
    expect(s.state.sent).toBe(true);
    expect(s.state.status).toBe("Feedback sent");
    const sent = calls[calls.length - 1];
    expect(sent).toMatchObject({ action: "send", target, intent: "observe" });
    expect("draft" in sent && sent.draft.marks).toHaveLength(2);
    s.note("one more thing");
    expect(s.state.sent).toBe(false);
    await s.end();
    const last = calls[calls.length - 1];
    expect(last.action === "save" && last.draft.note).toBe("one more thing");
    s.note("after the end");
    expect(s.state.draft.note).toBe("one more thing");
  });
  it("says why a frame did not open, and keeps the marks when the host does not answer", async () => {
    const refused = session(target, async () => ({ ok: false, message: "Things I could not find\n\nnope\n\nmarkup-missing" }));
    await refused.load();
    expect(refused.state.problem).toContain("markup-missing");
    const silent = session(target, async (r) => {
      if (r.action === "load") return { ok: true, message: "", image, draft: empty };
      throw new Error("offline");
    }, { wait: 0 });
    await silent.load();
    silent.note("kept");
    await silent.deliver("send");
    expect(silent.state.status).toBe(UNANSWERED);
    expect(silent.state.sent).toBe(false);
    expect(silent.state.draft.note).toBe("kept");
  });
});

describe("placing a mark without pointing", () => {
  it("starts a pin in the middle and moves it by steps that stay on the frame", async () => {
    const target: MarkupTarget = { id: "sample", revision: rev, round: 2, item: 1, side: "proof", frame: "one" };
    const s = session(target, async (r) => (r.action === "load" ? { ok: true, message: "", image: { mime: "image/png", base64: "AAAA", width: 2, height: 1 }, draft: { marks: [], note: "" } } : { ok: true, message: "" }), { wait: 0 });
    await s.load();
    s.centre();
    expect(s.state.entry).toMatchObject({ kind: "comment", at: { x: 0.5, y: 0.5 } });
    s.nudge(0.02, -0.02);
    expect(s.state.entry!.at.x).toBeCloseTo(0.52);
    expect(s.state.entry!.at.y).toBeCloseTo(0.48);
    for (let i = 0; i < 60; i++) s.nudge(0.02, 0);
    expect(s.state.entry!.at.x).toBe(1);
    s.cancel();
    s.tool("draw");
    s.centre();
    expect(s.state.entry).toBeNull();
    await s.end();
  });
});

describe("adjusting a running proof", () => {
  const picked = (over: Record<string, unknown> = {}) => heard(STILL, { proofEvent: "selected", name: "#play", text: "listen", padding: 12.4, x: 0.1, y: 2, width: Number.NaN, ...over }, true).state;
  it("asks the proof to let a control be chosen and says how", () => {
    const asked = pickControl(STILL, "edit");
    expect(asked.send).toEqual([{ action: "pick", mode: "edit" }]);
    const told = heard(asked.state, { proofEvent: "picking" }, true);
    expect(told.state.said).toBe("Choose a control in the app, or Tab to it and press Enter.");
    expect(told.focus).toBe("proof");
    expect(heard(pickControl(STILL, "comment").state, { proofEvent: "picking" }, true).state.said).toBe("Click where the comment belongs, or focus a control and press Enter.");
    expect(heard(STILL, { proofEvent: "picking" }, true)).toEqual({ state: STILL });
  });
  it("takes the chosen control as the proof described it, within its limits", () => {
    const state = picked({ name: "n".repeat(300), text: "t".repeat(300) });
    expect(state.picked).toEqual({ name: "n".repeat(240), text: "t".repeat(240), x: 0.1, y: 1, width: 0 });
    expect([state.spacing, state.label.length, state.picking]).toEqual([12, 240, undefined]);
    expect(picked({ text: undefined }).picked?.text).toBeNull();
    expect(picked({ padding: 400 }).spacing).toBe(SPACING_MAX);
  });
  it("applies typed words once, and only when they differ", () => {
    const typed = relabel(picked(), "hear it").state;
    expect(relabel(picked(), "x".repeat(300)).state.label).toHaveLength(240);
    const done = labelled(typed);
    expect(done.send).toEqual([{ action: "apply", property: "text", value: "hear it" }]);
    expect(labelled(done.state).send).toBeUndefined();
    expect(labelled(relabel(picked({ text: undefined }), "words").state).send).toBeUndefined();
  });
  it("keeps spacing a whole number from 0 to 99, by key, by step and by typing", () => {
    expect(space(picked(), 24).send).toEqual([{ action: "apply", property: "padding", value: "24px" }]);
    expect(space(picked(), 140).state.spacing).toBe(99);
    expect(space(picked(), -3).send).toEqual([{ action: "apply", property: "padding", value: "0px" }]);
    expect(space(picked(), 30, false)).toEqual({ state: { ...picked(), spacing: 30 }, send: undefined });
    expect(space(STILL, 30).send).toBeUndefined();
    expect([spacingTyped("24"), spacingTyped(" 7 "), spacingTyped("100"), spacingTyped("2.5"), spacingTyped("")]).toEqual([24, 7, undefined, undefined, undefined]);
    expect([dragged(12, 20, 2), dragged(90, 400), dragged(5, -90)]).toEqual([22, 99, 0]);
  });
  it("makes one change of a drag, and puts the spacing back when the drag is interrupted", () => {
    const begun = dragStart(picked());
    expect(begun.send).toEqual([{ action: "spacing-start" }]);
    expect(dragStart(begun.state).send).toBeUndefined();
    const moving = dragMove(begun.state, 30.4);
    expect(moving.send).toEqual([{ action: "spacing-move", value: 30 }]);
    const ended = dragMove(moving.state, 41, true);
    expect(ended.send).toEqual([{ action: "spacing-end", value: 41 }]);
    expect([ended.state.spacing, ended.state.drag]).toEqual([41, undefined]);
    expect(dragMove(ended.state, 50).send).toBeUndefined();
    const dropped = dragCancel(moving.state);
    expect(dropped.send).toEqual([{ action: "spacing-cancel" }]);
    expect(dropped.state.spacing).toBe(12);
    expect(finish(moving.state).send).toEqual([{ action: "spacing-cancel" }, { action: "cancel" }]);
  });
  it("sends only whole hex colours", () => {
    expect(tint(picked(), "#00ff00").send).toEqual([{ action: "apply", property: "color", value: "#00ff00" }]);
    expect(tint(picked(), "#00ff0").send).toBeUndefined();
    expect(tint(picked(), "green").send).toBeUndefined();
  });
  it("counts the proof's changes, stops at twenty, and undoes by letting the control go", () => {
    const changed = heard(picked(), { proofEvent: "changed", count: 2 }, true).state;
    expect([changed.changes, changed.said, changesLine(changed)]).toEqual([2, "Preview updated.", "2 of 20 changes"]);
    const back = undone(changed);
    expect(back.send).toEqual([{ action: "undo" }]);
    expect(back.state.picked).toBeUndefined();
    expect(undone(picked()).send).toBeUndefined();
    const most = heard(picked(), { proofEvent: "changed", count: CHANGES_MAX }, true).state;
    expect([space(most, 3).send, tint(most, "#ffffff").send, labelled(relabel(most, "new").state).send, dragStart(most).send]).toEqual([undefined, undefined, undefined, undefined]);
    expect(undone(most).send).toEqual([{ action: "undo" }]);
    expect(heard(changed, { proofEvent: "adjustFailed" }, true).state.said.endsWith("live-preview-unavailable")).toBe(true);
  });
  it("shows the original only while there is one, and always lets it go", () => {
    expect(compare(STILL, true).send).toBeUndefined();
    expect(compare(STILL, false).send).toEqual([{ action: "compare", show: false }]);
    expect(compare({ ...STILL, changes: 1 }, true).send).toEqual([{ action: "compare", show: true }]);
  });
  it("turns a place the proof pointed at into a pin, only when a comment was asked for and may be made", () => {
    const asking = pickControl(STILL, "comment").state;
    const at = { proofEvent: "pointed", x: 0.25, y: 0.75, subject: "s".repeat(400) };
    const pointed = heard(asking, at, true);
    expect(pointed.pin).toEqual({ x: 0.25, y: 0.75, subject: "s".repeat(300) });
    expect(pointed.state.picking).toBeUndefined();
    expect(heard(asking, at, false).pin).toBeUndefined();
    expect(heard(pickControl(STILL, "edit").state, at, true).pin).toBeUndefined();
    expect(heard(asking, { ...at, x: 1.2 }, true).pin).toBeUndefined();
    expect(heard(asking, { ...at, y: "0.5" }, true).pin).toBeUndefined();
    expect(heard(picked(), { proofEvent: "exit" }, true).state.picked).toBeUndefined();
  });
});

describe("a frame drawn larger while it is marked", () => {
  const room = { w: 600, h: 300 };
  const big = { w: 1200, h: 600 };
  it("slides until an edge meets the room and no further, and stays in the middle when it fits", () => {
    expect(heldOffset({ x: 500, y: -500 }, big, room)).toEqual({ x: 300, y: -150 });
    expect(slid({ x: 0, y: 0 }, -70, -30, big, room)).toEqual({ x: -70, y: -30 });
    expect(heldOffset({ x: 40, y: 40 }, { w: 300, h: 150 }, room)).toEqual({ x: 0, y: 0 });
    expect([slides(big, room), slides(room, room), slides({ w: 700, h: 100 }, room)]).toEqual([true, false, true]);
  });
  it("remembers the place in the middle of the room, so the same place is shown at another size", () => {
    const view = middle({ x: -300, y: 150 }, big);
    expect(view).toEqual({ x: 0.75, y: 0.25 });
    expect(offsetOf(view, big, room)).toEqual({ x: -300, y: 150 });
    expect(offsetOf({ x: 1, y: 1 }, big, room)).toEqual({ x: -300, y: -150 });
    expect(offsetOf(view, room, room)).toEqual({ x: 0, y: 0 });
    expect(guide("pan", { marks: [], note: "" })).toBe("Scroll the proof or change its zoom.");
    expect(begin("pan", "#ffffff", { x: 0, y: 0 })).toBeNull();
    expect(placed("pan", { x: 0.5, y: 0.5 }, "#ffffff", null)).toBeNull();
  });
});

describe("a pin picked up and set down", () => {
  const target: MarkupTarget = { id: "sample", revision: rev, round: 2, item: 1, side: "proof", frame: "one" };
  const pin = { kind: "comment" as const, color: PIN, at: { x: 0.2, y: 0.2 }, text: "early", subject: "button · play" };
  const draft: MarkupDraft = { marks: [{ kind: "draw", color: "#ffffff", points: [{ x: 0, y: 0 }] }, pin], note: "" };
  it("moves the open pin as it is, and forgets what it pointed at", () => {
    const entry = entryOf(draft, 1)!;
    expect(moved(draft, entry, 1, { x: 0.6, y: 1.4 })).toEqual({ draft, entry: { ...entry, at: { x: 0.6, y: 1 }, subject: undefined } });
    const fresh = placed("pin", { x: 0.5, y: 0.5 }, "#ffffff", null)!;
    expect(moved(draft, fresh, undefined, { x: 0.1, y: 0.1 })?.entry?.at).toEqual({ x: 0.1, y: 0.1 });
  });
  it("sets another pin down where it was dropped, after keeping what was being written", () => {
    const writing = { ...placed("pin", { x: 0.9, y: 0.9 }, "#ffffff", null)!, text: "late" };
    const next = moved(draft, writing, 1, { x: 0.4, y: 0.5 })!;
    expect(next.entry).toBeNull();
    expect(next.draft.marks.map((m) => m.kind)).toEqual(["draw", "comment", "comment"]);
    expect(next.draft.marks[1]).toEqual({ ...pin, at: { x: 0.4, y: 0.5 }, subject: undefined });
    expect(next.draft.marks[2]).toMatchObject({ text: "late", at: { x: 0.9, y: 0.9 } });
    expect(moved(draft, { ...writing, text: " " }, 1, { x: 0.4, y: 0.5 })!.draft.marks).toHaveLength(2);
    expect(moved(draft, null, 0, { x: 0.4, y: 0.5 })).toBeNull();
    expect(moved(draft, null, 9, { x: 0.4, y: 0.5 })).toBeNull();
  });
  it("saves a dragged pin through the session, and leaves it shut", async () => {
    const calls: MarkupRequest[] = [];
    const s = session(target, async (request) => (calls.push(request), request.action === "load" ? { ok: true, message: "", image: { mime: "image/png", base64: "AAAA", width: 320, height: 160 }, draft } : { ok: true, message: "" }), { wait: 1 });
    await s.load();
    s.move(1, { x: 0.7, y: 0.3 });
    expect(s.state.entry).toBeNull();
    await s.end();
    const saved = calls.filter((c) => c.action === "save").pop() as Extract<MarkupRequest, { action: "save" }>;
    expect(saved.draft.marks[1]).toMatchObject({ at: { x: 0.7, y: 0.3 }, text: "early" });
  });
});

describe("files on a mark", () => {
  const target: MarkupTarget = { id: "sample", revision: rev, round: 2, item: 1, side: "proof", frame: "one" };
  const file = (name: string, size: number) => ({ name, size });
  const encoded = async (f: { name: string }) => ({ name: f.name, mime: "text/plain", base64: "eA==" });
  const opened = async (draft: MarkupDraft = { marks: [], note: "" }) => {
    const calls: MarkupRequest[] = [];
    const s = session(target, async (request) => (calls.push(request), request.action === "load" ? { ok: true, message: "", image: { mime: "image/png", base64: "AAAA", width: 320, height: 160 }, draft } : { ok: true, message: "" }), { wait: 1 });
    await s.load();
    return { s, calls };
  };
  it("refuses a ninth file or more than 8 MiB, all together, in the words the workshop always used", () => {
    const eight = { marks: [], note: "", files: Array.from({ length: 8 }, (_, i) => ({ name: "f" + i, mime: "text/plain", base64: "eA==" })) };
    expect(fileRefusal(eight, [file("one", 1)])).toBe(MARK_FILE_LIMIT);
    expect(MARK_FILE_LIMIT.split("\n\n")).toEqual(["One message holds eight files totalling 8 MiB. I kept your attachments.", "Choose fewer or smaller files.", "feedback-file-limit"]);
    expect(fileRefusal({ marks: [], note: "" }, [file("big", MAX_FEEDBACK_BYTES + 1)])).toBe(MARK_FILE_LIMIT);
    expect(fileRefusal({ marks: [], note: "", files: [{ name: "kept", mime: "text/plain", base64: "eHh4eA==" }] }, [file("fits", MAX_FEEDBACK_BYTES - 4)])).toBeUndefined();
    expect(fileRefusal({ marks: [], note: "", files: [{ name: "kept", mime: "text/plain", base64: "eHh4eA==" }] }, [file("over", MAX_FEEDBACK_BYTES - 3)])).toBe(MARK_FILE_LIMIT);
  });
  it("keeps pasted files in the mark's draft and saves them", async () => {
    const { s, calls } = await opened();
    await s.attach([file("pasted.txt", 1)], encoded);
    expect(s.state.draft.files).toEqual([{ name: "pasted.txt", mime: "text/plain", base64: "eA==" }]);
    expect(s.state.pending).toBe(false);
    expect(canSendMark(s.state, { ...target, frame: undefined })).toBe(true);
    await s.end();
    expect((calls.filter((c) => c.action === "save").pop() as Extract<MarkupRequest, { action: "save" }>).draft.files).toHaveLength(1);
  });
  it("takes none of a refused paste and says why; a file that cannot be read changes nothing", async () => {
    const { s } = await opened();
    await s.attach(Array.from({ length: 9 }, (_, i) => file("f" + i, 1)), encoded);
    expect(s.state.draft.files).toBeUndefined();
    expect(s.state.status).toBe(MARK_FILE_LIMIT);
    await s.attach([file("broken", 1)], async () => Promise.reject(new Error("unreadable")));
    expect(s.state.draft.files).toBeUndefined();
    expect(s.state.status.endsWith("markup-request-unanswered")).toBe(true);
    expect(s.state.pending).toBe(false);
  });
});

describe("a proof's picture of itself", () => {
  it("is handed the body's colour without moving the doctype or the proof's own bytes", () => {
    const html = "<!DOCTYPE html><title>t</title><body>proof</body>";
    const out = grounded(html);
    expect(out.startsWith("<!DOCTYPE html><script>")).toBe(true);
    expect(out.endsWith("</script><title>t</title><body>proof</body>")).toBe(true);
    expect(grounded("<button>bare</button>").endsWith("</script><button>bare</button>")).toBe(true);
    expect(out).toContain("htmlToImage");
  });
});
