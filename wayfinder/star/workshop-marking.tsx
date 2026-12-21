import { SaveState } from "./glyphs";
// The marking of a trial frame, drawn in two places: the frame with its marks
// on the floor, and the tools and words beside it in the leaf.
import React, { createElement, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Image, Platform, Pressable, ScrollView, Text, View, type GestureResponderEvent } from "react-native";
import { TextInput } from "@getpaseo/plugin/client/ui";
import { intents, intentLabels } from "../../workshop/shared/feedback.ts";
import { MAX_NOTE, MAX_TEXT, markupText, type MarkupDraft, type MarkupMark, type VoiceTake } from "../../workshop/shared/markup.ts";
import { ink, type } from "./ink";
import { COLOURS, NOT_CAPTURED, NO_FRAME, TOOLS, begin, canSend, colourOf, extend, finished, fit, full, guide, middle, offsetOf, pinCount, pinNumber, point, sendWord, shotOk, slid, slides, voice, worth, type Entry, type Offset, type Session, type Shot, type Size, type Stroke } from "./workshop-markup";
import type { Point } from "../../workshop/shared/markup.ts";
import { Pasting, canRecord, encode, useRecorder } from "./workshop-files";
import { FIELD, L, Row, Said, Verb, body, fact, head, written } from "./workshop-parts";
import { parts } from "./workshop-words";

const DARK = "#0f151b";
const EDGE = "#161616";
const cover = { position: "absolute", left: 0, top: 0, right: 0, bottom: 0 } as const;
type Frame = { contentWindow?: { postMessage(message: unknown, origin: string): void } | null };
type Heard = { source: unknown; data: { proofEvent?: string; png?: unknown; before?: unknown; changes?: unknown } | null };
type Host = { addEventListener?(name: "message", f: (e: Heard) => void): void; removeEventListener?(name: "message", f: (e: Heard) => void): void };

/** Ask a running proof for a picture of itself. Refused with the message a person should read. */
export function snapshot(frame: Frame | null | undefined, wait = 15000): Promise<Shot> {
  return new Promise((resolve, reject) => {
    const host = globalThis as unknown as Host;
    const proof = frame?.contentWindow;
    if (!proof || !host.addEventListener) return reject(new Error(NOT_CAPTURED));
    const end = (settle: () => void) => {
      clearTimeout(timer);
      host.removeEventListener?.("message", hear);
      settle();
    };
    const hear = (e: Heard) => {
      if (e.source !== proof || !e.data) return;
      const data = e.data;
      if (data.proofEvent === "captured") end(() => (shotOk(data) ? resolve({ png: data.png, before: data.before, changes: typeof data.changes === "string" ? data.changes : "" }) : reject(new Error(NOT_CAPTURED))));
      else if (data.proofEvent === "captureFailed") end(() => reject(new Error(NOT_CAPTURED)));
    };
    const timer = setTimeout(() => end(() => reject(new Error(NO_FRAME))), wait);
    host.addEventListener("message", hear);
    proof.postMessage({ action: "capture" }, "*");
  });
}

export const useSession = (s: Session) => useSyncExternalStore(s.subscribe, () => s.state, () => s.state);

