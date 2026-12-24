import type { PluginContext } from "@hermes/plugin-sdk";

export type MarkIntent = "observe" | "understand" | "experiment" | "refine";
export type MarkStatus = "open" | "resolved";
export type BoardReaderPolicy = "image_only" | "image_and_pins" | "full_source";
export type BoardNodeKind = "ui" | "diagram" | "raster" | "comparison";

export interface PinRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CheckViewportReport {
  width: number;
  height: number;
  horizontalOverflow: boolean;
  overflowPx: number;
  zeroSizeInteractiveCount: number;
  bodyHeight: number;
}

export interface CheckReport {
  ok: boolean;
  rendered: boolean;
  actions?: number;
  problems: string[];
  warnings?: string[];
  diagnostics?: {
    errors: { message: string; line?: number; column?: number }[];
    consoleErrors: string[];
    failedSelector?: string;
    viewports: CheckViewportReport[];
  };
}

export interface SketchRecord {
  id: string;
  title: string;
  html?: string;
  wrappedHtml?: string;
  pngBase64?: string;
  caller: string;
  createdAt: string;
  updatedAt?: string;
  revision?: number;
  boardId?: string;
  renderer?: string;
  width?: number;
  height?: number;
  seq: number;
  sharePath?: string;
  check: CheckReport;
}

