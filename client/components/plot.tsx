import React, { useState } from "react";
import { Text, View, type GestureResponderEvent } from "react-native";
import { stackSeries, numericValue } from "../../shared/logic/chartMath";
import { toneColor, useUiRuntime } from "../runtime";
import { Ink } from "../ink";
import { trackStyle } from "../web";
import type { Tone } from "../../shared/logic/values";

type Series = { name: string; tone: Tone; values: (number | null)[] };
type Point = { x: number; y: number };
function join(a: Point, b: Point, color: string, key: number) {
  const width = Math.hypot(b.x - a.x, b.y - a.y);
  return (
    <View
      key={"line" + key}
      style={{
        position: "absolute",
        width,
        height: 2,
        left: (a.x + b.x - width) / 2,
        top: (a.y + b.y) / 2 - 1,
        backgroundColor: color,
        transform: [{ rotate: Math.atan2(b.y - a.y, b.x - a.x) + "rad" }],
      }}
    />
  );
}

// Keep a common scale as the reader sweeps. The readout uses source values,
// including missing samples. A discontinuity never becomes a connecting line.
export function Plot({
  labels,
  series,
  format,
  kind,
  stacked,
}: {
  labels: string[];
  series: Series[];
  format: (v: number) => string;
  kind: string;
  stacked: boolean;
}) {
  const { theme } = useUiRuntime();
  const [width, measure] = useState(0);
  const [selected, pick] = useState<number>();
  const [open, expand] = useState(false);
  const active = Math.min(selected ?? labels.length - 1, labels.length - 1);
  const c = theme.colors;
  const xs = labels.map((s, i) => (kind === "scatter" ? numericValue(s) : i));
  const valid = xs.filter((v): v is number => v !== null);
  const first = Math.min(...valid),
    last = Math.max(...valid);
  const cells = stacked
    ? stackSeries(series.map((s) => s.values))
    : series.map((s) => s.values.map((v) => (v === null ? null : { from: 0, to: v })));
  const points = cells.flatMap((row) => row.flatMap((seg) => (seg ? [seg.from, seg.to] : [])));
  const max = Math.max(0, ...points),
    min = Math.min(0, ...points);
  const x = (n: number) => (first === last ? width / 2 : 10 + ((n - first) / (last - first)) * (width - 20));
  const y = (n: number) => 144 - (132 * (n - min)) / (max - min || 1);
  function move(e: GestureResponderEvent) {
    const at = e.nativeEvent.locationX;
    let distance = Infinity;
    xs.forEach((v, i) => {
      if (v !== null && Math.abs(x(v) - at) < distance) {
        distance = Math.abs(x(v) - at);
        pick(i);
      }
    });
  }
  const show = (i: number) => (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, alignItems: "baseline" }}>
      {series.map((s, k) => {
        const v = s.values[i];
        return (
          <Text
            key={k}
            style={{ color: toneColor(theme, s.tone), fontSize: 15, fontVariant: ["tabular-nums"] }}
          >
            {s.name + "  " + (v == null ? "—" : format(v))}
          </Text>
        );
      })}
    </View>
  );
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Ink theme={theme} label="previous" disabled={!active} onPress={() => pick(active - 1)} />
        <Text
          accessibilityLiveRegion="polite"
          style={{ flex: 1, textAlign: "center", color: c.foreground, fontSize: 18, fontWeight: "600" }}
        >
          {labels[active]}
        </Text>
        <Ink
          theme={theme}
          label="next"
          disabled={active >= labels.length - 1}
          onPress={() => pick(active + 1)}
        />
      </View>
      {show(active)}
      <View
        style={{ height: 158, ...trackStyle() }}
        onLayout={(e) => measure(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onResponderGrant={move}
        onResponderMove={move}
      >
        {width > 20 && (
          <View pointerEvents="none">
            <View
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                top: y(0),
                height: 1,
                backgroundColor: c.border,
              }}
            />
            {cells.map((row, k) => {
              const color = toneColor(theme, series[k]!.tone);
              let previous: Point | null = null;
              return (
                <React.Fragment key={k}>
                  {xs.map((n, i) => {
                    const seg = row[i];
                    if (n === null || !seg) {
                      previous = null;
                      return null;
                    }
                    const p = { x: x(n), y: y(seg.to) };
                    const r = i === active ? 6 : kind === "scatter" ? 3 : 2;
                    const start = previous;
                    previous = p;
                    return (
                      <React.Fragment key={i}>
                        {kind === "area" && (
                          <View
                            style={{
                              position: "absolute",
                              left: p.x - 2,
                              top: Math.min(y(seg.from), p.y),
                              height: Math.abs(y(seg.from) - p.y),
                              width: 4,
                              backgroundColor: color,
                              opacity: 0.4,
                            }}
                          />
                        )}
                        {kind !== "scatter" && start && join(start, p, color, i)}
                        <View
                          style={{
                            position: "absolute",
                            backgroundColor: color,
                            left: p.x - r,
                            top: p.y - r,
                            width: 2 * r,
                            height: 2 * r,
                            borderRadius: r,
                          }}
                        />
                      </React.Fragment>
                    );
                  })}
                </React.Fragment>
              );
            })}
          </View>
        )}
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Text style={{ flexShrink: 1, color: c.foregroundMuted }}>
          {kind === "scatter" ? first : labels[0]}
        </Text>
        <Ink
          theme={theme}
          label={open ? "hide values" : "all values"}
          expanded={open}
          onPress={() => expand(!open)}
        />
        <Text style={{ flexShrink: 1, color: c.foregroundMuted }}>
          {kind === "scatter" ? last : labels.at(-1)}
        </Text>
      </View>
      {open &&
        labels.map((name, i) => (
          <View key={i} style={{ gap: 2 }}>
            <Text selectable style={{ color: c.foreground }}>
              {name}
            </Text>
            {show(i)}
          </View>
        ))}
    </View>
  );
}
