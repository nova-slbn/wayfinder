import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { Request, Response } from "../evidence/contract";
import { reply, request } from "../evidence/contract";
import {
  accept, anchor, blank, canPreview, chooseArea, continueFrom, discard, entryFacts, heard, journalFact, mapsFact, mayInsert, memories, messages, newestFirst, previewOf,
  recordRequest, remember, sheetFacts, shouldReread, write, type Memory, type Page, type Sheet,
} from "./journal-page";
import { mapDocument, routeOf, show } from "./maps-route";
import { sampleEvidence } from "./journal-fixture";

const template = readFileSync(new URL("../map/template.html", import.meta.url), "utf8");
const host = () => sampleEvidence(template);
const read = async (id: string, from = host()) => (await from({ op: "read", id })) as Sheet;
const opened = async (id: string, memory: Memory = new Map()) => {
  const sheet = await read(id);
  return accept(blank(), sheet, { op: "read", id }, memory);
};

describe("the synthetic journal", () => {
  it("answers in the contract's own shapes", async () => {
    const from = host();
    for (const op of [{ op: "list" }, { op: "read", id: "daily" }, { op: "read", id: "sleight" }] as Request[]) reply.parse(await from(request.parse(op)));
    expect((await from({ op: "read", id: "missing" })).kind).toBe("unavailable");
  });
});

describe("the page being written", () => {
  it("pins to its area once written and lets go when emptied", async () => {
    let page = chooseArea(await opened("daily"), "sketches");
    expect(anchor(page)).toEqual({ key: "sketches", mode: "daily" });
    expect(page.pinned).toBeUndefined();
    page = write(page, "note", "Review the variation");
    expect(page.pinned).toEqual({ key: "sketches", mode: "daily" });
    expect(journalFact(page)).toBe("draft pinned");
    // A pinned draft keeps its area whatever is pressed.
    expect(chooseArea(page, "maps")).toBe(page);
    expect(write(page, "note", "").pinned).toBeUndefined();
    expect(write(write(page, "context", "phone"), "note", "").pinned).toBeTruthy();
  });
  it("puts an area back when it is chosen twice, and ignores one the journal does not have", async () => {
    const page = chooseArea(await opened("daily"), "maps");
    expect(chooseArea(page, "maps").selection).toBeUndefined();
    expect(chooseArea(page, "constructor")).toBe(page);
  });
  it("holds the limits of the stored entry", async () => {
    const page = write(write(chooseArea(await opened("daily"), "other"), "note", "x".repeat(5000)), "context", "y".repeat(600));
    expect(page.note).toHaveLength(4000);
    expect(page.context).toHaveLength(450);
  });
  it("saves privately with the same request as before", async () => {
    const page = write(write(chooseArea(await opened("daily"), "delivery"), "note", " Works now "), "context", "desktop");
    expect(recordRequest(page)).toEqual({ op: "record", id: "daily", station: "delivery", basis: "d".repeat(64), entry: { kind: "tried", text: " Works now ", context: "desktop", follows: undefined } });
    request.parse(recordRequest(page));
    expect(recordRequest(write(page, "note", "   "))).toBeUndefined();
    expect(recordRequest({ ...page, sheet: { ...page.sheet!, freshness: "trial changed" } })).toBeUndefined();
  });
  it("records where on a map the note was made", async () => {
    const memory: Memory = new Map();
    let page = heard(await opened("sleight", memory), { type: "wayfinder.selection", key: "scan", mode: "source" }, memory);
    page = write(page, "note", "Checked the pending set");
    expect(recordRequest(page)?.entry.context).toBe("source");
    expect(recordRequest(write(page, "context", "laptop"))?.entry.context).toBe("source · laptop");
  });
  it("empties after a private save and names what was saved", async () => {
    const from = host();
    const start = accept(blank(), await from({ op: "read", id: "daily" }), { op: "read", id: "daily" }, new Map());
    const page = write(chooseArea(start, "trials"), "note", "A holds");
    const op = recordRequest(page)!;
    const after = accept(page, await from(op), op, new Map());
    expect(after.note).toBe("");
    expect(after.pinned).toBeUndefined();
    expect(after.sheet!.entries.at(-1)).toMatchObject({ uid: after.saved, text: "A holds", station: "trials" });
    expect(journalFact(after)).toBe("5 entries");
    // The area and the kind stay for the next page.
    expect(anchor(after)).toEqual({ key: "trials", mode: "daily" });
  });
  it("discarding leaves the journal as it was", async () => {
    const start = await opened("daily");
    const page = discard(write(chooseArea(start, "other"), "note", "never mind"));
    expect(page).toMatchObject({ note: "", context: "", preview: "" });
    expect(page.pinned).toBeUndefined();
    expect(page.sheet).toBe(start.sheet);
  });
});

