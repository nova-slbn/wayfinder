// A `ui` sketch on the star's floor. The component library draws every part,
// in the star's inks; nothing it sends leaves the room.
import React, { useCallback } from "react";
import { Platform, View, useWindowDimensions } from "react-native";
import type { PluginTheme } from "@getpaseo/plugin";
import { useToast } from "@getpaseo/plugin/client/ui";
import { UiBlock } from "./conversation-ui";
import { ink } from "./ink";

export { Notice, Verb } from "./sketches-words";

const L = ink.leaf;
/** The library's colour roles, answered from the star's palette. */
export const STAR: PluginTheme = {
  colors: { surface0: "#0f151b", surface1: ink.ground, surface2: "#222a3c", border: "#2c3654", foreground: L.text, foregroundMuted: L.quiet, accent: L.accent, accentForeground: ink.ground, statusSuccess: L.works, statusWarning: L.open, statusDanger: L.accent },
};

/**
 * One `ui` sketch on the floor. Its values live only while it is mounted, as
 * they did in the earlier room, and a send is announced, never delivered.
 */
export function UiSketch({ source, agentId, fragment, receiving, stateKey }: { source: string; agentId?: string; fragment?: boolean; /** Still arriving: what has compiled is drawn and cannot be pressed yet. */ receiving?: boolean; /** Where its values are kept; a room that restarts a sketch names a new one. */ stateKey?: string }) {
  const toast = useToast();
  const { width } = useWindowDimensions();
  const send = useCallback(async (text: string) => void toast.show("Would send " + text, { variant: "info" }), [toast]);
  return (
    <View style={{ padding: 20 }}>
      <UiBlock rehearse footer={false} code={source} complete={!receiving} stopped={fragment} stateKey={stateKey ?? "paseo.genui.playground:star:" + (receiving ? "receiving" : source.length)} scope={agentId ? { agentId } : "gallery"} send={send} openFile={null} playAudio={null} theme={STAR} compact={width < 650} platform={Platform.OS === "android" ? "android" : Platform.OS === "ios" ? "ios" : "web"} />
    </View>
  );
}
