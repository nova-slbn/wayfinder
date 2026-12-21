// What the component library says when something stopped: a heading, its
// observations, and the stable code alone on the last line. Host colours.
import React, { useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import type { PluginTheme } from "@getpaseo/plugin";
import { Ink } from "./ink";

export function Notice({
  theme,
  message,
  children,
}: {
  theme: PluginTheme;
  message: string;
  children?: ReactNode;
}) {
  const parts = message.split(/\n+/).filter(Boolean);
  const code = parts.pop();
  const heading = parts.shift();
  const color = theme.colors.foreground;
  return (
    <View accessibilityRole="alert" style={{ gap: 6, paddingVertical: 6 }}>
      <Text
        selectable
        style={{ color, fontSize: 23, lineHeight: 29, fontWeight: "500" }}
      >
        {heading}
      </Text>
      {parts.map((p, i) => (
        <Text
          key={i}
          selectable
          style={{ color, fontSize: 16, lineHeight: 23 }}
        >
          {p}
        </Text>
      ))}
      {children}
      <Text
        selectable
        style={{
          color: theme.colors.foregroundMuted,
          fontSize: 13,
          fontFamily: "monospace",
        }}
      >
        {code}
      </Text>
    </View>
  );
}

export function EndPreview({
  theme,
  message,
  action,
  lines,
  open,
}: {
  theme: PluginTheme;
  message: string;
  action: string;
  lines: string[];
  open?: () => void;
}) {
  const [visible, toggle] = useState(false);
  return (
    <Notice theme={theme} message={message}>
      {visible &&
        lines.map((line, i) => (
          <Text
            key={i}
            selectable
            style={{
              color: theme.colors.foreground,
              fontFamily: "monospace",
              fontSize: 14,
              lineHeight: 20,
            }}
          >
            {line}
          </Text>
        ))}
      {!!lines.length && (
        <Ink
          theme={theme}
          label={visible ? "hide preview" : action}
          expanded={visible}
          onPress={() => toggle(!visible)}
        />
      )}
      {visible && open && (
        <Ink theme={theme} label="open last line" onPress={open} />
      )}
    </Notice>
  );
}