function Shape({ mark, size, number, lit, heavy }: { mark: MarkupMark; size: Size; number?: number; lit?: boolean; heavy?: boolean }) {
  const { w, h } = size;
  if (mark.kind === "comment") {
    const side = Math.max(22, w / 36);
    return (
      <View style={{ position: "absolute", left: mark.at.x * w - side / 2, top: mark.at.y * h - side / 2, width: side, height: side, backgroundColor: lit ? ink.leaf.accent : mark.color, alignItems: "center", justifyContent: "center" }}>
        <Text selectable={false} style={{ ...type.fact, fontSize: side * (heavy ? 0.74 : 0.57), fontWeight: heavy ? "800" : "700", color: EDGE }}>{number}</Text>
      </View>
    );
  }
  if (mark.kind === "text") {
    const { lines, fontRatio } = markupText(mark.at, mark.text || (lit ? "…" : ""));
    const px = w * fontRatio;
    // A dark edge keeps any ink readable on any proof.
    return <Text style={{ ...type.act, position: "absolute", left: mark.at.x * w, top: mark.at.y * h, fontSize: px, lineHeight: px * 1.2, fontWeight: "600", color: mark.color, textShadowColor: EDGE, textShadowOffset: { width: 1, height: 1 }, textShadowRadius: 2 }}>{lines.join("\n")}</Text>;
  }
  if (mark.kind === "fill")
    return <View style={{ position: "absolute", backgroundColor: mark.color, left: Math.min(mark.start.x, mark.end.x) * w, top: Math.min(mark.start.y, mark.end.y) * h, width: Math.abs(mark.start.x - mark.end.x) * w, height: Math.abs(mark.start.y - mark.end.y) * h }} />;
  const line = Math.max(2, w / 270);
  return (
    <>
      {mark.points.map((to, i) => {
        const from = mark.points[Math.max(0, i - 1)];
        const dx = (to.x - from.x) * w,
          dy = (to.y - from.y) * h;
        const length = Math.hypot(dx, dy) + line;
        return <View key={i} style={{ position: "absolute", backgroundColor: mark.color, height: line, width: length, left: ((from.x + to.x) * w) / 2 - length / 2, top: ((from.y + to.y) * h) / 2 - line / 2, transform: [{ rotate: Math.atan2(dy, dx) + "rad" }] }} />;
      })}
    </>
  );
}
/** Every mark of a draft, drawn over a frame of the given size. */
const Marks = React.memo(function Marks({ draft, size, open }: { draft: MarkupDraft; size: Size; open?: number }) {
  return (
    <View pointerEvents="none" testID="trial-marks" style={cover}>
      {draft.marks.map((mark, i) => (i === open ? null : <Shape key={i} mark={mark} size={size} number={mark.kind === "comment" ? pinNumber(draft, i) : undefined} />))}
    </View>
  );
});
const Quiet = ({ children }: { children: string }) => (
  <Text selectable style={{ ...body, color: "#e9edff", padding: 16 }}>
    {children}
  </Text>
);

/**
 * A pin that can be picked up. A press without travel opens it; dragged, a lit copy follows the
 * hand and the pin is set down on release. The arrow keys move it a pixel, ten with shift.
 */
function PinGrip({ at, size, number, disabled, open, move }: { at: Point; size: Size; number: number; disabled: boolean; open?(): void; move(at: Point): void }) {
  const origin = useRef<{ x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<Point | null>(null);
  const [keyed, key] = useState(false);
  const travel = (e: GestureResponderEvent): Point | null => {
    const from = origin.current;
    if (!from) return null;
    const dx = e.nativeEvent.pageX - from.x,
      dy = e.nativeEvent.pageY - from.y;
    return Math.hypot(dx, dy) < 3 ? null : point(at.x * size.w + dx, at.y * size.h + dy, size);
  };
  const side = Math.max(30, size.w / 36);
  const keys =
    Platform.OS === "web"
      ? {
          onKeyDown: (e: { key: string; shiftKey: boolean; preventDefault(): void }) => {
            if (disabled) return;
            const step = e.shiftKey ? 10 : 1;
            const by: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
            if (by[e.key]) move(point(at.x * size.w + by[e.key][0], at.y * size.h + by[e.key][1], size));
            else if (e.key === "Enter" || e.key === " ") open?.();
            else return;
            e.preventDefault();
          },
        }
      : {};
  return (
    <>
      {(drag || (keyed && !disabled)) && (
        // Lifted, or held by the keyboard: lit, with its number weighed down as a focused word is.
        <View pointerEvents="none" style={cover}>
          <Shape mark={{ kind: "comment", at: drag ?? at, text: "", color: ink.leaf.accent }} size={size} number={number} lit heavy={!drag} />
        </View>
      )}
      <View
        {...keys}
        accessible
        focusable={!disabled}
        accessibilityRole="button"
        accessibilityLabel={(open ? "Open pin " : "Pin ") + number + ", drag to move"}
        accessibilityState={{ disabled }}
        onFocus={() => key(true)}
        onBlur={() => key(false)}
        onStartShouldSetResponder={() => !disabled}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => {
          origin.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
        }}
        onResponderMove={(e) => setDrag(travel(e))}
        onResponderTerminate={() => {
          origin.current = null;
          setDrag(null);
        }}
        onResponderRelease={(e) => {
          const to = travel(e);
          origin.current = null;
          setDrag(null);
          if (to) move(to);
          else open?.();
        }}
        style={[{ position: "absolute", left: at.x * size.w - side / 2, top: at.y * size.h - side / 2, width: side, height: side }, Platform.OS === "web" ? ({ touchAction: "none", cursor: disabled ? "default" : "grab", outlineStyle: "none" } as object) : null]}
      >
      </View>
    </>
  );
}

