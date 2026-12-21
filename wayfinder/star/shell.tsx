import { Clasp } from "./clasp";
// The star is the whole interface. Its points carry the destinations; a
// pulled point unfolds into a leaf and the centre becomes the work.
import React, { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Platform, Pressable, ScrollView, Text, View } from "react-native";
import { POINTS, SIDE, stacked, blend, ease, pull, scene, type Open, type Point, type Rect, type Scene } from "./geometry";
import { Tail } from "./illustration";
import { Transition } from "./spiral";
import { Paper } from "./paper";
import { lettering } from "./diagonals.mts";
import { Glyph } from "./glyphs";
import { fonts, ink, type } from "./ink";
import { Squares } from "./kit";

export type Work = { key: string; title: string; facts: string; body: ReactNode; actions?: ReactNode };
export type Destination = { fact: string; leaf?: ReactNode; work?: Work };

const clock = globalThis as unknown as {
  matchMedia?: (q: string) => { matches: boolean };
  requestAnimationFrame?: (f: (t: number) => void) => number;
  cancelAnimationFrame?: (id: number) => void;
  addEventListener?: (name: string, f: (e: { key: string; target?: unknown }) => void) => void;
  removeEventListener?: (name: string, f: (e: { key: string; target?: unknown }) => void) => void;
};
// On a phone the sheet is one picture, redrawn whole: it goes straight to its new pose.
const still = () => Platform.OS !== "web" || !clock.requestAnimationFrame || !!clock.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const TRAVEL = 490;

/** Follow the target scene, turning round from wherever the paper is. */
function useTravel(target: Scene, view: string, key: string): Scene {
  const [, draw] = useState(0);
  const s = useRef({ from: target, to: target, pose: target, view, key, start: 0 });
  if (s.current.key !== key) {
    const moving = s.current.view === view && !still();
    s.current = { from: moving ? s.current.pose : target, to: target, pose: moving ? s.current.pose : target, view, key, start: 0 };
  }
  useEffect(() => {
    if (s.current.from === s.current.to) return;
    let frame = 0;
    const step = (now: number) => {
      const c = s.current;
      c.start ||= now;
      const delta = c.to.drive - c.from.drive;
      const extra = delta>0 && c.from.drive===0 && (c.to.leaves.workshop.w===0 || c.to.leaves.maps.w>0);
      const duration = extra?1620:delta ? Math.max(160, Math.abs(delta)*(delta>0?1350:520)) : TRAVEL;
      const t = Math.min(1,(now - c.start) / duration);
      const drive = c.from.drive + delta*(extra?Math.min(1,t*1.2):t);
      // Keep the stock together while the centre winds. A reversal
      // retraces the same fold from the last painted frame.
      const spread = (u:number) => ease((u-.68)/.26);
      const quiet = c.from.quiet || c.from.drive===1 && c.to.drive===0;
      const distance = spread(c.to.drive)-spread(c.from.drive);
      const fraction = distance ? (spread(drive)-spread(c.from.drive))/distance : ease(t);
      const next=POINTS.filter(p=>c.to.leaves[p].w>0);
      const changed=next.find(p=>!c.from.leaves[p].w);
      const settings=c.from.settings.w!==c.to.settings.w;
      const kind=settings?'settings':quiet?'fold':next.length===5?'all':changed??next.at(-1)??'fold';
      const progress=settings?t:quiet?1-drive:extra?(t-.64)/.36:delta?0:t;
      c.pose = {...blend(c.from,c.to,quiet?ease(t):fraction),drive,quiet,gesture:progress>0&&progress<1?{kind,progress}:undefined};
      if (t >= 1) c.from = c.pose = c.to;
      else frame = clock.requestAnimationFrame!(step);
      draw((n) => n + 1);
    };
    frame = clock.requestAnimationFrame!(step);
    return () => clock.cancelAnimationFrame?.(frame);
  }, [key]);
  return s.current.pose;
}

const box = (r: Rect) => ({ position: "absolute" as const, left: r.x, top: r.y, width: Math.max(0, r.w), height: Math.max(0, r.h) });

