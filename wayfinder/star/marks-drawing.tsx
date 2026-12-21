// Draw on a picture of the view in two inks, then keep it as one PNG.
import React, { createElement, useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { ink, type } from "./ink";
import { LIMITS } from "./marks-draft";
import { Lifted, Verb, page, type Dom } from "./canvas-slip";

const INKS = { coral: "#ff675b", mint: "#74ffdf" };
type Line = { color: string; width: number; points: [number, number][] };

/** Whether this host can hold a drawing at all. */
export const canDraw = () => !!page()?.createElement;

export function Drawing({ png, close, keep, failed }: { png: string; close(): void; keep(base64: string): void; failed(): void }) {
  const el = useRef<Dom>(null);
  const box = useRef<Dom>(null);
  /** The picture fills the space it is given and keeps its shape. */
  const fit = () => {
    const canvas = el.current,
      room = box.current;
    if (!canvas || !room?.clientWidth || !room.clientHeight || !image.current) return;
    const k = Math.min(room.clientWidth / canvas.width, room.clientHeight / canvas.height);
    canvas.style.width = canvas.width * k + "px";
    canvas.style.height = canvas.height * k + "px";
  };
  const image = useRef<Dom>(null);
  const lines = useRef<Line[]>([]);
  const active = useRef<number | null>(null);
  const [color, pick] = useState<keyof typeof INKS>("coral");
  const [count, setCount] = useState(0);
  const [drawing, setDrawing] = useState(false);
  const paint = () => {
    const canvas = el.current,
      c = canvas?.getContext("2d");
    if (!c || !image.current) return;
    c.drawImage(image.current, 0, 0);
    c.lineCap = c.lineJoin = "round";
    for (const line of lines.current) {
      if (!line.points.length) continue;
      c.beginPath();
      const [x, y] = line.points[0];
      c.moveTo(x, y);
      c.lineTo(x + 0.01, y + 0.01);
      for (const p of line.points) c.lineTo(p[0], p[1]);
      // A dark edge keeps either ink readable on any picture.
      c.strokeStyle = "#271c2cee";
      c.lineWidth = line.width + 2;
      c.stroke();
      c.strokeStyle = line.color;
      c.lineWidth = line.width;
      c.stroke();
    }
    setCount(lines.current.length);
    setDrawing(active.current !== null);
  };
  useEffect(() => {
    const picture = new (globalThis as Dom).Image();
    picture.onload = () => {
      if (!el.current) return;
      image.current = picture;
      el.current.width = picture.naturalWidth;
      el.current.height = picture.naturalHeight;
      fit();
      paint();
      el.current.dataset.ready = "true";
    };
    picture.onerror = failed;
    picture.src = png;
    const key = (e: Dom) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      e.preventDefault();
      close();
    };
    (globalThis as Dom).addEventListener("keydown", key, true);
    (globalThis as Dom).addEventListener("resize", fit);
    return () => {
      (globalThis as Dom).removeEventListener("keydown", key, true);
      (globalThis as Dom).removeEventListener("resize", fit);
    };
  }, [png]);
  const add = (e: Dom) => {
    const canvas = el.current,
      b = canvas.getBoundingClientRect();
    lines.current.at(-1)?.points.push([((e.clientX - b.left) * canvas.width) / b.width, ((e.clientY - b.top) * canvas.height) / b.height]);
    paint();
  };
  const events = {
    onPointerDown: (e: Dom) => {
      if (!image.current || active.current !== null || e.button !== 0) return;
      active.current = e.pointerId;
      el.current.setPointerCapture(e.pointerId);
      lines.current.push({ color: INKS[color], width: Math.max(2, (3 * el.current.width) / el.current.clientWidth), points: [] });
      add(e);
    },
    onPointerMove: (e: Dom) => active.current === e.pointerId && add(e),
    onPointerUp: (e: Dom) => {
      if (active.current !== e.pointerId) return;
      active.current = null;
      add(e);
    },
    onPointerCancel: (e: Dom) => {
      if (active.current !== e.pointerId) return;
      lines.current.pop();
      active.current = null;
      paint();
    },
  };
  const idle = !count || drawing;
  return (
    <Lifted role="dialog" aria-label="drawing" style={{ position: "fixed", left: 0, top: 0, right: 0, bottom: 0, zIndex: 60, backgroundColor: ink.ground, paddingHorizontal: 16, paddingVertical: 10 }}>
        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", columnGap: 18 }}>
          <Verb label="cancel drawing" onPress={close} />
          <View style={{ flex: 1 }} />
          <Text style={{ ...type.fact, fontSize: 11, color: ink.leaf.quiet }}>{"ink · " + color}</Text>
          <Verb label="coral" strong={color === "coral"} tone="#ff9288" onPress={() => pick("coral")} />
          <Verb label="mint" strong={color === "mint"} tone="#74ffdf" onPress={() => pick("mint")} />
          <Verb glyph="undo" label="undo" disabled={idle} onPress={() => { lines.current.pop(); paint(); }} />
          <Verb
            label="keep drawing"
            tone={ink.leaf.accent}
            disabled={idle}
            onPress={() => {
              const out = el.current.toDataURL("image/png");
              if (out.length < LIMITS.picture) keep(out.slice(22));
              else failed();
            }}
          />
        </View>
        <View ref={box} style={{ flex: 1, minHeight: 0, alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
          {createElement("canvas", { ref: el, "aria-label": "Draw on this view", ...events, style: { display: "block", cursor: "crosshair", touchAction: "none" } })}
        </View>
    </Lifted>
  );
}