/** The frame on the floor. With `readOnly` it is only looked at. Either way it can be drawn larger. */
export function MarkFloor({ session: s, readOnly, zoom = 1 }: { session: Session; readOnly?: boolean; zoom?: number }) {
  const st = useSession(s);
  const [room, measure] = useState<Size>({ w: 0, h: 0 });
  const [preview, show] = useState<Stroke | null>(null);
  const stroke = useRef<Stroke | null>(null);
  const origin = useRef<{ pageX: number; pageY: number; x: number; y: number; from: Offset } | null>(null);
  const size = st.image ? fit(st.image, room, zoom) : { w: 1, h: 1 };
  const loose = !readOnly && room.w > 0 && slides(size, room);
  const offset = offsetOf(st.view, size, room);
  const seen = middle(offset, size);
  // The session is told where the floor really looks, so a step from an edge is a step back in.
  useEffect(() => {
    if (!readOnly && st.image && room.w > 0) s.look(loose ? seen : { x: 0.5, y: 0.5 }, loose);
  }, [seen.x, seen.y, st.view.x, st.view.y, loose, !!st.image, room.w]);
  if (st.problem !== undefined) {
    const { lines, code } = parts(st.problem);
    return <Quiet>{[...lines, code].filter(Boolean).join("\n\n")}</Quiet>;
  }
  if (!st.image) return <Quiet>Loading markup…</Quiet>;
  const panning = !readOnly && st.tool === "pan";
  const live = !readOnly && !panning && !st.pending && !st.recording && (!!st.entry || !full(st.draft));
  const at = (e: GestureResponderEvent) => {
    const from = origin.current!;
    return point(from.x + e.nativeEvent.pageX - from.pageX, from.y + e.nativeEvent.pageY - from.pageY, size);
  };
  const slide = (e: GestureResponderEvent) => {
    const from = origin.current;
    if (from) s.look(middle(slid(from.from, e.nativeEvent.pageX - from.pageX, e.nativeEvent.pageY - from.pageY, size, room), size), loose);
  };
  const end = (e: GestureResponderEvent, keep: boolean) => {
    if (!origin.current) return;
    if (panning) return void (origin.current = null);
    const where = at(e);
    const drawn = stroke.current && extend(stroke.current, where, size, true);
    origin.current = stroke.current = null;
    show(null);
    if (!keep) return;
    if (!drawn) return s.place(where);
    const mark = finished(drawn, size);
    if (mark) s.add(mark);
  };
  const entry = st.entry;
  const number = entry?.kind === "comment" ? (entry.index === undefined ? pinCount(st.draft) + 1 : pinNumber(st.draft, entry.index)) : undefined;
  const held = st.pending || st.recording;
  const picture = (
    <View style={{ width: size.w, height: size.h, overflow: "hidden" }}>
      <Image accessibilityLabel="Trial proof" source={{ uri: `data:${st.image.mime};base64,${st.image.base64}` }} resizeMode="stretch" style={{ width: size.w, height: size.h }} />
      <Marks draft={st.draft} size={size} open={entry?.index} />
      {(preview || entry) && (
        <View pointerEvents="none" style={cover}>
          {preview && <Shape mark={preview} size={size} />}
          {entry && <Shape mark={entry as MarkupMark} size={size} number={number} lit />}
        </View>
      )}
      {!readOnly && (
        <View
          accessibilityLabel="Mark up the trial proof"
          pointerEvents={live || (panning && loose) ? "auto" : "none"}
          style={[cover, Platform.OS === "web" && (live || panning) ? ({ touchAction: "none", cursor: panning ? "grab" : "crosshair" } as object) : null]}
          onStartShouldSetResponder={() => live || (panning && loose)}
          onResponderTerminationRequest={() => false}
          onResponderGrant={(e) => {
            origin.current = { pageX: e.nativeEvent.pageX, pageY: e.nativeEvent.pageY, x: e.nativeEvent.locationX, y: e.nativeEvent.locationY, from: offset };
            stroke.current = entry || panning ? null : begin(st.tool, st.colour, at(e));
          }}
          onResponderMove={(e) => {
            if (panning) return slide(e);
            if (!stroke.current || !origin.current) return;
            stroke.current = extend(stroke.current, at(e), size);
            show(stroke.current);
          }}
          onResponderRelease={(e) => end(e, true)}
          onResponderTerminate={(e) => end(e, false)}
        />
      )}
      {!readOnly &&
        st.tool === "pin" &&
        st.draft.marks.map((mark, i) => (mark.kind !== "comment" || i === entry?.index ? null : <PinGrip key={i} at={mark.at} size={size} number={pinNumber(st.draft, i)} disabled={held || !st.image} open={() => s.openMark(i)} move={(to) => s.move(i, to)} />))}
      {!readOnly && !panning && entry?.kind === "comment" && <PinGrip at={entry.at} size={size} number={number!} disabled={held} move={(to) => s.move(entry.index, to)} />}
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: DARK, overflow: "hidden" }} onLayout={(e) => measure({ w: Math.floor(e.nativeEvent.layout.width), h: Math.floor(e.nativeEvent.layout.height) })}>
      {room.w > 0 &&
        (readOnly && zoom > 1 ? (
          <ScrollView contentContainerStyle={{ minHeight: room.h }}>
            <ScrollView horizontal contentContainerStyle={{ minWidth: room.w, minHeight: room.h, alignItems: "center", justifyContent: "center" }}>
              {picture}
            </ScrollView>
          </ScrollView>
        ) : readOnly ? (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>{picture}</View>
        ) : (
          // Being marked, the picture is slid by hand under the floor's edge; nothing here scrolls.
          <View testID="mark-view" style={{ position: "absolute", left: Math.round((room.w - size.w) / 2 + offset.x), top: Math.round((room.h - size.h) / 2 + offset.y) }}>{picture}</View>
        ))}
    </View>
  );
}

