// A sheet of tracing paper over the work: lines, a region, or a movement,
// kept as normalized points with time and pressure.
import React, { useRef, useState } from "react";
import { Platform, View } from "react-native";
import { ink } from "./ink";
import { point, region, type Point } from "./canvas-draft";
import { Lifted } from "./canvas-slip";

type Touch = { nativeEvent: { clientX?: number; clientY?: number; locationX: number; locationY: number; pressure?: number; force?: number }; currentTarget?: { getBoundingClientRect?(): { left: number; top: number; width: number; height: number }; setPointerCapture?(id: number): void }; isPrimary?: boolean; button?: number; pointerId?: number };

/** `lifted` lays the sheet in the page's top layer, at a fixed place in the window. */
export function Trace({ paths, mode, add, style, lifted }: { paths: Point[][]; mode: string; add(path: Point[]): void; style: object; lifted?: boolean }) {
  const [size, measure] = useState({ width: 1, height: 1 });
  const [line, show] = useState<Point[]>([]);
  const stroke = useRef<Point[]>([]);
  const start = useRef(0);
  const read = (e: Touch): Point => {
    const n = e.nativeEvent,
      r = e.currentTarget?.getBoundingClientRect?.();
    return r && n.clientX !== undefined && n.clientY !== undefined
      ? point((n.clientX - r.left) / r.width, (n.clientY - r.top) / r.height, Date.now() - start.current, n.pressure ?? n.force ?? 0.5)
      : point(n.locationX / size.width, n.locationY / size.height, Date.now() - start.current, n.pressure ?? n.force ?? 0.5);
  };
  const begin = (e: Touch) => {
    start.current = Date.now();
    show((stroke.current = [read(e)]));
  };
  const move = (e: Touch) => {
    if (!stroke.current.length) return;
    const p = read(e);
    show((stroke.current = mode === "region" ? [stroke.current[0], p] : [...stroke.current, p]));
  };
  const cancel = () => show((stroke.current = []));
  const finish = (e: Touch) => {
    if (!stroke.current.length) return;
    move(e);
    const path = stroke.current;
    add(mode === "region" ? region(path[0], path[1]) : path);
    cancel();
  };
  const events =
    Platform.OS === "web"
      ? {
          onPointerDown: (e: Touch) => {
            if (e.isPrimary === false || e.button !== 0) return;
            e.currentTarget?.setPointerCapture?.(e.pointerId!);
            begin(e);
          },
          onPointerMove: (e: Touch) => e.isPrimary !== false && move(e),
          onPointerUp: (e: Touch) => e.isPrimary !== false && finish(e),
          onPointerCancel: cancel,
          onLostPointerCapture: cancel,
        }
      : { onStartShouldSetResponder: () => true, onResponderGrant: begin, onResponderMove: move, onResponderRelease: finish, onResponderTerminate: cancel };
  const shown = mode === "region" && line.length === 2 ? region(line[0], line[1]) : line;
  const Sheet = (lifted ? Lifted : View) as typeof View;
  return (
    <Sheet {...(events as object)} testID="trace" accessibilityLabel={"trace " + mode + " on the work"} onLayout={(e) => measure(e.nativeEvent.layout)} style={[{ touchAction: "none", cursor: "crosshair", overflow: "hidden", zIndex: 30 } as object, style]}>
      {[...paths, shown].map((path, k) =>
        path.map(([x, y, , force], i) => {
          const before = path[i - 1] ?? path[i];
          const dx = (x - before[0]) * size.width,
            dy = (y - before[1]) * size.height;
          const w = i ? Math.hypot(dx, dy) + 2 : 6,
            h = i ? 2 + force * 2 : 6;
          return <View pointerEvents="none" key={k + "-" + i} style={{ position: "absolute", width: w, height: h, left: x * size.width - dx / 2 - w / 2, top: y * size.height - dy / 2 - h / 2, backgroundColor: ink.leaf.accent, transform: [{ rotate: Math.atan2(dy, dx) + "rad" }] }} />;
        }),
      )}
    </Sheet>
  );
}
