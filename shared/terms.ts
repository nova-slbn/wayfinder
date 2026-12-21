// The standalone plugin and the combined wayfinder package share the renderer.
// Only the combined builder defines this flag. Commands, settings and draft keys stay stable.
declare const WAYFINDER_PACKAGE: boolean;
export const combined =
  typeof WAYFINDER_PACKAGE !== "undefined" && WAYFINDER_PACKAGE;
// The legacy gallery route opens saved work. The gallery itself supplies UI components.
const library = "personal library";
export const terms = {
  library,
  workshop: "workshop",
  worlds: "worlds",
  trials: "trials",
  memos: "memos",
  versions: "versions",
  reports: "reports",
  preferences: "wayfinder settings",
  openLibrary: `wayfinder · open ${library}`,
  libraryPanel: `wayfinder · open ${library} in workspace`,
  insertDemo: "wayfinder · insert example",
  openSettings: "wayfinder · open settings",
  gallery: "gallery",
  settings: "settings",
  browse: "examples",
  synthesis: "synthesis",
  instructions: "Teach new agents to use interactive replies",
  enable: "Enable interactive replies for this agent",
  demo: "Insert an interactive example into this chat",
} as const;
