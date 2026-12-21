// The few parts every point of the star is made of. One definition each, so a
// verb, a notice or an empty list looks and behaves the same wherever it stands.
import React, { createElement, forwardRef, useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { HtmlFrame as HostFrame } from "@getpaseo/plugin/client/ui";
import { ink, type } from "./ink";
import { Glyph, Help, SaveState } from "./glyphs";

/** A word that never breaks inside itself, for the hidden copy that reserves a verb's bold width. */
export const room = (word: string) => word.split(" ").map((w) => [...w].join("⁠")).join(" ");

/**
 * Whether the keyboard is on a verb. A press with a pointer is not keyboard focus, and a verb that
 * is switched off while it holds focus never hears it leave, so both are let go here.
 */
export function useKeyFocus(disabled: boolean) {
  const [held, hold] = useState(false);
  useEffect(() => {
    if (disabled) hold(false);
  }, [disabled]);
  return {
    held: held && !disabled,
    on(e: unknown) {
      const node = (e as { target?: { matches?(selector: string): boolean } } | undefined)?.target;
      let keys = true;
      try {
        keys = node?.matches?.(":focus-visible") ?? true;
      } catch {
        /* a host without the selector shows focus for every kind of focus */
      }
      hold(keys);
    },
    off: () => hold(false),
  };
}

export type Inks = { text: string; quiet: string; accent: string; lit: string };
export const LEAF_INKS: Inks = { text: ink.leaf.text, quiet: ink.leaf.quiet, accent: ink.leaf.accent, lit: "#ffffff" };
export const FLOOR_INKS: Inks = { text: ink.floor.text, quiet: ink.floor.quiet, accent: ink.floor.accent, lit: "#000000" };

export type VerbProps = {
  label: string;
  /** What is shown, when it differs from what the verb is called. */
  caption?: string;
  glyph?: "undo" | "help" | "saved";
  /** What a screen reader calls it, when the label alone is not enough. */
  name?: string;
  onPress(): void;
  /** Chosen or on. Shown by weight and, unless `plain`, the accent. */
  strong?: boolean;
  tone?: string;
  disabled?: boolean;
  /** For a verb that unfolds something. */
  expanded?: boolean;
  role?: "button" | "checkbox";
  inks?: Inks;
  face?: object;
  /** Strong changes weight only. */
  plain?: boolean;
  /** A chosen verb keeps its ink even while it cannot be pressed. */
  held?: boolean;
  at?: Ref<View>;
};

/**
 * A short lowercase word that does something. No box, border or fill: contact changes its ink,
 * keyboard focus and a chosen state change its weight, and the heavier word's width is kept
 * free so neither ever moves a neighbour.
 */
export function Verb({ label, caption, glyph, name, onPress, strong, tone, disabled, expanded, role = "button", inks = LEAF_INKS, face = { ...type.act, fontSize: 15 }, plain, held, at }: VerbProps) {
  const focus = useKeyFocus(!!disabled);
  const off = !!disabled && !(held && strong);
  const shown = caption ?? label;
  return (
    <Pressable
      ref={at}
      onFocus={focus.on}
      onBlur={focus.off}
      accessibilityRole={role}
      accessibilityLabel={name ?? label}
      accessibilityState={{ disabled: !!disabled, ...(role === "checkbox" ? { checked: !!strong } : { selected: !!strong }), ...(expanded === undefined ? {} : { expanded }) }}
      // The web host reads the aria props; the state above is for native readers.
      {...(expanded !== undefined ? { "aria-expanded": expanded } : role === "button" && strong !== undefined ? { "aria-pressed": strong } : {})}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      style={{ minHeight: 30, justifyContent: "center" }}
    >
      {({ pressed, hovered }: { pressed: boolean; hovered?:boolean }) => glyph && Platform.OS === "web" ? (
        <View style={{ minWidth: 32, alignItems: "center", opacity: off ? 0.6 : 1 }}>
          {glyph === "help" ? <Help open={!!expanded} color={pressed || focus.held || hovered ? inks.lit : inks.accent}/> :
          <Glyph kind={glyph} color={pressed || hovered || focus.held ? inks.lit : off ? inks.quiet : tone ?? inks.text} />}
        </View>
      ) : (
        <View>
          <Text aria-hidden numberOfLines={1} style={{ ...face, fontWeight: "700", opacity: 0 }}>{room(shown)}</Text>
          <Text numberOfLines={1} style={{ ...face, position: "absolute", left: 0, right: 0, top: 0, fontWeight: strong || focus.held ? "700" : "400", color: off ? inks.quiet : pressed ? inks.lit : (tone ?? (strong && !plain ? inks.accent : inks.text)), opacity: off ? 0.6 : 1 }}>{shown}</Text>
        </View>
      )}
    </Pressable>
  );
}

/** A message a person reads when something stopped: the event first, each fact once, the stable code alone on the last line. */
export function Notice({ message, children }: { message: string; children?: ReactNode }) {
  const lines = message.split(/\n+/).filter(Boolean);
  const code = lines.length > 1 ? lines.pop() : undefined;
  const title = lines.shift();
  return (
    <View accessibilityRole="alert" style={{ gap: 3, paddingVertical: 8 }}>
      {!!title && <Text selectable style={{ ...type.name, fontSize: 19, lineHeight: 24, color: ink.leaf.open }}>{title}</Text>}
      {lines.map((line, i) => (
        <Text key={i} selectable style={{ ...type.act, fontSize: 14, lineHeight: 20, color: ink.leaf.text }}>{line}</Text>
      ))}
      {children}
      {!!code && <Text selectable style={{ ...type.fact, fontSize: 11, color: ink.leaf.quiet }}>{code}</Text>}
    </View>
  );
}

/** Three still squares where a list would begin. The sentence is for a screen reader. */
export const Squares = ({ says, colour = ink.leaf.quiet, size = 6, gap = 5 }: { says: string; colour?: string; size?: number; gap?: number }) => (
  <View accessible accessibilityLabel={says} style={{ flexDirection: "row", gap, minHeight: 30, alignItems: "center" }}>
    {[0, 1, 2].map((i) => (
      <View key={i} style={{ width: size, height: size, backgroundColor: colour }} />
    ))}
  </View>
);
/** The same squares in the accent, beside something written and not yet saved or sent. */
export const Unsent = ({ says = "not sent" }: { says?: string }) => <SaveState label={says} color={ink.leaf.accent} />;

// One way to stand a page in its own sandbox: the host's frame where it has one, a sandboxed
// iframe on the web otherwise. The page can only talk by message, and only its own are heard.
// Older hosts and the offline preview have no frame of their own.
const HtmlFrame = HostFrame as typeof HostFrame | undefined;
type Heard = { source: unknown; data: unknown };
type Web = { addEventListener(n: string, f: (e: Heard) => void): void; removeEventListener(n: string, f: (e: Heard) => void): void };
export type FramedHandle = { post(message: unknown): void };
/** Whether a page can be framed here at all. */
export const canFrame = () => !!HtmlFrame || Platform.OS === "web";

export const Framed = forwardRef<FramedHandle, { html: string; title: string; testID?: string; ground?: string; onMessage?(data: unknown): void; otherwise?: ReactNode }>(
  function Framed({ html, title, testID, ground = "#0f151b", onMessage, otherwise = null }, ref) {
    const hosted = useRef<{ postMessage(m: unknown): void } | null>(null);
    const frame = useRef<{ contentWindow: { postMessage(m: unknown, origin: string): void } | null } | null>(null);
    const hear = useRef(onMessage);
    hear.current = onMessage;
    useImperativeHandle(ref, () => ({ post: (m) => (HtmlFrame ? hosted.current?.postMessage(m) : frame.current?.contentWindow?.postMessage(m, "*")) }), []);
    useEffect(() => {
      if (HtmlFrame || Platform.OS !== "web") return;
      const page = globalThis as unknown as Web;
      const listen = (e: Heard) => {
        if (frame.current && e.source === frame.current.contentWindow) hear.current?.(e.data);
      };
      page.addEventListener("message", listen);
      return () => page.removeEventListener("message", listen);
    }, []);
    if (HtmlFrame) return <HtmlFrame ref={hosted as never} html={html} fill scrollEnabled onMessage={(d: unknown) => hear.current?.(d)} testID={testID} />;
    if (Platform.OS !== "web") return <>{otherwise}</>;
    return createElement("iframe", { ref: frame, title, "data-testid": testID, sandbox: "allow-scripts", referrerPolicy: "no-referrer", srcDoc: html, style: { width: "100%", height: "100%", border: 0, background: ground } });
  },
);
