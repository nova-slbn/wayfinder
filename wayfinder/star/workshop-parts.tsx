// The few marks the workshop leaf is written with: a verb, a heading, a
// message, still squares for nothing, accent squares for unsent.
import React, { useEffect, useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { ink, type } from "./ink";
import { parts } from "./workshop-words";
import { Verb as KitVerb, type VerbProps, FLOOR_INKS, Squares, room } from "./kit";

export const L = ink.leaf;
export const head = { ...type.act, fontSize: 13, letterSpacing: .48, fontWeight: "600" as const, color: L.head, marginTop: 16, marginBottom: 2 };
export const projectHead = { ...head, fontSize: 16, lineHeight: 21, marginTop: 0 };
export const trialGap = 32;
export const body = { ...type.act, fontSize: 15, lineHeight: 21, color: L.text };
export const fact = { ...type.fact, fontSize: 12, color: L.quiet };
// The caret and the text are the field; no box is drawn around either.
export const FIELD = { borderWidth: 0, outlineStyle: "none", backgroundColor: "transparent", paddingHorizontal: 0 } as object;
export const written = { ...type.name, fontSize: 17, lineHeight: 23, color: L.text, minHeight: 46, paddingVertical: 4, ...FIELD };

/**
 * The unseen heavier copy of a word that holds its room. Its letters are joined by a mark of no
 * width, so the copy is laid out like the word but is never found or read as the word itself.
 */
export { room, useKeyFocus } from "./kit";
/** A word that acts. On the pale floor it takes the floor's inks. */
export const Verb = ({ floor, ...p }: VerbProps & { floor?: boolean }) => <KitVerb {...p} {...(floor ? { inks: FLOOR_INKS, face: { ...type.act, fontSize: 13 } } : {})} />;
/** The name of a work in a row that can be pressed. Focus weighs it down without widening it. */
export const Name = ({ children, focused, color, size = 17, lines }: { children: string; focused?: boolean; color: string; size?: number; lines?: number }) => {
  const face = { ...type.name, fontSize: size };
  return (
    <View style={{ flexShrink: 1, minWidth: 0 }}>
      <Text aria-hidden numberOfLines={lines} style={{ ...face, fontWeight: "700", opacity: 0 }}>{room(children)}</Text>
      <Text numberOfLines={lines} style={{ ...face, position: "absolute", left: 0, right: 0, top: 0, fontWeight: focused ? "700" : "400", color }}>{children}</Text>
    </View>
  );
};
export const Row = ({ children, gap = 18 }: { children: ReactNode; gap?: number }) => <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: gap }}>{children}</View>;
export { Unsent } from "./kit";
/** Nothing here, or nothing yet. The sentence is for a reader who cannot see the squares. */
export const Still = Squares;
/** A message the host or the workshop wrote: each observation on its own line, the code last and alone. */
export function Said({ text, children, tone = L.open }: { text: string; children?: ReactNode; tone?: string }) {
  const { lines, code } = parts(text);
  return (
    <View accessibilityRole="alert" style={{ marginTop: 6 }}>
      {lines.map((line, i) => (
        <Text key={i} selectable style={{ ...body, color: i === 0 && lines.length > 1 ? tone : L.text, fontWeight: i === 0 && lines.length > 1 ? "600" : "400" }}>
          {line}
        </Text>
      ))}
      {children}
      {!!code && <Text selectable style={fact}>{code}</Text>}
    </View>
  );
}
