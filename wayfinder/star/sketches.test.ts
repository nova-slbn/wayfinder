import { describe, expect, it } from "vitest";
import { hasView, checkpoint, sketchKey, vary } from "../../shared/logic/preview";
import { lookup as hostLookup } from "../paseo/rpc";
import { fragmentsIn, heard, isFragment, isReceiving, settled, sketchesIn, stateWord, versionsIn } from "./found";
import { lookup } from "./sketches-lookup";
import { FRESH, NOTICE, cancelled, compareWord, compared, copiesView, editKey, editing, front, handoff, pageError, parts, pinnedFact, recall, retain, selected, tabs, tried, turned, typed, unsent, type Edit } from "./sketches-studio";
import { TRIAL, arrive, cardEvidence, cardFacts, trialScope, turns } from "./sketches-trial";

const fence = (lang: string, code: string, close = true) => "```" + lang + "\n" + code + (close ? "\n```" : "");
const say = (text: string) => ({ item: { type: "assistant_message", text } });
const A = "<title>Board</title><button>Move</button>";
const sha = "a".repeat(40), other = "b".repeat(40);
const record = { id: "sample-case", project: "sleight", commit: sha, round: 2, stage: "ready", run: 0, title: "Last note", agentId: "fixture" };
const card = (fingerprint: string) => ({ kind: "card" as const, record, fingerprint });

describe("a sketch and the version beside it", () => {
  it("keeps one memory per scope and source, under the earlier key", () => {
    expect(editKey('["host","agent",null]', A)).toBe('["host","agent",null]\n' + A);
    const edits = new Map<string, Edit>();
    expect(recall(edits, "k")).toEqual(FRESH);
    retain(edits, "k", { side: "B", draft: null });
    expect(edits.has("k")).toBe(false);
    retain(edits, "k", typed(editing(FRESH, A), A + "<p>more</p>"));
    expect(recall(edits, "k").draft).toBe(A + "<p>more</p>");
    retain(edits, "k", cancelled(recall(edits, "k")));
    expect(edits.has("k")).toBe(false);
  });
  it("leaves A as it was when B is tried, edited or replaced", () => {
    let edit = tried(typed(editing(FRESH, A), "<title>Second</title>"));
    expect(edit).toEqual({ other: "<title>Second</title>", side: "B", draft: null });
    expect(selected(edit, A)).toBe("<title>Second</title>");
    expect(selected(turned(edit, "A"), A)).toBe(A);
    edit = tried(typed(editing(edit, A), "<title>Third</title>"));
    expect(edit.other).toBe("<title>Third</title>");
    expect(selected(turned(edit, "A"), A)).toBe(A);
    expect(tabs(A, edit.other!)).toEqual(["A · Board", "B · Third"]);
  });
  it("edits the side in front, and holds an unsent edit apart from what runs", () => {
    const beside = compared(FRESH, "<title>Older</title>");
    expect(editing(beside, A).draft).toBe("<title>Older</title>");
    expect(editing(turned(beside, "A"), A).draft).toBe(A);
    const writing = typed(editing(beside, A), "<title>Older</title><i>x</i>");
    expect(unsent(writing, A)).toBe(true);
    expect(unsent(editing(beside, A), A)).toBe(false);
    expect(selected(writing, A)).toBe("<title>Older</title>");
    expect(cancelled(writing)).toEqual(beside);
  });
  it("puts A in front when there is no B, whatever side was remembered", () => {
    expect(front({ side: "B", draft: null })).toBe("A");
    expect(selected({ side: "B", draft: null }, A)).toBe(A);
    expect(front(compared(FRESH, A))).toBe("B");
  });
  it("copies A's remembered view only into an untouched copy of A", () => {
    expect(copiesView(editing(FRESH, A), A)).toBe(true);
    expect(copiesView(typed(editing(FRESH, A), A + " "), A)).toBe(false);
    expect(copiesView(editing(compared(FRESH, A), A), A)).toBe(false);
    checkpoint(sketchKey("s", A), { type: "genui.view.1", json: '{"at":3}' });
    vary("s", A);
    expect(hasView(sketchKey("s", A, "B"))).toBe(true);
    checkpoint(sketchKey("s", A, "B"), { type: "genui.view.1", json: '{"at":9}' });
    expect(hasView(sketchKey("s", A))).toBe(true);
    expect(hasView(sketchKey("other", A, "B"))).toBe(false);
  });
  it("names the compare verb by what the lookup is doing", () => {
    expect([compareWord("idle", false), compareWord("loading", false), compareWord("failed", true), compareWord("ready", true), compareWord("ready", false)]).toEqual(["compare", "finding…", "retry", "hide versions", "compare"]);
  });
  it("hands off the source in front, with view state only when pinned", () => {
    expect(handoff(undefined, A)).toBe(A);
    expect(handoff({ prefix: "<script>1</script>\n" }, A)).toBe("<script>1</script>\n" + A);
    expect(pinnedFact(undefined, '{"at":3}')).toBe('pinned JSON {"at":3}');
    expect(pinnedFact("B", '{"at":3}')).toBe('B · pinned JSON {"at":3}');
  });
  it("keeps the earlier texts and codes for what stops", () => {
    expect(pageError("<button onclick=\"f.contentDocument.body\">x</button>")).toBe(NOTICE.frame);
    expect(pageError("<iframe id=f></iframe><script>f.contentWindow.document</script>")).toBe(NOTICE.frame);
    expect(pageError("<script>throw 1</script>")).toBe(NOTICE.page);
    expect(Object.values(NOTICE).map((m) => parts(m).code)).toEqual(["WF-PREVIEW-INCOMPLETE", "WF-PREVIEW-UNAVAILABLE", "WF-PREVIEW-ERROR", "WF-PREVIEW-ERROR", "WF-PREVIEW-HISTORY", "WF-PREVIEW-COPY", "WF-PREVIEW-EXPORT", "genui-spec", "genui-spec-incomplete"]);
    expect(parts(NOTICE.incomplete)).toEqual({ heading: "Things left as they were", lines: ["wayfinder did not run this sketch. Its closing fence is missing.", "Open source to recover the fragment."], code: "WF-PREVIEW-INCOMPLETE" });
    expect(Object.values(TRIAL).map((m) => parts(m).code)).toEqual(["wayfinder-target-changed", "wayfinder-line-read", "wayfinder-history"]);
  });
});

