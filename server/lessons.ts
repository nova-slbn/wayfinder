import { createHash } from "node:crypto";
import type { CanvasItem } from "../shared/canvas-rpc";

// Query arbitrary titles and authored notes by equality. Never return those tokens,
// code, titles, identifiers, source text or file paths in the model's reference.
const stop = new Set(
  "a an the and to it my for where with in on of that this is as how from me i we our you your please keep use want".split(
    " ",
  ),
);
function terms(text: string) {
  const words =
    text
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}]{2,40}/gu) ?? [];
  return [
    ...new Set(
      words
        .filter((w) => !stop.has(w))
        .map((w) => createHash("sha256").update(w).digest("hex")),
    ),
  ].slice(0, 256);
}

// Descriptive facets compose independently. Only literal vocabulary from here
// may reach a guide call. Overlapping facets permit cross-medium discovery.
const facets = [
  [/fold|crease|origami|paper/i, "fold", "folding surface"],
  [
    /follow|track|hand|finger|drag|swipe|stylus|touch/i,
    "gesture",
    "direct manipulation",
  ],
  [
    /land|settle|settling|spring|bounce|ease|rebound|inertia|release/i,
    "landing",
    "settling after release",
  ],
  [/motion|animat|transition|movement|dizzy/i, "motion", "motion"],
  [
    /clutter|busy|space|layout|density|spacing|crowd/i,
    "layout",
    "spacing and density",
  ],
  [
    /read|contrast|font|typeface|legib|text|copy|label/i,
    "reading",
    "legibility and wording",
  ],
  [
    /color|colour|palette|light|shade|shadow|tint/i,
    "colour",
    "light and colour",
  ],
  [
    /undo|return|reverse|back|preserv|dismiss|lost/i,
    "navigation",
    "return and reversal",
  ],
  [/listen|sound|audio|music|playback|hear/i, "audio", "sound and playback"],
  [/beat|tempo|timing|rhythm|pace|speed|delay/i, "timing", "rhythm and timing"],
  [/curve|path|draw|ink|stroke|pressure|pen\b/i, "ink", "stroke and pressure"],
  [/scale|zoom|resize|width|size|height/i, "scale", "size and scale"],
  [/focus|keyboard|tab\b|key\b/i, "focus", "focus and keyboard access"],
  [/photo|picture|image|frame|crop|video/i, "image", "framing and imagery"],
  [
    /reveal|disclos|open|hide|show|expand/i,
    "disclosure",
    "progressive disclosure",
  ],
  [/data|graph|chart|plot|axis|timeline/i, "data", "data display"],
] as const;
const qualities = [
  [/soft|gentl|smooth|subtle|quiet|calm/i, "softer"],
  [/snapp|crisp|sharp|firm|precise/i, "crisper"],
  [/fast|quicker|speed up/i, "faster"],
  [/slow|linger|longer/i, "slower"],
  [/less|reduce|fewer|too much|too many|too busy|clutter|shorter/i, "reduced"],
  [/more|stronger|larger|bigger|louder|increase/i, "increased"],
  [/keep|retain|preserve|love|like/i, "retain"],
  [/avoid|remove|without|don't|stop|never/i, "avoid"],
] as const;
function tags(text: string) {
  return facets.filter(([re]) => re.test(text)).map(([, key]) => key);
}
export function describe(text: string) {
  const parts: string[] = [];
  for (const phrase of text.split(/[,.;\n]|\b(?:but|then)\b/i).slice(0, 12)) {
    const subjects = facets
      .filter(([re]) => re.test(phrase))
      .map(([, key, description]) =>
        key === "gesture" && /follow|track/i.test(phrase)
          ? "tracking the hand"
          : description,
      );
    const quality = qualities.find(([re]) => re.test(phrase))?.[1];
    if (!subjects.length && !quality) continue;
    const detail = subjects.join(" · ") || "interaction";
    parts.push(quality ? quality + " — " + detail : detail);
  }
  if (/less motion|reduced? motion|still state|dizzy/i.test(text))
    parts.push("provide a still state");
  return [...new Set(parts)].join(". ");
}
export type Entry = CanvasItem & { search?: string[]; facets?: string[] };
export function metadata(text: string) {
  return { search: terms(text), facets: tags(text) };
}
export function discover(saved: Entry[], query: string) {
  const words = new Set(terms(query)),
    intent = new Set<string>(tags(query));
  return saved
    .map((item) => {
      const fields =
        item.search && item.facets
          ? { search: item.search, facets: item.facets }
          : metadata(
              item.title + " " + (item.kind === "whole" ? "" : item.sample),
            );
      const score =
        fields.search.filter((x) => words.has(x)).length * 3 +
        fields.facets.filter((x) => intent.has(x)).length;
      // Reconstruct even previously persisted summaries through the controlled vocabulary.
      const summary = describe(
        item.kind === "whole" ? item.title : item.sample,
      );
      return {
        score,
        detail:
          item.kind +
          " · " +
          (summary || "matching saved example available in the local library"),
      };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((x) => x.detail);
}
