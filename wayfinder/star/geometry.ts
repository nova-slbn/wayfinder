// The folded star. One scene per set of open points; every scene has the
// same faces, so travel between two of them is a blend of vertices and the
// hand can turn round from any pose. No React, no host.

export const POINTS = ["sketches", "workshop", "library", "journal", "maps"] as const;
export type Point = (typeof POINTS)[number];
export type Open = readonly Point[];
export type XY = [number, number];
export type Rect = { x: number; y: number; w: number; h: number };
export type Face = { id: string; points: XY[]; fill: string; line: boolean };
export type Scene = {
  drive: number;
  gesture?: {kind:import('./figures').Figure; progress:number};
  quiet?: boolean;
  faces: Face[];
  /** Print bounds on the folded paper, also used for hit testing. */
  tags: Record<Point, Rect>;
  // Ink disappears into the crease while its old face turns away.
  ink: Record<Point, number>;
  /** The work itself. Empty while the star is closed. */
  work: Rect;
  cap: Rect;
  actions: Rect;
  leaves: Record<Point, Rect>;
  needle: { x: number; y: number; turn: number; size: number };
  control: Rect;
  /** The settings sheet, folded into the control ribbon until asked for. */
  settings: Rect;
};

/** Which side a point unfolds to. Fixed, so an opening can be predicted from the closed star. */
export const SIDE: Record<Point, "left" | "right"> = {
  sketches: "right",
  workshop: "right",
  library: "right",
  journal: "left",
  maps: "left",
};

// One light, from above. Slate for the star, coral where a point is open.
const SLATE = ["#627fa7", "#37435f"],
  CORAL = ["#899dcc", "#675675"],
  COLLAR = "#252936",
  FLOOR = "#e9edff",
  LEAF = "#151b26";

const deg = Math.PI / 180;

