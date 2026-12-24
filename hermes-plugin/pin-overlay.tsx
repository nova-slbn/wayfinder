import { Button, host } from "@hermes/plugin-sdk";
import { useEffect, useRef, useState } from "react";
import type { MarkIntent, MarkRecord, PinRect, WayfinderApi } from "./api";
import { markSaveFailedNotice, markThreadFailedNotice } from "./messages";

interface PinTarget {
  x: number;
  y: number;
  selector?: string;
  tag?: string;
  rect?: PinRect;
  normRect?: PinRect;
  textSnippet?: string;
  state?: unknown;
}

export interface PinOverlayProps {
  api: WayfinderApi;
  iframeRef?: React.RefObject<HTMLIFrameElement | null>;
  boardId?: string;
  sketchId?: string;
  trialId?: string;
  marks?: MarkRecord[];
  showResolved?: boolean;
  pinning: boolean;
  keepPinningOnSave?: boolean;
  sessionId?: string | null;
  defaultTarget?: string;
  onClosePinning: () => void;
}

const INTENTS: MarkIntent[] = ["observe", "understand", "experiment", "refine"];

export function PinOverlay({
  api,
  iframeRef,
  boardId,
  sketchId,
  trialId,
  marks = [],
  showResolved = false,
  pinning,
  keepPinningOnSave = false,
  sessionId,
  defaultTarget,
  onClosePinning,
}: PinOverlayProps) {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const [pin, setPin] = useState<PinTarget | null>(null);
  const [activeMarkId, setActiveMarkId] = useState<string | null>(null);
  const [intent, setIntent] = useState<MarkIntent>("refine");
  const [note, setNote] = useState("");
  const [replyText, setReplyText] = useState("");
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [livePositions, setLivePositions] = useState<Record<string, PinRect>>({});
  const pendingReq = useRef<string | null>(null);

  const visibleMarks = marks.filter((m) => showResolved || m.status !== "resolved");
  const activeMark = visibleMarks.find((m) => m.id === activeMarkId) || null;

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const frameWin = iframeRef?.current?.contentWindow;
      if (!frameWin || event.source !== frameWin) return;
      const d = event.data as Record<string, unknown> | null;
      if (!d) return;
      if (d.type === "wf:inspect-result") {
        if (pendingReq.current && d.requestId !== pendingReq.current) return;
        setPin((prev) =>
          prev
            ? {
                ...prev,
                selector: typeof d.selector === "string" ? d.selector : undefined,
                tag: typeof d.tag === "string" ? d.tag : undefined,
                rect: (d.rect as PinRect) ?? undefined,
                normRect: (d.normRect as PinRect) ?? prev.normRect,
                textSnippet: typeof d.textSnippet === "string" ? d.textSnippet : undefined,
                state: d.state,
              }
            : prev,
        );
      } else if (d.type === "wf:selectors-result" && d.matches && typeof d.matches === "object") {
        const mapped: Record<string, PinRect> = {};
        for (const [sel, val] of Object.entries(d.matches as Record<string, { normRect?: PinRect }>)) {
          if (val?.normRect) mapped[sel] = val.normRect;
        }
        setLivePositions(mapped);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [iframeRef]);

  useEffect(() => {
    const frameWin = iframeRef?.current?.contentWindow;
    const selectors = visibleMarks.map((m) => m.selector).filter((s): s is string => Boolean(s));
    if (!frameWin || selectors.length === 0) return;
    const timer = window.setTimeout(() => {
      frameWin.postMessage(
        { type: "wf:inspect-selectors", requestId: `sel-${Date.now()}`, selectors },
        "*",
      );
    }, 180);
    return () => window.clearTimeout(timer);
  }, [iframeRef, visibleMarks.length]);

  useEffect(() => {
    if (!pinning) setPin(null);
  }, [pinning]);

  function handleCanvasClick(e: React.MouseEvent<HTMLDivElement>) {
    if (!pinning || e.target !== overlayRef.current) return;
    const box = overlayRef.current.getBoundingClientRect();
    const x = Math.round(e.clientX - box.left);
    const y = Math.round(e.clientY - box.top);
    const normX = Math.max(0, Math.min(1000, Math.round((x / Math.max(1, box.width)) * 1000)));
    const normY = Math.max(0, Math.min(1000, Math.round((y / Math.max(1, box.height)) * 1000)));
    const requestId = `pin-${Date.now()}`;
    pendingReq.current = requestId;
    setActiveMarkId(null);
    setPin({
      x,
      y,
      normRect: { x: normX, y: normY, width: 0, height: 0 },
    });
    setErrorMsg(null);
    iframeRef?.current?.contentWindow?.postMessage(
      { type: "wf:inspect-point", requestId, x, y },
      "*",
    );
  }

  async function submitNewPin(sendToChat: boolean) {
    if (!pin || saving) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const box = overlayRef.current?.getBoundingClientRect();
      const res = await api.createMark({
        boardId,
        sketchId,
        trialId,
        intent,
        note: note.trim(),
        selector: pin.selector,
        tag: pin.tag,
        rect: pin.rect,
        normRect: pin.normRect,
        viewport: box ? { width: Math.round(box.width), height: Math.round(box.height) } : undefined,
        textSnippet: pin.textSnippet,
        state: pin.state,
        target: defaultTarget,
      });
      if (!res.ok || !res.summaryLine) {
        const notice = markSaveFailedNotice(res.code);
        setErrorMsg(`${notice.heading} (${notice.code})`);
        return;
      }
      if (sendToChat) {
        const targetSession = sessionId ?? host.state.focusedStoredSessionId.get() ?? null;
        await host.composer.insertText(targetSession, res.summaryLine, { mode: "block" });
      }
      setNote("");
      setPin(null);
      host.notify(keepPinningOnSave && !sendToChat ? "Pin added to board." : "Wayfinder pin saved.");
      if (!keepPinningOnSave || sendToChat) {
        onClosePinning();
      }
    } catch {
      const notice = markSaveFailedNotice();
      setErrorMsg(`${notice.heading} (${notice.code})`);
    } finally {
      setSaving(false);
    }
  }

  async function handleThreadAction(mark: MarkRecord, nextStatus?: "open" | "resolved") {
    if (saving) return;
    if (!nextStatus && !replyText.trim()) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await api.updateMarkThread(mark.id, {
        ...(nextStatus ? { status: nextStatus } : {}),
        ...(replyText.trim() ? { reply: replyText.trim() } : {}),
      });
      if (!res.ok) {
        const notice = markThreadFailedNotice(res.code);
        setErrorMsg(`${notice.heading} (${notice.code})`);
        return;
      }
      setReplyText("");
      if (nextStatus === "resolved" && !showResolved) {
        setActiveMarkId(null);
      }
    } catch {
      const notice = markThreadFailedNotice();
      setErrorMsg(`${notice.heading} (${notice.code})`);
    } finally {
      setSaving(false);
    }
  }

  if (!pinning && visibleMarks.length === 0) return null;

  return (
    <div
      ref={overlayRef}
      onClick={handleCanvasClick}
      className={`absolute inset-0 z-20 ${
        pinning ? "cursor-crosshair bg-black/10 pointer-events-auto" : "pointer-events-none"
      }`}
      title={pinning ? "Click any element or region to pin a note" : undefined}
    >
      {pinning && (
        <div className="pointer-events-none absolute left-2 top-2 rounded bg-black/80 px-2 py-1 text-[11px] text-white">
          Click to drop pin{keepPinningOnSave ? "s across frames" : ""} · Done when finished
        </div>
      )}

      {visibleMarks.map((m, idx) => {
        const norm = (m.selector && livePositions[m.selector]) || m.normRect;
        const leftPct = norm ? Math.min(94, Math.max(2, norm.x / 10)) : 4;
        const topPct = norm ? Math.min(92, Math.max(3, norm.y / 10)) : Math.min(88, 6 + idx * 9);
        const isAgent = m.authorType === "agent";
        const isResolved = m.status === "resolved";
        const badgeColor = isResolved
          ? "bg-emerald-600/85 border-emerald-300"
          : isAgent
            ? "bg-indigo-600 border-indigo-200"
            : "bg-rose-600 border-rose-200";
        return (
          <button
            key={m.id}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setPin(null);
              setErrorMsg(null);
              setActiveMarkId((cur) => (cur === m.id ? null : m.id));
            }}
            style={{ left: `${leftPct}%`, top: `${topPct}%` }}
            title={`${isAgent ? `[${m.authorRole || "agent"}] ` : ""}${m.intent}: ${m.note}`}
            className={`pointer-events-auto absolute z-30 flex h-6 min-w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border px-1.5 font-mono text-[11px] font-bold text-white shadow-md transition-transform hover:scale-110 ${badgeColor}`}
          >
            {isAgent ? `A${idx + 1}` : idx + 1}
          </button>
        );
      })}

      {activeMark && (
        <div
          className="pointer-events-auto absolute right-2 top-2 z-40 w-72 max-w-[92%] rounded-lg border border-(--ui-border) bg-(--ui-bg) p-3 text-xs shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="truncate font-mono text-[11px] font-semibold">
              {activeMark.authorType === "agent"
                ? `Agent pin (${activeMark.authorRole || activeMark.caller})`
                : `Pin · ${activeMark.intent}`}
            </span>
            <button
              type="button"
              onClick={() => setActiveMarkId(null)}
              className="text-(--ui-text-tertiary) hover:text-(--ui-text)"
            >
              ✕
            </button>
          </div>
          {activeMark.selector && (
            <div className="mb-1 truncate font-mono text-[10px] text-(--ui-text-secondary)">
              {activeMark.selector}
            </div>
          )}
          <p className="mb-2 whitespace-pre-wrap rounded bg-black/10 p-2">{activeMark.note || "(no note)"}</p>

          {activeMark.replies?.length > 0 && (
            <div className="mb-2 max-h-28 space-y-1.5 overflow-y-auto border-l-2 border-(--ui-border) pl-2">
              {activeMark.replies.map((r) => (
                <div key={r.id} className="text-[11px]">
                  <span className="font-semibold">{r.authorRole || r.author}: </span>
                  <span>{r.text}</span>
                </div>
              ))}
            </div>
          )}

          <textarea
            rows={2}
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            placeholder="Reply to thread…"
            className="mb-2 w-full rounded border border-(--ui-border) bg-transparent p-1.5 text-xs outline-none"
          />
          {errorMsg && <p className="mb-2 text-[11px] text-red-400">{errorMsg}</p>}
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <Button
              type="button"
              disabled={saving}
              onClick={() =>
                void handleThreadAction(
                  activeMark,
                  activeMark.status === "resolved" ? "open" : "resolved",
                )
              }
            >
              {activeMark.status === "resolved" ? "Reopen" : "Resolve"}
            </Button>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                disabled={saving}
                onClick={() => {
                  const targetSession = sessionId ?? host.state.focusedStoredSessionId.get() ?? null;
                  void host.composer.insertText(targetSession, activeMark.summaryLine, { mode: "block" });
                  host.notify("Inserted pin reference in chat.");
                }}
              >
                Quote
              </Button>
              <Button
                type="button"
                disabled={saving || !replyText.trim()}
                onClick={() => void handleThreadAction(activeMark)}
              >
                Reply
              </Button>
            </div>
          </div>
        </div>
      )}

      {pin && (
        <div
          className="pointer-events-auto absolute z-40 w-72 max-w-[92%] rounded-lg border border-(--ui-border) bg-(--ui-bg) p-3 text-xs shadow-xl"
          style={{
            left: Math.min(Math.max(8, pin.x), 180),
            top: Math.min(Math.max(8, pin.y + 12), 200),
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="truncate font-mono text-[11px] text-(--ui-text-secondary)">
              {pin.selector || `@ (${pin.normRect?.x ?? pin.x}, ${pin.normRect?.y ?? pin.y})`}
            </span>
            <button
              type="button"
              onClick={() => setPin(null)}
              className="text-(--ui-text-tertiary) hover:text-(--ui-text)"
            >
              ✕
            </button>
          </div>
          <div className="mb-2 flex flex-wrap gap-1">
            {INTENTS.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setIntent(item)}
                className={`rounded border px-2 py-0.5 text-[11px] ${
                  intent === item
                    ? "border-(--ui-accent) bg-(--ui-accent)/15 font-medium"
                    : "border-(--ui-border) text-(--ui-text-secondary)"
                }`}
              >
                {item}
              </button>
            ))}
          </div>
          <textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Describe what to observe or refine…"
            className="mb-2 w-full rounded border border-(--ui-border) bg-transparent p-1.5 text-xs outline-none"
          />
          {errorMsg && <p className="mb-2 text-[11px] text-red-400">{errorMsg}</p>}
          <div className="flex items-center justify-end gap-1.5">
            <Button type="button" onClick={() => void submitNewPin(false)} disabled={saving}>
              {keepPinningOnSave ? "Drop pin" : "Save"}
            </Button>
            <Button type="button" onClick={() => void submitNewPin(true)} disabled={saving}>
              {saving ? "Saving…" : "Insert in chat"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
