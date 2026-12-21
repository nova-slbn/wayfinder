import { it, expect } from "vitest";
import { lanes } from "./fit";
import { vary, hasView, snapshot, checkpoint, resumeScript, sketchKey, continueWith } from "./preview";
import { segmentMessage, splitTimelineMessage } from "../segment";

it("places peers only at the measured threshold, accounting for font scale", () => {
  expect([239, 240, 241].map((w) => lanes(w, 112, 2, 16, 1))).toEqual([1, 2, 2]);
  expect(lanes(320, 112, 2, 16, 1.5)).toBe(1);
});
it("keeps the whole sketch, even with nested Markdown examples", () => {
  const html = "<pre>\n```\n````\n</pre>";
  expect(segmentMessage(continueWith(html), "complete").at(-1)).toMatchObject({
    language: "app",
    complete: true,
    code: html,
  });
});
it("exposes source after an interrupted sketch without treating it as runnable", () => {
  const row = (phase: "streaming" | "complete") =>
    splitTimelineMessage("~~~app\n<script>", phase)?.items[0]?.data;
  expect(row("streaming")).not.toHaveProperty("stopped");
  expect(row("complete")).toMatchObject({ complete: false, stopped: true });
});
it("limits page data to this source and keeps markup out of the bootstrap", () => {
  const key = sketchKey("a", "xy");
  const send = (json: string) => checkpoint(key, { type: "genui.view.1", json });
  send(JSON.stringify("</script><title>"));
  const script = resumeScript(key);
  expect(script.match(/<\/script>/g)).toHaveLength(1);
  expect(resumeScript(sketchKey("ax", "y"))).not.toContain("title");
  send("invalid");
  send(JSON.stringify("x".repeat(8300)));
  checkpoint(key, { type: "send", text: "test" });
  expect(resumeScript(key)).toBe(script);
  for (let i = 0; i < 16; i++) checkpoint(String(i), { type: "genui.view.1", json: "1" });
  expect(resumeScript(key)).not.toContain("title");
});

it("forks one reported selection without linking the two sides or other sources", () => {
  const a = sketchKey("thread", "source"),
    b = sketchKey("thread", "source", "B");
  checkpoint(a, { type: "genui.view.1", json: "-30" });
  vary("thread", "source");
  expect(resumeScript(b)).toBe(resumeScript(a));
  checkpoint(b, { type: "genui.view.1", json: "90" });
  expect(resumeScript(a)).toContain("-30");
  expect(resumeScript(b)).toContain("90");
  expect(hasView(sketchKey("another", "source", "B"))).toBe(false);
  expect(hasView(sketchKey("thread", "changed", "B"))).toBe(false);
  expect(continueWith("source")).not.toContain("90");
});

it("freezes the inspected JSON, escapes markup, and respects later replay edits", () => {
  const key = sketchKey("trial", "test");
  const value = "</script><script>alert(1)</script>";
  checkpoint(key, { type: "genui.view.1", json: JSON.stringify(value) });
  const pinned = snapshot(key)!;
  checkpoint(key, { type: "genui.view.1", json: "22" });
  expect(pinned.prefix.match(/<\/script>/g)).toHaveLength(1);
  const run = new Function(
    "window",
    pinned.prefix.split("<script>")[1]!.split("</script>")[0]! + ";return window.genui.state",
  );
  const portable = {} as { genui: { remember: (value: number) => void; state: unknown } };
  expect(run(portable)).toBe(value);
  portable.genui.remember(13);
  expect(portable.genui.state).toBe(13);
  const remember = () => {};
  const host = { genui: { state: null, remember } };
  expect(run(host)).toBe(value);
  expect(host.genui.remember).toBe(remember);
  expect(run({ genui: { state: 0 } })).toBe(0);
  expect(snapshot(key)?.json).toBe("22");
});
