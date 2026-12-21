import { describe, expect, it } from "vitest";
import { POINTS, SIDE, blend, pull, scene, type Point, type Scene } from "./geometry";
import { annotate, blank, current, decision, delivery, judge, stale, written } from "./review";
import { readProof } from "./proof";
import { sketchesIn } from "./found";

const sizes: [number, number][] = [
  [1280, 850],
  [1024, 700],
  [930, 720],
  [700, 680],
  [384, 832],
  [320, 640],
];
const sets: Point[][] = [[], ["workshop"], ["journal"], ["journal", "workshop"], ["sketches"], ["maps", "library"], [...POINTS]];
const centre = (s: Scene, p: Point) => s.tags[p].x + s.tags[p].w / 2;

describe("the star", () => {
  it("keeps the same faces in every scene, so any pose can blend into any other", () => {
    for (const [w, h] of sizes) {
      const ids = scene(w, h, []).faces.map((f) => f.id + ":" + f.points.length);
      for (const open of sets) expect(scene(w, h, open).faces.map((f) => f.id + ":" + f.points.length)).toEqual(ids);
    }
  });
  it("prints each destination on the paper through a return from mid-fold", () => {
    for (const [w, h] of sizes) {
      const a = scene(w, h, []);
      for (const p of POINTS) {
        const b = scene(w, h, [p]);
        const turning = blend(a, b, 0.52);
        for (const pose of [a, b, turning, blend(turning, a, 0.9), blend(turning, b, 0.95)]) {
          for (const k of POINTS) {
            if (pose.ink[k] < 0.5) continue;
            const label = pose.tags[k],
              x = centre(pose, k),
              y = label.y + label.h / 2;
            const hit = [...pose.faces].reverse().find(
              ({ points }) =>
                points.filter(([ax, ay], i) => {
                  const [bx, by] = points[(i + 1) % points.length];
                  return ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay);
                }).length %
                  2 ===
                1,
            );
            expect(hit?.id, [w, h, p, k].join(" ")).toBeTruthy();
            expect(hit?.id).not.toMatch(/tag|diamond/);
            if (pose === b && p === k) expect(hit?.id?.split("-")[0]).toBe(w < 930 ? "crown" : k + ".lip");
          }
        }
      }
    }
  });
  it("keeps every part inside the window", () => {
    for (const [w, h] of sizes)
      for (const open of sets) {
        const s = scene(w, h, open);
        for (const r of [...POINTS.map((p) => s.tags[p]), ...open.map((p) => s.leaves[p]), s.work]) {
          expect(r.x).toBeGreaterThanOrEqual(0);
          expect(r.y).toBeGreaterThanOrEqual(0);
          expect(r.x + r.w).toBeLessThanOrEqual(w + 0.5);
          expect(r.y + r.h).toBeLessThanOrEqual(h + 0.5);
        }
      }
  });
  it("opens each point on its own side of the work, on a wide window", () => {
    for (const p of POINTS) {
      const s = scene(1280, 850, [p]);
      const leaf = s.leaves[p];
      if (SIDE[p] === "left") expect(leaf.x + leaf.w).toBeLessThan(s.work.x);
      else expect(leaf.x).toBeGreaterThan(s.work.x + s.work.w);
      expect(centre(s, p) < 640).toBe(SIDE[p] === "left");
    }
  });
  it("gives the work space and never lets a leaf, tag or another leaf cover it", () => {
    const over = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
      a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    for (const [w, h] of sizes)
      for (const open of sets.slice(1)) {
        const s = scene(w, h, open);
        expect(s.work.w).toBeGreaterThanOrEqual(w < 700 ? w - 40 : 250);
        for (const p of open) {
          expect(over(s.leaves[p], s.work)).toBe(false);
          for (const q of open) if (p < q) expect(over(s.leaves[p], s.leaves[q])).toBe(false);
        }
        for (const p of POINTS) expect(over(s.tags[p], s.work)).toBe(false);
      }
  });
  it("returns to the exact starting pose when a pull is reversed part way", () => {
    const a = scene(1280, 850, []),
      b = scene(1280, 850, ["workshop"]);
    const part = blend(a, b, 0.45);
    expect(blend(part, a, 1)).toEqual(a);
    const back = blend(part, a, 0.5);
    expect(back.work.w).toBeLessThan(part.work.w);
    expect(back.work.w).toBeGreaterThan(a.work.w);
  });
  it("lets each side hold one leaf and opens more only through all", () => {
    expect(pull([], "workshop")).toEqual(["workshop"]);
    expect(pull(["workshop"], "journal")).toEqual(["workshop", "journal"]);
    expect(pull(["workshop", "journal"], "sketches")).toEqual(["sketches", "journal"]);
    expect(pull(["workshop", "journal"], "workshop")).toEqual(["journal"]);
    expect(pull([...POINTS], "maps")).toEqual(["sketches", "workshop", "library", "journal"]);
    expect(pull(["workshop"], "journal", true)).toEqual(["journal"]);
  });
});