describe("following an earlier entry", () => {
  it("continues a change with a retest and anything else with a change", async () => {
    const page = await opened("daily");
    const [friction, changed] = [page.sheet!.entries[2], page.sheet!.entries[3]];
    expect(continueFrom(page, changed)).toMatchObject({ kind: "retested", follows: changed.uid, pinned: { key: "trials", mode: "daily" } });
    expect(continueFrom(page, friction).kind).toBe("changed");
    expect(continueFrom(page, friction, "retested").kind).toBe("retested");
    expect(recordRequest(write(continueFrom(page, changed), "note", "Still on the beat"))?.entry.follows).toBe(changed.uid);
  });
  it("stays pinned with no words yet, so the link is not lost by looking elsewhere", async () => {
    const page = await opened("daily");
    const linked = continueFrom(page, page.sheet!.entries[3]);
    expect(write(write(linked, "note", "a"), "note", "").pinned).toBeTruthy();
    expect(discard(linked).follows).toBeUndefined();
  });
  it("is refused while another draft is pinned or the trial has changed", async () => {
    const page = await opened("daily");
    const pinned = write(chooseArea(page, "other"), "note", "mine");
    expect(continueFrom(pinned, page.sheet!.entries[0])).toBe(pinned);
    const moved = { ...page, sheet: { ...page.sheet!, freshness: "trial changed" } };
    expect(continueFrom(moved, page.sheet!.entries[0])).toBe(moved);
  });
  it("marks a map entry as history", async () => {
    const page = await opened("sleight");
    expect(continueFrom(page, page.sheet!.entries[0])).toMatchObject({ pinned: { key: "check", mode: "history" }, writing: true, history: false });
  });
});

describe("the host's answers", () => {
  const map = { op: "read", id: "sleight" } as Request;
  it("never moves a pinned draft to another basis", async () => {
    const memory: Memory = new Map();
    let page = heard(await opened("sleight", memory), { type: "wayfinder.selection", key: "scan", mode: "method" }, memory);
    page = write(page, "note", "half written");
    const newer = { ...page.sheet!, basis: "f".repeat(64) };
    const held = accept(page, newer, map, memory);
    expect(held.error).toBe("changed");
    expect(held.sheet).toBe(page.sheet);
    expect(held.note).toBe("half written");
    // With the draft discarded the newer map is taken.
    expect(accept(discard(held), newer, map, memory).sheet).toBe(newer);
  });
  it("keeps the draft when the host refuses or does not answer", async () => {
    const page = write(chooseArea(await opened("daily"), "other"), "note", "kept");
    for (const kind of ["changed", "unavailable"] as const) {
      const after = accept({ ...page, preview: "p" }, { kind }, recordRequest(page)!, new Map());
      expect(after).toMatchObject({ note: "kept", error: kind, preview: "" });
      expect(after.pinned).toBeTruthy();
    }
    expect(messages.changed.endsWith("wayfinder-map-changed")).toBe(true);
    expect(messages.unavailable.endsWith("wayfinder-map-read")).toBe(true);
  });
  it("refreshes the same basis under a draft without touching it", async () => {
    const page = write(chooseArea(await opened("daily"), "other"), "note", "kept");
    const again = { ...page.sheet!, entries: [] };
    expect(accept(page, again, { op: "read", id: "daily" }, new Map())).toMatchObject({ note: "kept", sheet: again, pinned: page.pinned });
  });
  it("returns to the list and counts it", async () => {
    const from = host();
    const page = accept(await opened("sleight"), await from({ op: "list" }), { op: "list" }, new Map());
    expect(page.sheet).toBeUndefined();
    expect(mapsFact(page)).toBe("3 maps");
    expect(page.known.sleight).toEqual({ revision: "4c89f0305d1a" + "0".repeat(28), freshness: "current" });
  });
  it("opens the journal on its entries and a map with them folded", async () => {
    expect((await opened("daily")).history).toBe("entries");
    expect((await opened("sleight")).history).toBe(false);
  });
});

