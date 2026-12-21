import { describe, expect, it } from "vitest";
import { canvasRpc, type CanvasItem } from "../../shared/canvas-rpc";
import { PRIVATE, TOO_LONG, UNCERTAIN, altered, count, draws, editable, editorKey, facts, form, held, hold, receiptCheck, request, revision, sampleKey, settle } from "./library-entries";
import { held as stopped, afterSave, foldersBlocked, foldersSave, keep, marked, repairBlocked, repairSave, shown, unsaved, type Values } from "./settings-values";

const entry = (over: Partial<CanvasItem> = {}): CanvasItem => ({ id: "a".repeat(64), kind: "technique", title: "Soft landing", sample: "Ease the last frame.", revision: "0123456789abcdef", source: "f".repeat(64), ...over });

describe("a library entry", () => {
  it("reads as its kind and the first eight of its revision", () => {
    expect(facts(entry())).toBe("technique · 01234567");
    expect(count(3)).toBe("3 saved");
  });
  it("runs only when a whole interaction was saved from an app sketch", () => {
    expect(form(entry({ kind: "whole", sample: "<title>Board</title><button>Move</button>" }))).toBe("app");
    expect(form(entry({ kind: "whole", sample: "\n<!doctype html><p>x</p>" }))).toBe("app");
    expect(form(entry({ kind: "technique", sample: 'Text("a note that happens to compile")' }))).toBe("text");
    expect(form(entry({ kind: "technique", sample: "<b>bold</b> is a note here" }))).toBe("text");
    expect(form(entry({ kind: "lesson", sample: "keep it quiet" }))).toBe("text");
  });
  it("draws a whole interaction saved from a ui sketch, and reads a whole reply", () => {
    expect(form(entry({ kind: "whole", sample: 'Text("History example")' }))).toBe("ui");
    expect(form(entry({ kind: "whole", sample: "A whole reply. It was only ever words." }))).toBe("text");
    // Source with a slip is what the renderer keeps as text, so it reads here too.
    expect(draws('Stack([\n  Text("ok"),\n  Button("Again")\n])')).toBe(true);
    expect(draws('Stack(\n  Text("ok"),\n  Nope(1)\n)')).toBe(false);
    expect(draws('Text("ok")\nText("half')).toBe(false);
    expect(draws("")).toBe(false);
  });
  it("keeps the editor's values under the earlier key, and nothing for a saved sample", () => {
    expect(editorKey(0)).toBe("wayfinder.editor:0");
    expect(editorKey(3)).toBe("wayfinder.editor:3");
    expect(sampleKey("abc").startsWith("paseo.genui.playground:")).toBe(true);
  });
  it("offers an edit up to 8,000 characters and holds a longer one back with its words", () => {
    expect(editable(entry({ sample: "x".repeat(8000) }))).toBe(true);
    expect(editable(entry({ sample: "x".repeat(8001) }))).toBe(false);
    expect(request("fixture", "edit", "op_12345678", entry({ sample: "x".repeat(8001) }))).toEqual({ refusal: TOO_LONG });
    expect(TOO_LONG.endsWith("\nWF-EDIT-LENGTH")).toBe(true);
  });
  it("knows a draft from the saved entry", () => {
    expect(altered(entry(), entry())).toBe(false);
    expect(altered(entry({ title: "Softer landing" }), entry())).toBe(true);
    expect(altered(entry({ sample: "Ease the last two frames." }), entry())).toBe(true);
  });
});

describe("a library request", () => {
  const sent = (r: ReturnType<typeof request>) => {
    if ("refusal" in r) throw Error(r.refusal);
    return canvasRpc.input.parse(r.request);
  };
  it("saves an edit as the entry's own source and revision with the trimmed title", () => {
    expect(sent(request(undefined, "edit", "op_12345678", entry({ title: "  Softer landing " })))).toEqual({
      agentId: "library",
      action: "edit",
      operationId: "op_12345678",
      itemId: "a".repeat(64),
      title: "Softer landing",
      mark: { source: "f".repeat(64), revision: "0123456789abcdef", selection: "", text: "Ease the last frame." },
    });
    expect(sent(request(undefined, "edit", "op_12345678", entry({ title: "  " }))).title).toBeUndefined();
  });
  it("removes by id alone and adapts in the conversation that asked", () => {
    expect(sent(request("fixture", "remove", "op_12345678", entry()))).toEqual({ agentId: "fixture", action: "remove", operationId: "op_12345678", itemId: "a".repeat(64) });
    expect(sent(request("fixture", "adapt", "op_12345678", entry()))).toEqual({
      agentId: "fixture",
      action: "adapt",
      operationId: "op_12345678",
      itemId: "a".repeat(64),
      mark: { source: "library", revision: revision(""), selection: "" },
    });
    expect(revision("")).toBe("811c9dc5-0");
  });
  it("checks a receipt with the first operation id", () => {
    expect(receiptCheck({ agentId: "fixture", action: "remove", operationId: "op_12345678", itemId: "x" })).toEqual({ agentId: "fixture", action: "status", operationId: "op_12345678" });
  });
});

