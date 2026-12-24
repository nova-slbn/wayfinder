import { Button, host, SandboxedFrame } from "@hermes/plugin-sdk";
import { createRef, useMemo, useState } from "react";
import {
  formatAddToChatSelection,
  formatBatchedOpenMarks,
  type BoardDetail,
  type BoardNodeRecord,
  type WayfinderApi,
} from "./api";
import { PinOverlay } from "./pin-overlay";

type LayoutMode = "grid" | "spatial";
type ZoomLevel = 0.5 | 0.75 | 1;

export function BoardCanvas({
  api,
  detail,
  sessionId,
}: {
  api: WayfinderApi;
  detail: BoardDetail;
  sessionId?: string | null;
}) {
  const { board, sketches, marks } = detail;
  const [layout, setLayout] = useState<LayoutMode>("grid");
  const [zoom, setZoom] = useState<ZoomLevel>(0.75);
  const [pinning, setPinning] = useState(false);
  const [showResolved, setShowResolved] = useState(false);
  const [selectedSketches, setSelectedSketches] = useState<string[]>([]);
  const [designOpen, setDesignOpen] = useState(false);
  const [draftDesignMd, setDraftDesignMd] = useState(board.designMd ?? "");
  const [liveFrames, setLiveFrames] = useState<Record<string, boolean>>({});

  const iframeRefs = useMemo(() => {
    const map = new Map<string, React.RefObject<HTMLIFrameElement | null>>();
    for (const n of board.nodes) {
      map.set(n.sketchId, createRef<HTMLIFrameElement>());
    }
    return map;
  }, [board.nodes]);

  const openMarks = marks.filter((m) => m.status !== "resolved");
  const defaultLive = board.nodes.length <= 4;

  function toggleSelected(sketchId: string) {
    setSelectedSketches((prev) =>
      prev.includes(sketchId) ? prev.filter((id) => id !== sketchId) : [...prev, sketchId],
    );
  }

  async function addSelectedToChat() {
    if (!selectedSketches.length) return;
    const targetSession = sessionId ?? host.state.focusedStoredSessionId.get() ?? null;
    const text = formatAddToChatSelection(board, selectedSketches);
    await host.composer.insertText(targetSession, text, { mode: "block" });
    host.composer.focus(targetSession);
    host.notify(`Added ${selectedSketches.length} frame(s) to chat.`);
  }

  async function flushOpenPinsToChat() {
    if (!openMarks.length) return;
    const targetSession = sessionId ?? host.state.focusedStoredSessionId.get() ?? null;
    const text = formatBatchedOpenMarks(board, openMarks);
    await host.composer.insertText(targetSession, text, { mode: "block" });
    host.composer.focus(targetSession);
    host.notify(`Queued ${openMarks.length} open pin(s) into chat.`);
  }

  const stageExtent = useMemo(() => {
    let maxX = 960;
    let maxY = 640;
    for (const n of board.nodes) {
      maxX = Math.max(maxX, n.x + n.width + 80);
      maxY = Math.max(maxY, n.y + n.height + 80);
    }
    return { width: maxX, height: maxY };
  }, [board.nodes]);

  const nodeById = useMemo(
    () => new Map<string, BoardNodeRecord>(board.nodes.map((n) => [n.nodeId, n])),
    [board.nodes],
  );

  function renderNodeCard(node: BoardNodeRecord, spatial: boolean) {
    const sk = sketches[node.sketchId];
    const nodeMarks = marks.filter((m) => m.sketchId === node.sketchId);
    const openCount = nodeMarks.filter((m) => m.status !== "resolved").length;
    const selected = selectedSketches.includes(node.sketchId);
    const isLive = liveFrames[node.sketchId] ?? defaultLive;
    const frameRef = iframeRefs.get(node.sketchId);
    const cardHeight = spatial ? Math.round(node.height * zoom) : 280;
    const cardWidth = spatial ? Math.round(node.width * zoom) : undefined;

    return (
      <div
        key={node.nodeId}
        style={
          spatial
            ? {
                position: "absolute",
                left: Math.round(node.x * zoom),
                top: Math.round(node.y * zoom),
                width: cardWidth,
              }
            : undefined
        }
        className={`flex flex-col overflow-hidden rounded-lg border bg-(--ui-bg) shadow-sm ${
          selected ? "border-(--ui-accent) ring-1 ring-(--ui-accent)" : "border-(--ui-border)"
        }`}
      >
        <div
          onClick={(e) => {
            if (e.shiftKey) {
              e.preventDefault();
              toggleSelected(node.sketchId);
            }
          }}
          className="flex items-center justify-between gap-1.5 border-b border-(--ui-border) px-2.5 py-1.5 text-[11px]"
        >
          <label className="flex min-w-0 cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={selected}
              onChange={() => toggleSelected(node.sketchId)}
              className="accent-(--ui-accent)"
            />
            <span className="truncate font-semibold">{node.title}</span>
          </label>
          <div className="flex shrink-0 items-center gap-1">
            {sk?.revision && sk.revision > 1 && (
              <span className="rounded bg-black/15 px-1 font-mono text-[10px]">v{sk.revision}</span>
            )}
            {openCount > 0 && (
              <span className="rounded-full bg-rose-600 px-1.5 text-[10px] font-bold text-white">
                {openCount}
              </span>
            )}
            {!defaultLive && (
              <button
                type="button"
                onClick={() =>
                  setLiveFrames((prev) => ({ ...prev, [node.sketchId]: !isLive }))
                }
                className="rounded border border-(--ui-border) px-1 text-[10px] text-(--ui-text-secondary) hover:text-(--ui-text)"
              >
                {isLive ? "PNG" : "Live"}
              </button>
            )}
          </div>
        </div>

        <div
          style={{ height: cardHeight }}
          className="relative w-full overflow-hidden bg-white"
        >
          {isLive && sk?.wrappedHtml ? (
            <SandboxedFrame
              ref={frameRef}
              src={"data:text/html;charset=utf-8," + encodeURIComponent(sk.wrappedHtml)}
              title={node.title}
              sandbox="allow-scripts"
              className="h-full w-full border-0"
            />
          ) : sk?.pngBase64 ? (
            <img
              src={`data:image/png;base64,${sk.pngBase64}`}
              alt={node.title}
              className="h-full w-full object-contain"
            />
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-slate-400">
              Frame stored ({node.sketchId})
            </div>
          )}

          <PinOverlay
            api={api}
            iframeRef={isLive ? frameRef : undefined}
            boardId={board.id}
            sketchId={node.sketchId}
            marks={nodeMarks}
            showResolved={showResolved}
            pinning={pinning}
            keepPinningOnSave={true}
            sessionId={sessionId}
            onClosePinning={() => setPinning(false)}
          />
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-(--ui-border) px-2.5 py-1 text-[10px] text-(--ui-text-secondary)">
          <span className="truncate font-mono">
            {node.authorRole ? `${node.authorRole} · ` : ""}
            {node.renderer}
          </span>
          <button
            type="button"
            onClick={() => sk && void api.dockSketch(sk)}
            className="underline hover:text-(--ui-text)"
          >
            Focus
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-(--ui-border) px-3 py-2 text-xs">
        <div className="min-w-0">
          <div className="truncate font-semibold">{board.title}</div>
          <div className="font-mono text-[10px] text-(--ui-text-secondary)">
            {board.id} · {board.nodes.length} frames · {board.readerPolicy}
            {board.matchId ? ` · match:${board.matchId}` : ""}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <Button
            type="button"
            onClick={() => setLayout((m) => (m === "grid" ? "spatial" : "grid"))}
          >
            {layout === "grid" ? "2D Map" : "Grid"}
          </Button>
          {layout === "spatial" &&
            ([0.5, 0.75, 1] as ZoomLevel[]).map((z) => (
              <Button key={z} type="button" onClick={() => setZoom(z)}>
                {Math.round(z * 100)}%
              </Button>
            ))}
          <Button
            type="button"
            onClick={() => {
              setDraftDesignMd(board.designMd ?? "");
              setDesignOpen((v) => !v);
            }}
          >
            {board.designMd ? "DESIGN.md ✓" : "DESIGN.md"}
          </Button>
          <Button type="button" onClick={() => setPinning((v) => !v)}>
            {pinning ? "Done Pinning" : "Pin"}
          </Button>
          {marks.some((m) => m.status === "resolved") && (
            <Button type="button" onClick={() => setShowResolved((v) => !v)}>
              {showResolved ? "Hide Resolved" : "Resolved"}
            </Button>
          )}
        </div>
      </div>

      {designOpen && (
        <div className="flex flex-col gap-1.5 border-b border-(--ui-border) px-3 py-2 text-[11px]">
          <textarea
            value={draftDesignMd}
            onChange={(e) => setDraftDesignMd(e.target.value)}
            rows={8}
            spellCheck={false}
            className="w-full rounded border border-(--ui-border) bg-transparent p-1.5 font-mono text-[11px]"
          />
          <div className="flex gap-1.5">
            <Button
              type="button"
              onClick={() => {
                void api.updateBoardLayout(board.id, { designMd: draftDesignMd });
                setDesignOpen(false);
              }}
            >
              Save Tokens
            </Button>
            <Button type="button" onClick={() => setDesignOpen(false)}>
              Close
            </Button>
          </div>
        </div>
      )}

      {(selectedSketches.length > 0 || openMarks.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-(--ui-border) bg-(--ui-accent)/10 px-3 py-1.5 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            {selectedSketches.length > 0 && (
              <>
                <Button type="button" onClick={() => void addSelectedToChat()}>
                  Add to Chat ({selectedSketches.length})
                </Button>
                <button
                  type="button"
                  onClick={() => setSelectedSketches([])}
                  className="text-(--ui-text-secondary) underline"
                >
                  Clear
                </button>
              </>
            )}
          </div>
          {openMarks.length > 0 && (
            <Button type="button" onClick={() => void flushOpenPinsToChat()}>
              Send Open Pins ({openMarks.length})
            </Button>
          )}
        </div>
      )}

      {layout === "grid" ? (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-auto p-3 xl:grid-cols-2">
          {board.nodes.map((node) => renderNodeCard(node, false))}
        </div>
      ) : (
        <div className="relative min-h-0 flex-1 overflow-auto bg-black/15 p-4">
          <div
            style={{
              position: "relative",
              width: Math.round(stageExtent.width * zoom),
              height: Math.round(stageExtent.height * zoom),
            }}
          >
            <svg
              className="pointer-events-none absolute inset-0 h-full w-full"
              aria-hidden="true"
            >
              {board.nodes.flatMap((fromNode) =>
                (fromNode.flowTo ?? []).map((targetId) => {
                  const toNode = nodeById.get(targetId);
                  if (!toNode) return null;
                  const x1 = Math.round((fromNode.x + fromNode.width) * zoom);
                  const y1 = Math.round((fromNode.y + fromNode.height / 2) * zoom);
                  const x2 = Math.round(toNode.x * zoom);
                  const y2 = Math.round((toNode.y + toNode.height / 2) * zoom);
                  return (
                    <line
                      key={`${fromNode.nodeId}->${toNode.nodeId}`}
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke="currentColor"
                      strokeOpacity="0.45"
                      strokeWidth="2"
                      strokeDasharray="5 4"
                    />
                  );
                }),
              )}
            </svg>
            {board.nodes.map((node) => renderNodeCard(node, true))}
          </div>
        </div>
      )}
    </div>
  );
}
