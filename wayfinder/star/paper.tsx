// The folds share edges. A change in light carries each crease.
import React, { createElement } from "react";
import { Platform, View } from "react-native";
import { Icon } from "@getpaseo/plugin/client/ui";

// An older host has no icon to lend.
const HostIcon = Icon as typeof Icon | undefined;
import type { Scene, XY } from "./geometry";
import { Spiral } from "./spiral";
import { ink } from "./ink";

const path = (points: XY[]) => points.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ");
const NEEDLE = ["M0 -24 L8.2 0 L0 24 L-8.2 0 Z", "M-8.2 0 L8.2 0 L0 24 Z"];

export function Paper({ scene, width, height }: { scene: Scene; width: number; height: number }) {
  const { needle } = scene;
  const place = `translate(${needle.x.toFixed(1)} ${needle.y.toFixed(1)}) rotate(${needle.turn.toFixed(1)}) scale(${(needle.size / 24).toFixed(3)})`;
  if (Platform.OS === "web") {
    const e = createElement as (type: string, props: Record<string, unknown>, ...children: unknown[]) => React.ReactElement;
    return <>{e(
      "svg",
      { "data-star": "paper", width, height, viewBox: `0 0 ${width} ${height}`, "aria-hidden": true, style: { position: "absolute", left: 0, top: 0, pointerEvents: "none" } },
      scene.faces.map((f) =>
        e(
          "g",
          { key: f.id, "data-face": f.id },
          e("polygon", { points: path(f.points), fill: f.fill }),
        ),
      ),
      e("rect", { "data-face":"control",x:scene.control.x,y:scene.control.y,width:scene.control.w,height:scene.control.h,fill:"none" }),
    )}<Spiral scene={scene} width={width} height={height}/></>;
  }
  // A phone app draws vectors only through the host's own icon, so the whole sheet is handed to it
  // as one picture. An icon is square: it is cut to the window by the view around it.
  if (!HostIcon) return null;
  const side = Math.max(width, height);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}">` +
    scene.faces.map((f) => `<polygon points="${path(f.points)}" fill="${f.fill}"/>`).join("") +
    `<g transform="${place}"><path d="${NEEDLE[0]}" fill="#627fa7"/><path d="${NEEDLE[1]}" fill="#d47b68"/><circle r="4" fill="#e4e8f2"/></g></svg>`;
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, width, height, overflow: "hidden" }}>
      <HostIcon icon={{ svg }} size={side} color={ink.line} />
    </View>
  );
}
