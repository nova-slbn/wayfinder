import type { PluginTheme } from "@getpaseo/plugin";
import React, { useState } from "react";
import { Pressable, Text, View, type PressableProps } from "react-native";

type InkProps = {
  theme: PluginTheme;
  label: string;
  onPress(): void;
  selected?: boolean;
  stableWeight?: boolean;
  disabled?: boolean;
  role?: PressableProps["accessibilityRole"];
  color?: string;
  name?: string;
  primary?: boolean;
  expanded?: boolean;
  prefix?: React.ReactNode;
};

// Allocation stays the same as the ink changes. Host theme owns contrast.
export function Ink({
  theme,
  label,
  onPress,
  selected,
  stableWeight,
  disabled,
  role = "button",
  color,
  name,
  primary,
  expanded,
  prefix,
}: InkProps) {
  const [focus, setFocus] = useState(false);
  const [over, setOver] = useState(false);
  const c = theme.colors;
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={name ?? label}
      aria-selected={role === "tab" ? selected : undefined}
      aria-pressed={role === "button" ? selected : undefined}
      aria-expanded={expanded}
      accessibilityState={{ selected, disabled, expanded }}
      disabled={disabled}
      onFocus={() => setFocus(true)}
      onBlur={() => setFocus(false)}
      onHoverIn={() => setOver(true)}
      onHoverOut={() => setOver(false)}
      onPress={onPress}
      style={{
        outlineWidth: 0,
        minHeight: 44,
        minWidth: 44,
        maxWidth: "100%",
        justifyContent: "center",
        alignItems: "center",
        paddingHorizontal: 5,
        opacity: disabled && !selected ? 0.58 : 1,
      }}
    >
      {({ pressed }) => (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
          {prefix}
          <Text
            style={{
              flexShrink: 1,
              fontSize: 15,
              lineHeight: 21,
              color:
                pressed || (stableWeight && focus)
                  ? c.foreground
                  : over && (selected || primary)
                    ? c.foreground
                    : focus || over || selected || primary
                      ? c.accent
                      : (color ?? c.foregroundMuted),
              fontStyle: "normal",
              fontWeight: stableWeight
                ? "600"
                : focus
                  ? "900"
                  : selected || primary
                    ? "700"
                    : "500",
            }}
          >
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}
export function Actions({ children }: { children: React.ReactNode }) {
  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        columnGap: 8,
      }}
    >
      {children}
    </View>
  );
}
export function Waiting({
  theme,
  label,
}: {
  theme: PluginTheme;
  label: string;
}) {
  return (
    <View
      accessible
      accessibilityLabel={label}
      accessibilityRole="progressbar"
      style={{ flexDirection: "row", gap: 5, paddingVertical: 17 }}
    >
      {[0, 1, 2].map((i) => (
        <View
          key={i}
          style={{
            width: 6,
            height: 6,
            backgroundColor: theme.colors.foregroundMuted,
          }}
        />
      ))}
    </View>
  );
}