describe("the station in hand", () => {
  it("is remembered for each map basis and comes back when the map is reopened", async () => {
    const memory: Memory = new Map();
    const first = heard(await opened("sleight", memory), { type: "wayfinder.selection", key: "scan", mode: "revealed" }, memory);
    expect(first.selection).toEqual({ key: "scan", mode: "revealed" });
    const other = accept(first, await read("wayfinder-delivery"), { op: "read", id: "wayfinder-delivery" }, memory);
    expect(other.selection).toBeUndefined();
    const back = accept(other, await read("sleight"), { op: "read", id: "sleight" }, memory);
    expect(back.selection).toEqual({ key: "scan", mode: "revealed" });
    expect(back.resume).toEqual({ key: "scan", mode: "revealed" });
  });
  it("ignores anything that is not a known station in a known mode", async () => {
    const memory: Memory = new Map();
    const page = await opened("sleight", memory);
    for (const message of [null, "scan", { type: "other", key: "scan", mode: "method" }, { type: "wayfinder.selection", key: "nowhere", mode: "method" }, { type: "wayfinder.selection", key: "toString", mode: "method" }, { type: "wayfinder.selection", key: "scan", mode: "daily" }, { type: "wayfinder.selection", key: 4, mode: "method" }])
      expect(heard(page, message, memory)).toBe(page);
    expect(memory.size).toBe(0);
  });
  it("leaves a pinned draft's station and preview alone while the person looks elsewhere", async () => {
    const memory: Memory = new Map();
    let page = heard(await opened("sleight", memory), { type: "wayfinder.selection", key: "scan", mode: "method" }, memory);
    page = { ...write(page, "note", "about scan"), preview: "prepared" };
    const moved = heard(page, { type: "wayfinder.selection", key: "check", mode: "source" }, memory);
    expect(moved.selection?.key).toBe("check");
    expect(anchor(moved)?.key).toBe("scan");
    expect(moved.preview).toBe("prepared");
    expect(recordRequest(moved)?.station).toBe("scan");
    expect(heard({ ...moved, pinned: undefined }, { type: "wayfinder.selection", key: "scan", mode: "method" }, memory).preview).toBe("");
  });
  it("remembers a bounded number of maps, oldest forgotten first", () => {
    const memory: Memory = new Map();
    for (let i = 0; i < 70; i++) remember(memory, "basis" + i, { key: "k", mode: "method" });
    expect(memory.size).toBe(60);
    expect(memory.has("basis9")).toBe(false);
    expect(memory.has("basis69")).toBe(true);
  });
});

describe("an entry for a conversation", () => {
  it("is only offered on the current basis, to a named conversation, with no receipt pending", async () => {
    const journal = (await opened("daily")).sheet!;
    const [old, , , fresh] = journal.entries;
    expect(canPreview(journal, fresh, "fixture")).toBe(true);
    expect(canPreview(journal, fresh)).toBe(false);
    expect(canPreview(journal, old, "fixture")).toBe(false);
    const map = (await opened("sleight")).sheet!;
    expect(canPreview(map, map.entries[0])).toBe(true);
    expect(canPreview({ ...map, awaitingReceipt: true }, map.entries[0])).toBe(false);
  });
  it("carries the same lines as before", async () => {
    const map = (await opened("sleight")).sheet!;
    expect(previewOf(map, map.entries[0]).split("\n")).toEqual([
      "sleight · changing the output / Check the reset",
      map.revision,
      "sample-case · round 2",
      "wayfinder map show sleight check",
      "basis " + "a".repeat(64),
      "challenge",
      map.entries[0].text,
      "source",
    ]);
    const journal = (await opened("daily")).sheet!;
    expect(previewOf(journal, { ...journal.entries[3], station: "delivery", files: ["/tmp/a.png"] }).split("\n")).toEqual(expect.arrayContaining(["journal / workshop", "change", "/tmp/a.png"]));
  });
  it("is held back unless the map reads the same again", async () => {
    const map = (await opened("sleight")).sheet!;
    expect(mayInsert(map, map)).toBeUndefined();
    expect(mayInsert(map, { ...map, basis: "f".repeat(64) })).toBe("changed");
    expect(mayInsert(map, { ...map, freshness: "trial changed" })).toBe("changed");
    expect(mayInsert(map, { kind: "unavailable" })).toBe("unavailable");
    expect(mayInsert(map, { kind: "list", maps: [] })).toBe("unavailable");
    expect(mayInsert(map, undefined)).toBe("unavailable");
  });
});