export interface BoardNodeRecord {
  nodeId: string;
  sketchId: string;
  title: string;
  kind: BoardNodeKind;
  x: number;
  y: number;
  width: number;
  height: number;
  group?: string;
  flowTo?: string[];
  author: string;
  authorRole?: string;
  renderer: string;
  summary?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BoardRecord {
  id: string;
  title: string;
  matchId?: string;
  readerPolicy: BoardReaderPolicy;
  allowedRoles?: string[];
  designMd?: string;
  nodes: BoardNodeRecord[];
  caller: string;
  createdAt: string;
  updatedAt: string;
  seq: number;
  sharePath?: string;
}

export interface BoardDetail {
  board: BoardRecord;
  sketches: Record<string, SketchRecord>;
  marks: MarkRecord[];
  sharePath: string;
}

export interface TrialSummary {
  id: string;
  project: string;
  title: string;
  summary: string;
  stage: string;
  branch: string;
  commit: string;
  round: number;
  agentId: string;
  agentProvider: string;
  updatedAt: string;
  checks?: { ok?: boolean; output?: string };
  review?: { verdict?: string; summary?: string };
  feedbackCount: number;
}

export interface MarkReplyRecord {
  id: string;
  author: string;
  authorRole?: string;
  text: string;
  createdAt: string;
}

export interface MarkRecord {
  id: string;
  boardId?: string;
  sketchId?: string;
  trialId?: string;
  intent: MarkIntent;
  status: MarkStatus;
  authorType: "human" | "agent";
  authorRole?: string;
  caller?: string;
  note: string;
  selector?: string;
  tag?: string;
  rect?: PinRect;
  normRect?: PinRect;
  textSnippet?: string;
  state?: unknown;
  replies: MarkReplyRecord[];
  resolvedBy?: string;
  resolvedAt?: string;
  summaryLine: string;
  createdAt: string;
  updatedAt?: string;
  seq: number;
}

export interface TelemetrySummary {
  totalChecks: number;
  checksPassed: number;
  checksFailed: number;
  firstPassRate: number;
  failureBreakdown: Record<string, number>;
  overflowCount: number;
  totalSketches: number;
  totalPatches: number;
  totalBoards: number;
  totalBoardReads: number;
  totalMarks: number;
  totalCaptures?: number;
  totalDesignOps?: number;
  canaryRedactions: number;
  marksPerTrial: Record<string, number>;
  byRenderer: Record<string, { posts: number; failed: number }>;
  byCaller: Record<
    string,
    { checks: number; passed: number; sketches: number; boards?: number; marks: number }
  >;
}

export interface WayfinderClientState {
  dockedBoard: BoardDetail | null;
  dockedSketch: SketchRecord | null;
  dockedTrial: TrialSummary | null;
  boards: BoardRecord[];
  sketches: SketchRecord[];
  trials: TrialSummary[];
  marks: MarkRecord[];
  telemetry: TelemetrySummary | null;
  seq: number;
  errorCode: string | null;
}

export function formatAddToChatSelection(
  board: BoardRecord,
  selectedSketchIds: string[],
): string {
  const chosenNodes = board.nodes.filter((n) => selectedSketchIds.includes(n.sketchId));
  const ids = chosenNodes.map((n) => n.sketchId).join(",");
  const labels = chosenNodes.map((n) => `"${n.title}"`).join(", ");
  return `Selected in Wayfinder board [wf:${board.id} nodes=${ids}] (${labels})`;
}

export function formatBatchedOpenMarks(
  board: BoardRecord,
  openMarks: MarkRecord[],
): string {
  const nodeBySketch = new Map(board.nodes.map((n) => [n.sketchId, n]));
  const lines = openMarks.map((m, idx) => {
    const node = m.sketchId ? nodeBySketch.get(m.sketchId) : undefined;
    const frameLabel = node ? `${node.title} (${node.sketchId})` : m.sketchId || "board";
    const loc = m.selector || (m.normRect ? `@(${m.normRect.x},${m.normRect.y})` : "frame");
    return `${idx + 1}. [${m.intent}] ${frameLabel} · ${loc}: ${m.note || "(see pin)"} [wf:${m.id}]`;
  });
  return [
    `Address open pins on Wayfinder board "${board.title}" [wf:${board.id}]:`,
    ...lines,
  ].join("\n");
}

export function createWayfinderApi(ctx: PluginContext) {
  let state: WayfinderClientState = {
    dockedBoard: null,
    dockedSketch: null,
    dockedTrial: null,
    boards: [],
    sketches: [],
    trials: [],
    marks: [],
    telemetry: null,
    seq: 0,
    errorCode: null,
  };

  const listeners = new Set<() => void>();
  const sketchCache = new Map<string, SketchRecord>();
  const boardCache = new Map<string, BoardDetail>();
  let mountedSurfaces = 0;
  let stopPoll: (() => void) | null = null;

  const emit = () => {
    for (const fn of listeners) fn();
  };

  const setState = (patch: Partial<WayfinderClientState>) => {
    state = { ...state, ...patch };
    emit();
  };

  async function restJson<T>(
    path: string,
    options?: { method?: string; body?: unknown },
  ): Promise<T> {
    const res = await ctx.rest<T & { ok?: boolean; code?: string }>(path, options);
    if (
      res &&
      typeof res === "object" &&
      (res as { ok?: boolean }).ok === false &&
      (res as { code?: string }).code
    ) {
      const code = (res as { code: string }).code;
      if (code === "wayfinder-core-unconfigured" || code === "wayfinder-core-unreachable") {
        setState({ errorCode: code });
      }
    } else if (state.errorCode) {
      setState({ errorCode: null });
    }
    return res;
  }

  async function getSketch(id: string, force = false): Promise<SketchRecord | null> {
    const cached = sketchCache.get(id);
    if (!force && cached?.wrappedHtml) return cached;
    try {
      const sketch = await restJson<SketchRecord>(`/sketches/${encodeURIComponent(id)}`);
      if (sketch?.id) {
        sketchCache.set(sketch.id, sketch);
        return sketch;
      }
    } catch {
      setState({ errorCode: "wayfinder-core-unreachable" });
    }
    return null;
  }

  async function getBoard(id: string, force = false): Promise<BoardDetail | null> {
    const cached = boardCache.get(id);
    if (!force && cached?.board) return cached;
    try {
      const detail = await restJson<BoardDetail>(`/boards/${encodeURIComponent(id)}`);
      if (detail?.board?.id) {
        boardCache.set(detail.board.id, detail);
        for (const sk of Object.values(detail.sketches ?? {})) {
          if (sk?.id) sketchCache.set(sk.id, sk);
        }
        return detail;
      }
    } catch {
      setState({ errorCode: "wayfinder-core-unreachable" });
    }
    return null;
  }

  async function refreshAll() {
    try {
      const [bd, sk, tr, mk, tm] = await Promise.all([
        restJson<{ boards: BoardRecord[] }>("/boards"),
        restJson<{ sketches: SketchRecord[] }>("/sketches"),
        restJson<{ trials: TrialSummary[] }>("/trials"),
        restJson<{ marks: MarkRecord[] }>("/marks"),
        restJson<TelemetrySummary>("/telemetry/summary"),
      ]);
      const maxSeq = [
        ...(bd.boards ?? []).map((b) => b.seq),
        ...(sk.sketches ?? []).map((s) => s.seq),
        ...(mk.marks ?? []).map((m) => m.seq),
      ].reduce((a, b) => Math.max(a, b), state.seq);
      setState({
        boards: bd.boards ?? [],
        sketches: sk.sketches ?? [],
        trials: tr.trials ?? [],
        marks: mk.marks ?? [],
        telemetry: tm ?? null,
        seq: maxSeq,
      });
    } catch {
      setState({ errorCode: "wayfinder-core-unreachable" });
    }
  }

  async function pollDelta() {
    try {
      const delta = await restJson<{
        seq: number;
        boards?: BoardRecord[];
        sketches: SketchRecord[];
        marks: MarkRecord[];
      }>(`/state?since=${state.seq}`);
      if (typeof delta?.seq !== "number" || delta.seq <= state.seq) return;

      const nextBoards = [...(delta.boards ?? []), ...state.boards]
        .filter((b, idx, arr) => arr.findIndex((x) => x.id === b.id) === idx)
        .slice(0, 50);

      const nextSketches = [...(delta.sketches ?? []), ...state.sketches]
        .filter((s, idx, arr) => arr.findIndex((x) => x.id === s.id) === idx)
        .slice(0, 50);
      for (const s of delta.sketches ?? []) {
        if (s.wrappedHtml) sketchCache.set(s.id, s);
      }

      const nextMarks = [...(delta.marks ?? []), ...state.marks]
        .filter((m, idx, arr) => arr.findIndex((x) => x.id === m.id) === idx)
        .slice(0, 150);

      const updatedDockedSketch =
        state.dockedSketch && delta.sketches?.find((s) => s.id === state.dockedSketch?.id);

      let updatedDockedBoard: BoardDetail | undefined;
      if (state.dockedBoard) {
        const activeId = state.dockedBoard.board.id;
        const boardTouched =
          delta.boards?.some((b) => b.id === activeId) ||
          delta.sketches?.some((s) => s.boardId === activeId) ||
          delta.marks?.some((m) => m.boardId === activeId);
        if (boardTouched) {
          const refreshed = await getBoard(activeId, true);
          if (refreshed) updatedDockedBoard = refreshed;
        }
      }

      for (const b of delta.boards ?? []) {
        if (!state.dockedBoard || b.id !== state.dockedBoard.board.id) {
          boardCache.delete(b.id);
        }
      }

      setState({
        seq: delta.seq,
        boards: nextBoards,
        sketches: nextSketches,
        marks: nextMarks,
        ...(updatedDockedSketch ? { dockedSketch: updatedDockedSketch } : {}),
        ...(updatedDockedBoard ? { dockedBoard: updatedDockedBoard } : {}),
      });
    } catch {
      // Transient poll failure; keep last good state.
    }
  }

  function retainPolling() {
    mountedSurfaces++;
    if (mountedSurfaces === 1 && !stopPoll) {
      stopPoll = ctx.setInterval(() => {
        void pollDelta();
      }, 2500);
    }
    return () => {
      mountedSurfaces = Math.max(0, mountedSurfaces - 1);
      if (mountedSurfaces === 0 && stopPoll) {
        stopPoll();
        stopPoll = null;
      }
    };
  }

  async function dockSketch(sketchOrId: SketchRecord | string) {
    const full =
      typeof sketchOrId === "string"
        ? await getSketch(sketchOrId, true)
        : sketchOrId.wrappedHtml
          ? sketchOrId
          : await getSketch(sketchOrId.id, true);
    if (!full) return null;
    setState({ dockedSketch: full, dockedBoard: null, dockedTrial: null });
    return full;
  }

  async function dockBoard(boardOrId: BoardRecord | BoardDetail | string) {
    const id =
      typeof boardOrId === "string"
        ? boardOrId
        : "board" in boardOrId
          ? boardOrId.board.id
          : boardOrId.id;
    const full = await getBoard(id, true);
    if (!full) return null;
    setState({ dockedBoard: full, dockedSketch: null, dockedTrial: null });
    return full;
  }

  function dockTrial(trial: TrialSummary) {
    setState({ dockedTrial: trial, dockedBoard: null, dockedSketch: null });
  }

  async function createMark(payload: {
    boardId?: string;
    sketchId?: string;
    trialId?: string;
    intent: MarkIntent;
    note: string;
    selector?: string;
    tag?: string;
    rect?: PinRect;
    normRect?: PinRect;
    viewport?: { width: number; height: number };
    textSnippet?: string;
    state?: unknown;
    strokes?: Array<Array<{ x: number; y: number }>>;
    target?: string;
  }) {
    const res = await restJson<{
      ok: boolean;
      mark?: MarkRecord;
      summaryLine?: string;
      code?: string;
    }>("/marks", { method: "POST", body: payload });
    if (res.ok && res.mark) {
      const nextMarks = [res.mark, ...state.marks].slice(0, 150);
      let nextDockedBoard = state.dockedBoard;
      if (nextDockedBoard && res.mark.boardId === nextDockedBoard.board.id) {
        nextDockedBoard = {
          ...nextDockedBoard,
          marks: [res.mark, ...nextDockedBoard.marks],
        };
        boardCache.set(nextDockedBoard.board.id, nextDockedBoard);
      }
      setState({
        marks: nextMarks,
        ...(nextDockedBoard ? { dockedBoard: nextDockedBoard } : {}),
        seq: Math.max(state.seq, res.mark.seq),
      });
    }
    return res;
  }

  async function updateMarkThread(
    markId: string,
    payload: { status?: MarkStatus; reply?: string },
  ) {
    const res = await restJson<{ ok: boolean; mark?: MarkRecord; code?: string }>(
      `/marks/${encodeURIComponent(markId)}`,
      { method: "PATCH", body: payload },
    );
    if (res.ok && res.mark) {
      const updated = res.mark;
      const nextMarks = state.marks.map((m) => (m.id === updated.id ? updated : m));
      let nextDockedBoard = state.dockedBoard;
      if (nextDockedBoard && updated.boardId === nextDockedBoard.board.id) {
        nextDockedBoard = {
          ...nextDockedBoard,
          marks: nextDockedBoard.marks.map((m) => (m.id === updated.id ? updated : m)),
        };
        boardCache.set(nextDockedBoard.board.id, nextDockedBoard);
      }
      setState({
        marks: nextMarks,
        ...(nextDockedBoard ? { dockedBoard: nextDockedBoard } : {}),
        seq: Math.max(state.seq, updated.seq),
      });
    }
    return res;
  }

  async function updateBoardLayout(
    boardId: string,
    patch: {
      title?: string;
      readerPolicy?: BoardReaderPolicy;
      designMd?: string;
      nodes?: Array<{ nodeId: string; x?: number; y?: number; group?: string; flowTo?: string[] }>;
    },
  ) {
    const res = await restJson<{ ok: boolean; board?: BoardRecord; sharePath?: string }>(
      `/boards/${encodeURIComponent(boardId)}`,
      { method: "PATCH", body: patch },
    );
    if (res.ok && res.board) {
      const refreshed = await getBoard(boardId, true);
      if (refreshed && state.dockedBoard?.board.id === boardId) {
        setState({ dockedBoard: refreshed });
      }
    }
    return res;
  }

  return {
    getState: () => state,
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    retainPolling,
    refreshAll,
    getSketch,
    getBoard,
    dockSketch,
    dockBoard,
    dockTrial,
    createMark,
    updateMarkThread,
    updateBoardLayout,
  };
}

export type WayfinderApi = ReturnType<typeof createWayfinderApi>;
