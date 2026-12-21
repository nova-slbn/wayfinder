// Adjusting a running proof from outside it: choosing a control, changing its
// words, spacing and colour, undoing, and looking back at the original. The
// proof's own frame does the work; this is what the host knows and what it may
// ask. No view, no frame: every step returns the next state and what to send.
import type { Point } from "../../workshop/shared/markup.ts";
import { colourOf, live } from "./workshop-markup";

/** The widest spacing the proof accepts, in pixels. */
export const SPACING_MAX = 99;
/** The proof keeps this many changes; past it, it accepts no more until one is undone. */
export const CHANGES_MAX = 20;
export const LABEL_MAX = 240;
const SUBJECT_MAX = 300;

export type Picked = { name: string; /** Its words, when it holds only words. */ text: string | null; x: number; y: number; width: number };
export type Adjust = {
  /** Waiting for a press inside the proof: for a comment's place, or for a control to adjust. */
  picking?: "comment" | "edit";
  picked?: Picked;
  /** The words as typed, before they are applied. */
  label: string;
  spacing: number;
  /** The text colour last applied here, as hex. */
  colour: string;
  /** How many changes the proof now holds. */
  changes: number;
  said: string;
  /** The spacing a drag began from. */
  drag?: number;
};
export const QUIET: Adjust = { label: "", spacing: 0, colour: "", changes: 0, said: "" };

export type Command =
  | { action: "pick"; mode: "comment" | "edit" }
  | { action: "cancel" | "undo" | "spacing-start" | "spacing-cancel" }
  | { action: "compare"; show: boolean }
  | { action: "apply"; property: "text" | "padding" | "color"; value: string }
  | { action: "spacing-move" | "spacing-end"; value: number };
export type Pin = Point & { subject?: string };
/** The next state, what to tell the proof, a place it pointed at, and whether the keyboard should go into the proof. */
export type Step = { state: Adjust; send?: Command[]; pin?: Pin; focus?: "proof" };

export const SAID = {
  comment: "Click where the comment belongs, or focus a control and press Enter.",
  edit: "Choose a control in the app, or Tab to it and press Enter.",
  changed: "Preview updated.",
  failed: live("The original view could not be captured for this edit."),
};

const unit = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0);
/** A whole number of pixels the proof will take. */
export const spacingOf = (value: number) => Math.max(0, Math.min(SPACING_MAX, Math.round(Number.isFinite(value) ? value : 0)));
/** A typed spacing: digits only, or nothing. */
export const spacingTyped = (text: string) => (/^\d{1,2}$/.test(text.trim()) ? Number(text.trim()) : undefined);
export const full = (state: Adjust) => state.changes >= CHANGES_MAX;
/** Whether another change can be made to the chosen control. */
export const open = (state: Adjust) => !!state.picked && !full(state);

/** Ask the proof to let a control be chosen. Whatever was chosen before is let go. */
export const pick = (state: Adjust, mode: "comment" | "edit"): Step => ({ state: { ...state, picking: mode, picked: undefined, drag: undefined, said: "" }, send: [...(state.drag === undefined ? [] : [{ action: "spacing-cancel" as const }]), { action: "pick", mode }] });
/** Stop choosing and fold the controls away. The changes made stay in the proof. */
export const finish = (state: Adjust): Step => ({ state: { ...state, picking: undefined, picked: undefined, drag: undefined, said: "" }, send: [...(state.drag === undefined ? [] : [{ action: "spacing-cancel" as const }]), { action: "cancel" }] });

