import { Glyph } from "./glyphs";
// The running proof, worked on from the leaf: the verbs that choose a control
// in it, the controls that change what was chosen, the cover that gives the
// proof the whole window, and the word on the floor that unfolds the rest.
import React, { useEffect, useRef, useState, type ReactNode } from "react";
import { Platform, Pressable, Text, View, type GestureResponderEvent } from "react-native";
import { TextInput } from "@getpaseo/plugin/client/ui";
import { ink, type } from "./ink";
import { usePlace } from "./shell";
import { SPACING_MAX, changesLine, compare, dragCancel, dragMove, dragStart, dragged, finish, labelled, open, pick, relabel, space, spacingTyped, tint, undone, type Adjust, type Step } from "./workshop-adjust";
import { COLOURS } from "./workshop-markup";
import { FIELD, L, Row, Said, Verb, body, fact, head, room, useKeyFocus, written } from "./workshop-parts";

export type Act = (make: (state: Adjust) => Step) => void;
const DARK = "#0f151b";

/** A word that acts for as long as it is held, by pointer or by key. */
function Hold({ label, name, on }: { label: string; name: string; on(held: boolean): void }) {
  const focus = useKeyFocus(false);
  const face = { ...type.act, fontSize: 14 };
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={name} hitSlop={6} onFocus={focus.on} onBlur={() => (focus.off(), on(false))} onPressIn={() => on(true)} onPressOut={() => on(false)} style={{ minHeight: 30, justifyContent: "center" }}>
      {({ pressed }: { pressed: boolean }) => (
        <View>
          <Text aria-hidden style={{ ...face, fontWeight: "700", opacity: 0 }}>{room(label)}</Text>
          <Text style={{ ...face, position: "absolute", left: 0, right: 0, top: 0, fontWeight: pressed || focus.held ? "700" : "400", color: pressed ? L.accent : L.text }}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
}

/** What can be done to the proof while it runs. Pinning a comment needs a trial that takes feedback; adjusting does not. */
export function AdjustVerbs({ state, editable, busy, act, expand }: { state: Adjust; editable: boolean; busy: boolean; act: Act; expand(): void }) {
  const choosing = state.picking === "edit" || !!state.picked;
  return (
    <Row>
      {editable && <Verb label={state.picking === "comment" ? "cancel comment" : "comment"} name={state.picking === "comment" ? "cancel comment" : "comment on the proof"} strong={state.picking === "comment"} disabled={busy} onPress={() => act((s) => (s.picking === "comment" ? finish(s) : pick(s, "comment")))} />}
      <Verb label={editable ? "adjust control" : "adjust preview"} strong={choosing} disabled={busy} onPress={() => act((s) => pick(s, "edit"))} />
      {state.changes > 0 && <Verb glyph="undo" label="undo" name="undo last adjustment" disabled={busy} onPress={() => act(undone)} />}
      {state.changes > 0 && <Hold label="hold for original" name="hold for original" on={(held) => act((s) => compare(s, held))} />}
      <Verb label="expand" name="expand the proof" onPress={expand} />
    </Row>
  );
}

const SCALE = 2;
/**
 * The spacing as a length that can be dragged longer or shorter. A drag is one change in the
 * proof; the arrow keys step a pixel, ten with shift, and Home and End go to either limit.
 */
function Measure({ state, act }: { state: Adjust; act: Act }) {
  const origin = useRef<{ x: number; from: number } | null>(null);
  const [keyed, key] = useState(false);
  const off = !open(state);
  const to = (e: GestureResponderEvent) => dragged(origin.current!.from, e.nativeEvent.pageX - origin.current!.x, SCALE);
  const keys = {
    onKeyDown: (e: { key: string; shiftKey: boolean; preventDefault(): void }) => {
      const step = e.shiftKey ? 10 : 1;
      const next = e.key === "ArrowLeft" || e.key === "ArrowDown" ? state.spacing - step : e.key === "ArrowRight" || e.key === "ArrowUp" ? state.spacing + step : e.key === "Home" ? 0 : e.key === "End" ? SPACING_MAX : undefined;
      if (next === undefined || off) return;
      e.preventDefault();
      act((s) => space(s, next));
    },
  };
  return (
    <View
      {...(Platform.OS === "web" ? keys : {})}
      accessible
      focusable={!off}
      accessibilityRole="adjustable"
      accessibilityLabel="Control spacing"
      accessibilityValue={{ min: 0, max: SPACING_MAX, now: state.spacing, text: state.spacing + " pixels" }}
      aria-valuemin={0}
      aria-valuemax={SPACING_MAX}
      aria-valuenow={state.spacing}
      aria-valuetext={state.spacing + " pixels"}
      aria-disabled={off}
      onFocus={() => key(true)}
      onBlur={() => key(false)}
      onStartShouldSetResponder={() => !off}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => {
        origin.current = { x: e.nativeEvent.pageX, from: state.spacing };
        act(dragStart);
      }}
      onResponderMove={(e) => origin.current && act((s) => dragMove(s, to(e)))}
      onResponderRelease={(e) => {
        if (!origin.current) return;
        const value = to(e);
        origin.current = null;
        act((s) => dragMove(s, value, true));
      }}
      onResponderTerminate={() => {
        origin.current = null;
        act(dragCancel);
      }}
      style={[{ width: SPACING_MAX * SCALE + 8, height: 30, justifyContent: "center", opacity: off ? 0.6 : 1 }, Platform.OS === "web" ? ({ touchAction: "none", cursor: off ? "default" : "ew-resize", outlineStyle: "none" } as object) : null]}
    >
      <View pointerEvents="none" style={{ height: 4, width: SPACING_MAX * SCALE, backgroundColor: L.quiet, opacity: 0.35 }} />
      <View pointerEvents="none" style={{ position: "absolute", left: 0, height: 4, width: state.spacing * SCALE, backgroundColor: L.accent }} />
      {/* The handle is heavier while the keyboard holds it. */}
      <View pointerEvents="none" style={{ position: "absolute", left: state.spacing * SCALE - (keyed ? 1 : 0), width: keyed ? 8 : 6, height: keyed ? 22 : 16, backgroundColor: keyed || state.drag !== undefined ? L.accent : L.text }} />
    </View>
  );
}

/** The spacing as a number that can be typed. It is applied when the field is left or Enter is pressed. */
function Typed({ state, act }: { state: Adjust; act: Act }) {
  const [text, write] = useState(String(state.spacing));
  const dirty = useRef(false);
  useEffect(() => {
    if (!dirty.current) write(String(state.spacing));
  }, [state.spacing]);
  const settle = () => {
    const value = spacingTyped(text);
    if (dirty.current && value !== undefined) act((s) => space(s, value));
    dirty.current = false;
    write(String(value ?? state.spacing));
  };
  return (
    <TextInput
      accessibilityLabel="Spacing in pixels"
      inputMode="numeric"
      maxLength={2}
      value={text}
      editable={open(state)}
      onChangeText={(next: string) => {
        dirty.current = true;
        write(next.replace(/\D/g, ""));
      }}
      onBlur={settle}
      onSubmitEditing={settle}
      style={{ ...type.fact, fontSize: 13, color: L.text, width: 30, minHeight: 30, ...FIELD }}
    />
  );
}

/** The chosen control and what can be changed on it, read and written beside the proof. */
export function AdjustPanel({ state, act }: { state: Adjust; act: Act }) {
  const [hex, setHex] = useState(state.colour);
  const picked = state.picked;
  if (!state.picking && !picked && !state.said && !state.changes) return null;
  const off = !open(state);
  return (
    <View>
      <View style={{ flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", columnGap: 10 }}>
        <Text style={head}>adjusting the proof</Text>
        {state.changes > 0 && <><Glyph kind="changes" color={L.accent}/><Text style={fact}>{changesLine(state)}</Text></>}
      </View>
      {!!state.said && (state.said.includes("\n\n") ? <Said text={state.said} /> : <Text accessibilityLiveRegion="polite" style={{ ...body, color: L.quiet }}>{state.said}</Text>)}
      {picked && (
        <View>
          <Text selectable style={fact}>{picked.name}</Text>
          {picked.text !== null && (
            <TextInput
              accessibilityLabel="Edit label"
              autoFocus
              placeholder="Words on the control"
              placeholderTextColor={L.quiet}
              maxLength={240}
              value={state.label}
              editable={!off}
              onChangeText={(text: string) => act((s) => relabel(s, text))}
              onBlur={() => act(labelled)}
              onSubmitEditing={() => act(labelled)}
              style={{ ...written, minHeight: 30 }}
            />
          )}
          <Row gap={14}>
            <Text style={fact}>spacing</Text>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Typed state={state} act={act} />
              <Text style={fact}>px</Text>
            </View>
            <Verb label="−" name="less spacing" disabled={off || state.spacing <= 0} onPress={() => act((s) => space(s, s.spacing - 1))} />
            <Verb label="+" name="more spacing" disabled={off || state.spacing >= SPACING_MAX} onPress={() => act((s) => space(s, s.spacing + 1))} />
          </Row>
          <Measure state={state} act={act} />
          <Row gap={14}>
            <Text style={fact}>text colour</Text>
            {COLOURS.map((c) => (
              <View key={c.value} style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                <View style={{ width: 9, height: 9, backgroundColor: c.value }} />
                <Verb label={c.word} name={c.word + " text"} strong={state.colour === c.value} disabled={off} onPress={() => (setHex(c.value), act((s) => tint(s, c.value)))} />
              </View>
            ))}
            <TextInput
              accessibilityLabel="Text colour hex"
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={7}
              placeholder="#rrggbb"
              placeholderTextColor={L.quiet}
              value={hex}
              editable={!off}
              onChangeText={(value: string) => (setHex(value), act((s) => tint(s, value)))}
              onBlur={() => setHex(state.colour)}
              style={{ ...type.fact, fontSize: 12, color: L.text, width: 70, minHeight: 30, ...FIELD }}
            />
          </Row>
        </View>
      )}
      {(picked || state.picking === "edit") && <Verb label="done" name="done adjusting" tone={L.accent} onPress={() => act(finish)} />}
    </View>
  );
}

type Sheet = { style: { zIndex: string }; parentElement: Sheet | null; requestFullscreen?(): Promise<void> };
type Keyed = { key: string; stopImmediatePropagation(): void; preventDefault(): void };
type Page = { fullscreenElement?: unknown; exitFullscreen?(): Promise<void>; addEventListener(name: string, f: (e: never) => void, capture?: boolean): void; removeEventListener(name: string, f: (e: never) => void, capture?: boolean): void };
/**
 * The floor's work, which can be given the whole window and taken back. Nothing inside is
 * mounted again either way, so a running proof is found exactly as it was left.
 */
export function Cover({ on, title, close, children }: { on: boolean; title: string; close(): void; children: ReactNode }) {
  const place = usePlace();
  const node = useRef<View>(null);
  const leave = useRef(close);
  leave.current = close;
  useEffect(() => {
    if (!on || Platform.OS !== "web") return;
    const el = node.current as unknown as Sheet | null;
    const page = (globalThis as unknown as { document: Page }).document;
    // The work lies under the leaves and the names; while it covers them its sheet is lifted over both.
    const sheet = el?.parentElement?.parentElement;
    const was = sheet?.style.zIndex ?? "";
    if (sheet) sheet.style.zIndex = "30";
    // Escape returns, and is kept from folding the star as well.
    const key = (e: Keyed) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      e.preventDefault();
      leave.current();
    };
    let filled = false;
    const changed = () => {
      if (page.fullscreenElement === el) filled = true;
      else if (filled && !page.fullscreenElement) leave.current();
    };
    page.addEventListener("keydown", key as never, true);
    page.addEventListener("fullscreenchange", changed as never);
    void el?.requestFullscreen?.().catch(() => undefined);
    return () => {
      if (sheet) sheet.style.zIndex = was;
      page.removeEventListener("keydown", key as never, true);
      page.removeEventListener("fullscreenchange", changed as never);
      if (page.fullscreenElement === el) void page.exitFullscreen?.().catch(() => undefined);
    };
  }, [on]);
  const over = !on ? { flex: 1 } : place ? { position: "absolute" as const, left: -place.work.x, top: -place.work.y, width: place.width, height: place.height } : ({ position: "fixed", left: 0, top: 0, right: 0, bottom: 0 } as object);
  return (
    <View ref={node} testID="workshop-cover" style={[{ backgroundColor: DARK }, over]}>
      {on && (
        <View style={{ height: 40, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", columnGap: 16, backgroundColor: ink.ground }}>
          <Text numberOfLines={1} style={{ ...type.name, fontSize: 18, color: L.text, flexShrink: 1 }}>{title}</Text>
          <Verb label="return" name="return from the expanded proof" tone={L.accent} onPress={close} />
          <Text style={fact}>escape returns</Text>
        </View>
      )}
      <View style={{ flex: 1 }}>{children}</View>
    </View>
  );
}

/** "more" on the floor's strip. What it unfolds is read in the workshop leaf, so the leaf is opened first. */
export function More({ on, show }: { on: boolean; show(next: boolean): void }) {
  const place = usePlace();
  const closed = !!place && !place.open.includes("workshop");
  const shown = on && !closed;
  return <Verb floor label="more" expanded={shown} strong={shown} onPress={() => (closed ? (place!.reveal("workshop"), show(true)) : show(!on))} />;
}

/** Brought into view when it appears: at once, and again when a leaf that was opening for it has settled. */
export function Arrive({ when, children }: { when: boolean; children: ReactNode }) {
  const node = useRef<View>(null);
  useEffect(() => {
    if (!when) return;
    const go = () => (node.current as unknown as { scrollIntoView?(o: object): void } | null)?.scrollIntoView?.({ block: "nearest" });
    go();
    const later = setTimeout(go, 420);
    return () => clearTimeout(later);
  }, [when]);
  return <View ref={node}>{children}</View>;
}