const mid = (a: XY, b: XY, t = 0.5): XY => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
];
const corners = (r: Rect): XY[] => [
  [r.x, r.y],
  [r.x + r.w, r.y],
  [r.x + r.w, r.y + r.h],
  [r.x, r.y + r.h],
];
const at = (p: XY, w = 0, h = 0): Rect => ({ x: p[0] - w / 2, y: p[1] - h / 2, w, h });
// Two leaves need room for the print on the three upper folds between them.
export const stacked = (width:number) => width < 930;
export function scene(width: number, height: number, open: Open, settings = false): Scene {
  const narrow = stacked(width);
  const closed = open.length === 0;
  const cx = width / 2,
    cy = closed ? height / 2 + (narrow ? 0 : 20) : 0;
  // The text sits across the broad end of each point. On phones the
  // horizontal pair becomes shorter, while the other three keep their reach.
  const radius = Math.min(width * .49, height * .46, 410);
  const rise = Math.min(height * .46, Math.max(radius, Math.min(width * .72, 290)));
  const spoke = (i:number, t:number, offset=0):XY => {
    const theta=(-90 + 72*i + offset)*deg;
    return [cx+radius*t*Math.cos(theta),cy+rise*t*Math.sin(theta)];
  };
  const faces: Face[] = [];
  const tags = {} as Record<Point, Rect>;
  const leaves = {} as Record<Point, Rect>;
  let work: Rect, cap: Rect, actions: Rect, V: XY[];
  let needle: Scene["needle"];
  const cw = narrow ? 166 : 244;
  const control: Rect = {x:cx-cw/2,y:closed?cy+radius*.285-16:10,w:cw,h:32};
  if (closed) {
    V = POINTS.map((_, k) => spoke(k,.565,36));
    work = at([cx, cy]);
    cap = at([cx, cy]);
    actions = at([cx, cy]);
    needle = { x: cx, y: cy - radius*.065, turn: 37, size: Math.min(42,radius*.12) };
  } else {
    const left = open.filter((p) => SIDE[p] === "left"),
      right = open.filter((p) => SIDE[p] === "right");
    if (narrow) {
      // The floor is the thing under review, so it takes what its width asks
      // for. The open leaves share what is left, each keeping room for a few rows.
      const w = width - 32,
        spare = height - 118 - 60 - 54 - open.length * 116,
        h = Math.max(72,Math.round(Math.min(w * 0.62, Math.max(height*.36, spare))));
      work = { x: 16, y: 118, w, h };
      V = [
        [work.x + w + 10, work.y - 64],
        [work.x + w + 12, work.y + h + 38],
        [cx, work.y + h + 62],
        [work.x - 12, work.y + h + 38],
        [work.x - 10, work.y - 64],
      ];
      control.y=height-45;
      const top = work.y + h + 60,
        each = (height - top - 54) / Math.max(1, open.length);
      open.forEach((p, i) => {
        leaves[p] = { x: 10, y: top + i * each + 20, w: width - 20, h: each - 23 };
      });
    } else {
      const m = width<1140?27:44;
      // Two leaves share the window with the work; they give way before it does.
      const lw = Math.max(220, Math.min(408, width * 0.31, left.length && right.length ? (width - 2 * m - 484) / 2 : 408));
      const x0 = left.length ? m + lw + 67 : 90,
        x1 = width - (right.length ? m + lw + 67 : 90);
      const w = Math.min(x1 - x0 - 44, Math.max(240,height - 365) / 0.5625),
        h = Math.round(w * 0.5625);
      work = { x: (x0 + x1 - w) / 2, y: Math.max(177, (height - h) / 2 + 7), w, h };
      V = [
        [work.x + w + 22, work.y - 64],
        [work.x + w + 62, work.y + h + 72],
        [work.x + w / 2, work.y + h + 112],
        [work.x - 62, work.y + h + 72],
        [work.x - 22, work.y - 64],
      ];
      control.x=work.x+w/2-cw/2;
      for (const [group, x] of [
        [left, m],
        [right, width - m - lw],
      ] as const) {
        const top = group.length>1?108:Math.min(196, Math.max(128,height*.212)),
          each = (height - top - 44) / Math.max(1, group.length);
        const order = POINTS.filter((p) => group.includes(p));
        (SIDE[order[0] ?? "sketches"] === "left" ? [...order].reverse() : order).forEach((p, i) => {
          leaves[p] = { x, y: top + i * each, w: lw, h: each - (group.length > 1 ? 84 : 0) };
        });
      }
    }
    cap = narrow ? { x: work.x, y: work.y - 62, w: work.w, h: 58 } : { x: work.x, y: work.y - 64, w: work.w, h: 60 };
    actions = { x: work.x, y: work.y + work.h + 6, w: work.w, h: narrow ? 34 : 64 };
    needle = {
      x: V[2][0],
      y: V[2][1] - (narrow ? 14 : 20),
      turn: 0,
      size: narrow ? 13 : 15,
    };
  }

  const centre: XY = [(V[0][0] + V[2][0] + V[3][0] + V[4][0] + V[1][0]) / 5, (V[0][1] + V[1][1] + V[2][1] + V[3][1] + V[4][1]) / 5];
  // Behind everything, the collar the points are folded from.
  faces.push({
    id: "collar",
    points: V.map((v) => mid(centre, v, closed ? 1 : 1.02)),
    fill: COLLAR,
    line: false,
  });
  let aim = 0,
    aims = 0;
  POINTS.forEach((p, i) => {
    let a = V[(i + 4) % 5],
      b = V[i],
      m = mid(a, b);
    const out: XY = [m[0] - centre[0], m[1] - centre[1]];

    const leaf = leaves[p];
    // On a phone the leaf hangs under the floor whichever point it came from, so its gusset
    // runs straight down from the floor's lower edge and never crosses itself.
    if (leaf && narrow) [a, m, b] = [V[3], V[2], V[1]];
    let tip: XY;
    if (closed) {
      tip = spoke(i,1);
      const widthOfName = radius*.58;
      tags[p] = at(spoke(i,.66),widthOfName,rise*.51);
    } else {
      const top = [4,0,1];
      const topIndex=top.indexOf(i);
      const span=V[0][0]-V[4][0];
      if(narrow){
        const slot=(width-12)/5;
        tags[p]=at([6+slot*(i+.5),30],slot,42);
      } else if(leaf){
        tags[p]={x:leaf.x+8,y:leaf.y-54,w:leaf.w-16,h:50};
      } else if(topIndex>=0) {
        tags[p]=at([V[4][0]+span*(topIndex+.5)/3,V[0][1]-19],span/3,38);
      } else {
        tags[p]=at([work.x+work.w*(i===2?.76:.24),V[2][1]-13],work.w*.4,38);
      }
      tip = leaf?[SIDE[p]==="left"?leaf.x+leaf.w:leaf.x,leaf.y+leaf.h/2]:m;
    }
    if(leaf){
      aim += Math.atan2(tip[1] - needle.y, tip[0] - needle.x) / deg + 90;
      aims++;
    }
    const tone = leaf ? CORAL : SLATE;
    // A gusset holds the stretch of the leaf's edge nearest its own point,
    // so a top or bottom point does not sweep across the whole floor.
    const reach = leaf ? (Math.abs(out[1]) > Math.abs(out[0]) * 1.2 ? Math.min(leaf.h, 190) : leaf.h) : 0;
    const from = leaf ? Math.max(leaf.y, Math.min(leaf.y + leaf.h - reach, m[1] - reach / 2)) : 0;
    const [near, farEdge]: [XY, XY] = !leaf
      ? [tip, tip]
      : narrow
        ? [
            [leaf.x, leaf.y],
            [leaf.x + leaf.w, leaf.y],
          ]
        : SIDE[p] === "left"
          ? [
              [leaf.x + leaf.w, from + reach],
              [leaf.x + leaf.w, from],
            ]
          : [
              [leaf.x, from],
              [leaf.x, from + reach],
            ];
    // A valley at each root feeds the central compass. The same ridges
    // spread across the joint when a leaf is pulled out of the point.
    const ridge = mid(near,farEdge);
    const elbow = mid(m,ridge,.42);
    const shoulder = (q:XY,end:XY) => mid(mid(q,end,.44),elbow,closed?-.26:0);
    const u=shoulder(a,near),v=shoulder(b,farEdge);
    const lit = i===0||i===1||i===4;
    const panel=(name:string,points:XY[],fill:string)=>faces.push({id:p+"."+name,points,fill,line:false});
    panel("upper",[a,u,ridge,m],tone[lit?0:1]);
    panel("lower",[m,ridge,v,b],tone[lit?1:0]);
    panel("rise",[u,near,ridge,elbow],leaf?"#bbcbe4":lit?"#8c7bbe":"#6e58ad");
    panel("turn",[elbow,ridge,farEdge,v],leaf?"#6087c1":lit?"#413368":"#604c99");
    panel("valley",[a,mid(a,u,.36),m],leaf?"#514081":"#19151f");
    panel("heel",[b,m,mid(b,v,.36)],leaf?"#a0b7da":"#624e9d");
    const flat = leaf ?? at(tip);
    const [tl,tr,br,bl]=corners(flat);
    const up=leaf&&!narrow?56:0;
    // The name rides on the full-width turned edge of its own leaf.
    const rim:XY=[tl[0],tl[1]-up],end:XY=[tr[0],tr[1]-up];
    panel("leaf",[rim,end,br,bl],LEAF);
    panel("lip",[rim,end,tr,tl],"#362a56");
    panel("ear",[end,tr,[tr[0]-up*.63,tr[1]]],"#816eb8");
    leaves[p] = leaf ?? at(tip);
  });
  // Fold the unused points into the top and bottom margins. Both
  // margins share complete edges with the paper holding the work.
  const crown = closed?0:Math.min(96,V[0][1]-(narrow?5:3));
  if (!closed&&!narrow) control.y=V[0][1]-crown+11;
  const start:XY=[V[4][0],V[4][1]-crown],end:XY=[V[0][0],V[0][1]-crown];
  const pleats:Face[]=[];
  const panel=(id:string,points:XY[],fill:string)=>pleats.push({id,points,fill,line:false});
  const crownInset=closed||narrow?0:Math.min(55,work.w*.1);
  const l:XY=[start[0]+crownInset,start[1]], r:XY=[end[0]-crownInset,end[1]];
  panel("crown",[V[4],l,r,V[0]],"#282338");
  panel("crown-a",[V[4],l,mid(l,r,.38)],"#5c4993");
  panel("crown-b",[V[0],mid(l,r,.62),r],"#403266");
  const bottom=closed||narrow?V[2][1]:V[2][1]+12;
  const bottomLeft:XY = closed||narrow?V[2]:[work.x,bottom];
  const bottomRight:XY = closed||narrow?V[2]:[work.x+work.w,bottom];
  panel("skirt",[V[3],V[1],bottomRight,bottomLeft],"#282338");
  panel("skirt-a",[V[3],bottomLeft,V[2]],"#4f3e7e");
  panel("skirt-b",[V[1],V[2],bottomRight],"#403266");
  const phoneFoot = !closed&&narrow;
  const foot:Rect=phoneFoot?{x:10,y:height-56,w:width-20,h:52}:at([cx,cy]);
  panel("foot",corners(foot),LEAF);
  if(!closed&&!narrow){
    V[2]=[V[2][0],V[2][1]-32];
    needle.y=bottom-26;
  }
  // The settings sheet hangs from the control ribbon, over whatever is open.
  const below = !closed && narrow;
  const sw = narrow ? width - 20 : 480;
  const sheet: Rect = !settings
    ? { x: control.x + control.w / 2 + 54, y: below ? control.y : control.y + control.h, w: 0, h: 0 }
    : below
      ? { x: (width - sw) / 2, y: 52, w: sw, h: control.y - 58 }
      : { x: (width - sw) / 2, y: control.y + control.h + 4, w: sw, h: height - control.y - control.h - 26 };
  const inset = closed ? 0.72 : 1;
  const floor: Face = {
    id: "floor",
    points: V.map((v) => mid(centre, v, inset)),
    fill: closed ? "#15131c":FLOOR,
    line: true,
  };
  const leavesOnTop=(f:Face)=>/\.(leaf|lip|ear)$/.test(f.id);
  const order = [
    ...faces.filter(f=>!leavesOnTop(f)),
    ...pleats,
    floor,
    ...faces.filter(leavesOnTop),
    {id:"settings",points:corners(sheet),fill:LEAF,line:false},
  ];
  if (aims) needle.turn = aim / aims;
  return { drive: closed ? 0 : 1, faces: order, tags, ink: {maps:1,sketches:1,workshop:1,journal:1,library:1}, work, cap, actions, leaves, needle, control, settings: sheet };
}