describe("what a conversation holds", () => {
  const entries = [
    say(fence("app", "<title>First</title>")),
    { item: { type: "user_message", text: fence("app", "<title>Mine</title>") } },
    say(fence("ui", 'Text("x")') + "\n" + fence("app", A) + "\n" + fence("app", "<title>Second</title>")),
    say("still writing\n" + fence("app", "<title>Half</title><p>", false)),
  ];
  it("offers the other app sketches for comparison, newest first, never the one in front", () => {
    expect(versionsIn(entries, A)).toEqual(["<title>Second</title>", "<title>First</title>"]);
    expect(versionsIn(entries, "<title>Nowhere</title>")).toEqual([A, "<title>Second</title>", "<title>First</title>"]);
  });
  it("keeps an unclosed sketch as a fragment and never as a sketch to run", () => {
    expect(sketchesIn(entries).some((s) => s.title === "Half")).toBe(false);
    const halves = fragmentsIn(entries);
    expect(halves.map((s) => [s.kind, s.title, isFragment(s)])).toEqual([["app", "Half", true]]);
    expect(sketchesIn(entries).some(isFragment)).toBe(false);
    expect(halves.map(stateWord)).toEqual(["incomplete"]);
  });
  it("lists the open fence at the end of a reply still being written as receiving, under one name while it grows", () => {
    const [now] = fragmentsIn(entries, true);
    expect([now.title, isReceiving(now), isFragment(now), stateWord(now)]).toEqual(["Half", true, true, "receiving"]);
    const grown = [...entries.slice(0, -1), say("still writing\n" + fence("app", "<title>Half</title><p>more", false))];
    expect(fragmentsIn(grown, true)[0].id).toBe(now.id);
    expect(fragmentsIn(grown, true)[0].source).toBe("<title>Half</title><p>more");
    // Once the reply ended, or something else follows it, the fence will never close.
    expect(fragmentsIn(entries).map(isReceiving)).toEqual([false]);
    expect(fragmentsIn([...entries, { item: { type: "tool_call" } }], true).map(stateWord)).toEqual(["incomplete"]);
    // An earlier reply's open fence stays incomplete while a newer reply arrives.
    expect(fragmentsIn([...entries, say(fence("ui", 'Text("y"', false))], true).map(stateWord)).toEqual(["receiving", "incomplete"]);
    expect(sketchesIn(grown).some((s) => s.title === "Half")).toBe(false);
  });
  it("moves the choice from a sketch being received to what it became", () => {
    const [was] = fragmentsIn(entries, true);
    const closed = [...entries.slice(0, -1), say("still writing\n" + fence("app", "<title>Half</title><p>done</p>"))];
    expect(settled(was, [...sketchesIn(closed), ...fragmentsIn(closed)])).toBe("app:<title>Half</title><p>done</p>");
    expect(settled(was, [...sketchesIn(entries), ...fragmentsIn(entries)])).toBe("fragment:app:<title>Half</title><p>");
    expect(settled(was, fragmentsIn(entries, true))).toBe(was.id);
    expect(settled(was, sketchesIn(entries.slice(0, -1)))).toBe("");
    const finished = sketchesIn(entries)[0];
    expect(settled(finished, [])).toBe(finished.id);
  });
  it("reads a live event as a reply growing, ending, or a page to read again", () => {
    expect(heard({ type: "turn_started" })).toEqual({ writing: true, reread: false });
    expect(heard({ type: "timeline", item: { type: "assistant_message" } })).toEqual({ writing: true, reread: true });
    expect(heard({ type: "timeline", item: { type: "tool_call" } })).toEqual({ reread: false });
    for (const type of ["turn_completed", "turn_failed", "turn_canceled", "error"]) expect(heard({ type })).toEqual({ writing: false, reread: true, ended: true });
    for (const type of ["replacement", "rewind", "subscription_restored"]) expect(heard({ type })).toEqual({ reread: true });
    expect(heard({ type: "usage_updated" })).toEqual({ reread: false });
  });
});