/**
 * Where things are on the star right now, for whatever is mounted inside it:
 * the settled rects of the work and its action strip, the open leaves, and a
 * way to unfold a point. Outside a star (in a conversation) it is undefined.
 */
export type Place = { narrow: boolean; width: number; height: number; work: Rect; actions: Rect; leaves: Partial<Record<Point, Rect>>; open: Open; reveal(point: Point): void };
const PlaceContext = createContext<Place | undefined>(undefined);
export const usePlace = () => useContext(PlaceContext);

function PointLabel({pose,p,radius,fact,color}:{pose:Scene;p:Point;radius:number;fact:string;color:string}) {
  const id = React.useId().replaceAll(":","");
  const box = pose.tags[p];
  return <svg aria-hidden width={box.w} height={box.h} viewBox={ [box.x,box.y,box.w,box.h].join(" ") }
    style={{overflow:"visible", pointerEvents:"none", display:"block"}}>
    {lettering(pose,p,radius).map(({d,size,length,offset},i) => {
      const value = i ? fact : p;
      const path = id+"-"+i;
      return <g key={i}>
        <defs><path id={path} d={d}/></defs>
        <text fill={i?"#d7e0fa":color} fontFamily={i?type.fact.fontFamily:type.name.fontFamily}
          fontSize={Math.min(size,length*.89/(value.length*(i?.6:.56)))} textAnchor="middle" dy={offset}>
          <textPath href={"#"+path} startOffset="50%">{value}</textPath>
        </text>
      </g>;
    })}
  </svg>;
}

