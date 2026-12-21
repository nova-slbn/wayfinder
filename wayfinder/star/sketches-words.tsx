// The words the sketches point is written in: a verb, and the notice a person
// reads when something stopped. Both sit on the star's dark paper.
import React, { type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { ink, type } from "./ink";
import { parts } from "./sketches-studio";
import { Verb as KitVerb, type VerbProps } from "./kit";

const L = ink.leaf;
export const body = { ...type.act, fontSize: 14, lineHeight: 20, color: L.text };
export const fact = { ...type.fact, fontSize: 11, lineHeight: 16, color: L.quiet };

export { Notice } from "./kit";
/** A verb. Its heavier weight is already allowed for, so focus and selection never move its neighbours. */
export function Verb({ quiet = L.quiet, plain = L.text, lit = "#ffffff", ...p }: Omit<VerbProps, "plain" | "inks"> & { quiet?: string; plain?: string; lit?: string }) {
  return <KitVerb {...p} plain inks={{ text: plain, quiet, accent: L.accent, lit }} />;
}