const sound = (take: VoiceTake) => (Platform.OS === "web" ? createElement("audio", { controls: true, preload: "metadata", "aria-label": "Play pinned recording", src: `data:audio/${take.format};base64,${take.audio}`, style: { width: 230, maxWidth: "100%", height: 32 } }) : null);

/** A spoken take on the open pin: record, hear, turn into words, or take away. */
function Voice({ session: s, entry }: { session: Session; entry: Entry }) {
  const st = useSession(s);
  const [working, work] = useState(false);
  const [heard, hear] = useState("");
  const [message, say] = useState("");
  const alive = useRef(true);
  const recorder = useRecorder(
    (file) => {
      hear("");
      say("");
      void file
        .arrayBuffer()
        .then((buffer) => {
          let binary = "";
          for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
          return s.take({ format: file.name.split(".").pop() as VoiceTake["format"], audio: btoa(binary) });
        })
        .catch(() => alive.current && say(voice("The recording could not be kept.")));
    },
    () => undefined,
  );
  const busy = recorder.mode !== "idle" || working;
  useEffect(() => {
    s.recording(busy);
  }, [busy]);
  useEffect(
    () => () => {
      alive.current = false;
      s.recording(false);
    },
    [],
  );
  const take = entry.take;
  if (!canRecord() && !take) return null;
  const locked = working || st.pending || (recorder.mode !== "idle" && recorder.mode !== "recording");
  return (
    <View>
      <Row>
        {canRecord() && <Verb label={recorder.mode === "recording" ? "stop recording" : take ? "record again" : "record comment"} strong={recorder.mode === "recording"} disabled={locked} onPress={() => void recorder.record()} />}
        {recorder.mode === "recording" && <Text accessibilityLiveRegion="polite" style={fact}>Recording up to 15 seconds.</Text>}
      </Row>
      {!!recorder.message && <Said text={recorder.message} />}
      {take && (
        <>
          {sound(take)}
          <Row>
            {st.destination ? (
              <Verb
                label={working ? "transcribing…" : "transcribe with " + st.destination}
                disabled={busy || st.pending}
                onPress={() => {
                  work(true);
                  say("");
                  void s.transcribe().then((r) => {
                    if (!alive.current) return;
                    hear(r.words ?? "");
                    say(r.words ? "" : (r.message ?? ""));
                    work(false);
                  });
                }}
              />
            ) : (
              <Text style={{ ...body, color: L.quiet }}>Type the words or configure a transcription service on the assembly host.</Text>
            )}
            <Verb label={entry.includeAudio ? "exclude audio from feedback" : "include audio with feedback"} strong={!!entry.includeAudio} disabled={busy || st.pending} onPress={() => void s.includeAudio()} />
            <Verb label="remove take" disabled={busy || st.pending} onPress={() => (hear(""), void s.take(undefined).catch(() => say(voice("The removal could not be saved."))))} />
          </Row>
        </>
      )}
      {!!heard && (
        <>
          <Text selectable style={body}>{heard}</Text>
          {heard.length <= MAX_TEXT ? <Verb label="use transcript" tone={L.accent} onPress={() => (s.write(heard), hear(""))} /> : <Text style={{ ...body, color: L.quiet }}>Select the words to keep in the comment.</Text>}
        </>
      )}
      {!!message && <Said text={message} />}
    </View>
  );
}

