// Where a slip opens. In a star the work stays in view: a slip hangs below
// the strip when the window is tall enough, and otherwise stands beside the
// floor, over a leaf. It is never laid over the floor itself. In a
// conversation there is no strip: the slip is a sheet of its own that hangs
// from its verb, or stands on it when there is no room underneath.

export type Rect = { x: number; y: number; w: number; h: number };
export type Place = { where: "below" | "beside"; left: number; top: number; width: number; maxHeight: number };
const GAP = 8;
/** The margin the leaves keep from the window, and where they begin under their names. */
const MARGIN = 22;
const LEAF_TOP = 84;

/** `floor` is the work above the strip, where it is known. Without one there is nothing to stand beside. */
export function slipPlace(strip: Rect, floor: Rect | undefined, window: { width: number; height: number }, side: "left" | "right", want = { w: 420, h: 460 }): Place {
  const top = strip.y + strip.h + GAP;
  const under = window.height - top - 12;
  const width = Math.min(want.w, strip.w);
  const below = (maxHeight: number): Place => ({ where: "below", left: side === "right" ? strip.x + strip.w - width : strip.x, top, width, maxHeight });
  if (under >= 300) return below(Math.min(want.h, under));
  if (!floor) return below(Math.max(120, under));
  // Beside the floor: the verb's own side when a slip fits there, else the roomier one.
  const room = { left: floor.x - GAP - MARGIN, right: window.width - (floor.x + floor.w) - GAP - MARGIN };
  const pick = room[side] >= 300 ? side : room.left > room.right ? "left" : "right";
  if (room[pick] < 220) return below(Math.max(120, under));
  const wide = Math.min(want.w, room[pick]);
  const from = Math.min(LEAF_TOP, floor.y);
  return { where: "beside", left: pick === "right" ? window.width - MARGIN - wide : MARGIN, top: from, width: wide, maxHeight: Math.max(200, Math.min(want.h, window.height - from - 20)) };
}

export type Sheet = { where: "under" | "over"; left: number; width: number; maxHeight: number; top?: number; bottom?: number };
const EDGE = 8;
/** The least of a sheet that is worth showing. */
const LEAST = 120;
/**
 * A sheet anchored to its verb. It hangs under the verb when 220 px are clear
 * there, or more than above; otherwise it stands on the verb and grows upward.
 * It follows the verb as the page scrolls, and stops at the window's edge.
 * `keys` is where the visible window ends (above an on-screen keyboard).
 */
export function sheetPlace(verb: Rect, window: { width: number; height: number }, keys = window.height, want = { w: 420, h: 460 }): Sheet {
  const narrow = window.width < 700;
  const width = narrow ? window.width : Math.min(want.w, window.width - EDGE * 2);
  const left = narrow ? 0 : Math.max(EDGE, Math.min(verb.x, window.width - EDGE - width));
  const least = Math.min(LEAST, Math.max(0, keys - EDGE * 2));
  const under = keys - EDGE - (verb.y + verb.h + GAP);
  const over = verb.y - GAP - EDGE;
  if (under >= 220 || under >= over) {
    const top = Math.max(EDGE, Math.min(verb.y + verb.h + GAP, keys - EDGE - least));
    return { where: "under", left, width, top, maxHeight: Math.min(want.h, keys - EDGE - top) };
  }
  // Measured from the window's lower edge, so the sheet grows upward from its verb.
  const foot = Math.max(EDGE + least, Math.min(verb.y - GAP, keys - EDGE));
  return { where: "over", left, width, bottom: window.height - foot, maxHeight: Math.min(want.h, foot - EDGE) };
}
/** A strip is a low, wide band. Anything else the walk up the page found is not it. */
export const stripLike = (r: Rect) => r.w >= 160 && r.h > 0 && r.h <= 96;
/** Whether two boxes share any area. */
export const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** A rect given in a star's own coordinates, moved to where the star lies in the window. */
export const inWindow = (r: Rect, star: { x: number; y: number }): Rect => ({ x: r.x + star.x, y: r.y + star.y, w: r.w, h: r.h });
