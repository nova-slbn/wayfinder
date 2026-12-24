import { Button } from "@hermes/plugin-sdk";
import { useEffect, useState } from "react";
import type { WayfinderApi, WayfinderClientState } from "./api";
import { coreUnavailableNotice } from "./messages";

type WorkbenchTab = "boards" | "sketches" | "trials" | "telemetry";

export function WayfinderWorkbenchPage({ api }: { api: WayfinderApi }) {
  const [state, setState] = useState<WayfinderClientState>(() => api.getState());
  const [tab, setTab] = useState<WorkbenchTab>("boards");

  useEffect(() => {
    const unsub = api.subscribe(() => setState(api.getState()));
    const stopPoll = api.retainPolling();
    void api.refreshAll();
    return () => {
      unsub();
      stopPoll();
    };
  }, [api]);

  const notice = state.errorCode ? coreUnavailableNotice(state.errorCode) : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 p-5 text-xs">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Wayfinder v2</h1>
          <p className="text-(--ui-text-secondary)">
            Spatial multi-frame boards, swappable renderer models, persistent pin threads, and
            Workshop trials.
          </p>
        </div>
        <Button type="button" onClick={() => void api.refreshAll()}>
          Refresh
        </Button>
      </div>

      {notice && (
        <div role="alert" className="space-y-1 rounded-lg border border-(--ui-border) p-3">
          <div className="font-semibold">{notice.heading}</div>
          {notice.lines.map((line) => (
            <div key={line} className="text-(--ui-text-secondary)">
              {line}
            </div>
          ))}
          <code className="block text-[11px]">{notice.code}</code>
        </div>
      )}

      <div className="flex gap-3 border-b border-(--ui-border) pb-2">
        {(["boards", "sketches", "trials", "telemetry"] as WorkbenchTab[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={t === tab ? "font-semibold underline" : "text-(--ui-text-secondary)"}
          >
            {t[0].toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {tab === "boards" && (
          <div className="grid gap-3 md:grid-cols-2">
            {state.boards.map((bd) => {
              const openPins = state.marks.filter(
                (m) => m.boardId === bd.id && m.status !== "resolved",
              ).length;
              const renderers = [...new Set(bd.nodes.map((n) => n.renderer))].join(", ");
              return (
                <div
                  key={bd.id}
                  className="space-y-2 rounded-lg border border-(--ui-border) p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold">{bd.title}</span>
                    <span className="font-mono text-[11px] text-(--ui-text-secondary)">
                      {bd.id}
                    </span>
                  </div>
                  <div className="text-(--ui-text-secondary)">
                    {bd.nodes.length} frame(s) · policy: <code>{bd.readerPolicy}</code>
                    {bd.matchId ? ` · match: ${bd.matchId}` : ""}
                    {openPins ? ` · ${openPins} open pin(s)` : ""}
                  </div>
                  {renderers && (
                    <div className="truncate font-mono text-[11px] text-(--ui-text-secondary)">
                      Renderer: {renderers}
                    </div>
                  )}
                  <Button type="button" onClick={() => void api.dockBoard(bd.id)}>
                    Open Board in Pane
                  </Button>
                </div>
              );
            })}
            {!state.boards.length && (
              <div className="text-(--ui-text-secondary)">No boards created yet.</div>
            )}
          </div>
        )}

        {tab === "sketches" && (
          <div className="grid gap-3 md:grid-cols-2">
            {state.sketches.map((sk) => (
              <div key={sk.id} className="space-y-2 rounded-lg border border-(--ui-border) p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold">{sk.title}</span>
                  <span className="font-mono text-[11px] text-(--ui-text-secondary)">
                    {sk.id}
                    {sk.revision && sk.revision > 1 ? ` · v${sk.revision}` : ""}
                  </span>
                </div>
                <div className="text-(--ui-text-secondary)">
                  Caller: {sk.caller} · {sk.check?.ok ? "verified" : "failed"}
                  {sk.renderer ? ` · ${sk.renderer}` : ""}
                </div>
                <Button type="button" onClick={() => void api.dockSketch(sk.id)}>
                  Dock in Pane
                </Button>
              </div>
            ))}
            {!state.sketches.length && (
              <div className="text-(--ui-text-secondary)">No sketches stored yet.</div>
            )}
          </div>
        )}

        {tab === "trials" && (
          <div className="space-y-3">
            {state.trials.map((tr) => (
              <div
                key={tr.id}
                className="space-y-1.5 rounded-lg border border-(--ui-border) p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{tr.title}</span>
                  <span className="rounded border border-(--ui-border) px-1.5 py-0.5 font-mono text-[11px]">
                    {tr.stage}
                  </span>
                </div>
                <div className="text-(--ui-text-secondary)">
                  {tr.project} · {tr.branch} · round {tr.round}
                </div>
                <p className="text-(--ui-text-secondary)">{tr.summary}</p>
                <Button type="button" onClick={() => api.dockTrial(tr)}>
                  Inspect in Pane
                </Button>
              </div>
            ))}
            {!state.trials.length && (
              <div className="text-(--ui-text-secondary)">No Workshop trials found.</div>
            )}
          </div>
        )}

        {tab === "telemetry" && state.telemetry && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <div className="rounded-lg border border-(--ui-border) p-3">
                <div className="text-(--ui-text-secondary)">Checks (First-pass)</div>
                <div className="text-lg font-semibold">
                  {state.telemetry.totalChecks} ({state.telemetry.firstPassRate}%)
                </div>
              </div>
              <div className="rounded-lg border border-(--ui-border) p-3">
                <div className="text-(--ui-text-secondary)">Boards / Reads</div>
                <div className="text-lg font-semibold">
                  {state.telemetry.totalBoards ?? 0} / {state.telemetry.totalBoardReads ?? 0}
                </div>
              </div>
              <div className="rounded-lg border border-(--ui-border) p-3">
                <div className="text-(--ui-text-secondary)">Sketches / Patches</div>
                <div className="text-lg font-semibold">
                  {state.telemetry.totalSketches} / {state.telemetry.totalPatches ?? 0}
                </div>
              </div>
              <div className="rounded-lg border border-(--ui-border) p-3">
                <div className="text-(--ui-text-secondary)">Marks / Canaries Scrubbed</div>
                <div className="text-lg font-semibold">
                  {state.telemetry.totalMarks} / {state.telemetry.canaryRedactions ?? 0}
                </div>
              </div>
            </div>
            {state.telemetry.byRenderer &&
              Object.keys(state.telemetry.byRenderer).length > 0 && (
                <div className="rounded-lg border border-(--ui-border) p-3">
                  <div className="mb-2 font-semibold">Posts by Board Renderer Model</div>
                  <pre className="font-mono text-[11px]">
                    {JSON.stringify(state.telemetry.byRenderer, null, 2)}
                  </pre>
                </div>
              )}
            <div className="rounded-lg border border-(--ui-border) p-3">
              <div className="mb-2 font-semibold">Caught failure breakdown</div>
              <pre className="font-mono text-[11px]">
                {JSON.stringify(state.telemetry.failureBreakdown, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
