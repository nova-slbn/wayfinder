import { Button, SandboxedFrame } from "@hermes/plugin-sdk";
import { useEffect, useRef, useState } from "react";
import type { WayfinderApi, WayfinderClientState } from "./api";
import { BoardCanvas } from "./board-canvas";
import { coreUnavailableNotice } from "./messages";
import { PinOverlay } from "./pin-overlay";

type PaneTab = "preview" | "checks" | "source";
type ViewportMode = "fit" | "390" | "1280";

export function WayfinderCanvasPane({ api }: { api: WayfinderApi }) {
  const [state, setState] = useState<WayfinderClientState>(() => api.getState());
  const [tab, setTab] = useState<PaneTab>("preview");
  const [viewport, setViewport] = useState<ViewportMode>("fit");
  const [pinning, setPinning] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    const unsub = api.subscribe(() => setState(api.getState()));
    const stopPoll = api.retainPolling();
    return () => {
      unsub();
      stopPoll();
    };
  }, [api]);

  const boardDetail = state.dockedBoard;
  const sketch = state.dockedSketch;
  const trial = state.dockedTrial;

  if (state.errorCode && !boardDetail && !sketch && !trial) {
    const notice = coreUnavailableNotice(state.errorCode);
    return (
      <div className="flex h-full flex-col gap-2 p-4 text-xs">
        <div className="font-semibold">{notice.heading}</div>
        {notice.lines.map((line) => (
          <div key={line} className="text-(--ui-text-secondary)">
            {line}
          </div>
        ))}
        <code className="text-[11px]">{notice.code}</code>
      </div>
    );
  }

  if (!boardDetail && !sketch && !trial) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs text-(--ui-text-secondary)">
        <div className="font-medium text-(--ui-text)">Wayfinder Board &amp; Canvas</div>
        <p>
          Click Open Board or Dock on any inline Wayfinder card, or pick a Board / Trial from the
          Wayfinder workbench.
        </p>
      </div>
    );
  }

  if (boardDetail) {
    return <BoardCanvas api={api} detail={boardDetail} />;
  }

  if (trial) {
    return (
      <div className="flex h-full min-h-0 flex-col p-3 text-xs">
        <div className="mb-2 flex items-center justify-between border-b border-(--ui-border) pb-2">
          <div className="min-w-0">
            <div className="truncate font-semibold">{trial.title}</div>
            <div className="font-mono text-[11px] text-(--ui-text-secondary)">
              {trial.project} · {trial.stage} · r{trial.round}
            </div>
          </div>
        </div>
        <p className="mb-3 whitespace-pre-wrap text-(--ui-text-secondary)">{trial.summary}</p>
        <div className="space-y-2 rounded border border-(--ui-border) p-2">
          <div>
            Branch: <code>{trial.branch}</code>
          </div>
          <div>
            Agent: <code>{trial.agentProvider || trial.agentId}</code>
          </div>
          {trial.review?.summary && <div>Review: {trial.review.summary}</div>}
        </div>
      </div>
    );
  }

  const widthStyle = viewport === "390" ? "390px" : viewport === "1280" ? "1280px" : "100%";
  const sketchMarks = state.marks.filter((m) => m.sketchId === sketch!.id);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-1 border-b border-(--ui-border) px-3 py-2 text-xs">
        <div className="flex min-w-0 items-center gap-1.5">
          {sketch!.boardId && (
            <button
              type="button"
              onClick={() => void api.dockBoard(sketch!.boardId!)}
              className="text-(--ui-text-secondary) underline hover:text-(--ui-text)"
            >
              ← Board
            </button>
          )}
          <span className="truncate font-semibold">{sketch!.title}</span>
          {sketch!.revision && sketch!.revision > 1 && (
            <span className="rounded bg-black/15 px-1 font-mono text-[10px]">
              v{sketch!.revision}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {(["fit", "390", "1280"] as ViewportMode[]).map((mode) => (
            <Button key={mode} type="button" onClick={() => setViewport(mode)}>
              {mode === "fit" ? "Fit" : mode}
            </Button>
          ))}
          <Button type="button" onClick={() => setPinning((v) => !v)}>
            {pinning ? "Done" : "Pin"}
          </Button>
        </div>
      </div>
      <div className="flex gap-2 border-b border-(--ui-border) px-3 py-1.5 text-xs">
        {(["preview", "checks", "source"] as PaneTab[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={t === tab ? "font-semibold underline" : "text-(--ui-text-secondary)"}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === "preview" && sketch!.wrappedHtml && (
        <div className="relative min-h-0 flex-1 overflow-auto bg-white">
          <div style={{ width: widthStyle, height: "100%", margin: "0 auto", position: "relative" }}>
            <SandboxedFrame
              ref={iframeRef}
              src={"data:text/html;charset=utf-8," + encodeURIComponent(sketch!.wrappedHtml)}
              title={sketch!.title}
              sandbox="allow-scripts"
              className="h-full w-full border-0"
            />
            <PinOverlay
              api={api}
              iframeRef={iframeRef}
              boardId={sketch!.boardId}
              sketchId={sketch!.id}
              marks={sketchMarks}
              pinning={pinning}
              onClosePinning={() => setPinning(false)}
            />
          </div>
        </div>
      )}
      {tab === "checks" && (
        <pre className="min-h-0 flex-1 overflow-auto p-3 font-mono text-[11px]">
          {JSON.stringify(sketch!.check, null, 2)}
        </pre>
      )}
      {tab === "source" && (
        <pre className="min-h-0 flex-1 overflow-auto p-3 font-mono text-[11px]">
          {sketch!.html || "(source omitted in list projection)"}
        </pre>
      )}
    </div>
  );
}