describe("a trial looked up from the sketches point", () => {
  it("lets only the newest question write its answer", () => {
    const line = turns();
    const first = line.take(), second = line.take();
    expect([line.holds(first), line.holds(second)]).toEqual([false, true]);
  });
  it("clears the old preview when a trial appears, leaves or changes, and announces only a change", () => {
    const list = { kind: "list" as const, ids: ["sample-case"] };
    expect(arrive(undefined, list)).toEqual({ cleared: false, changed: false, browsing: true });
    expect(arrive(list, card("1"))).toEqual({ cleared: true, changed: false, browsing: false });
    expect(arrive(card("1"), card("1"))).toEqual({ cleared: false, changed: false, browsing: false });
    expect(arrive(card("1"), card("2"))).toEqual({ cleared: true, changed: true, browsing: false });
    expect(arrive(card("2"), { kind: "unavailable" })).toEqual({ cleared: true, changed: false, browsing: false });
    expect(arrive(card("2"), list)).toEqual({ cleared: true, changed: false, browsing: true });
    expect(arrive({ kind: "unavailable" }, list)).toEqual({ cleared: false, changed: false, browsing: true });
  });
  it("reads the card as the earlier room did", () => {
    expect(cardFacts(record)).toBe("sleight · aaaaaaaaa · round 2 · ready");
    expect(cardEvidence(record)).toBe("Build match unverified · Checks unverified");
    expect(cardEvidence({ ...record, build: { commit: sha }, checks: { commit: sha, ok: true } })).toBe("Build matches this revision · Checks passed");
    expect(cardEvidence({ ...record, build: { commit: other }, checks: { commit: sha, ok: false } })).toBe("Build match unverified · Checks failed");
    expect(trialScope("host", record, "7")).toBe('["host","fixture","7"]');
  });
  it("asks the host by the same name and shape as the earlier contract", () => {
    expect(lookup.name).toBe(hostLookup.name);
    const answers = [{ kind: "list", ids: ["a"] }, card("1"), { kind: "unavailable" }, { kind: "card", record: { ...record, commit: "short" }, fingerprint: "1" }, { kind: "card", record: { ...record, agentId: "" }, fingerprint: "1" }, { kind: "card", record, fingerprint: 1 }, { kind: "other" }];
    for (const a of answers) expect(lookup.output.safeParse(a).success).toBe(hostLookup.output.safeParse(a).success);
    for (const q of [{}, { id: "sample-case" }, { id: "Not Valid" }, { id: 3 }]) expect(lookup.input.safeParse(q).success).toBe(hostLookup.input.safeParse(q).success);
    expect(lookup.output.parse(card("1"))).toEqual(hostLookup.output.parse(card("1")));
  });
});
