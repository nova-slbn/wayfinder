import { Button, host, SandboxedFrame, type TranscriptDirectiveProps } from "@hermes/plugin-sdk";
import { useEffect, useRef, useState } from "react";
import {
  formatAddToChatSelection,
  type BoardDetail,
  type SketchRecord,
  type WayfinderApi,
} from "./api";
import { invalidDirectiveNotice } from "./messages";
import { PinOverlay } from "./pin-overlay";

export function WayfinderDirectiveCard({
  api,
  props,
}: {
  api: WayfinderApi;
  props: TranscriptDirectiveProps;
}) {
  const rawBoardAttr = (props.attrs.board || "").trim();
  const rawIdAttr = (props.attrs.id || "").trim();
  const targetId = rawBoardAttr || rawIdAttr;
  const isBoard = /^bd-[a-f0-9]{6,32}$/.test(targetId);
  const isSketch = /^sk-[a-f0-9]{6,64}$/.test(targetId);
  const validId = isBoard || isSketch;

  const [sketch, setSketch] = useState<SketchRecord | null>(null);
  const [boardDetail, setBoardDetail] = useState<BoardDetail | null>(null);
  const [selectedNodes, setSelectedNodes] = useState<string[]>([]);
  const [loading, setLoading] = useState(validId);
  const [pinning, setPinning] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    const unsub = api.subscribe(() => {
      if (isSketch) {
        const updated = api.getState().sketches.find((s) => s.id === targetId);
        if (updated?.wrappedHtml) setSketch(updated);
      }
    });
    const stopPoll = api.retainPolling();
    return () => {
      unsub();
      stopPoll();
    };
  }, [api, isSketch, targetId]);

  useEffect(() => {
    if (!validId) return;
    let active = true;
    setLoading(true);
    if (isBoard) {
      void api.getBoard(targetId).then((res) => {
        if (!active) return;
        setBoardDetail(res);
        setLoading(false);
      });
    } else {
      void api.getSketch(targetId).then((res) => {
        if (!active) return;
        setSketch(res);
        setLoading(false);
      });
    }
    return () => {
      active = false;
    };
  }, [api, isBoard, targetId, validId]);

  if (!validId) {
    const notice = invalidDirectiveNotice(targetId);
    return (
      <div className="my-2 rounded-lg border border-(--ui-border) p-3 text-xs">
        <div className="font-medium">{notice.heading}</div>
        {notice.lines.map((line) => (
          <div key={line} className="text-(--ui-text-secondary)">
            {line}
          </div>
        ))}
        <code className="mt-1 block text-[11px]">{notice.code}</code>
      </div>
    );
  }

  if (isBoard) {
    if (loading || !boardDetail?.board) {
      return (
        <div className="my-2 rounded-lg border border-(--ui-border) p-3 text-xs text-(--ui-text-secondary)">
          {props.streaming ? "Preparing Wayfinder board…" : `Loading board ${targetId}…`}
        </div>
      );
    }

    const { board, sketches, marks } = boardDetail;
    const openPinCount = marks.filter((m) => m.status !== "resolved").length;

    return (
      <div className="my-2 overflow-hidden rounded-lg border border-(--ui-border) bg-(--ui-bg)">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-(--ui-border) px-3 py-1.5 text-xs">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate font-semibold">{board.title}</span>
            <span className="rounded border border-(--ui-border) px-1.5 py-0.5 font-mono text-[10px] text-(--ui-text-secondary)">
              {board.nodes.length} frames
              {openPinCount ? ` · ${openPinCount} pins` : ""}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {selectedNodes.length > 0 && (
              <Button
                type="button"
                onClick={() => {
                  const text = formatAddToChatSelection(board, selectedNodes);
                  void host.composer.insertText(props.sessionId, text, { mode: "block" });
                  host.composer.focus(props.sessionId);
                  host.notify(`Added ${selectedNodes.length} frame(s) to chat.`);
                }}
              >
                Add to Chat ({selectedNodes.length})
              </Button>
            )}
            <Button type="button" onClick={() => void api.dockBoard(board.id)}>
              Open Board
            </Button>
            {boardDetail.sharePath && host.os?.writeClipboard && (
              <Button
                type="button"
                onClick={() => {
                  void host.os?.writeClipboard(boardDetail.sharePath).then(() => {
                    host.notify("Copied Wayfinder board share path.");
                  });
                }}
              >
                Link
              </Button>
            )}
          </div>
        </div>

        <div className="flex gap-3 overflow-x-auto p-3">
          {board.nodes.map((node) => {
            const sk = sketches[node.sketchId];
            const selected = selectedNodes.includes(node.sketchId);
            const nodePins = marks.filter(
              (m) => m.sketchId === node.sketchId && m.status !== "resolved",
            ).length;
            return (
              <div
                key={node.nodeId}
                className={`flex w-60 shrink-0 flex-col overflow-hidden rounded border ${
                  selected ? "border-(--ui-accent)" : "border-(--ui-border)"
                }`}
              >
                <div className="flex items-center justify-between gap-1 border-b border-(--ui-border) px-2 py-1 text-[11px]">
                  <label className="flex min-w-0 cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() =>
                        setSelectedNodes((prev) =>
                          prev.includes(node.sketchId)
                            ? prev.filter((x) => x !== node.sketchId)
                            : [...prev, node.sketchId],
                        )
                      }
                      className="accent-(--ui-accent)"
                    />
                    <span className="truncate font-medium">{node.title}</span>
                  </label>
                  {nodePins > 0 && (
                    <span className="rounded-full bg-rose-600 px-1.5 text-[10px] font-bold text-white">
                      {nodePins}
                    </span>
                  )}
                </div>
                <div
                  onClick={() => void api.dockBoard(board.id)}
                  className="h-40 w-full cursor-pointer bg-white"
                >
                  {sk?.pngBase64 ? (
                    <img
                      src={`data:image/png;base64,${sk.pngBase64}`}
                      alt={node.title}
                      className="h-full w-full object-contain"
                    />
                  ) : sk?.wrappedHtml ? (
                    <SandboxedFrame
                      src={"data:text/html;charset=utf-8," + encodeURIComponent(sk.wrappedHtml)}
                      title={node.title}
                      sandbox="allow-scripts"
                      className="pointer-events-none h-full w-full border-0"
                    />
                  ) : null}
                </div>
                <div className="truncate border-t border-(--ui-border) px-2 py-1 font-mono text-[10px] text-(--ui-text-secondary)">
                  {node.renderer}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (loading || !sketch?.wrappedHtml) {
    return (
      <div className="my-2 rounded-lg border border-(--ui-border) p-3 text-xs text-(--ui-text-secondary)">
        {props.streaming ? "Preparing Wayfinder sketch…" : `Loading sketch ${targetId}…`}
      </div>
    );
  }

  const overflow = sketch.check?.diagnostics?.viewports?.some((v) => v.horizontalOverflow);
  const badge = sketch.check?.ok
    ? overflow
      ? "390 overflow"
      : "390+1280 ✓"
    : "check failed";
  const sketchMarks = api
    .getState()
    .marks.filter((m) => m.sketchId === sketch.id);

  return (
    <div className="my-2 overflow-hidden rounded-lg border border-(--ui-border) bg-(--ui-bg)">
      <div className="flex items-center justify-between gap-2 border-b border-(--ui-border) px-3 py-1.5 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium">{sketch.title}</span>
          <span className="rounded border border-(--ui-border) px-1.5 py-0.5 font-mono text-[10px] text-(--ui-text-secondary)">
            {badge}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <Button type="button" onClick={() => setPinning((v) => !v)}>
            {pinning ? "Done" : "Pin"}
          </Button>
          <Button type="button" onClick={() => void api.dockSketch(sketch)}>
            Dock
          </Button>
          {sketch.sharePath && host.os?.writeClipboard && (
            <Button
              type="button"
              onClick={() => {
                void host.os?.writeClipboard(sketch.sharePath || "").then(() => {
                  host.notify("Copied Wayfinder share path.");
                });
              }}
            >
              Link
            </Button>
          )}
        </div>
      </div>
      <div className="relative h-80 w-full bg-white">
        <SandboxedFrame
          ref={iframeRef}
          src={"data:text/html;charset=utf-8," + encodeURIComponent(sketch.wrappedHtml)}
          title={sketch.title}
          sandbox="allow-scripts"
          className="h-full w-full border-0"
        />
        <PinOverlay
          api={api}
          iframeRef={iframeRef}
          sketchId={sketch.id}
          marks={sketchMarks}
          pinning={pinning}
          sessionId={props.sessionId}
          onClosePinning={() => setPinning(false)}
        />
      </div>
    </div>
  );
}
