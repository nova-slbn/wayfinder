// A strip turns at each mitre. The two halves of its chevrons
// catch different light, including when the free end pitches toward us.
import { ease, type XY } from "./geometry.ts";
// Change stock at the mitres. Each illuminated face has a different
// reverse colour that only becomes visible as the pleat turns.
type Ink = { face: string; reverse: string; edge: string };
const wine: Ink = { face: "#921038", reverse: "#500f42", edge: "#ff5079" };
const jade: Ink = { face: "#66e2bc", reverse: "#4743a1", edge: "#e4ffdc" };
const saffron: Ink = { face: "#ffca49", reverse: "#ee6135", edge: "#fff4af" };
const papers = [saffron, jade, wine, jade];
const mix = (a: XY, b: XY, k: number): XY => [
  a[0] + (b[0] - a[0]) * k,
  a[1] + (b[1] - a[1]) * k,
];
function tint(ink: string, light: number) {
  const rgb = Number.parseInt(ink.slice(1), 16);
  const channel = (shift: number) =>
    Math.round(
      ((rgb >> shift) & 255) * (1 - Math.abs(light)) + Math.max(0, light) * 255,
    );
  return `rgb(${channel(16)},${channel(8)},${channel(0)})`;
}

type Cell = {
  first: boolean;
  last: boolean;
  a: XY;
  b: XY;
  c: XY;
  d: XY;
  s: number;
  e: number;
  shade: number;
  tone: Ink;
};
// Give each side of a turn comparable time, allowing the outer runs
// to accelerate. Neighbouring cells share one continuous zigzag edge.
function cells(path: XY[], density: number): Cell[] {
  const parts: Cell[] = [];
  const runs = path.length - 5;
  for (let i = 0; i < runs; i++) {
    const a = path[i],
      b = path[i + 1],
      c = path[i + 5],
      d = path[i + 4];
    const n = Math.max(2, Math.round(density * (3 + i * 0.48)));
    const time = (j: number) => (i + j / n) / runs;
    for (let j = 0; j < n; j++) {
      const s = time(j),
        e = time(j + 1);
      parts.push({
        a: mix(a, b, j / n),
        b: mix(a, b, (j + 1) / n),
        c: mix(d, c, (j + 1) / n),
        d: mix(d, c, j / n),
        s,
        e,
        first: j === 0,
        last: j === n - 1,
        shade: [-0.12, 0.02, 0.08, -0.04][i % 4],
        tone: papers[Math.floor(i / 4)],
      });
    }
  }
  return parts;
}

type G = CanvasRenderingContext2D;
const panel = (g: G, ink: string, ...p: XY[]) => {
  g.fillStyle = ink;
  g.beginPath();
  for (const v of p) g.lineTo(...v);
  g.closePath();
  g.fill();
};

function edge({ a, b, c, d, first, last }: Cell, u: number) {
  const point = (u: number, v: number) => mix(mix(a, b, u), mix(d, c, u), v);

  const bend = 0.36 * (first ? u : last ? 1 - u : 1);
  // Keep the end mitres flush where the ribbon changes direction.
  const lead = mix(a, b, u),
    heel = mix(d, c, u);
  const inset = point(u + bend, 0.52);
  return [lead, inset, heel];
}
function run(g: G, folds: Cell[], progress: number, flying: boolean) {
  for (const cell of folds) {
    const { s, e, shade, tone } = cell;
    if (progress <= s) break;
    const f = Math.min(1, (progress - s) / (e - s));
    const head = Math.max(0, 1 - (progress - s) / 0.062);
    const [A, M, D] = edge(cell, 0),
      [B, N, C] = edge(cell, f);
    const light = shade + head * 0.42;
    panel(g, tint(tone.reverse, -0.65), A, B, N, C, D, M);
    const lip = flying ? 0.042 : 0.08;
    const [F, H, J] = edge(cell, Math.max(0, f - lip));
    panel(g, tint(tone.face, light), A, F, H, M);
    panel(g, tint(tone.reverse, light), M, H, J, D);
    // Fold the trailing edge back into shade and lift its leading lip.
    panel(g, tint(tone.face, light - 0.32), mix(A, F, 0.72), F, H);
    panel(g, tint(tone.reverse, light - 0.28), mix(D, J, 0.68), H, J);
    panel(g, tint(tone.edge, light), M, H, mix(H, J, 0.07), mix(M, D, 0.07));
    panel(
      g,
      tint(tone.edge, light + 0.08),
      A,
      mix(A, F, 0.07),
      mix(M, H, 0.08),
      M,
    );
    if (head > 0) panel(g, tint(tone.edge, head * 0.78), F, B, N, C, J, H);
  }
}

