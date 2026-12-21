import { describe, expect, it } from "vitest";
import { segmentMessage } from "../../shared/segment";
import { previewLimits } from "../../shared/preview-limits";
import { SAID, answerKey, blockName, choosable, current, fileFailure, fileWord, firstSection, messageOf, oversize, pathWord, queueEntry, queueId, reads, rehearsal, replyName, sectionWord, sections, showing, sketchScope, sourceWord, stateKey, storedValues, toldElsewhere, turnSection } from "./conversation-state";

const fence = (lang: string, code: string, close = true) => "```" + lang + "\n" + code + (close ? "\n```" : "");

describe("where a block keeps what a person did to it", () => {
  it("uses the keys replies were always stored under", () => {
    expect(stateKey("agent", "m1", 0)).toBe("paseo.genui:agent:m1:0");
    expect(stateKey("agent", messageOf(undefined, new Date(42)), 2)).toBe("paseo.genui:agent:42:2");
    expect(answerKey(stateKey("agent", "m1", 0))).toBe("paseo.genui:agent:m1:0:answer");
    expect(sketchScope("host", "agent", "m1", 1)).toBe('["host","agent","m1",1]');
    expect(replyName("m1")).toBe("reply m1");
    expect(blockName(42, 0)).toBe("reply 42 · block 1");
  });
  it("keeps nothing for a rehearsal", () => {
    expect(rehearsal("paseo.genui.playground:star:12")).toBe(true);
    expect(rehearsal(stateKey("agent", "m1", 0))).toBe(false);
  });
  it("believes only a stored object of values", () => {
    expect(storedValues(null)).toEqual({});
    expect(storedValues("not json")).toEqual({});
    expect(storedValues("[1,2]")).toEqual({});
    expect(storedValues("null")).toEqual({});
    expect(storedValues('{"seats":13}')).toEqual({ seats: 13 });
  });
  it("lays a person's changes over the program's values and drops what the program no longer has", () => {
    expect(current({ seats: 12, plan: "Studio" }, { seats: 13, gone: true })).toEqual({ seats: 13, plan: "Studio" });
  });
  it("gives one queue entry to a block and text", () => {
    expect(queueId("paseo.genui:agent:m1:0", queueEntry("Include equipment"))).toBe("paseo.genui:agent:m1:0:queue:Include equipment");
  });
});

describe("a block that is arriving, finished or stopped", () => {
  it("waits while nothing has compiled yet", () => {
    expect(showing({ complete: false, stopped: false, closed: false, drawn: false })).toBe("waiting");
  });
  it("draws what has compiled while the rest arrives, and when it is finished", () => {
    expect(showing({ complete: false, stopped: false, closed: false, drawn: true })).toBe("live");
    expect(showing({ complete: true, stopped: false, closed: true, drawn: true })).toBe("live");
  });
  it("keeps a stopped or unclosed block as source and reads no files for it", () => {
    expect(showing({ complete: false, stopped: true, closed: false, drawn: true })).toBe("kept");
    expect(showing({ complete: true, stopped: false, closed: false, drawn: true })).toBe("kept");
    expect(showing({ complete: true, stopped: false, closed: true, drawn: false })).toBe("kept");
    expect(reads({ complete: false, stopped: true, closed: false })).toBe(false);
    expect(reads({ complete: true, stopped: false, closed: false })).toBe(false);
    expect(reads({ complete: false, stopped: false, closed: false })).toBe(true);
  });
  it("does not repeat a failed load that its own notice already tells", () => {
    const data = new Map([["load:rows.csv", { ok: false, error: "too long", tail: { lines: [], count: 9 } }], ["load:other.csv", { ok: false, error: "missing" }]]);
    expect(toldElsewhere("Couldn't load rows.csv: too long", data)).toBe(true);
    expect(toldElsewhere("Couldn't load other.csv: missing", data)).toBe(false);
    expect(toldElsewhere("Couldn't load rows.csv: too long", undefined)).toBe(false);
  });
  it("names the source verb by what it will do", () => {
    expect(sourceWord(false, 0)).toBe("source");
    expect(sourceWord(true, 0)).toBe("hide source");
    expect(sourceWord(false, 2)).toBe("source · 2 files");
  });
});

describe("the part of a reply a note is about", () => {
  const text = ["Pick a room.", fence("ui", 'Card("Listening room", [Slider($seats, 1, 50)])'), "Then try the board.", fence("app", "<title>Board</title><p>")].join("\n");
  const all = sections(segmentMessage(text, "complete"), "reply m1", text);
  it("lists each part under the name the canvas has always sent, then the whole reply", () => {
    expect(all.map((s) => s.title)).toEqual(["reply m1 · 1 · text · Pick a room.", "reply m1 · 2 · Slider · Listening room", "reply m1 · 3 · text · Then try the board.", "reply m1 · 4 · app · Board", "reply m1"]);
    expect(all[3]).toMatchObject({ source: "<title>Board</title><p>", kind: "app" });
    expect(all[4]).toMatchObject({ label: "whole reply", source: text });
  });
  it("opens on the last interactive part, or on the text when that is all there is", () => {
    expect(firstSection(all)).toBe(3);
    const plain = sections(segmentMessage("Only words.", "complete"), "reply m2", "Only words.");
    expect(firstSection(plain)).toBe(0);
    expect(choosable(plain)).toBe(false);
    expect(choosable(all)).toBe(true);
  });
  it("turns through the parts and the whole reply, round both ends", () => {
    expect(turnSection(3, all.length, 1)).toBe(4);
    expect(turnSection(4, all.length, 1)).toBe(0);
    expect(turnSection(0, all.length, -1)).toBe(4);
    expect(sectionWord(3, all)).toBe("4 / 4 sections · app · Board");
    expect(sectionWord(4, all)).toBe("whole reply");
  });
});

describe("an HTML file read on request", () => {
  it("names its one verb by what pressing it does next", () => {
    const idle = { busy: false, failed: "" as const, loaded: false, hidden: false };
    expect(fileWord(idle)).toBe("preview HTML");
    expect(fileWord({ ...idle, busy: true })).toBe("reading…");
    expect(fileWord({ ...idle, failed: "read" })).toBe("retry file");
    expect(fileWord({ ...idle, loaded: true })).toBe("hide snapshot");
    expect(fileWord({ ...idle, loaded: true, hidden: true })).toBe("reopen snapshot");
    expect(pathWord(false)).toBe("copy original path");
    expect(pathWord(true)).toBe("path copied");
  });
  it("holds the preview limit in bytes, not characters", () => {
    expect(oversize("x".repeat(previewLimits.html))).toBe(false);
    expect(oversize("x".repeat(previewLimits.html + 1))).toBe(true);
    expect(oversize("é".repeat(previewLimits.html / 2 + 1))).toBe(true);
  });
  it("calls only a size refusal a size failure", () => {
    expect(fileFailure(Error("size"))).toBe("size");
    expect(fileFailure(Error("4194305 bytes is over the 4194304-byte limit"))).toBe("size");
    expect(fileFailure(Error("offline"))).toBe("read");
    expect(fileFailure("size")).toBe("read");
  });
  it("says what stopped in the words and codes it always used", () => {
    expect(SAID.size).toBe("Things left as they were\nThis HTML exceeds the 4 MiB wayfinder preview limit. Open the original from its folder if you trust it.\nWF-HTML-SIZE");
    expect(SAID.read.endsWith("\nWF-HTML-READ")).toBe(true);
    expect(SAID.original.endsWith("\nWF-ORIGINAL")).toBe(true);
  });
});
