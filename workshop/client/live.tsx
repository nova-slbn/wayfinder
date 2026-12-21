import { createElement, useEffect, useRef, useState, type ReactNode } from "react";
import { Platform, Pressable, Text, View } from "react-native";

import { useRpc } from "@getpaseo/plugin/client";
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { liveRpc } from "../shared/contracts.ts";
import { LIVE_CHUNK, MAX_FRAME_BASE64, type MarkupTarget, type Point } from "../shared/markup.ts";
import { notice } from "../shared/notice.ts";
import { liveDocument } from "./live-document.ts";

type Frame = { contentWindow: { postMessage(data: unknown, origin: string): void }; focus(): void };
type Message = { source: unknown; data: Record<string, unknown> | null };
type WebHost = { addEventListener(name: string, cb: (event: Message) => void): void; removeEventListener(name: string, cb: (event: Message) => void): void };
const problem = (cause: string) => notice("live-preview-unavailable",
  "I left the saved proof as it was.", cause, "Reopen the trial on its current card.");

export function LiveProof({ target, theme, canEdit, renderMarkup, primary, scene }: {
  primary: boolean; scene: string; target: MarkupTarget; theme: PluginScreenProps["theme"]; canEdit: boolean; renderMarkup(target: MarkupTarget, pin?: Point & { subject?: string }, draw?: boolean): ReactNode;
}) {
  const rpc = useRpc(liveRpc);
  const [poster, setPoster] = useState<string>();
  const [doc, setDoc] = useState("");
  const [status, setStatus] = useState("");
  const [frame, setFrame] = useState<string>();
  const [draw, setDraw] = useState(false);
  const [frozen, setFrozen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [selection, setSelection] = useState<{ name: string; text: string | null; x: number; y: number; width: number }>();
  const [commenting, setCommenting] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [frames, setFrames] = useState<string[]>([]);
  const surface = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; padding: number } | null>(null);
  const editedInput = useRef<HTMLInputElement>(null);
  const [padding, setPadding] = useState(0);
  const [value, setValue] = useState("");

  const [changes, setChanges] = useState(0);
  const ref = useRef<Frame | null>(null);
  const capture = useRef(false);
  const pickingPin = useRef(false);
  const [pin, setPin] = useState<Point & { subject?: string }>();
  const alive = useRef(true);

  const c = theme.colors;
  const web = Platform.OS === "web";
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; capture.current = false; };
  }, []);
  const command = (action: string, extra = {}) => ref.current?.contentWindow?.postMessage({ action, ...extra }, "*");
  useEffect(() => {
    if (!web || !doc) return;
    const host = globalThis as unknown as WebHost;
    const message = async (e: Message) => {
      if (!ref.current || e.source !== ref.current.contentWindow || !e.data) return;
      const { proofEvent, name, text, count, png, before, changes: details } = e.data;
      if (proofEvent === "picking") {
        ref.current.focus();
        setStatus(pickingPin.current ? "Click where the comment belongs, or focus a control and press Enter."
          : "Choose a control in the app, or Tab to it and press Enter.");
        return;
      }
      if (proofEvent === "exit") { setCommenting(false); setSelection(undefined); pickingPin.current = false; setStatus(""); requestAnimationFrame(() => surface.current?.querySelector<HTMLElement>('[role="button"]')?.focus()); return; }
      if (proofEvent === "pointed" && pickingPin.current && canEdit) {
        const { x, y } = e.data;
        if (typeof x !== "number" || typeof y !== "number" || ![x, y].every(n => n >= 0 && n <= 1)) return;
        pickingPin.current = false;
        setCommenting(false); setDraw(false);
        setPin({ x, y, subject: typeof e.data.subject === "string" ? e.data.subject.slice(0, 300) : undefined });
        capture.current = true;
        setBusy(true);
        command("capture");
        return;
      }
      if (proofEvent === "selected" && typeof name === "string") {
        const leaf = typeof text === "string";
        const fraction = (n: unknown) => typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
        setSelection({ x: fraction(e.data.x), y: fraction(e.data.y), width: fraction(e.data.width), name: name.slice(0, 240), text: leaf ? text.slice(0, 240) : null });
        setValue(leaf ? text.slice(0, 240) : ""); setPadding(Number(e.data.padding) || 0); setStatus("");
        requestAnimationFrame(() => editedInput.current?.focus());
      }
      if (proofEvent === "adjustFailed") setStatus(problem("The original view could not be captured for this edit."));
      if (proofEvent === "changed" && typeof count === "number") { setChanges(count); setStatus("Preview updated."); }
      if (!capture.current || !["captured", "captureFailed"].includes(String(proofEvent))) return;
      capture.current = false;
      try {
        if (proofEvent !== "captured" || typeof png !== "string" || png.length > MAX_FRAME_BASE64 ||
            (before !== undefined && (typeof before !== "string" || before.length > MAX_FRAME_BASE64)))
          throw new Error();
        const result = await rpc({ action: "capture", target, previous: frames.at(-1), preserve: true, png, before: typeof before === "string" ? before : undefined, changes: String(details || "").slice(0, 4000) });
        if (!alive.current) return;
        if (result.ok && result.frame) { setFrame(result.frame); setFrames(result.frames ?? [result.frame]); setFrozen(true); setStatus(""); }
        else setStatus(result.message);
      } catch { if (alive.current) setStatus(problem("The app could not capture this view.")); }
      finally { if (alive.current) setBusy(false); }
    };
    host.addEventListener("message", message);
    return () => host.removeEventListener("message", message);
  }, [doc, frame, frames, canEdit, target.id, target.revision, target.round, target.item, target.side]);
  useEffect(() => {
    if (!busy || !capture.current) return;
    const timer = setTimeout(() => {
      if (capture.current) { capture.current = false; setBusy(false); setStatus(problem("The app did not return a frame.")); }
    }, 15000);
    return () => clearTimeout(timer);
  }, [busy]);
  const open = async (automatic = false) => {
    setBusy(true);
    try {
      const result = await rpc({ action: "open", target });
      if (!alive.current) return;
      if (result.ok) {
        setPoster(result.poster);
        if (automatic && (!result.html || !primary)) return;
        let html = result.html;
        if (!html && result.size && result.fileKey) {
          const bytes = new Uint8Array(result.size);
          for (let offset = 0; offset < bytes.length; offset += LIVE_CHUNK) {
            const part = await rpc({ action: "chunk", target, offset, fileKey: result.fileKey });
            if (!alive.current) return;
            if (!part.ok || !part.data) { setStatus(part.message); return; }
            bytes.set(Uint8Array.from(atob(part.data), c => c.charCodeAt(0)), offset);
          }
          html = new TextDecoder().decode(bytes);
        }
        if (!html) throw new Error();
        setFrames(result.frames ?? (result.frame ? [result.frame] : [])); setDoc(liveDocument(html)); setFrame(result.frame); setFrozen(!!result.frame && canEdit); setStatus("");
      } else setStatus(result.message);
    } catch { if (alive.current) setStatus(problem("The host did not return the web build.")); }
    finally { if (alive.current) setBusy(false); }
  };
  const button = (label: string, press: () => void, disabled = false) => <Pressable key={label}
    accessibilityRole="button" disabled={disabled || busy} accessibilityState={{ disabled: disabled || busy }}
    onPress={press} style={{ minHeight: 44, justifyContent: "center", opacity: disabled || busy ? .55 : 1 }}>
    <Text style={{ color: c.foreground }}>{label}</Text></Pressable>;
  useEffect(() => { if (web) void open(true); }, [web, primary]);
  useEffect(() => {
    if (!expanded) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setExpanded(false); };
    const changed = () => { if (!document.fullscreenElement) setExpanded(false); };
    document.addEventListener("keydown", close);
    document.addEventListener("fullscreenchange", changed);
    return () => { document.removeEventListener("keydown", close); document.removeEventListener("fullscreenchange", changed); };
  }, [expanded]);
  if (!web) return <Text style={{ color: c.foreground }}>Open this live proof in desktop Paseo.</Text>;
  if (!doc) return <View>{poster && createElement("img", { src: poster, alt: scene, style: { width: "100%", maxHeight: 280, objectFit: "contain" } })}{button(busy ? "Opening…" : `Try ${scene}`, () => void open())}{status && <Text>{status}</Text>}</View>;
  const finish = () => { setCommenting(false); setSelection(undefined); pickingPin.current = false; command("cancel"); setStatus(""); };
  const pick = (mode: "edit" | "comment") => {
    setSelection(undefined); setCommenting(true); pickingPin.current = mode === "comment"; command("pick", { mode });
  };
  const captureMoment = () => { finish(); setDraw(true); setPin(undefined); capture.current = true; setBusy(true); command("capture"); };
  const compare = (show: boolean) => command("compare", { show });
  return createElement("div", { ref: surface, style: expanded
    ? { position: "fixed", inset: 0, zIndex: 1000, padding: 12, overflow: "auto", background: c.surface1 }
    : { position: "relative", minWidth: 0 } },
    <View style={{ gap: 6 }}>
      <View style={{ display: frozen ? "none" : "flex" }}>
        {createElement("iframe", { ref, title: "Live proof", sandbox: "allow-scripts", referrerPolicy: "no-referrer",
          srcDoc: doc, style: { width: "100%", height: expanded ? "calc(100dvh - 110px)" : "min(60dvh, 480px)", border: 0, background: "white" } })}
        {selection && createElement("button", { type: "button", "aria-label": "Drag control edge to adjust spacing",
          style: { position: "absolute", left: `clamp(0px, ${(selection.x + selection.width) * 100}% - 8px, 96%)`,
            top: `${selection.y * 100}%`, width: 18, height: 36, touchAction: "none", cursor: "ew-resize",
            zIndex: 2, color: c.foreground, border: 0, background: c.surface1 },
          onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, padding }; command("spacing-start"); },
          onPointerMove: (e: React.PointerEvent<HTMLButtonElement>) => {
            if (!drag.current) return;
            const value = Math.max(0, Math.min(99, Math.round(drag.current.padding + e.clientX - drag.current.x)));
            setPadding(value); command("spacing-move", { value });
          },
          onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
            if (!drag.current) return;
            const value = Math.max(0, Math.min(99, Math.round(drag.current.padding + e.clientX - drag.current.x)));
            drag.current = null; setPadding(value); command("spacing-end", { value });
          },
          onPointerCancel: () => { if (drag.current) setPadding(drag.current.padding); drag.current = null; command("spacing-cancel"); },
          onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault(); const value = Math.max(0, Math.min(99, padding + (e.key === "ArrowLeft" ? -1 : 1)));
            setPadding(value); command("apply", { property: "padding", value: value + "px" });
          }
        }, "↔")}
        {selection && <View style={{ position: "absolute", left: `${Math.min(58, selection.x * 100)}%`,
          top: `${Math.min(60, selection.y * 100)}%`, width: "42%", minWidth: 120, maxWidth: 290,
          padding: 4, gap: 4, backgroundColor: c.surface1 }}>
          {selection.text !== null && createElement("input", { ref: editedInput, "aria-label": "Edit label", value, maxLength: 240,
            style: { width: "100%", boxSizing: "border-box", font: "inherit", minHeight: 44, color: c.foreground, background: "transparent", border: 0 },
            onChange: (event: { target: HTMLInputElement }) => setValue(event.target.value),
            onBlur: () => { if (value !== selection.text) { command("apply", { property: "text", value }); setSelection({ ...selection, text: value }); } },
            onKeyDown: (event: KeyboardEvent) => { if (event.key === "Enter") editedInput.current?.blur(); } })}
          {createElement("label", { style: { color: c.foreground, fontSize: 14 } }, `Spacing · ${padding}px`,
            createElement("input", { type: "range", min: 0, max: 99, value: padding, "aria-label": "Control spacing",
              style: { width: "100%" }, onChange: (event: { target: HTMLInputElement }) => { setPadding(Number(event.target.value)); },
              onPointerUp: (event: { currentTarget: HTMLInputElement }) => command("apply", { property: "padding", value: event.currentTarget.value + "px" }),
              onKeyUp: (event: { currentTarget: HTMLInputElement; key: string }) => { if (/^(Arrow|End|Home|Page)/.test(event.key)) command("apply", { property: "padding", value: event.currentTarget.value + "px" }); } }))}
          {createElement("label", { style: { color: c.foreground, fontSize: 14 } }, "Text color ", createElement("input", { type: "color", "aria-label": "Text color",
            onChange: (event: { target: HTMLInputElement }) => command("apply", { property: "color", value: event.target.value }) }))}
          {button("Done", finish)}
        </View>}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 16 }}>
        {!frozen && !commenting && button(canEdit ? "Comment" : "Adjust preview", () => pick(canEdit ? "comment" : "edit"))}
        {commenting && !frozen && <>
          {button("Cancel comment", finish)}
          {button("Adjust control", () => pick("edit"))}
          {canEdit && button("Draw", captureMoment)}
        </>}
        {changes > 0 && !frozen && <>
          {button("Undo", () => { setSelection(undefined); command("undo"); })}
          <Pressable accessibilityRole="button" onPressIn={() => compare(true)} onPressOut={() => compare(false)} onBlur={() => compare(false)}
            style={{ minHeight: 44, justifyContent: "center" }}><Text style={{ color: c.foreground }}>Hold for original</Text></Pressable>
        </>}
        {frozen && button("Return to app", () => { finish(); setPin(undefined); setDraw(false); setFrozen(false); })}
        {frame && !frozen && canEdit && button("Review feedback", () => setFrozen(true))}
        {frozen && frames.length > 1 && frames.map((id, index) => button(`View ${index + 1}`, () => { setPin(undefined); setDraw(false); setFrame(id); }, id === frame))}
        {button(expanded ? "Return to card" : "Expand", () => {
          if (expanded && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
          else if (!expanded) void surface.current?.requestFullscreen?.().catch(() => {});
          setExpanded(!expanded);
        })}
      </View>
      {frozen && frame && renderMarkup({ ...target, frame }, pin, draw)}
      {status ? <Text accessibilityLiveRegion="polite" style={{ color: c.foreground }}>{status}</Text> : null}
    </View>);
}
