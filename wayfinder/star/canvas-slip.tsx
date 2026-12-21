import { SaveState } from "./glyphs";
// The slip: a dark sheet of paper that a verb unfolds. In a star it opens
// clear of the floor, below the strip or beside it over a leaf; on a phone it
// hangs under the strip across the whole window. In a conversation it hangs
// from its verb. Wherever it opens it lies in the top layer, over everything.
import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { ink, type } from "./ink";
import { inWindow, sheetPlace, slipPlace, stripLike } from "./canvas-place";
import { usePlace } from "./shell";
import { useKeyFocus } from "./workshop-parts";
import { Verb as KitVerb, type VerbProps } from "./kit";

export const SHEET = "#222a3c";
export const L = ink.leaf;
export const F = ink.floor;
export const head = { ...type.act, fontSize: 12, fontWeight: "600" as const, color: L.head, marginTop: 14, marginBottom: 2 };
export const body = { ...type.act, fontSize: 14, lineHeight: 20, color: L.text };
export const fact = { ...type.fact, fontSize: 11, color: L.quiet };
export const row = { flexDirection: "row" as const, flexWrap: "wrap" as const, alignItems: "center" as const, columnGap: 18 };
// The caret and the text are the field; no box is drawn around either.
export const FIELD = { borderWidth: 0, outlineStyle: "none", backgroundColor: "transparent", paddingHorizontal: 0 } as object;
export type Rect = { x: number; y: number; w: number; h: number };
/* eslint-disable @typescript-eslint/no-explicit-any */
export type Dom = any;
export const page = (): Dom | undefined => (Platform.OS === "web" ? (globalThis as Dom).document : undefined);

/**
 * What the verbs of a strip stand on, when it is not a star's pale floor.
 * `host` gives the colours of a page that is not wayfinder's (a conversation):
 * there the verbs are plain words in its ink and a slip hangs from its verb.
 * `work` finds the thing the verbs are about, for a trace laid over it.
 */
export type Ground = { host?: { text: string; quiet: string; accent: string; lit: string }; work?: () => unknown };
export const GroundContext = createContext<Ground>({});
/** The inks of the strip a verb stands in: the star's pale floor, or the host's own page. */
export function useFloor() {
  const { host } = useContext(GroundContext);
  return host ? { ...host, own: false } : { text: F.text, quiet: F.quiet, accent: F.accent, lit: F.head, own: true };
}

/** One short lowercase verb. `floor` is for the strip under the work; otherwise it sits on dark paper. */
export function Verb({ floor, ...p }: VerbProps & { floor?: boolean }) {
  const strip = useFloor();
  // On a host's page the word is set in the host's own face and inks.
  return <KitVerb {...p} {...(floor ? { inks: strip, ...(strip.own ? {} : { face: { fontSize: 15, lineHeight: 21 } }) } : {})} />;
}
/** Three still squares: nothing here, or something not yet sent. The sentence says which. */
export const Squares = ({ label, tone = L.quiet, size = 6 }: { label: string; tone?: string; size?: number }) => (
  <View accessible accessibilityLabel={label} style={{ flexDirection: "row", gap: size - 1, alignItems: "center", minHeight: size }}>
    {[0, 1, 2].map((i) => (
      <View key={i} style={{ width: size, height: size, backgroundColor: tone }} />
    ))}
  </View>
);
export const Pending = ({ label, tone }: { label:string; tone:string }) => <SaveState label={label} color={tone}/>;
export { Notice } from "./kit";
// The browser gives a sheet shown this way its own measures; these put the sheet's back.
const LIFT = { left: "auto", top: "auto", right: "auto", bottom: "auto", width: "auto", height: "auto", overflow: "hidden", zIndex: 40 } as object;
/**
 * A sheet in the page's top layer (the host gives a plugin no portal, so the
 * browser's own top layer is used): nothing on the page can be drawn over it,
 * whatever its z-index, and no scrolling or clipped box holds it. A sheet
 * lifted later lies over one lifted earlier; a change of `above` lifts this
 * one again, over whatever was lifted meanwhile. Place it with `position: "fixed"`.
 */