const num = (a: number, b: number, t: number) => a + (b - a) * t;
const rect = (a: Rect, b: Rect, t: number): Rect => ({
  x: num(a.x, b.x, t),
  y: num(a.y, b.y, t),
  w: num(a.w, b.w, t),
  h: num(a.h, b.h, t),
});
const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
export const tint = (a: string, b: string, t: number) =>
  a === b
    ? a
    : "#" +
      hex(a)
        .map((v, i) => Math.round(num(v, hex(b)[i], t)).toString(16).padStart(2, "0"))
        .join("");
/** The shorter way round, so the needle never spins past its target. */
const swing = (a: number, b: number, t: number) => a + ((((b - a + 540) % 360) + 360) % 360 - 180) * t;

/** A pose part of the way from one scene to another. Both must come from the same viewport. */
export function blend(a: Scene, b: Scene, t: number): Scene {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const each = <T,>(f: (p: Point) => T) =>
    Object.fromEntries(POINTS.map((p) => [p, f(p)])) as Record<Point, T>;
  return {
    drive: num(a.drive,b.drive,t),
    faces: b.faces.map((face, i) => ({
      ...face,
      fill: tint(a.faces[i].fill, face.fill, t),
      points: face.points.map((p, j): XY => [num(a.faces[i].points[j][0], p[0], t), num(a.faces[i].points[j][1], p[1], t)]),
    })),
    tags: each((p) => rect(a.tags[p], b.tags[p], t)),
    ink: each((p) => {
      // Close and reopen the print with its carrier, including a reversal
      // from an interrupted pose. Unmoved labels keep their ink.
      const start=a.tags[p], end=b.tags[p];
      const distance=Math.hypot(start.x-end.x+(start.w-end.w)/2,start.y-end.y+(start.h-end.h)/2);
      if(distance<30)return num(a.ink[p],b.ink[p],t);
      const travel=Math.min(0.34,38/distance);
      return a.ink[p]*Math.max(0,1-t/travel)+b.ink[p]*Math.max(0,1-(1-t)/travel);
    }),
    leaves: each((p) => rect(a.leaves[p], b.leaves[p], t)),
    work: rect(a.work, b.work, t),
    cap: rect(a.cap, b.cap, t),
    actions: rect(a.actions, b.actions, t),
    control: rect(a.control, b.control, t),
    settings: rect(a.settings, b.settings, t),
    needle: {
      x: num(a.needle.x, b.needle.x, t),
      y: num(a.needle.y, b.needle.y, t),
      size: num(a.needle.size, b.needle.size, t),
      turn: swing(a.needle.turn, b.needle.turn, t),
    },
  };
}

/** Raised-cosine travel: no jump at either end, and symmetric for a return. */
export const ease = (t: number) => (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, t)))) / 2;

/** What a tap on a point's name does. Each side holds one leaf; "all" is the only way to more. */
export function pull(open: Open, point: Point, single = false): Point[] {
  if (open.includes(point)) return open.filter((p) => p !== point);
  if (single) return [point];
  const kept = open.length === POINTS.length ? [] : open.filter((p) => SIDE[p] !== SIDE[point]);
  return POINTS.filter((p) => p === point || kept.includes(p));
}