export function Star({
  open,
  onOpen,
  destinations,
  settings,
}: {
  open: Open;
  onOpen: (next: Point[]) => void;
  destinations: Record<Point, Destination>;
  /** What the settings sheet holds. Without it the mark is not offered. */
  settings?: ReactNode;
}) {
  fonts();
  const [size, measure] = useState({ w: 0, h: 0 });
  const [adjusting, adjust] = useState(false);
  const last = useRef<Point[]>(["workshop"]);
  if (open.length && open.length < POINTS.length) last.current = [...open];
  useEffect(() => {
    const key = (e: { key: string; target?: unknown }) => {
      if (e.key !== "Escape") return;
      // In a field, Escape leaves the field. The paper stays where it is.
      const field = e.target as { tagName?: string; blur?(): void } | undefined;
      if (field?.tagName === "INPUT" || field?.tagName === "TEXTAREA") return field.blur?.();
      if (adjusting) adjust(false);
      else if (open.length) onOpen(open.length === POINTS.length ? last.current : []);
    };
    clock.addEventListener?.("keydown", key);
    return () => clock.removeEventListener?.("keydown", key);
  }, [open, onOpen, adjusting]);
  const ready = size.w > 0 && size.h > 0;
  const view = size.w + "x" + size.h;
  const target = scene(size.w || 1, size.h || 1, open, adjusting);
  const pose = useTravel(target, view, view + ":" + open.join() + ":" + adjusting);
  const narrow = stacked(size.w);
  const radius = Math.min(size.w*.49, size.h*.46,410);
  const print = pose.quiet?1:1-ease((pose.drive-.012)/.085)+ease((pose.drive-.783)/.105);
  const all = open.length === POINTS.length;
  // The floor shows the work of the point pulled most recently that has any.
  const read = useRef<Partial<Record<Point, number>>>({});
  const restored = useRef<Partial<Record<Point, boolean>>>({});
  const leafViews = useRef<Partial<Record<Point, ScrollView | null>>>({});
  for (const p of POINTS) if (!open.includes(p)) restored.current[p] = false;
  const recent = useRef<Point[]>([]);
  recent.current = [...recent.current.filter((p) => open.includes(p)), ...open.filter((p) => !recent.current.includes(p))];
  const owner = [...recent.current].reverse().find((p) => destinations[p].work) ?? POINTS.find((p) => destinations[p].work);
  const work = owner && destinations[owner].work;
  const settled = (p: Point) => (target.leaves[p].w ? Math.min(1, pose.leaves[p].w / target.leaves[p].w) : 0);
  const unfolded = open.length ? Math.min(1, pose.work.w / (target.work.w || 1)) : 0;
  // Pages of words are not about the work, so it steps back behind them.
  const hush = adjusting ? 0.25 : 1;
  const word = (active: boolean) => ({ ...type.act, fontSize: 15, color: active ? ink.leaf.accent : ink.leaf.quiet });
  const place = useMemo<Place>(
    () => ({
      narrow,
      width: size.w,
      height: size.h,
      work: target.work,
      actions: target.actions,
      leaves: Object.fromEntries(open.map((p) => [p, target.leaves[p]])),
      open,
      reveal: (p) => open.includes(p) || onOpen(pull(open, p, narrow)),
    }),
    [view, open.join(), adjusting, onOpen],
  );
  return (
    <PlaceContext.Provider value={place}>
    <View
      testID="star-desk"
      style={{ flex: 1, backgroundColor: ink.ground, overflow: "hidden" }}
      onLayout={(e) => measure({ w: Math.round(e.nativeEvent.layout.width), h: Math.round(e.nativeEvent.layout.height) })}
    >
      {ready && <Paper scene={pose} width={size.w} height={size.h} />}
      {ready && Platform.OS === "web" && !adjusting && pose.drive < .6 && (
        <Pressable testID="spiral-core" accessibilityRole="button" accessibilityLabel={open.length ? "cancel opening" : "unfold centre"}
          onPress={() => onOpen(open.length ? [] : last.current)}
          style={{position:"absolute",left:size.w/2-radius*.21,top:size.h/2+(narrow?0:20)-radius*.275,width:radius*.42,height:radius*.42,borderRadius:radius}} />
      )}
      {ready && work && (
        // The print keeps its size and rides on the floor as it opens.
        <View key={work.key} testID="star-work" style={[box(pose.work), { display: open.length ? "flex" : "none", opacity: print * unfolded * hush }]}>
          <View style={{ width: target.work.w, height: target.work.h, transform: [{ scale: unfolded || 1 }], transformOrigin: "0px 0px" }}>{work.body}</View>
        </View>
      )}
      {ready && work && open.length > 0 && (
        <>
          <View style={[box(pose.cap), { alignItems: "center", justifyContent: "flex-end", opacity: print * unfolded }]}>
            <Text numberOfLines={narrow ? 2 : 1} style={{ ...type.name, fontSize: narrow ? 20 : 26, lineHeight: narrow ? 22 : undefined, textAlign: "center", color: ink.floor.text }}>
              {work.title}
            </Text>
            <Text numberOfLines={1} style={{ ...type.fact, fontSize: narrow?10:12, color: ink.floor.quiet, marginBottom: 6 }}>
              {work.facts}
            </Text>
          </View>
          <View style={[box(pose.actions), { opacity: print * unfolded }]}>{work.actions}</View>
        </>
      )}
      {ready &&
        open.map((p) => (
          <View key={p} testID={"star-leaf-" + p} style={[box(pose.leaves[p]), { opacity: print * settled(p) * hush, overflow: "hidden", paddingBottom:10 }]} pointerEvents={adjusting || settled(p)<.6 ? "none" : "auto"}>
            <ScrollView
              // A leaf comes back where it was read to.
              ref={(view) => { leafViews.current[p] = view; }}
              scrollEventThrottle={64}
              onScroll={(e) => { read.current[p] = e.nativeEvent.contentOffset.y; }}
              onContentSizeChange={() => {
                if (restored.current[p]) return;
                restored.current[p] = true;
                if (read.current[p]) leafViews.current[p]?.scrollTo({ y: read.current[p], animated: false });
              }}
              style={{ width: target.leaves[p].w, height: Math.max(0,target.leaves[p].h-10), flexGrow: 0 }}
              contentContainerStyle={{ flexGrow:1,padding: narrow ? 18 : target.leaves[p].w<300?14:25, paddingTop: narrow ? 15 : 13 }}
            >
              {destinations[p].leaf ?? (
                <Squares says={p + " is not unfolded in this build yet"} />
              )}
              <Tail kind={p}/>
            </ScrollView>
          </View>
        ))}
      {ready &&
        POINTS.map((p) => {
          const on = open.includes(p);

          return (
            <Pressable
              key={p}
              accessibilityRole="button"
              testID={"star-point-" + p}
              disabled={adjusting}
              accessibilityLabel={p + ", " + destinations[p].fact}
              accessibilityState={{ expanded: on }}
              aria-expanded={on}
              onPress={() => onOpen(pull(open, p, narrow))}
              style={[box(pose.tags[p]), { opacity:print*pose.ink[p], alignItems: "center", justifyContent: "center", flexDirection: pose.drive>.72 && !narrow ? "row" : "column", gap: pose.drive>.72 && !narrow ? 12 : 0 }]}
            >
              {({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => Platform.OS === "web" && pose.drive<.5 ?
                <PointLabel pose={pose} p={p} fact={destinations[p].fact} radius={radius} color={pressed ? ink.leaf.accent : hovered ? "#ffffff" : ink.leaf.text}/> : (
                <>
                  <Text numberOfLines={1} style={{ ...type.name, fontSize: narrow ? (pose.drive>.72 ? (size.w<374?11.5:13) : 14) : pose.drive>.72 ? (on?22:17) : 24, color: on || pressed ? ink.leaf.accent : hovered ? "#ffffff" : ink.leaf.text }}>
                    {p}
                  </Text>
                  {!(narrow && pose.drive>.72) && (on || pose.drive<=.72) && !!destinations[p].fact && (
                    <Text numberOfLines={1} style={{ ...type.fact, fontSize: narrow ? 9.5 : 12, color: "#c3cde5" }}>
                      {destinations[p].fact}
                    </Text>
                  )}
                </>
              )}
            </Pressable>
          );
        })}
      {ready && settings && adjusting && (
        <View testID="star-settings-sheet" style={[box(pose.settings), { overflow: "hidden", backgroundColor: "#202636", borderTopWidth:3,borderTopColor:"#899dcc",borderBottomWidth:2,borderBottomColor:"#66567e", opacity: target.settings.h ? Math.min(1, pose.settings.h / target.settings.h) : 0 }]}>
          <ScrollView style={{ width: target.settings.w, height: target.settings.h, flexGrow: 0 }} contentContainerStyle={{ padding: narrow ? 14 : 22 }}>
            {settings}
          </ScrollView>
        </View>
      )}
      {ready && (Platform.OS !== "web" || (open.length > 0 && pose.drive > .5)) && (
        Platform.OS==="web" ? <Clasp box={pose.control} narrow={narrow} opacity={print}
          adjusting={adjusting} all={all} fold={()=>onOpen([])} toggle={()=>onOpen(all?last.current:[...POINTS])}
          settings={settings?()=>adjust(!adjusting):undefined}/> :
        <View style={[box(pose.control), { opacity:print, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 22 }]}>
          <Pressable testID="star-fold" accessibilityRole="button" hitSlop={8} onPress={() => onOpen(open.length ? [] : last.current)}>
            {({ pressed }) => <Text style={word(pressed)}>{open.length ? "fold" : "open"}</Text>}
          </Pressable>
          {/* A phone shows one leaf at a time, so it has no "all". */}
          {!narrow && <Pressable accessibilityRole="button" accessibilityState={{ selected: all }} hitSlop={8} onPress={() => onOpen(all ? last.current : [...POINTS])}>
            {({ pressed }) => <Text style={word(all || pressed)}>all</Text>}
          </Pressable>}
          {settings && (
            <Pressable testID="star-settings" accessibilityRole="button" accessibilityLabel="settings" accessibilityState={{ expanded: adjusting }} aria-expanded={adjusting} hitSlop={8} onPress={() => adjust(!adjusting)}>
              {({ pressed }) => <Glyph kind="settings" color={adjusting || pressed ? ink.leaf.accent : ink.leaf.quiet} />}
            </Pressable>
          )}
        </View>
      )}
      {ready && Platform.OS==="web" && <Transition scene={pose} width={size.w} height={size.h}/>}
    </View>
    </PlaceContext.Provider>
  );
}
export { SIDE };