describe("returning to the point", () => {
  it("reads again unless a draft, a preview or an open map would be disturbed", async () => {
    const page = await opened("daily");
    expect(shouldReread(page, true, false)).toBe(true);
    expect(shouldReread(page, false, false)).toBe(false);
    expect(shouldReread(write(chooseArea(page, "other"), "note", "x"), true, false)).toBe(false);
    expect(shouldReread({ ...page, preview: "p" }, true, false)).toBe(false);
    expect(shouldReread(await opened("sleight"), true, true)).toBe(false);
    expect(shouldReread(blank(), true, true)).toBe(true);
  });
});

describe("what is shown of an entry", () => {
  it("names the area, kind, time, build and an earlier build", async () => {
    const journal = (await opened("daily")).sheet!;
    expect(memories(journal).map((e) => e.station)).toEqual(["sketches", "maps"]);
    expect(newestFirst(journal.entries)[0].station).toBe("trials");
    expect(entryFacts(journal, journal.entries[0], (at) => at.slice(0, 10))).toEqual(["sketches", "experience", "2026-12-14", "bc14d13 / 4c89f03", "earlier build"]);
    expect(entryFacts(journal, { ...journal.entries[3], station: "delivery", author: "nova" }, () => "now")).toEqual(["workshop", "change", "nova", "now", "bc14d13 / 4c89f03"]);
    const map = (await opened("sleight")).sheet!;
    expect(entryFacts(map, { ...map.entries[0], basis: "0" }, () => "now").at(-1)).toBe("earlier map");
    expect(sheetFacts(map)).toEqual(["current", "4c89f0305d1a", "at import · ready", "agent fixture", "sample-case · round 2"]);
    expect(sheetFacts({ ...journal, awaitingReceipt: true })).toEqual(["installed package", "feedback receipt pending at import"]);
  });
});

describe("the map document", () => {
  it("gives up its stations in the order it draws them", async () => {
    const route = routeOf((await read("sleight")).page)!;
    expect(route.order).toEqual(["switch", "scan", "check"]);
    expect(route.stations.scan).toMatchObject({ label: "Look for players", role: "work", question: "Can the same process be requested again?", gap: expect.stringContaining("Eligibility") });
    expect(route.stations.scan.sources[0]).toMatchObject({ path: "src/sleight/windows_tap.py", symbol: "watcher.request", span: "958-965" });
    expect(route.stations.check.question).toBeUndefined();
    expect(route.stations.check.sources[0].test).toBe(true);
    expect(route.scope).toMatch(/^Windows process capture/);
  });
  it("is nothing when the document cannot be read", () => {
    expect(routeOf("")).toBeUndefined();
    expect(routeOf("const dataset = {oops;\nconst {positions")).toBeUndefined();
    expect(routeOf("const dataset = {};\nconst {positions")).toBeUndefined();
  });
  it("runs embedded and starts at the remembered station", async () => {
    const page = (await read("sleight")).page;
    const doc = mapDocument(page, { key: "scan", mode: "source" });
    expect(doc).toContain('const dataset = {"embedded":true,"resume":{"key":"scan","mode":"source"},"id":"sleight"');
    expect(mapDocument(page)).toContain('"resume":null,');
    // The document's own policy and code are untouched.
    expect(doc).toContain("default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'");
    expect(doc).toContain("parent.postMessage({type:'wayfinder.selection',key,mode},'*')");
    expect(routeOf(doc)?.order).toEqual(["switch", "scan", "check"]);
    expect(show({ key: "scan", mode: "revealed" })).toEqual({ type: "wayfinder.show", key: "scan", mode: "revealed" });
  });
});
