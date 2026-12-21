import { type ReactNode, memo, useEffect, useRef, useState } from "react";
import { Image, Platform, Text, View, type GestureResponderEvent, type ViewStyle } from "react-native";
import { MAX_POINTS, markupText, type MarkupMark, type Point } from "../shared/markup.ts";

export type MarkupTool = "draw" | "fill" | "text" | "comment" | "pan";

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const bounds = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 } as const;

function Shape({ mark, width, height, number }: { mark: MarkupMark; width: number; height: number; number?: number }) {
  const color = mark.color;
  if (mark.kind === "comment") {
    const size = Math.max(22, width / 36);
    return <View style={{ position: "absolute", left: mark.at.x * width - size / 2, top: mark.at.y * height - size / 2,
      width: size, height: size, borderRadius: size / 2, backgroundColor: color, borderWidth: 1, borderColor: "#161616",
      alignItems: "center", justifyContent: "center" }}>
      <Text style={{ fontSize: size * 0.57, color: "#161616", fontWeight: "700" }}>{number}</Text>
    </View>;
  }
  if (mark.kind === "text") {
    const { lines, fontRatio } = markupText(mark.at, mark.text);
    const size = width * fontRatio;
    return <Text style={{ position: "absolute", left: mark.at.x * width, top: mark.at.y * height, fontSize: size,
      lineHeight: size * 1.2, fontWeight: "600", color, textShadowColor: "#161616",
      textShadowOffset: { width: 1, height: 1 }, textShadowRadius: 2 }}>{lines.join("\n")}</Text>;
  }
  if (mark.kind === "fill") return <View style={{ position: "absolute", backgroundColor: color,
    left: Math.min(mark.start.x, mark.end.x) * width, top: Math.min(mark.start.y, mark.end.y) * height,
    width: Math.abs(mark.start.x - mark.end.x) * width, height: Math.abs(mark.start.y - mark.end.y) * height }} />;

  const line = Math.max(1, width / 270);
  return <>{mark.points.map((end, index) => {
    const start = mark.points[Math.max(0, index - 1)];
    const dx = (end.x - start.x) * width;
    const dy = (end.y - start.y) * height;
    const length = Math.hypot(dx, dy) + line;
    return <View key={index} style={{ position: "absolute", backgroundColor: color, height: line, width: length,
      left: (start.x + end.x) * width / 2 - length / 2, top: (start.y + end.y) * height / 2 - line / 2,
      borderRadius: line / 2, transform: [{ rotate: `${Math.atan2(dy, dx)}rad` }] }} />;
  })}</>;
}

const Marks = memo(function Marks({ marks, width, height }: { marks: MarkupMark[]; width: number; height: number }) {
  let number = 0;
  return <View pointerEvents="none" style={bounds}>{marks.map((mark, index) =>
    <Shape key={index} mark={mark} width={width} height={height} number={mark.kind === "comment" ? ++number : undefined} />)}</View>;
});