export function Lifted({ at, above, style, children, ...rest }: { at?: React.RefObject<Dom>; above?: unknown; style?: object; children?: ReactNode } & Record<string, unknown>) {
  const own = useRef<Dom>(null);
  const ref = at ?? own;
  const first = useRef(true);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node?.showPopover) return;
    try {
      const held = node.ownerDocument.activeElement;
      node.setAttribute("popover", "manual");
      if (!first.current) node.hidePopover();
      node.showPopover();
      // Lifting a sheet again must not take the caret out of it.
      if (!first.current && held && held !== node.ownerDocument.activeElement) held.focus?.({ preventScroll: true });
    } catch {
      /* an older host keeps the sheet above the page by its z-index */
    }
    first.current = false;
  }, [above]);
  return (
    <View ref={ref} {...(rest as object)} style={[LIFT, style]}>
      {children}
    </View>
  );
}

const boxOf = (node: Dom): Rect => {
  const r = node.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
};
/** The strip this view stands in: the nearest placed box above it that has a strip's shape. */
function stripOf(node: Dom): Dom {
  const view = node?.ownerDocument?.defaultView;
  if (!view) return node;
  for (let n = node.parentElement; n && n !== node.ownerDocument.body; n = n.parentElement) {
    const placed = view.getComputedStyle(n).position;
    // A box placed for some other reason (a wrapper, a scroller) is passed over.
    if ((placed === "absolute" || placed === "fixed") && stripLike(boxOf(n))) return n;
  }
  // No placed strip: the row of verbs itself is the best witness of where the strip is.
  for (let n = node.parentElement; n && n !== node.ownerDocument.body; n = n.parentElement) if (stripLike(boxOf(n))) return n;
  return node;
}
/** The star this view is mounted in: the nearest box above it of exactly the star's size. */
function starOf(node: Dom, size: { width: number; height: number }): Dom | undefined {
  for (let n = node.parentElement; n && n !== node.ownerDocument.body; n = n.parentElement) if (Math.abs(n.offsetWidth - size.width) <= 1 && Math.abs(n.offsetHeight - size.height) <= 1) return n;
}
type Found = { verb: Rect; strip?: Rect; work?: Rect; side: "left" | "right"; keys: number };
/**
 * Where an open slip stands, in the window. In a star the strip and the work
 * are the star's own settled rects, moved to where the star lies; elsewhere
 * the strip is found on the page, and on a host's page there is none and the
 * slip hangs from its verb. While the slip is open this is read again on
 * every frame, so it follows a scroll, a resize, a keyboard or a page that
 * grows above it without being told.
 */
export function useStrip(root: React.RefObject<Dom>, on: boolean) {
  const window = useWindowDimensions();
  const star = usePlace();
  const ground = useContext(GroundContext);
  const live = useRef({ star, ground });
  live.current = { star, ground };
  const [at, set] = useState<Found>();
  useLayoutEffect(() => {
    const host = globalThis as Dom;
    if (!on || !page()) return;
    let frame = 0;
    let field: Dom, band: Dom;
    let was = "";
    const fit = () => {
      const { star, ground } = live.current;
      const node = root.current;
      if (!node?.getBoundingClientRect) return;
      const verb = boxOf(node);
      let strip: Rect | undefined, work: Rect | undefined;
      if (star) {
        if (!field?.isConnected) field = starOf(node, star);
        if (field) {
          const origin = boxOf(field);
          strip = inWindow(star.actions, origin);
          work = inWindow(star.work, origin);
        }
      }
      const made = ground.work?.() as Dom;
      if (made?.getBoundingClientRect) work = boxOf(made);
      if (!strip && !ground.host) {
        if (!band?.isConnected) band = stripOf(node);
        strip = boxOf(band);
      }
      const view = host.visualViewport;
      const found: Found = { verb, strip, work, side: strip && verb.x + verb.w / 2 > strip.x + strip.w / 2 ? "right" : "left", keys: view ? view.offsetTop + view.height : host.innerHeight };
      // The same place read again changes nothing.
      const now = JSON.stringify(found);
      if (now !== was) set(found);
      was = now;
    };
    const follow = () => {
      fit();
      frame = host.requestAnimationFrame?.(follow) ?? 0;
    };
    follow();
    return () => host.cancelAnimationFrame?.(frame);
  }, [on]);
  return { ...(on ? at : undefined), window, narrow: star ? star.narrow : window.width < 700, loose: !star && !!ground.host, star };
}

