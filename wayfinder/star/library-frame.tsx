// A saved app sample, alive in its own sandbox the way a sketch is.
import React, { createElement, useCallback, useEffect, useMemo, useRef } from "react";
import { Platform, ScrollView, Text, View } from "react-native";
import { runtimePrefix } from "../../shared/runtime";
import { checkpoint, resumeScript, sketchKey } from "../../shared/logic/preview";
import { floorScript } from "./sketches-stage";
import { compileStreaming } from "../../shared/core";
import { ink, type } from "./ink";
import { Framed } from "./kit";
import { NOTICE } from "./sketches-studio";
import { UiSketch } from "./sketches-ui";
import { Notice } from "./sketches-words";

const DARK = "#0f151b";

export function Live({ title, source, scope, shown }: { title: string; source: string; scope: string; shown: boolean }) {
  const key = sketchKey(scope, source);
  const page = useMemo(() => floorScript + resumeScript(key) + runtimePrefix(source) + source, [key]);
  return (
    <View style={{ display: shown ? "flex" : "none", flex: 1, backgroundColor: DARK }}>
      <Framed html={page} title={title} testID="wayfinder-star-library" ground={DARK} onMessage={(data) => checkpoint(key, data)} />
    </View>
  );
}

/**
 * `ui` source, drawn by the same renderer a conversation uses. While what is
 * typed does not compile, the last source that did stays drawn under the
 * renderer's own notice, so a half-typed line never empties the floor.
 */
export function Drawn({ label, source, stateKey, shown = true }: { label: string; source: string; stateKey: string; shown?: boolean }) {
  const good = useRef<string | undefined>(undefined);
  const result = useMemo(() => compileStreaming(source), [source]);
  if (result.complete) good.current = source;
  const held = !result.complete && good.current !== undefined;
  return (
    <ScrollView accessibilityLabel={label} style={{ display: shown ? "flex" : "none", flex: 1, backgroundColor: DARK }}>
      {held && (
        <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>
          <Notice message={NOTICE.spec}>
            {result.diagnostics.map((d, i) => (
              <Text key={i} selectable style={{ ...type.fact, fontSize: 12, lineHeight: 18, color: ink.leaf.text }}>
                {d.line}:{d.column} {d.message}
              </Text>
            ))}
          </Notice>
        </View>
      )}
      <UiSketch source={held ? good.current! : source} stateKey={stateKey} />
    </ScrollView>
  );
}

/** A note reads as prose; source reads in the exact face. */
export function Reading({ text, prose, label }: { text: string; prose: boolean; label: string }) {
  return (
    <ScrollView accessibilityLabel={label} style={{ flex: 1, backgroundColor: DARK }} contentContainerStyle={{ padding: 20 }}>
      <Text selectable style={prose ? { ...type.name, fontSize: 19, lineHeight: 27, color: "#e9edff" } : { ...type.fact, fontSize: 12, lineHeight: 18, color: "#e9edff" }}>
        {text}
      </Text>
    </ScrollView>
  );
}
