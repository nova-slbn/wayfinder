import { chargeStrip } from "./charge.mts";
import type { XY } from "./geometry";

// Each corner in the sleight mark (Crescent ribbon, 2e85fea) meets the
// corresponding corner one revolution later. Continue the outer return
// so that the ribbon itself fills the joint.
const corners: XY[] = [
  [12, 12],
  [15, 12],
  [15, 16],
  [9, 16],
  [9, 9],
  [19, 9],
  [19, 20],
  [5, 20],
  [5, 5],
  [23, 5],
  [23, 23],
  [1, 23],
  [1, 1],
  [27, 1],
  [27, 27],
  [-3, 27],
  [-3, -3],
  [31, -3],
  [31, 31],
];
const size = 34;
const origin = 14;
// The source tail is at bottom right. Flip its height to give the
// upper-right, counterclockwise mark to the paper and both moving passes.
export function orientMark(g: CanvasRenderingContext2D) {
  g.scale(1, -1);
}
const between = (a: XY, b: XY, t: number): XY => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
];

type Panel = { points: XY[]; ink: string };
function foldedPaper() {
  const panels: Panel[] = [];
  const face = (ink: string, ...points: XY[]) => panels.push({ points, ink });
  // The uncut reverse keeps subpixel seams opaque in the standalone SVG.
  face("#344768", ...corners.slice(-5));
  const [tip, right, foot, left, top] = corners;
  // An inside reverse fold closes the tiny rectangle at the start.
  face("#50658d", tip, top, [15, 9], right);
  face("#415478", tip, right, foot);
  face("#324568", tip, foot, left);
  face("#52658b", tip, left, top);
  // Each length turns over a ridge, with a narrow paper edge. Two adjacent
  // lengths use the same mitre from corners[i] to corners[i + 4].
  const lit = ["#dae5ff", "#afc0de", "#a1b2d2", "#cddbf6"];
  const shade = ["#54678d", "#37486c", "#293a5c", "#435579"];
  for (let i = corners.length - 6; i >= 0; i--) {
    const a = corners[i],
      b = corners[i + 1],
      c = corners[i + 5],
      d = corners[i + 4];
    const side = (i + 2) % 4;
    const start = (t: number) => between(a, d, t);
    const end = (t: number) => between(b, c, t);
    const outer = i >= 10;
    const paper = outer
      ? ["#92a5c9", "#788eb6", "#5b739c", "#8599bd"][side]
      : lit[side];
    face(outer ? "#485d80" : shade[side], a, b, c, d);
    face(outer ? "#314464" : "#32486c", start(0.77), end(0.77), c, d);
    face("#1a233b", start(0.94), end(0.94), c, d);
    face(paper, a, b, end(0.51), start(0.51));
    face(
      outer ? "#b0c0df" : "#e3ecff",
      start(0.46),
      end(0.46),
      end(0.51),
      start(0.51),
    );
    face(outer ? "#a4b7da" : "#e3edff", a, start(0.47), between(a, b, 0.126));
    face("#18263c", a, b, end(0.035), start(0.035));
  }
  face("#c5d5ee", tip, right, [15, 13.1], [12, 13.1]);
  face("#e4edff", tip, [13.1, 13.1], [12, 13.1]);
  return panels;
}
const panels = foldedPaper();
export const charge = chargeStrip(corners, size, origin);

export function makerSvg() {
  const shapes = panels
    .map(
      ({ ink, points }) =>
        `<polygon fill="${ink}" points="${points.join(" ")}"/>`,
    )
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-3 -3 34 34" role="img" aria-label="Counterclockwise origami spiral"><title>Counterclockwise origami spiral</title><g transform="translate(0 ${2 * origin}) scale(1 -1)">${shapes}</g></svg>`;
}

export function foldSpiral(
  g: CanvasRenderingContext2D,
  width: number,
  progress = 0,
) {
  if (width <= 0) return;
  g.save();
  orientMark(g);
  g.scale(width / size, width / size);
  g.translate(-origin, -origin);
  // The free end rises a little farther above the adjoining paper.
  g.beginPath();
  g.moveTo(-3, 26.9);
  g.lineTo(27, 26.9);
  g.lineTo(31, 31);
  g.lineTo(30.6, 32.3);
  g.lineTo(26.4, 27.7);
  g.closePath();
  g.fillStyle = "#080f218a";
  g.fill();
  for (const { points, ink } of panels) {
    g.beginPath();
    for (const p of points) g.lineTo(...p);
    g.closePath();
    g.fillStyle = ink;
    g.fill();
  }
  if (progress > 0) {
    // Light the reverse fold at the origin before the first turn fills.
    const lit = Math.min(1, progress * 18);
    const glow = g.createRadialGradient(12, 12, 0, 12, 12, 5);
    glow.addColorStop(0, "rgba(255,241,168," + lit * 0.9 + ")");
    glow.addColorStop(1, "rgba(255,149,55,0)");
    g.fillStyle = glow;
    g.fillRect(7, 7, 10, 10);
    charge.fill(g, progress);
  }
  g.restore();
}