/** The tools and the words, read beside the frame. */
export function MarkPanel({ session: s, subject, destination, close }: { session: Session; destination: string; subject: string; close(): void }) {
  const st = useSession(s);
  const [hex, setHex] = useState(st.colour);
  const entry = st.entry;
  const ready = !!st.image;
  const held = st.pending || st.recording;
  const inked = st.tool !== "pin";
  const settled = st.status === "saved" || st.status === "saving…" || st.status === "sent" || !st.status;
  const add = (files: File[]) => void s.attach(files, encode);
  const panel = (attachVerb: React.ReactNode) => (
    <View>
      <View style={{ flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", columnGap: 10 }}>
        <Text style={head}>marks on the proof</Text>
        {["saving…","saved"].includes(st.status) && <SaveState done={st.status==="saved"} color={L.accent}/>}
        <Text style={fact}>{[subject, st.draft.marks.length + " of 32", settled ? st.status : ""].filter(Boolean).join(" · ")}</Text>
      </View>
      {ready && !entry && (
        <>
          <Row gap={16}>
            {TOOLS.map((tool) => (
              <Verb key={tool} label={tool} name={tool + " tool"} strong={st.tool === tool} disabled={held} onPress={() => void s.tool(tool)} />
            ))}
            <Verb label="undo" glyph="undo" name="undo last mark" disabled={held || !st.draft.marks.length} onPress={() => void s.undo()} />
          </Row>
          {inked && (
            <Row gap={14}>
              {COLOURS.map((c) => (
                <View key={c.value} style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                  <View style={{ width: 9, height: 9, backgroundColor: c.value }} />
                  <Verb label={c.word} name={c.word + " ink"} strong={st.colour === c.value} disabled={held} onPress={() => (s.colour(c.value), setHex(c.value))} />
                </View>
              ))}
              <TextInput
                accessibilityLabel="Hex color"
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={7}
                value={hex}
                editable={!held}
                onChangeText={(value: string) => {
                  setHex(value);
                  const colour = colourOf(value);
                  if (colour) s.colour(colour);
                }}
                onBlur={() => setHex(st.colour)}
                style={{ ...type.fact, fontSize: 12, color: L.text, width: 70, minHeight: 30, ...FIELD }}
              />
            </Row>
          )}
          <Text style={{ ...body, color: L.quiet }}>{guide(st.tool, st.draft)}</Text>
          {st.tool === "pan" && (
            <Row gap={14}>
              <Text style={fact}>slide</Text>
              {(
                [
                  ["←", "left", -0.1, 0],
                  ["→", "right", 0.1, 0],
                  ["↑", "up", 0, -0.1],
                  ["↓", "down", 0, 0.1],
                ] as const
              ).map(([sign, way, dx, dy]) => (
                <Verb key={way} label={sign} name={"slide " + way} disabled={!st.loose} onPress={() => s.glide(dx, dy)} />
              ))}
            </Row>
          )}
          {(st.tool === "pin" || st.tool === "write") && <Verb label="place at centre" disabled={held || full(st.draft)} onPress={() => s.centre()} />}
        </>
      )}
      {entry && (
        <View>
          <Text style={head}>{entry.kind === "comment" ? "pin " + (entry.index === undefined ? pinCount(st.draft) + 1 : pinNumber(st.draft, entry.index)) : "text on the proof"}</Text>
          {!!entry.subject && <Text selectable style={fact}>{entry.subject}</Text>}
          <TextInput
            accessibilityLabel={entry.kind === "comment" ? "Pinned comment" : "Text on the proof"}
            placeholder={entry.kind === "comment" ? "What should change here?" : "Words on the picture"}
            placeholderTextColor={L.quiet}
            autoFocus
            multiline={entry.kind === "comment"}
            value={entry.text}
            maxLength={MAX_TEXT}
            onChangeText={(text: string) => void s.write(text)}
            style={written}
          />
          {entry.kind === "comment" && <Voice session={s} entry={entry} />}
          <Text style={{ ...body, color: L.quiet }}>{entry.kind === "comment" ? "Drag the pin, or tap the proof to move it." : "Tap the proof to move it."}</Text>
          <Row gap={14}>
            <Text style={fact}>move</Text>
            {(
              [
                ["←", "left", -0.02, 0],
                ["→", "right", 0.02, 0],
                ["↑", "up", 0, -0.02],
                ["↓", "down", 0, 0.02],
              ] as const
            ).map(([sign, way, dx, dy]) => (
              <Verb key={way} label={sign} name={"move " + way} disabled={held} onPress={() => s.nudge(dx, dy)} />
            ))}
          </Row>
          <Row>
            <Verb label="done" tone={L.accent} disabled={held || !worth(entry)} onPress={() => s.done()} />
            <Verb label="cancel" disabled={held} onPress={() => s.cancel()} />
          </Row>
        </View>
      )}
      {ready &&
        st.draft.marks.map((mark, i) =>
          mark.kind === "comment" || mark.kind === "text" ? (
            <View key={i} style={{ flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", columnGap: 12 }}>
              <Text selectable style={{ ...body, flexShrink: 1, color: entry?.index === i ? L.accent : L.text }}>
                {(mark.kind === "comment" ? pinNumber(st.draft, i) + ". " : "on image · ") + (mark.text || (mark.kind === "comment" && mark.take ? "spoken" : ""))}
              </Text>
              <Verb label="edit" name={mark.kind === "comment" ? "Edit pinned comment " + pinNumber(st.draft, i) : "Edit text on the proof"} disabled={held || entry?.index === i} onPress={() => s.openMark(i)} />
            </View>
          ) : null,
        )}
      {ready && !entry && (
        <TextInput accessibilityLabel="Note for the agent" placeholder="Note for the agent (optional)" placeholderTextColor={L.quiet} editable={!st.pending} multiline value={st.draft.note} maxLength={MAX_NOTE} onChangeText={(note: string) => void s.note(note)} style={written} />
      )}
      {ready && (
        <>
          <Row gap={16}>
            {intents.map((k) => (
              <Verb key={k} label={intentLabels[k].toLowerCase()} name={intentLabels[k].toLowerCase() + ", for this mark"} strong={(st.draft.intent ?? "change") === k} disabled={held} onPress={() => s.intent(k)} />
            ))}
          </Row>
          {st.draft.files?.map((file, i) => (
            <Verb key={i} label={"remove " + file.name} disabled={st.pending} onPress={() => s.removeFile(i)} />
          ))}
          {attachVerb}
        </>
      )}
      <Row>
        {ready && !settled && !st.sent && <Verb label="retry save" disabled={held} onPress={() => void s.deliver("save")} />}
        {ready && <Verb label={st.pending ? "working…" : st.sent ? "sent" : sendWord(st.draft) + " · " + destination} name={st.pending || st.sent ? undefined : sendWord(st.draft) + " · " + destination + ", this mark"} tone={L.accent} disabled={!canSend(st, s.target)} onPress={() => void s.deliver("send")} />}
        <Verb label="return to the trial" disabled={st.recording} onPress={close} />
      </Row>
      {!settled && <Said text={st.status} />}
    </View>
  );
  return (
    <Pasting busy={held || !ready} add={add}>
      {panel}
    </Pasting>
  );
}

/** What a saved mark says, for the read-only view: each pin's words and take, then the note. */
export function MarkWords({ session: s }: { session: Session }) {
  const st = useSession(s);
  if (!st.image) return null;
  const said = st.draft.marks.flatMap((m, i) => (m.kind === "comment" && (m.text || m.take) ? [{ n: pinNumber(st.draft, i), text: m.text, take: m.take }] : []));
  if (!said.length && !st.draft.note) return null;
  return (
    <View style={{ paddingHorizontal: 14, paddingVertical: 6, backgroundColor: DARK }}>
      {said.map((c) => (
        <View key={c.n}>
          <Text selectable style={{ ...body, color: "#e9edff" }}>{c.n + ". " + c.text}</Text>
          {c.take && sound(c.take)}
        </View>
      ))}
      {!!st.draft.note && <Text selectable style={{ ...body, color: "#e9edff" }}>{st.draft.note}</Text>}
    </View>
  );
}