let closer: (() => void) | undefined;
/** One slip at a time. Opening one folds the other away; its draft stays. */
export function claim(close: () => void) {
  if (closer && closer !== close) closer();
  closer = close;
  return () => {
    if (closer === close) closer = undefined;
  };
}

export function Slip({ open, name, title, facts, onClose, place, held, above, verbs, children }: {
  open: boolean;
  /** What a screen reader calls the sheet. */
  name: string;
  title: string;
  facts?: string;
  /** Escape or "close". The caller returns focus and keeps its draft. */
  onClose(): void;
  place: ReturnType<typeof useStrip>;
  /** Something covers the whole window (a drawing). It takes Escape, and the slip waits folded until it is gone. */
  held?: boolean;
  /** Changes when something was laid on the page that the slip must stay over. */
  above?: unknown;
  /** Verbs beside "close". */
  verbs?: ReactNode;
  children: ReactNode;
}) {
  const sheet = useRef<Dom>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const host = globalThis as Dom;
    if (!open || held || !page()) return;
    const key = (e: Dom) => {
      if (e.key !== "Escape") return;
      // The star folds on Escape too. This keystroke belongs to the slip.
      e.stopPropagation();
      e.preventDefault();
      close.current();
    };
    host.addEventListener("keydown", key, true);
    return () => host.removeEventListener("keydown", key, true);
  }, [open, held]);
  const { verb, strip, narrow, window, loose } = place;
  const ready = !page() || (!!verb && (loose || !!strip));
  useEffect(() => {
    if (open && ready && !held) (sheet.current?.querySelector?.("textarea,input") ?? sheet.current?.querySelector?.('[role="button"]'))?.focus?.({ preventScroll: true });
  }, [open, ready, held]);
  if (!open || !ready || held) return null;
  const keys = place.keys ?? window.height;
  const where = !verb
    ? { position: "absolute", bottom: "100%", left: 0, width: narrow ? window.width : 420, maxHeight: 420 }
    : loose
      ? (({ where: _, ...sheet }) => ({ position: "fixed", ...sheet }))(sheetPlace(verb, window, keys))
      : narrow
        ? { position: "fixed", left: 0, width: window.width, top: Math.max(8, Math.min(strip!.y + strip!.h + 4, keys - 280)), bottom: Math.max(0, window.height - keys) }
        : (({ left, top, width, maxHeight }) => ({ position: "fixed", left, top, width, maxHeight }))(slipPlace(strip!, place.work, window, place.side ?? "left"));
  return (
      <Lifted at={sheet} above={above} role="dialog" aria-label={name} testID={"wayfinder-slip-" + name} style={{ backgroundColor: SHEET, ...where }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16, paddingHorizontal: 16, paddingTop: 8 }}>
          <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "baseline", gap: 10 }}>
            <Text accessibilityRole="header" numberOfLines={1} style={{ ...type.name, flexShrink: 0, maxWidth: "70%", fontSize: 20, lineHeight: 26, color: L.accent }}>{title}</Text>
            {!!facts && <Text numberOfLines={1} style={{ ...fact, flexShrink: 1, minWidth: 0 }}>{facts}</Text>}
          </View>
          {verbs}
          <Verb label="close" onPress={onClose} />
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 14 }}>
          {children}
        </ScrollView>
      </Lifted>
  );
}