/** What the proof said. `canEdit` is whether a comment may be pinned on this trial at all. */
export function heard(state: Adjust, data: Record<string, unknown>, canEdit: boolean): Step {
  const event = data.proofEvent;
  if (event === "picking") return state.picking ? { state: { ...state, said: SAID[state.picking] }, focus: "proof" } : { state };
  if (event === "exit") return { state: { ...state, picking: undefined, picked: undefined, drag: undefined, said: "" } };
  if (event === "pointed") {
    const { x, y } = data;
    if (state.picking !== "comment" || !canEdit) return { state };
    if (typeof x !== "number" || typeof y !== "number" || ![x, y].every((n) => n >= 0 && n <= 1)) return { state };
    return { state: { ...state, picking: undefined, picked: undefined, said: "" }, pin: { x, y, subject: typeof data.subject === "string" ? data.subject.slice(0, SUBJECT_MAX) : undefined } };
  }
  if (event === "selected" && typeof data.name === "string") {
    const text = typeof data.text === "string" ? data.text.slice(0, LABEL_MAX) : null;
    return {
      state: { ...state, picking: undefined, picked: { name: data.name.slice(0, LABEL_MAX), text, x: unit(data.x), y: unit(data.y), width: unit(data.width) }, label: text ?? "", spacing: spacingOf(Number(data.padding) || 0), drag: undefined, said: "" },
    };
  }
  if (event === "adjustFailed") return { state: { ...state, said: SAID.failed } };
  if (event === "changed" && typeof data.count === "number") return { state: { ...state, changes: Math.max(0, Math.round(data.count)), said: SAID.changed } };
  return { state };
}

/** Words being typed for the chosen control. Nothing is applied until they are settled. */
export const relabel = (state: Adjust, text: string): Step => ({ state: state.picked?.text == null ? state : { ...state, label: text.slice(0, LABEL_MAX) } });
/** Apply the typed words, if they differ from what the control says. */
export function labelled(state: Adjust): Step {
  const picked = state.picked;
  if (!picked || picked.text === null || !open(state) || state.label === picked.text) return { state };
  return { state: { ...state, picked: { ...picked, text: state.label } }, send: [{ action: "apply", property: "text", value: state.label }] };
}
/** Set the spacing. `apply` sends it; without it the number only follows a hand still moving. */
export function space(state: Adjust, value: number, apply = true): Step {
  if (!open(state)) return { state };
  const spacing = spacingOf(value);
  return { state: { ...state, spacing }, send: apply ? [{ action: "apply", property: "padding", value: spacing + "px" }] : undefined };
}
/** A drag of the spacing handle is one change, however far it travels. */
export const dragStart = (state: Adjust): Step => (open(state) && state.drag === undefined ? { state: { ...state, drag: state.spacing }, send: [{ action: "spacing-start" }] } : { state });
export function dragMove(state: Adjust, value: number, end = false): Step {
  if (state.drag === undefined) return { state };
  const spacing = spacingOf(value);
  return { state: { ...state, spacing, drag: end ? undefined : state.drag }, send: [{ action: end ? "spacing-end" : "spacing-move", value: spacing }] };
}
/** A drag that was interrupted leaves the spacing where it began. */
export const dragCancel = (state: Adjust): Step => (state.drag === undefined ? { state } : { state: { ...state, spacing: state.drag, drag: undefined }, send: [{ action: "spacing-cancel" }] });
/** Colour the chosen control's text. Only a whole six-digit hex colour is sent. */
export function tint(state: Adjust, text: string): Step {
  const colour = colourOf(text);
  if (!colour || !open(state)) return { state };
  return { state: { ...state, colour }, send: [{ action: "apply", property: "color", value: colour }] };
}
/** Take back the last change. The control is let go, since what it showed may no longer be true. */
export const undone = (state: Adjust): Step => (state.changes > 0 ? { state: { ...state, picked: undefined, drag: undefined }, send: [...(state.drag === undefined ? [] : [{ action: "spacing-cancel" as const }]), { action: "undo" }] } : { state });
/** Show the proof as it was before any change, for as long as it is held. */
export const compare = (state: Adjust, show: boolean): Step => ({ state, send: state.changes > 0 || !show ? [{ action: "compare", show }] : undefined });
/** How far a drag has taken the spacing: one pixel of spacing for each `scale` pixels of travel. */
export const dragged = (from: number, travel: number, scale = 1) => spacingOf(from + travel / (scale || 1));
export const changesLine = (state: Adjust) => state.changes + " of " + CHANGES_MAX + " changes";