export function MarkupCanvas(props: {
  uri: string; width: number; height: number; tool: MarkupTool; color: string; marks: MarkupMark[]; enabled: boolean;
  children?: ReactNode;
  onMark(mark: MarkupMark): void; onPlace(at: Point): void;
}) {
  const { width, height, tool } = props;
  const stroke = useRef<Extract<MarkupMark, { kind: "draw" | "fill" }> | null>(null);
  const origin = useRef<{ pageX: number; pageY: number; x: number; y: number } | null>(null);
  const frame = useRef<number | null>(null);
  const [preview, setPreview] = useState<typeof stroke.current>(null);
  const enabled = props.enabled && tool !== "pan";

  useEffect(() => () => { if (frame.current !== null) cancelAnimationFrame(frame.current); }, []);
  const position = ({ nativeEvent: { pageX, pageY } }: GestureResponderEvent) => {
    const start = origin.current!;
    return { x: clamp((start.x + pageX - start.pageX) / width), y: clamp((start.y + pageY - start.pageY) / height) };
  };
  const update = (event: GestureResponderEvent, last = false) => {
    const current = stroke.current;
    if (!current || !origin.current) return;
    const point = position(event);
    if (current.kind === "fill") current.end = point;
    else {
      const prior = current.points.at(-1)!;
      if (last || Math.hypot((point.x - prior.x) * width, (point.y - prior.y) * height) >= 2) {
        if (current.points.length === MAX_POINTS) current.points = current.points.filter((_, index) => index % 2 === 0);
        current.points.push(point);
      }
    }
    if (frame.current === null) frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const latest = stroke.current;
      setPreview(latest?.kind === "draw" ? { ...latest, points: [...latest.points] } : latest ? { ...latest } : null);
    });
  };
  const finish = (event: GestureResponderEvent, keep: boolean) => {
    if (!origin.current) return;
    if (keep) {
      update(event, true);
      const mark = stroke.current;
      if (mark?.kind === "draw" || (mark?.kind === "fill" &&
        Math.abs(mark.end.x - mark.start.x) * width >= 2 && Math.abs(mark.end.y - mark.start.y) * height >= 2)) props.onMark(mark);
      if (!mark && (tool === "text" || tool === "comment")) props.onPlace(position(event));
    }
    origin.current = null;
    stroke.current = null;
    setPreview(null);
  };
  const web = Platform.OS === "web" && enabled ? { touchAction: "none" } as ViewStyle : {};
  return <View style={{ width, height, overflow: "hidden" }}>
    <Image accessibilityLabel="Trial proof" source={{ uri: props.uri }} resizeMode="stretch" style={{ width, height }} />
    <Marks marks={props.marks} width={width} height={height} />
    {preview ? <View pointerEvents="none" style={bounds}><Shape mark={preview} width={width} height={height} /></View> : null}
    <View pointerEvents={enabled ? "auto" : "none"} style={{ ...bounds, ...web }} accessibilityLabel="Mark up the trial proof"
      onStartShouldSetResponder={() => enabled}
      onResponderGrant={(event) => {
        const { pageX, pageY, locationX, locationY } = event.nativeEvent;
        origin.current = { pageX, pageY, x: locationX, y: locationY };
        const at = position(event);
        stroke.current = tool === "draw" ? { kind: "draw", color: props.color, points: [at] }
          : tool === "fill" ? { kind: "fill", color: props.color, start: at, end: at } : null;
      }}
      onResponderMove={update}
      onResponderRelease={(event) => finish(event, true)}
      onResponderTerminate={(event) => finish(event, false)}
      onResponderTerminationRequest={() => false} />
    {props.children}
  </View>;
}

/** Keep the grab offset when moving a pin on a scaled proof. Commit on release. */
export function PinHandle({ at, width, height, number, disabled, open, move }: {
  at: Point; width: number; height: number; number: number; disabled: boolean;
  open(): void; move(point: Point): void;
}) {
  const origin = useRef<{ x: number; y: number; at: Point } | null>(null);
  const [drag, setDrag] = useState<Point | null>(null);
  const point = drag ?? at;
  const update = (e: GestureResponderEvent) => {
    const start = origin.current;
    if (!start) return null;
    const dx = e.nativeEvent.pageX - start.x, dy = e.nativeEvent.pageY - start.y;
    if (Math.hypot(dx, dy) < 3) return null;
    return { x: clamp(start.at.x + dx / width), y: clamp(start.at.y + dy / height) };
  };
  const size = Math.max(22, width / 36);
  const keyboard = Platform.OS === "web" ? { onKeyDown: (event: React.KeyboardEvent) => {
    if (disabled) return;
    const step = event.shiftKey ? 10 : 1;
    switch (event.key) {
      case "ArrowLeft": move({ ...at, x: clamp(at.x - step / width) }); break;
      case "ArrowRight": move({ ...at, x: clamp(at.x + step / width) }); break;
      case "ArrowUp": move({ ...at, y: clamp(at.y - step / height) }); break;
      case "ArrowDown": move({ ...at, y: clamp(at.y + step / height) }); break;
      case "Enter": case " ": open(); break;
      default: return;
    }
    event.preventDefault();
  }} : {};
  return <View {...keyboard} accessible focusable={!disabled} accessibilityRole="button" accessibilityLabel={`Pin ${number}, drag to move`}
    onAccessibilityTap={open} onStartShouldSetResponder={() => !disabled}
    onResponderGrant={e => { origin.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, at }; }}
    onResponderMove={e => setDrag(update(e))} onResponderTerminationRequest={() => false}
    onResponderTerminate={() => { origin.current = null; setDrag(null); }}
    onResponderRelease={e => {
      const next = update(e);
      origin.current = null; setDrag(null);
      if (next) move(next); else open();
    }}
    style={{ position: "absolute", left: point.x * width - size / 2, top: point.y * height - size / 2,
      width: size, height: size, alignItems: "center", justifyContent: "center", borderRadius: size / 2,
      backgroundColor: "#ffd579", borderWidth: 1, borderColor: "#161616", touchAction: "none" } as ViewStyle}>
    <Text selectable={false} style={{ color: "#161616", fontSize: size * .57, fontWeight: "700" }}>{number}</Text>
  </View>;
}
