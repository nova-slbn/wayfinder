// The few marks a world's reading is set in: a verb, a heading that folds
// what is under it, a choice, a message and the still squares.
import React, { useEffect, useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { ink, type } from "./ink";
import { Squares, Verb as KitVerb, type VerbProps } from "./kit";

export const L = ink.leaf;
export const head = { ...type.act, fontSize: 12, fontWeight: "600" as const, color: L.head };
export const body = { ...type.act, fontSize: 14, lineHeight: 20, color: L.text };
export const fact = { ...type.fact, fontSize: 11, lineHeight: 16, color: L.quiet };
// The caret and the text are the field; no box is drawn around either.
export const FIELD = { borderWidth: 0, outlineStyle: "none", backgroundColor: "transparent", paddingHorizontal: 0 } as object;
export const field = { ...type.name, fontSize: 17, lineHeight: 23, color: L.text, minHeight: 34, paddingVertical: 4, ...FIELD };
export const row = { flexDirection: "row" as const, flexWrap: "wrap" as const, columnGap: 16, alignItems: "baseline" as const };

type Press = { pressed: boolean; hovered?: boolean };
/** Keyboard focus, forgotten when the control is switched off under it (no blur arrives then). */
function useFocus(disabled?: boolean) {
  const [focused, set] = useState(false);
  useEffect(() => {
    if (disabled) set(false);
  }, [disabled]);
  return { focused, on: { onFocus: () => set(true), onBlur: () => set(false) } };
}

export const Verb = ({ says, ...p }: VerbProps & { says?: string }) => <KitVerb {...p} name={says} />;

/** A yes-or-no setting: the words say which, the ink agrees. */
export function Check({ label, on, onPress, disabled }: { label: string; on: boolean; onPress(): void; disabled?: boolean }) {
  const { focused, on: focus } = useFocus(disabled);
  return (
    <Pressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked: on, disabled: !!disabled }} disabled={disabled} onPress={onPress} {...focus} style={{ ...row, columnGap: 10, minHeight: 30, alignItems: "center" }}>
      {({ pressed }: Press) => (
        <>
          <Text style={{ ...type.act, flexShrink: 1, fontSize: 14, fontWeight: on || focused ? "700" : "400", color: pressed ? "#ffffff" : on ? L.accent : L.text }}>{label}</Text>
          <Text style={{ ...fact, color: on ? L.accent : L.quiet }}>{on ? "yes" : "no"}</Text>
        </>
      )}
    </Pressable>
  );
}

/** A short coloured heading. Given onPress it folds what is under it. */
export function Head({ word, note, open, onPress, first }: { word: string; note?: string; open?: boolean; onPress?(): void; first?: boolean }) {
  const top = first ? 0 : 14;
  const { focused, on } = useFocus();
  if (!onPress)
    return (
      <View style={{ ...row, columnGap: 10, marginTop: top + 6, marginBottom: 2 }}>
        <Text accessibilityRole="header" style={head}>{word}</Text>
        {!!note && <Text style={{ ...fact, flexShrink: 1 }}>{note}</Text>}
      </View>
    );
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={word} accessibilityState={{ expanded: !!open }} onPress={onPress} {...on} style={{ ...row, columnGap: 10, alignItems: "center", minHeight: 30, marginTop: top }}>
      {({ pressed }: Press) => (
        <>
          <Text style={{ ...head, fontWeight: open || focused ? "700" : "600", color: pressed ? "#ffffff" : L.head }}>{word}</Text>
          <Text style={{ ...fact, flexShrink: 1 }}>{note || (open ? "" : "closed")}</Text>
        </>
      )}
    </Pressable>
  );
}

const CODE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/;
/** A message as its source wrote it; a closing code stands alone in fact type. */
export function Says({ text, alert, tone }: { text: string; alert?: boolean; tone?: string }) {
  const lines = text.split("\n");
  const code = lines.length > 1 && CODE.test(lines[lines.length - 1]) ? lines.pop() : undefined;
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  return (
    <View accessibilityRole={alert ? "alert" : undefined} style={{ marginVertical: 2 }}>
      <Text selectable style={{ ...body, color: tone ?? L.text }}>{lines.join("\n")}</Text>
      {!!code && <Text selectable style={fact}>{code}</Text>}
    </View>
  );
}

export const Still = Squares;

export const Group = ({ children }: { children: ReactNode }) => <View style={row}>{children}</View>;
