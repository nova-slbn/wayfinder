import { SaveState } from "./glyphs";
// The few marks the library leaf and the settings sheet are written with.
import React from "react";
import { Pressable, Text, View } from "react-native";
import { ink, type } from "./ink";
import { Squares as KitSquares, Verb as KitVerb, type VerbProps } from "./kit";

const L = ink.leaf;
export const head = { ...type.act, fontSize: 12, fontWeight: "600" as const, color: L.head, marginTop: 16, marginBottom: 2 };
export const body = { ...type.act, fontSize: 14, lineHeight: 20, color: L.text };
export const fact = { ...type.fact, fontSize: 11, color: L.quiet };
// The caret and the text are the field; no box is drawn around either.
export const FIELD = { borderWidth: 0, outlineStyle: "none", backgroundColor: "transparent", paddingHorizontal: 0 } as object;

export const Verb = (p: Omit<VerbProps, "plain">) => <KitVerb {...p} plain />;
/** Three still squares: accent for something unsaved, quiet for nothing to show. */
export function Squares({ label, unsaved }: { label: string; unsaved?: boolean }) {
  return unsaved ? <SaveState color={L.accent} label={label}/> : <KitSquares says={label} />;
}
/** A multi-line field tall enough for what it holds, within reason. */
export const tall = (text: string, wide = 38, line = 20, least = 44, most = 320) =>
  Math.max(least, Math.min(most, 8 + line * text.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / wide)), 0)));