describe("the store's answer", () => {
  const answer = (status: "done" | "pending" | "unknown" | "failed" | "unsupported", code?: string) => ({ operationId: "op_12345678", status, code });
  it("names what was done", () => {
    expect(settle("edit", answer("done"))).toEqual({ state: "done", receipt: "Saved changes" });
    expect(settle("remove", answer("done"))).toEqual({ state: "done", receipt: "Removed from library" });
    expect(settle("adapt", answer("done"))).toEqual({ state: "done", receipt: "Sent to this chat" });
  });
  it("keeps the request when delivery is uncertain", () => {
    for (const a of [undefined, answer("pending"), answer("unknown", "unconfirmed")]) expect(settle("remove", a)).toEqual({ state: "uncertain", receipt: UNCERTAIN });
    expect(UNCERTAIN.endsWith("\nWF-RECEIPT")).toBe(true);
  });
  it("says why a request stopped, with the store's code or WF-REQUEST", () => {
    expect(settle("edit", answer("failed", "private"))).toEqual({ state: "stopped", receipt: PRIVATE });
    expect(settle("edit", answer("failed", "missing")).receipt.endsWith("\nmissing")).toBe(true);
    expect(settle("adapt", answer("unsupported")).receipt.endsWith("\nWF-REQUEST")).toBe(true);
  });
  it("holds an uncertain request per conversation until it is settled", () => {
    const prior = { agentId: "fixture", action: "remove" as const, operationId: "op_12345678", itemId: "x" };
    hold("one", prior);
    expect(held("one")).toBe(prior);
    expect(held("two")).toBeUndefined();
    hold("one");
    expect(held("one")).toBeUndefined();
  });
});

describe("the settings sheet", () => {
  const values: Values = { autoInstructions: true, repairProvider: "codex", repairModel: "", autoRepair: false, webLookups: true, extraFolders: "" };
  const none = { provider: null, model: null, folders: null };
  it("shows the saved value until something is typed, and marks only what differs", () => {
    expect(shown(values, none)).toEqual({ provider: "codex", model: "", folders: "" });
    expect(marked(values, none)).toEqual({ provider: false, model: false, folders: false });
    expect(marked(values, { provider: "codex", model: "fast", folders: "~/a" })).toEqual({ provider: false, model: true, folders: true });
  });
  it("offers the repair save under the same conditions as before", () => {
    expect(repairBlocked(values, none)).toBe(true);
    expect(repairBlocked(values, { ...none, model: "fast" })).toBe(false);
    expect(repairBlocked(values, { ...none, provider: "   " })).toBe(true);
    expect(repairBlocked(values, { ...none, provider: "p".repeat(100) })).toBe(false);
    expect(repairBlocked(values, { ...none, provider: "p".repeat(101) })).toBe(true);
    expect(repairBlocked(values, { ...none, model: "m".repeat(151) })).toBe(true);
    expect(repairSave(values, { ...none, provider: " claude ", model: " opus " })).toEqual({ ...values, repairProvider: "claude", repairModel: "opus" });
  });
  it("says beside a value what holds it back, and nothing when Enter may save it", () => {
    expect(stopped(values, none)).toEqual({ provider: "", model: "", folders: "" });
    expect(stopped(values, { ...none, provider: " claude " }).provider).toBe("");
    expect(stopped(values, { ...none, provider: "  " }).provider).toBe("needs a name");
    expect(stopped(values, { ...none, provider: "p".repeat(101) }).provider).toBe("101 of 100");
    expect(stopped(values, { ...none, model: "m".repeat(151) }).model).toBe("151 of 150");
    // Whatever is held back also blocks the save.
    for (const typed of [{ ...none, provider: "  " }, { ...none, provider: "p".repeat(101) }, { ...none, model: "m".repeat(151) }]) expect(repairBlocked(values, typed)).toBe(true);
  });
  it("applies folders only when they differ, exactly as typed", () => {
    expect(foldersBlocked(values, none)).toBe(true);
    expect(foldersBlocked(values, { ...none, folders: "" })).toBe(true);
    expect(foldersBlocked(values, { ...none, folders: "~/dev/scratch, " })).toBe(false);
    expect(foldersSave(values, { ...none, folders: "~/dev/scratch, " }).extraFolders).toBe("~/dev/scratch, ");
  });
  it("keeps what was typed while the sheet is hidden and after a refused save", () => {
    keep("host-a", { ...none, folders: "~/a" });
    expect(unsaved("host-a").folders).toBe("~/a");
    expect(unsaved("host-b")).toEqual(none);
    const typed = { provider: "claude", model: null, folders: "~/a" };
    expect(afterSave(typed, "folders", false)).toBe(typed);
    expect(afterSave(typed, "folders", true)).toEqual({ provider: "claude", model: null, folders: null });
    expect(afterSave(typed, "repair", true)).toEqual({ provider: null, model: null, folders: "~/a" });
    keep("host-a", none);
    expect(unsaved("host-a")).toEqual(none);
  });
});

describe("a sketch collected from a reply", () => {
  it("runs or is drawn from inside the fence it was saved in", async () => {
    const { form, unfenced } = await import("./library-entries");
    const app = "```app\n<!doctype html><title>Sleeves</title>\n```";
    expect(unfenced(app)).toEqual({ fence: "app", code: "<!doctype html><title>Sleeves</title>" });
    expect(form({ kind: "whole", sample: app })).toBe("app");
    expect(form({ kind: "whole", sample: "```ui\nText(\"hi\")\n```" })).toBe("ui");
    expect(unfenced("<p>plain</p>")).toEqual({ code: "<p>plain</p>" });
    expect(form({ kind: "technique", sample: app } as never)).toBe("text");
  });
});