const card = { id: "sample", revision: "a".repeat(40), round: 2, lastFeedbackAt: "t1", actions: ["feedback", "accept"] };
describe("a trial review", () => {
  it("takes a verdict back, with its note, when it is chosen twice", () => {
    let d = annotate(judge(blank(card), 1, "fails"), 1, "B lands early");
    expect(d.marks[1]).toEqual({ item: 1, verdict: "fails", note: "B lands early" });
    expect(judge(d, 1, "works").marks[1]).toEqual({ item: 1, verdict: "works", note: "B lands early" });
    d = judge(d, 1, "fails");
    expect(d.marks).toEqual({});
    expect(written(d)).toBe(false);
    expect(annotate(d, 1, "orphan")).toBe(d);
  });
  it("holds a written draft back when the trial moves on, and drops an empty one", () => {
    const d = judge(blank(card), 2, "works");
    const next = { ...card, round: 3 };
    expect(stale(next, d)).toBe(true);
    expect(current(next, d)).toEqual({ draft: blank(next), earlier: d });
    expect(current(next, blank(card))).toEqual({ draft: blank(next) });
    expect(current(card, d)).toEqual({ draft: d });
    expect(stale({ ...card, lastFeedbackAt: "t2" }, d)).toBe(true);
  });
  it("delivers against the round and feedback the draft was written for", () => {
    const d = { ...annotate(judge(judge(blank(card), 2, "works"), 1, "fails"), 1, "early"), text: " keep A " };
    expect(delivery({ ...card, round: 9 }, d)).toEqual({
      id: "sample",
      action: "feedback",
      text: "keep A",
      revision: card.revision,
      intent: "change",
      marks: [
        { item: 1, verdict: "fails", note: "early" },
        { item: 2, verdict: "works" },
      ],
      expected: { round: 2, lastFeedback: "t1" },
    });
    expect(decision(card, "accept")).toEqual({
      id: "sample",
      action: "accept",
      revision: card.revision,
      expected: { round: 2, lastFeedback: "t1" },
    });
  });
});

describe("a live proof", () => {
  const target = { id: "sample", revision: "a".repeat(40), round: 2, item: 1, side: "proof" as const };
  it("joins a build sent in parts and reports a part that fails", async () => {
    const html = "<p>proof</p>";
    const data = btoa(html);
    const ok = await readProof(
      async (r) =>
        r.action === "open" ? { ok: true, message: "", size: html.length, fileKey: "k".repeat(64) } : { ok: true, message: "", data },
      target,
    );
    expect(ok && ok.ok && ok.document).toContain("Running trial app");
    expect(
      await readProof(
        async (r) => (r.action === "open" ? { ok: true, message: "", size: 4, fileKey: "k".repeat(64) } : { ok: false, message: "gone" }),
        target,
      ),
    ).toEqual({ ok: false, message: "gone" });
    expect(await readProof(async () => ({ ok: false, message: "closed" }), target)).toEqual({ ok: false, message: "closed" });
  });
  it("drops an answer that arrives after the reader moved on", async () => {
    expect(
      await readProof(
        async () => ({ ok: true, message: "", html: "<p>late</p>" }),
        target,
        () => false,
      ),
    ).toBeUndefined();
  });
});

describe("the sketches in a conversation", () => {
  const say = (text: string) => ({ item: { type: "assistant_message", text } });
  const fence = (lang: string, code: string) => "```" + lang + "\n" + code + "\n```";
  it("lists each complete sketch once, newest first, and ignores other speakers", () => {
    const list = sketchesIn([
      say("old " + fence("app", "<title>Board</title><button>Move</button>")),
      { item: { type: "user_message", text: fence("app", "<title>Mine</title>") } },
      say(fence("ui", 'Text("History example")') + "\nthen\n" + fence("app", "<title>Board</title><button>Move</button>")),
    ]);
    expect(list.map((s) => [s.kind, s.title])).toEqual([
      ["app", "Board"],
      ["ui", 'Text("History example")'],
    ]);
  });
  it("finds nothing in an unfinished fence", () => {
    expect(sketchesIn([say("```app\n<title>Half</title>")])).toEqual([]);
  });
});

describe("the journal route map", () => {
  // The package build quotes source by exact text. A reworded line is caught here, not at release.
  it("still finds every line it quotes", async () => {
    const { dailyRoute } = await import("../evidence/daily.mjs");
    const route = await dailyRoute(new URL("../..", import.meta.url).pathname, "0".repeat(40));
    expect(Object.keys(route.stations).length).toBeGreaterThan(0);
  });
});
