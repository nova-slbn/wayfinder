// The Line screen's look, taken from slbn: the homepage tokens (src/tokens.css, chosen 2026-12-09) for ground,
// ink, rules and type, and the route map's roles (design/palette.json) for what each state means. A card's state
// reads like a station on a project map: the owner's turn is a human action, work in motion is work, a choice
// is a decision. Values are copied here, not read from slbn at run time: the plugin does not depend on that
// checkout. When slbn's look changes, change these values with it.
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { EB_GARAMOND, MARCELLUS } from "./fonts/embedded.ts";

type Theme = PluginScreenProps["theme"];

/** slbn src/tokens.css */
const tokens = {
  ground: "#050506", ink: "#efeaf2", text: "#bdb8c2", dim: "#a29dab", label: "#6a6570", rule: "#2b2730",
  rose: "#ff3d7f", amber: "#ffae1f",
} as const;

/** slbn design/palette.json, the approved "main" set. */
const roles = {
  main: "#363D4A", work: "#64EC14", decision: "#1363EC", human: "#7A7BB3", name: "#DDD9E2", caption: "#ACA9B3",
} as const;

export const look = {
  ...tokens,
  ...roles,
  /** A face a step above the ground, for pictures while they load. */
  raised: "#0e0d11",
  /** Each card state, by what it asks: the owner's turn, work under way, needs a look, finished. */
  tone: { ready: roles.human, busy: roles.work, warn: tokens.amber, done: roles.caption, idle: tokens.dim } as const,
};

/** Paseo's theme with slbn's colours in every role the screen draws with. */
export function slbnTheme(theme: Theme): Theme {
  return {
    ...theme,
    colors: {
      ...theme.colors,
      surface0: tokens.ground, surface1: tokens.ground, surface2: "#0e0d11",
      foreground: tokens.text, foregroundMuted: tokens.dim, border: tokens.rule,
      accent: roles.decision, accentForeground: tokens.ink,
      statusSuccess: roles.work, statusWarning: tokens.amber, statusDanger: tokens.rose,
    },
  } as Theme;
}

let loaded = false;

/** On the desktop app (React Native Web) the fonts are added to the page once; a phone keeps its system type. */
export function loadFonts(platform: string): void {
  if (loaded || platform !== "web") return;
  loaded = true;
  const faces = (globalThis as { FontFace?: new (family: string, source: string, descriptors?: Record<string, string>) => { load(): Promise<unknown> } }).FontFace;
  const set = (globalThis as unknown as { document?: { fonts?: { add(face: unknown): void } } }).document?.fonts;
  if (!faces || !set) return;
  for (const [family, data, weight] of [["slbn Marcellus", MARCELLUS, "400"], ["slbn EB Garamond", EB_GARAMOND, "400 800"]] as const) {
    const face = new faces(family, `url(data:font/woff2;base64,${data})`, { weight, style: "normal" });
    set.add(face);
    void face.load().catch(() => undefined);
  }
}

/** Titles and labels in Marcellus, reading text in EB Garamond; system type where the fonts are not loaded. */
export function type(platform: string) {
  const web = platform === "web";
  return {
    title: web ? { fontFamily: '"slbn Marcellus", "Marcellus", "Optima", "Palatino Linotype", serif' } : {},
    body: web ? { fontFamily: '"slbn EB Garamond", "EB Garamond", "Garamond", "Georgia", serif' } : {},
  };
}