// Split the white skin at the very seams that took the colour. The hinge
// runs along the ridge joining the two chevrons. Its outward normal follows
// the current side of the spiral, even at the inner rectangular turn.
function release(folds: Cell[], origin: number) {
  const noise = (i: number) => {
    const n = Math.sin(i * 139.7 + 38) * 4591;
    return n - Math.floor(n);
  };
  return folds
    .map((cell, i) => {
      const [a, m, d] = edge(cell, 0),
        [b, n, c] = edge(cell, 1);
      const pivot = mix(m, n, 0.5);
      const axis = Math.atan2(n[1] - m[1], n[0] - m[0]);
      const normal = axis - Math.PI / 2;
      const radial = Math.atan2(pivot[1] - origin, pivot[0] - origin);
      const direction = Math.atan2(
        Math.sin(radial) + 0.62 * Math.sin(normal),
        Math.cos(radial) + 0.62 * Math.cos(normal),
      );
      const pace = noise(i);
      const start = 0.414 + 0.028 * cell.s + 0.009 * noise(i + 31);
      const velocity = 0.36 + 0.59 * pace;
      const curl = (noise(i + 87) > 0.5 ? -1 : 1) * (2.3 + noise(i + 27) * 5.1);
      return {
        a,
        b,
        c,
        d,
        m,
        n,
        pivot,
        axis,
        direction,
        start,
        velocity,
        curl,
        pace,
        cell,
      };
    })
    .sort((a, b) => a.pace - b.pace);
}

export function chargeStrip(path: XY[], size: number, origin: number) {
  const folds = cells(path, 1);
  const pieces = release(folds, origin);
  return {
    fill: (g: G, progress: number) => run(g, folds, progress, false),
    fly(g: G, t: number, width: number, launchWidth: number, span: number) {
      if (t <= 0.344 || t >= 0.74) return;
      const reveal = ease((t - 0.344) / 0.023);
      for (const {
        a,
        b,
        c,
        d,
        m,
        n,
        pivot,
        axis,
        direction,
        start,
        velocity,
        curl,
        pace,
        cell,
      } of pieces) {
        const z = Math.max(0, (t - start) / 0.275);
        if (z >= 1) continue;
        const alpha = reveal * (1 - ease((z - 0.68) / 0.32));
        const angle = direction + 0.46 * z;
        const travel = span * velocity * Math.pow(z, 1.18);
        const scale = (width + (launchWidth - width) * ease(z * 5)) / size;
        const lift = scale * (1 + z * (pace * 1.95 - 0.94));
        const roll = curl * z;
        const bend = 0.77 * ease(z * 4.8);
        const yaw = z * (0.34 + curl * 0.17);
        g.save();
        g.globalAlpha = alpha;
        g.translate(
          (pivot[0] - origin) * scale + Math.cos(angle) * travel,
          (pivot[1] - origin) * scale + Math.sin(angle) * travel,
        );
        g.rotate(yaw);
        const ink = cell.tone;
        const seam = 0.16 + 0.74 * ease((t - 0.365 - 0.037 * cell.s) / 0.021);
        // Project the two leaves separately about the common hinge m--n.
        // Their apparent widths and exposed sides change independently as
        // the pleat closes. Paint the farther face first when they overlap.
        function leaf(inner: boolean) {
          const cos = Math.cos(roll + (inner ? bend : -bend));
          const shadow = cell.shade * 0.45 - 0.18 * (1 - Math.abs(cos));
          g.save();
          g.rotate(axis);
          g.scale(lift, lift * cos);
          g.rotate(-axis);
          g.translate(-pivot[0], -pivot[1]);
          const p = inner ? a : d,
            q = inner ? b : c;
          const color =
            cos < 0
              ? inner
                ? ink.face
                : ink.reverse
              : inner
                ? "#f6f5ff"
                : "#c6d4f1";
          panel(g, tint(color, shadow), p, q, n, m);
          g.strokeStyle = "rgba(19,23,48," + seam + ")";
          g.lineWidth = 0.063;
          g.stroke();
          panel(
            g,
            cos < 0 ? ink.edge : "#ffffff",
            m,
            n,
            mix(n, q, 0.064),
            mix(m, p, 0.064),
          );
          panel(g, tint(color, shadow - 0.18), mix(p, q, 0.72), n, q);
          g.restore();
        }
        const near = Math.sin(roll) > 0;
        leaf(!near);
        leaf(near);
        g.restore();
      }
    },
  };
}

// Perspective with square corners. An outer turn is nearer and wider than
// the one inside it. The initial spiral remains visible through the throat.
// The free end runs from (27,27) to (31,31) in the 34-unit mark.
// Continue from there, using the last four edges as the inner boundary.
const outer: XY[] = [
  [13, 13],
  [-17, 13],
  [-17, -17],
  [17, -17],
  [17, 17],
];
for (let i = 5; i <= 16; i++) {
  const [x, y] = outer[i - 1],
    r = 17 * 1.283 ** (i - 4);
  outer.push(i % 2 ? [i % 4 === 1 ? -r : r, y] : [x, i % 4 === 2 ? -r : r]);
}
const surge = cells(outer, 0.88);
export function surgeStrip(g: G, progress: number, width: number) {
  g.save();
  g.scale(width / 34, width / 34);
  run(g, surge, progress, true);
  g.restore();
}
