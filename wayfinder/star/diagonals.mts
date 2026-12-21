// The bands are the point's paper stock. The moving fragment paints this same
// cut pattern in its local coordinates, with the fragment's tear as its clip.
import type { XY, Scene, Point } from "./geometry";

// G's original tapered cutting pattern with the blues taken from the profile
// drill, including the 818eb0 face, 37435f surround, and 151b26 dark.
const colours = [
  "#a5b3cf",
  "#8a97b9",
  "#818eb0",
  "#627fa7",
  "#546686",
  "#37435f",
];
const base = "#151b26";
const join = { width: 0.012, ink: "#222d43", lip: "#a6accb" };
const cuts = [-1.2, 0.073, 0.166, 0.294, 0.495, 0.78, 2.2];

function mixColour(from: string, to: string, amount: number) {
  const start = Number.parseInt(from.slice(1), 16);
  const end = Number.parseInt(to.slice(1), 16);
  const channels = [16, 8, 0].map((shift) => {
    const a = (start >> shift) & 255;
    const b = (end >> shift) & 255;
    return Math.round(a + (b - a) * amount);
  });
  return `rgb(${channels.join(",")})`;
}

function trace(g: CanvasRenderingContext2D, points: XY[]) {
  g.beginPath();
  for (const point of points) g.lineTo(...point);
  g.closePath();
}

export function paintPointStock(
  g: CanvasRenderingContext2D,
  tip: XY,
  root: XY,
  upper: XY[],
  lower: XY[],
  outline: [XY, XY, XY, XY, XY, XY],
) {
  if (Math.hypot(root[0]-tip[0],root[1]-tip[1]) < 1) return;
  const { dx, dy, slope, seams } = pattern(tip,root,outline);
  const surface = (colour: string, shadow: number) => {
    const paper = g.createLinearGradient(-0.07, 0.057, 0.481, 0.871);
    paper.addColorStop(0, mixColour(colour, "#1c151e", shadow));
    paper.addColorStop(0.28, mixColour(colour, "#1b2133", shadow * 0.7));
    paper.addColorStop(0.68, mixColour(colour, base, 0.49 + shadow * 0.26));
    paper.addColorStop(1, mixColour(colour, base, 0.86 + shadow * 0.07));
    return paper;
  };
  const side = (points: XY[], shadow: number) => {
    g.save();
    trace(g, points);
    g.clip();
    g.transform(dy, -dx, dx, dy, ...tip);
    g.transform(1, slope, 0, 1, 0, 0);
    const band = (
      i: number,
      from: number,
      j: number,
      to: number,
      fill: CanvasGradient | string,
    ) => {
      const start = seams[i],
        end = seams[j];
      g.beginPath();
      g.moveTo(-1.6, start.a + from);
      g.quadraticCurveTo(0, start.control + from, 1.6, start.b + from);
      g.lineTo(1.6, end.b + to);
      g.quadraticCurveTo(0, end.control + to, -1.6, end.a + to);
      g.closePath();
      g.fillStyle = fill;
      g.fill();
    };
    for (let i = 0; i < colours.length; i++) {
      band(i, 0, i + 1, 0.006, surface(colours[i], shadow));
      if (!i) continue;
      const lip = join.width;
      band(i, 0, i, 0.044, "#070f2120");
      band(i, 0, i, 0.026, "#070f2130");
      band(i, 0, i, lip, surface(join.ink, shadow));
      band(i, -0.009, i, 0, surface(join.lip, shadow));
    }
    g.restore();
  };

  g.save();
  trace(g, outline);
  g.fillStyle = base;
  g.fill();
  side(upper, 0.04);
  side(lower, 0.16);
  g.beginPath();
  for (const point of outline.slice(0, 5)) g.lineTo(...point);
  g.strokeStyle = "#b9c5e570";
  g.lineWidth = 0.9;
  g.stroke();
  g.beginPath();
  g.moveTo(...tip);
  g.lineTo(...outline[5]);
  const ridge = g.createLinearGradient(...tip, ...outline[5]);
  ridge.addColorStop(0, "#c3cff54a");
  ridge.addColorStop(0.42, "#c3cff536");
  ridge.addColorStop(0.68, "#c3cff500");
  g.strokeStyle = ridge;
  g.lineWidth = 0.7;
  g.stroke();
  g.restore();
}


function pattern(tip: XY, root: XY, outline: XY[]) {
  const dx = root[0] - tip[0];
  const dy = root[1] - tip[1];
  const scale = Math.hypot(dx, dy);


  // Use a shear so the old diagonal cuts are horizontal here. Measure their
  // actual span on this point, including the longer phone shoulders. Both
  // sides of the ridge then share a single, shallow quadratic curve.
  const slope = 0.53;
  const local = outline.map(([x, y]): XY => {
    const u = ((x - tip[0]) * dy - (y - tip[1]) * dx) / (scale * scale);
    return [
      u,
      ((x - tip[0]) * dx + (y - tip[1]) * dy) / (scale * scale) - slope * u,
    ];
  });
  const seams = cuts.map((height) => {
    const hits: number[] = [];
    local.forEach(([x, y], i) => {
      const [u, v] = local[(i + 1) % local.length];
      if (y > height !== v > height)
        hits.push(x + ((u - x) * (height - y)) / (v - y));
    });
    const left = hits.length ? Math.min(...hits) : -1;
    const right = hits.length ? Math.max(...hits) : 1;
    const span = Math.max(0.12, right - left);
    // Extend the parabola past the clipping edges. The midpoint drops by
    // just under three percent of the chord, keeping G's tapered pitch.
    const y = (x: number) =>
      hits.length === 0
        ? height
        : height + (0.114 * (x - left) * (right - x)) / span;
    const a = y(-1.6),
      b = y(1.6);
    return { left, right, y, a, b, control: 2 * y(0) - (a + b) / 2 };
  });
  return { dx, dy, slope, seams };
}

// Extract the two actual cut curves. Reverse reading direction on the lower
// points without reversing the type or the order of the two bands.
export function lettering(scene: Scene, p: Point, radius: number) {
  const at = (id:string) => scene.faces.find(f => f.id === p + id)!.points;
  const [a,u,tip,m] = at(".upper"), [,,v,b] = at(".lower");
  const {dx,dy,slope,seams} = pattern(tip,m,[a,u,tip,v,b,[scene.needle.x,scene.needle.y]]);
  return seams.slice(-3,-1).map(({left,right,y},i) => {
    const length = Math.hypot(dx,dy)*Math.hypot(1,slope)*(right-left);
    const sign = dy+dx*slope < 0 ? -1 : 1;
    const size = Math.min(i ? 13 : 26, Math.max(i ? 9.5 : 14,radius*(i ? .033 : .066)));
    const point = (x:number): XY => {
      const h = y(x)+slope*x;
      return [tip[0]+dy*x+dx*h,tip[1]-dx*x+dy*h];
    };
    const start=point(sign>0?left:right), end=point(sign>0?right:left);
    const mid=point((left+right)/2);
    const control=mid.map((n,j)=>2*n-(start[j]+end[j])/2);
    return {d:'M'+start+' Q'+control+' '+end, length, size, offset: -(i?Math.max(3,radius*.013):size*.34)};
  });
}
