import { Notice } from "./notice";
import React, { useState, useRef, useEffect } from "react";
import { TextInput, View, Text, type GestureResponderEvent } from "react-native";
import { clampToRange, stepBy, stepRange, stepperValue } from "../shared/logic/fieldLogic";
import { finiteNumber, isBinding, optionalText, type Props } from "../shared/logic/values";
import { useUiRuntime } from "./runtime";
import { Ink } from "./ink";
import { ErrorLine } from "./node-renderer";
import { numericEvents, trackStyle } from "./web";

export function NumberField({ props, slider = false }: { props: Props; slider?: boolean }) {
  const { theme, setValue } = useUiRuntime();
  const [width, setWidth] = useState(0);
  const [draft, edit] = useState<string | null>(null);
  const [invalid, flag] = useState(false);
  const [down, press] = useState(false);
  const input = useRef<TextInput>(null);
  useEffect(() =>
    numericEvents(input.current, nudge, () => {
      flag(false);
      edit(null);
    }),
  );
  if (!isBinding(props.value)) return <ErrorLine message="Expected a number binding" />;
  const { name, value } = props.value;
  const range = stepRange(
    slider ? (finiteNumber(props.min) ?? 0) : props.min,
    slider ? (finiteNumber(props.max) ?? 100) : props.max,
    props.step,
  );
  const current = stepperValue(value, range);
  const label = optionalText(props.label);
  const min = range.min ?? 0,
    max = range.max ?? 100;
  const c = theme.colors;
  const ref = finiteNumber(props.reference);
  const anchor =
    slider && ref !== null && min <= ref && ref <= max && max > min ? (100 * (ref - min)) / (max - min) : null;
  function set(next: number) {
    flag(false);
    edit(null);
    setValue(name, next);
  }
  function nudge(delta: number) {
    set(stepBy(current, delta, range));
  }
  function commit() {
    if (draft === null) return;
    const n = Number(draft);
    if (!draft.trim() || !Number.isFinite(n) || n !== clampToRange(n, range)) {
      flag(true);
      return;
    }
    set(n);
  }
  const field = (
    <TextInput
      accessibilityLabel={label ?? name}
      keyboardType="numbers-and-punctuation"
      selectTextOnFocus
      value={draft ?? String(current)}
      onChangeText={(v) => {
        flag(false);
        edit(v);
      }}
      onFocus={() => edit(String(current))}
      onBlur={commit}
      onSubmitEditing={commit}
      ref={input}
      style={{
        color: invalid ? c.statusDanger : draft !== null ? c.accent : c.foreground,
        fontSize: 18,
        fontWeight: "600",
        width: Math.max(65, String(draft ?? current).length * 13 + 14),
        fontVariant: ["tabular-nums"],
        textAlign: "center",
        minWidth: 56,
        minHeight: 44,
        flexShrink: 1,
        paddingHorizontal: 3,
      }}
    />
  );
  const less = (
    <Ink
      theme={theme}
      label="−"
      name={"decrease " + (label ?? name)}
      disabled={current === range.min}
      onPress={() => nudge(-1)}
    />
  );
  const more = (
    <Ink
      theme={theme}
      label="+"
      name={"increase " + (label ?? name)}
      disabled={current === range.max}
      onPress={() => nudge(1)}
    />
  );
  function move(e: GestureResponderEvent) {
    const x = e.nativeEvent.locationX;
    if (!width || !Number.isFinite(x)) return;
    const fraction = Math.max(0, Math.min(1, x / width));
    set(fraction === 1 ? max : stepBy(min, Math.round((fraction * (max - min)) / range.step), range));
  }
  const pct = max > min ? ((current - min) * 100) / (max - min) : 0;
  return (
    <View>
      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap" }}>
        <Text style={{ flexGrow: 1, flexShrink: 1, color: c.foreground, fontSize: 15 }}>{label}</Text>
        {anchor !== null && (
          <Ink theme={theme} label={"return to " + ref} disabled={current === ref} onPress={() => set(ref!)} />
        )}
        {!slider && less}
        {field}
        {!slider && more}
      </View>
      {slider && (
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          {less}
          <View
            style={{ flex: 1, height: 50, justifyContent: "center", ...trackStyle() }}
            accessible
            aria-valuemin={min}
            aria-valuemax={max}
            aria-valuenow={current}
            accessibilityRole="adjustable"
            accessibilityLabel={label ?? name}
            accessibilityValue={{ min, max, now: current }}
            accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
            onAccessibilityAction={(e) => nudge(e.nativeEvent.actionName === "increment" ? 1 : -1)}
            onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
            onStartShouldSetResponder={() => true}
            onResponderGrant={(e) => {
              press(true);
              move(e);
            }}
            onResponderMove={move}
            onResponderRelease={() => press(false)}
            onResponderTerminate={() => press(false)}
          >
            <View pointerEvents="none" style={{ height: 3, backgroundColor: c.border }}>
              <View
                style={{
                  height: 3,
                  left: ((anchor === null ? 0 : Math.min(pct, anchor)) + "%") as `${number}%`,
                  width: (Math.abs(pct - (anchor ?? 0)) + "%") as `${number}%`,
                  backgroundColor: c.accent,
                }}
              />
              {anchor !== null && (
                <View
                  style={{
                    position: "absolute",
                    top: -5,
                    left: (anchor + "%") as `${number}%`,
                    height: 13,
                    width: 2,
                    backgroundColor: c.foregroundMuted,
                  }}
                />
              )}
              <View
                style={{
                  position: "absolute",
                  left: (pct + "%") as `${number}%`,
                  marginLeft: -5,
                  top: -4,
                  width: 11,
                  height: 11,
                  borderRadius: 6,
                  backgroundColor: down ? c.foreground : c.accent,
                }}
              />
            </View>
          </View>
          {more}
        </View>
      )}
      {slider && (
        <View style={{ flexDirection: "row", justifyContent: "space-between", marginHorizontal: 44 }}>
          {[min, max].map((v, i) => (
            <Text key={i} style={{ fontSize: 12, color: c.foregroundMuted }}>
              {v}
            </Text>
          ))}
        </View>
      )}
      {invalid && (
        <Notice theme={theme} message={"I kept " +
            current +
            ".\nThe entry is outside the numeric range.\nEnter a number" +
            (range.min === null ? "" : " from " + range.min) +
            (range.max === null ? "" : " up to " + range.max) +
            ".\ngenui-number"}/>
      )}
    </View>
  );
}
