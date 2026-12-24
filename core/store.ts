import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { CheckReport } from "../server/check-tool";
import { pinInspectorScript, resumeScript, sketchTitle } from "../shared/logic/preview";
import { runtimePrefix } from "../shared/runtime";
import { buildFallbackPngBase64, type BoardNodeKind } from "./renderer";

export type MarkIntent = "observe" | "understand" | "experiment" | "refine";
export type MarkStatus = "open" | "resolved";
export type BoardReaderPolicy = "image_only" | "image_and_pins" | "full_source";

export interface StoredSketchRevision {
  revision: number;
  html: string;
  updatedAt: string;
  caller: string;
}

export interface StoredSketch {
  id: string;
  title: string;
  html: string;
  wrappedHtml: string;
  check: CheckReport;
  caller: string;
  createdAt: string;
  updatedAt?: string;
  revision: number;
  parentId?: string;
  boardId?: string;
  renderer?: string;
  width?: number;
  height?: number;
  screenshotPath?: string;
  history?: StoredSketchRevision[];
  seq: number;
}

export interface MarkPinRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MarkReply {
  id: string;
  author: string;
  authorRole?: string;
  text: string;
  createdAt: string;
}

export interface StoredMark {
  id: string;
  boardId?: string;
  sketchId?: string;
  trialId?: string;
  intent: MarkIntent;
  status: MarkStatus;
  authorType: "human" | "agent";
  authorRole?: string;
  note: string;
  selector?: string;
  tag?: string;
  rect?: MarkPinRect;
  normRect?: MarkPinRect;
  textSnippet?: string;
  state?: unknown;
  strokes?: Array<Array<{ x: number; y: number }>>;
  screenshotPath?: string;
  target?: string;
  caller: string;
  replies: MarkReply[];
  resolvedBy?: string;
  resolvedAt?: string;
  summaryLine: string;
  createdAt: string;
  updatedAt?: string;
  seq: number;
}

export interface BoardNode {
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

export interface StoredBoard {
  id: string;
  title: string;
  matchId?: string;
  readerPolicy: BoardReaderPolicy;
  allowedRoles?: string[];
  /** Stored server-side only; stripped via toPublicBoard() before returning over HTTP/MCP. */
  canaryStrings?: string[];
  designMd?: string;
  nodes: BoardNode[];
  caller: string;
  createdAt: string;
  updatedAt: string;
  seq: number;
}

export type PublicBoard = Omit<StoredBoard, "canaryStrings">;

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
  checks?: unknown;
  review?: unknown;
  build?: unknown;
  feedbackCount: number;
}

const FRAME_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'";

const HIDDEN_MATCH_PATH_RE = /(?:^|[\s"'`(=:])(?:[^\s"'`()]*\/)?(?:mutator|faulty-copy|hidden-tests|\.sentai-hidden)(?:\/[^\s"'`)]*)?/gi;

export function scrubSecrets(text: string): string {
  return text
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [REDACTED]")
    .replace(/\b(sk-[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{20,})\b/g, "[REDACTED]")
    .replace(/-----BEGIN [A-Z ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+PRIVATE KEY-----/g, "[REDACTED_KEY]")
    .replace(/\b(api_key|token|secret|password)\s*[:=]\s*["']?[A-Za-z0-9._-]{8,}["']?/gi, "$1=[REDACTED]");
}

export function scrubWithCanaries(
  text: string,
  canaries?: readonly string[],
  enforceMatchBoundaries = false,
): { text: string; canaryHits: number } {
  let out = scrubSecrets(text);
  let canaryHits = 0;
  if (enforceMatchBoundaries) {
    out = out.replace(HIDDEN_MATCH_PATH_RE, () => {
      canaryHits++;
      return " [REDACTED_MATCH_PATH]";
    });
  }
  if (canaries?.length) {
    for (const raw of canaries) {
      const needle = raw.trim();
      if (needle.length < 3) continue;
      const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(escaped, "gi");
      out = out.replace(re, () => {
        canaryHits++;
        return "[REDACTED_CANARY]";
      });
    }
  }
  return { text: out, canaryHits };
}

export function clampNormRect(rect: MarkPinRect): MarkPinRect {
  const clamp = (n: number) => Math.max(0, Math.min(1000, Math.round(Number.isFinite(n) ? n : 0)));
  return {
    x: clamp(rect.x),
    y: clamp(rect.y),
    width: clamp(rect.width),
    height: clamp(rect.height),
  };
}

export function toPublicBoard(board: StoredBoard): PublicBoard {
  const { canaryStrings: _c, ...pub } = board;
  return pub;
}

export function buildWrappedHtml(html: string): string {
  return (
    '<!doctype html><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="' +
    FRAME_CSP +
    '">' +
    resumeScript("v2") +
    pinInspectorScript() +
    runtimePrefix(html) +
    html
  );
}

async function writeAtomic(filePath: string, content: string | Buffer) {
  const tmp = `${filePath}.tmp.${randomUUID()}`;
  await writeFile(tmp, content, { mode: 0o600 });
  await rename(tmp, filePath);
}

export class CoreStore {
  private seq = 0;
  private initialized = false;

  constructor(
    private readonly dataDir: string,
    private readonly workshopDir: string,
  ) {}

  get sketchesDir() {
    return join(this.dataDir, "sketches");
  }
  get boardsDir() {
    return join(this.dataDir, "boards");
  }
  get marksDir() {
    return join(this.dataDir, "marks");
  }
  get screenshotsDir() {
    return join(this.dataDir, "screenshots");
  }
  get receiptsDir() {
    return join(this.dataDir, "receipts");
  }
  get telemetryFile() {
    return join(this.dataDir, "telemetry.jsonl");
  }

  async init() {
    if (this.initialized) return;
    await Promise.all([
      mkdir(this.sketchesDir, { recursive: true, mode: 0o700 }),
      mkdir(this.boardsDir, { recursive: true, mode: 0o700 }),
      mkdir(this.marksDir, { recursive: true, mode: 0o700 }),
      mkdir(this.screenshotsDir, { recursive: true, mode: 0o700 }),
      mkdir(this.receiptsDir, { recursive: true, mode: 0o700 }),
    ]);
    let maxSeq = 0;
    for (const dir of [this.sketchesDir, this.boardsDir, this.marksDir]) {
      const files = await readdir(dir).catch(() => []);
      for (const file of files) {
        if (!file.endsWith(".json")) continue;
        try {
          const item = JSON.parse(await readFile(join(dir, file), "utf8")) as { seq?: number };
          if (typeof item.seq === "number" && item.seq > maxSeq) maxSeq = item.seq;
        } catch {
          // Skip unreadable files.
        }
      }
    }
    this.seq = maxSeq;
    this.initialized = true;
  }

  currentSeq() {
    return this.seq;
  }

  private async persistSketchPng(
    sketchId: string,
    base64Input: string | undefined,
    fallbackSeed: string,
    ensurePng: boolean,
  ): Promise<string | undefined> {
    const rawB64 = base64Input
      ? base64Input.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "").replace(/\s+/g, "")
      : ensurePng
        ? buildFallbackPngBase64(fallbackSeed)
        : "";
    if (!rawB64) return undefined;
    const buf = Buffer.from(rawB64, "base64");
    if (buf.length === 0 || buf.length > 4 * 1024 * 1024) return undefined;
    const outPath = join(this.screenshotsDir, `${sketchId}.png`);
    await writeAtomic(outPath, buf);
    return outPath;
  }

  async saveSketch(input: {
    id?: string;
    html: string;
    title?: string;
    caller?: string;
    check: CheckReport;
    imageBase64?: string;
    ensurePng?: boolean;
    boardId?: string;
    renderer?: string;
    width?: number;
    height?: number;
    parentId?: string;
  }): Promise<StoredSketch> {
    await this.init();
    const id =
      input.id && /^sk-[a-f0-9]{6,64}$/.test(input.id)
        ? input.id
        : `sk-${createHash("sha256").update(input.html).digest("hex").slice(0, 12)}`;
    const existing = await this.getSketch(id);
    const seq = ++this.seq;
    const now = new Date().toISOString();
    const screenshotB64 = input.imageBase64 || input.check.diagnostics?.screenshotBase64;
    const screenshotPath =
      (await this.persistSketchPng(id, screenshotB64, input.title || input.html.slice(0, 120), Boolean(input.ensurePng))) ??
      existing?.screenshotPath;

    const checkWithoutGiantB64: CheckReport = input.check.diagnostics?.screenshotBase64
      ? {
          ...input.check,
          diagnostics: {
            ...input.check.diagnostics,
            screenshotBase64: undefined,
          },
        }
      : input.check;

    const record: StoredSketch = {
      id,
      title: input.title?.trim() || existing?.title || sketchTitle(input.html),
      html: input.html,
      wrappedHtml: buildWrappedHtml(input.html),
      check: checkWithoutGiantB64,
      caller: input.caller || existing?.caller || "unknown",
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      revision: existing ? (existing.revision || 1) + 1 : 1,
      ...(input.parentId ? { parentId: input.parentId } : existing?.parentId ? { parentId: existing.parentId } : {}),
      ...(input.boardId ? { boardId: input.boardId } : existing?.boardId ? { boardId: existing.boardId } : {}),
      ...(input.renderer ? { renderer: input.renderer } : existing?.renderer ? { renderer: existing.renderer } : {}),
      ...(input.width ? { width: input.width } : existing?.width ? { width: existing.width } : {}),
      ...(input.height ? { height: input.height } : existing?.height ? { height: existing.height } : {}),
      ...(screenshotPath ? { screenshotPath } : {}),
      ...(existing?.history ? { history: existing.history } : {}),
      seq,
    };
    await writeAtomic(join(this.sketchesDir, `${id}.json`), JSON.stringify(record, null, 2));
    return record;
  }

  async updateSketchInPlace(input: {
    id: string;
    html: string;
    title?: string;
    caller?: string;
    check: CheckReport;
    ensurePng?: boolean;
  }): Promise<StoredSketch | null> {
    await this.init();
    const existing = await this.getSketch(input.id);
    if (!existing) return null;
    const seq = ++this.seq;
    const now = new Date().toISOString();
    const priorEntry: StoredSketchRevision = {
      revision: existing.revision || 1,
      html: existing.html,
      updatedAt: existing.updatedAt || existing.createdAt,
      caller: existing.caller,
    };
    const history = [...(existing.history ?? []).slice(-9), priorEntry];
    const screenshotPath =
      (await this.persistSketchPng(
        existing.id,
        input.check.diagnostics?.screenshotBase64,
        input.title || input.html.slice(0, 120),
        Boolean(input.ensurePng ?? Boolean(existing.screenshotPath)),
      )) ?? existing.screenshotPath;

    const cleanCheck: CheckReport = input.check.diagnostics?.screenshotBase64
      ? {
          ...input.check,
          diagnostics: { ...input.check.diagnostics, screenshotBase64: undefined },
        }
      : input.check;

    const updated: StoredSketch = {
      ...existing,
      title: input.title?.trim() || existing.title || sketchTitle(input.html),
      html: input.html,
      wrappedHtml: buildWrappedHtml(input.html),
      check: cleanCheck,
      caller: input.caller || existing.caller,
      updatedAt: now,
      revision: (existing.revision || 1) + 1,
      ...(screenshotPath ? { screenshotPath } : {}),
      history,
      seq,
    };
    await writeAtomic(join(this.sketchesDir, `${existing.id}.json`), JSON.stringify(updated, null, 2));

    if (existing.boardId) {
      const board = await this.getBoard(existing.boardId);
      if (board) {
        const node = board.nodes.find((n) => n.sketchId === existing.id);
        if (node) {
          node.title = updated.title;
          node.updatedAt = now;
          board.updatedAt = now;
          board.seq = ++this.seq;
          await writeAtomic(join(this.boardsDir, `${board.id}.json`), JSON.stringify(board, null, 2));
        }
      }
    }

    return updated;
  }

  async getSketch(rawId: string): Promise<StoredSketch | null> {
    const id = rawId.replace(/^wf:/, "");
    if (!/^sk-[a-f0-9]{6,64}$/.test(id)) return null;
    try {
      const parsed = JSON.parse(await readFile(join(this.sketchesDir, `${id}.json`), "utf8")) as StoredSketch;
      return { ...parsed, revision: parsed.revision || 1 };
    } catch {
      return null;
    }
  }

  async readSketchPng(id: string): Promise<Buffer | null> {
    const sk = await this.getSketch(id);
    if (!sk?.screenshotPath) return null;
    return readFile(sk.screenshotPath).catch(() => null);
  }

  async listSketches(limit = 50): Promise<StoredSketch[]> {
    await this.init();
    const files = await readdir(this.sketchesDir).catch(() => []);
    const records: StoredSketch[] = [];
    for (const file of files) {
      if (!file.endsWith(".json")) continue;
      try {
        const sk = JSON.parse(await readFile(join(this.sketchesDir, file), "utf8")) as StoredSketch;
        records.push({ ...sk, revision: sk.revision || 1 });
      } catch {
        // Ignore corrupt files.
      }
    }
    return records.sort((a, b) => b.seq - a.seq).slice(0, limit);
  }

  async upsertBoard(input: {
    boardId?: string;
    newBoardId?: string;
    title?: string;
    matchId?: string;
    readerPolicy?: BoardReaderPolicy;
    allowedRoles?: string[];
    canaryStrings?: string[];
    designMd?: string;
    caller?: string;
    nodes: Array<{
      nodeId?: string;
      sketchId: string;
      title: string;
      kind: BoardNodeKind;
      x?: number;
      y?: number;
      width: number;
      height: number;
      group?: string;
      flowTo?: string[];
      author: string;
      authorRole?: string;
      renderer: string;
      summary?: string;
    }>;
  }): Promise<{ board: StoredBoard; addedNodeIds: string[]; canaryHits: number }> {
    await this.init();
    const existing = input.boardId ? await this.getBoard(input.boardId) : null;
    if (input.boardId && !existing) {
      throw Object.assign(new Error(`Board not found: ${input.boardId}`), { code: "board-not-found" });
    }
    const id =
      existing?.id ??
      (input.newBoardId && /^bd-[a-f0-9]{6,32}$/.test(input.newBoardId)
        ? input.newBoardId
        : `bd-${randomUUID().replace(/-/g, "").slice(0, 10)}`);
    const now = new Date().toISOString();
    const matchId = input.matchId?.trim() || existing?.matchId;
    const canaries = input.canaryStrings?.length
      ? [...new Set([...(existing?.canaryStrings ?? []), ...input.canaryStrings])]
      : existing?.canaryStrings;
    const enforceMatch = Boolean(matchId || canaries?.length);

    let canaryHits = 0;
    const cleanText = (s: string) => {
      const r = scrubWithCanaries(s, canaries, enforceMatch);
      canaryHits += r.canaryHits;
      return r.text;
    };

    const currentNodes: BoardNode[] = existing ? [...existing.nodes] : [];
    const addedNodeIds: string[] = [];
    const gap = 48;
    const cols = 3;

    for (const n of input.nodes) {
      const idx = currentNodes.length;
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const autoX = col * (Math.max(360, n.width) + gap);
      const autoY = row * (Math.max(320, n.height) + gap);
      const nodeId =
        n.nodeId && /^n-[a-zA-Z0-9_-]{2,32}$/.test(n.nodeId)
          ? n.nodeId
          : `n-${randomUUID().replace(/-/g, "").slice(0, 8)}`;
      const cleanedTitle = cleanText(n.title.trim() || "Frame");
      const cleanedSummary = n.summary ? cleanText(n.summary.trim().slice(0, 300)) : undefined;

      const nodeRecord: BoardNode = {
        nodeId,
        sketchId: n.sketchId,
        title: cleanedTitle,
        kind: n.kind,
        x: typeof n.x === "number" && Number.isFinite(n.x) ? Math.round(n.x) : autoX,
        y: typeof n.y === "number" && Number.isFinite(n.y) ? Math.round(n.y) : autoY,
        width: Math.max(240, Math.min(1920, Math.round(n.width))),
        height: Math.max(180, Math.min(1440, Math.round(n.height))),
        ...(n.group ? { group: cleanText(n.group.trim().slice(0, 60)) } : {}),
        ...(n.flowTo?.length ? { flowTo: n.flowTo.slice(0, 12) } : {}),
        author: n.author || input.caller || "unknown",
        ...(n.authorRole ? { authorRole: n.authorRole } : {}),
        renderer: n.renderer,
        ...(cleanedSummary ? { summary: cleanedSummary } : {}),
        createdAt: now,
        updatedAt: now,
      };
      const existingIdx = currentNodes.findIndex((x) => x.nodeId === nodeId);
      if (existingIdx >= 0) {
        currentNodes[existingIdx] = { ...currentNodes[existingIdx], ...nodeRecord, createdAt: currentNodes[existingIdx].createdAt };
      } else {
        currentNodes.push(nodeRecord);
      }
      addedNodeIds.push(nodeId);
    }

    const designMd =
      input.designMd === undefined
        ? existing?.designMd
        : input.designMd
          ? cleanText(input.designMd.slice(0, 32000))
          : undefined;
    const seq = ++this.seq;
    const rawTitle = input.title?.trim() || existing?.title || currentNodes[0]?.title || "Wayfinder Board";
    const board: StoredBoard = {
      id,
      title: cleanText(rawTitle),
      ...(matchId ? { matchId } : {}),
      readerPolicy: input.readerPolicy ?? existing?.readerPolicy ?? "image_and_pins",
      ...(input.allowedRoles?.length
        ? { allowedRoles: input.allowedRoles }
        : existing?.allowedRoles?.length
          ? { allowedRoles: existing.allowedRoles }
          : {}),
      ...(canaries?.length ? { canaryStrings: canaries } : {}),
      ...(designMd ? { designMd } : {}),
      nodes: currentNodes,
      caller: input.caller || existing?.caller || "unknown",
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      seq,
    };

    await writeAtomic(join(this.boardsDir, `${id}.json`), JSON.stringify(board, null, 2));
    return { board, addedNodeIds, canaryHits };
  }

  async updateBoardLayout(
    rawId: string,
    patch: {
      title?: string;
      readerPolicy?: BoardReaderPolicy;
      designMd?: string;
      nodes?: Array<{ nodeId: string; x?: number; y?: number; group?: string; flowTo?: string[] }>;
    },
  ): Promise<StoredBoard | null> {
    const existing = await this.getBoard(rawId);
    if (!existing) return null;
    const now = new Date().toISOString();
    const enforceMatch = Boolean(existing.matchId || existing.canaryStrings?.length);
    const nextNodes = existing.nodes.map((node) => {
      const p = patch.nodes?.find((u) => u.nodeId === node.nodeId);
      if (!p) return node;
      return {
        ...node,
        ...(typeof p.x === "number" && Number.isFinite(p.x) ? { x: Math.round(p.x) } : {}),
        ...(typeof p.y === "number" && Number.isFinite(p.y) ? { y: Math.round(p.y) } : {}),
        ...(p.group !== undefined
          ? { group: p.group ? scrubWithCanaries(p.group, existing.canaryStrings, enforceMatch).text : undefined }
          : {}),
        ...(p.flowTo !== undefined ? { flowTo: p.flowTo } : {}),
        updatedAt: now,
      };
    });
    const updated: StoredBoard = {
      ...existing,
      ...(patch.title?.trim()
        ? { title: scrubWithCanaries(patch.title.trim(), existing.canaryStrings, enforceMatch).text }
        : {}),
      ...(patch.readerPolicy ? { readerPolicy: patch.readerPolicy } : {}),
      nodes: nextNodes,
      updatedAt: now,
      seq: ++this.seq,
    };
    if (patch.designMd !== undefined) {
      const cleaned = patch.designMd
        ? scrubWithCanaries(patch.designMd.slice(0, 32000), existing.canaryStrings, enforceMatch).text
        : "";
      if (cleaned) updated.designMd = cleaned;
      else delete updated.designMd;
    }
    await writeAtomic(join(this.boardsDir, `${existing.id}.json`), JSON.stringify(updated, null, 2));
    return updated;
  }

  async getBoard(rawId: string): Promise<StoredBoard | null> {
    const id = rawId.replace(/^wf:/, "");
    if (!/^bd-[a-f0-9]{6,32}$/.test(id)) return null;
    try {
      return JSON.parse(await readFile(join(this.boardsDir, `${id}.json`), "utf8")) as StoredBoard;
    } catch {
      return null;
    }
  }

  async listBoards(filter: { matchId?: string; limit?: number } = {}): Promise<PublicBoard[]> {
    await this.init();
    const files = await readdir(this.boardsDir).catch(() => []);
    const boards: PublicBoard[] = [];
    for (const file of files) {
      if (!file.endsWith(".json")) continue;
      try {
        const b = JSON.parse(await readFile(join(this.boardsDir, file), "utf8")) as StoredBoard;
        if (filter.matchId && b.matchId !== filter.matchId) continue;
        boards.push(toPublicBoard(b));
      } catch {
        // Ignore corrupt files.
      }
    }
    return boards.sort((a, b) => b.seq - a.seq).slice(0, filter.limit ?? 50);
  }

  async saveMark(input: {
    boardId?: string;
    sketchId?: string;
    trialId?: string;
    intent: MarkIntent;
    status?: MarkStatus;
    authorType?: "human" | "agent";
    authorRole?: string;
    note: string;
    selector?: string;
    tag?: string;
    rect?: MarkPinRect;
    normRect?: MarkPinRect;
    viewport?: { width: number; height: number };
    textSnippet?: string;
    state?: unknown;
    strokes?: Array<Array<{ x: number; y: number }>>;
    imageBase64?: string;
    target?: string;
    caller?: string;
  }): Promise<StoredMark & { canaryHits?: number }> {
    await this.init();
    const id = `m-${randomUUID().replace(/-/g, "").slice(0, 10)}`;
    const seq = ++this.seq;

    let board = input.boardId ? await this.getBoard(input.boardId) : null;
    if (!board && input.sketchId) {
      const sk = await this.getSketch(input.sketchId);
      if (sk?.boardId) board = await this.getBoard(sk.boardId);
    }
    const enforceMatch = Boolean(board?.matchId || board?.canaryStrings?.length);
    const noteScrub = scrubWithCanaries(input.note.trim(), board?.canaryStrings, enforceMatch);
    const cleanNote = noteScrub.text;
    const snipScrub = input.textSnippet
      ? scrubWithCanaries(input.textSnippet.trim().slice(0, 160), board?.canaryStrings, enforceMatch)
      : undefined;
    const cleanSnippet = snipScrub?.text;
    const canaryHits = noteScrub.canaryHits + (snipScrub?.canaryHits ?? 0);

    let screenshotPath: string | undefined;
    if (input.imageBase64) {
      const cleanB64 = input.imageBase64.replace(/^data:image\/png;base64,/, "");
      const buf = Buffer.from(cleanB64, "base64");
      if (buf.length > 0 && buf.length <= 2 * 1024 * 1024) {
        screenshotPath = join(this.screenshotsDir, `${id}.png`);
        await writeAtomic(screenshotPath, buf);
      }
    }

    let computedNorm: MarkPinRect | undefined = input.normRect ? clampNormRect(input.normRect) : undefined;
    if (!computedNorm && input.rect && input.viewport && input.viewport.width > 0 && input.viewport.height > 0) {
      computedNorm = clampNormRect({
        x: (input.rect.x / input.viewport.width) * 1000,
        y: (input.rect.y / input.viewport.height) * 1000,
        width: (input.rect.width / input.viewport.width) * 1000,
        height: (input.rect.height / input.viewport.height) * 1000,
      });
    }

    const where =
      input.selector ||
      (computedNorm ? `region(${computedNorm.x},${computedNorm.y})` : undefined) ||
      input.tag ||
      (input.trialId ? `trial:${input.trialId}` : "canvas");
    const frameTag = input.sketchId ? ` on ${input.sketchId}` : "";
    const summaryLine = `Pinned note${frameTag} (${where}) · intent: ${input.intent}${cleanNote ? ` — ${cleanNote}` : ""} [wf:${id}]`;
    const now = new Date().toISOString();
    const resolvedBoardId = input.boardId || board?.id;

    const record: StoredMark = {
      id,
      ...(resolvedBoardId ? { boardId: resolvedBoardId } : {}),
      ...(input.sketchId ? { sketchId: input.sketchId } : {}),
      ...(input.trialId ? { trialId: input.trialId } : {}),
      intent: input.intent,
      status: input.status ?? "open",
      authorType: input.authorType ?? "human",
      ...(input.authorRole ? { authorRole: input.authorRole } : {}),
      note: cleanNote,
      ...(input.selector ? { selector: input.selector } : {}),
      ...(input.tag ? { tag: input.tag } : {}),
      ...(input.rect ? { rect: input.rect } : {}),
      ...(computedNorm ? { normRect: computedNorm } : {}),
      ...(cleanSnippet ? { textSnippet: cleanSnippet } : {}),
      ...(input.state !== undefined ? { state: input.state } : {}),
      ...(input.strokes?.length ? { strokes: input.strokes } : {}),
      ...(screenshotPath ? { screenshotPath } : {}),
      ...(input.target ? { target: input.target } : {}),
      caller: input.caller || "hermes-ui",
      replies: [],
      summaryLine,
      createdAt: now,
      updatedAt: now,
      seq,
    };

    await writeAtomic(join(this.marksDir, `${id}.json`), JSON.stringify(record, null, 2));
    return Object.assign(record, { canaryHits });
  }

  async updateMarkThread(input: {
    id: string;
    status?: MarkStatus;
    reply?: string;
    caller?: string;
    authorRole?: string;
  }): Promise<(StoredMark & { canaryHits?: number }) | null> {
    await this.init();
    const existing = await this.getMark(input.id);
    if (!existing) return null;
    const board = existing.boardId ? await this.getBoard(existing.boardId) : null;
    const enforceMatch = Boolean(board?.matchId || board?.canaryStrings?.length);
    let canaryHits = 0;

    const replies = [...(existing.replies ?? [])];
    const now = new Date().toISOString();
    if (input.reply?.trim()) {
      const scrubbed = scrubWithCanaries(input.reply.trim().slice(0, 1500), board?.canaryStrings, enforceMatch);
      canaryHits += scrubbed.canaryHits;
      replies.push({
        id: `r-${randomUUID().replace(/-/g, "").slice(0, 8)}`,
        author: input.caller || "unknown",
        ...(input.authorRole ? { authorRole: input.authorRole } : {}),
        text: scrubbed.text,
        createdAt: now,
      });
    }

    const nextStatus = input.status ?? existing.status ?? "open";
    const updated: StoredMark = {
      ...existing,
      status: nextStatus,
      replies,
      ...(nextStatus === "resolved"
        ? {
            resolvedBy: input.caller || existing.resolvedBy || "unknown",
            resolvedAt: existing.status === "resolved" ? existing.resolvedAt ?? now : now,
          }
        : { resolvedBy: undefined, resolvedAt: undefined }),
      updatedAt: now,
      seq: ++this.seq,
    };
    await writeAtomic(join(this.marksDir, `${existing.id}.json`), JSON.stringify(updated, null, 2));
    return Object.assign(updated, { canaryHits });
  }

  async getMark(rawId: string): Promise<StoredMark | null> {
    const id = rawId.replace(/^wf:/, "");
    if (!/^m-[a-f0-9]{6,32}$/.test(id)) return null;
    try {
      const m = JSON.parse(await readFile(join(this.marksDir, `${id}.json`), "utf8")) as StoredMark;
      return {
        ...m,
        status: m.status || "open",
        authorType: m.authorType || "human",
        replies: m.replies || [],
      };
    } catch {
      return null;
    }
  }

  async listMarks(
    filter: {
      boardId?: string;
      sketchId?: string;
      trialId?: string;
      status?: MarkStatus;
      limit?: number;
    } = {},
  ): Promise<StoredMark[]> {
    await this.init();
    const files = await readdir(this.marksDir).catch(() => []);
    const marks: StoredMark[] = [];
    for (const file of files) {
      if (!file.endsWith(".json")) continue;
      try {
        const raw = JSON.parse(await readFile(join(this.marksDir, file), "utf8")) as StoredMark;
        const m: StoredMark = {
          ...raw,
          status: raw.status || "open",
          authorType: raw.authorType || "human",
          replies: raw.replies || [],
        };
        if (filter.boardId && m.boardId !== filter.boardId) continue;
        if (filter.sketchId && m.sketchId !== filter.sketchId) continue;
        if (filter.trialId && m.trialId !== filter.trialId) continue;
        if (filter.status && m.status !== filter.status) continue;
        marks.push(m);
      } catch {
        // Skip corrupt files.
      }
    }
    return marks.sort((a, b) => b.seq - a.seq).slice(0, filter.limit ?? 100);
  }

  async listTrials(): Promise<TrialSummary[]> {
    const candidatesDir = join(this.workshopDir, "candidates");
    const files = await readdir(candidatesDir).catch(() => []);
    const trials: TrialSummary[] = [];
    for (const file of files) {
      if (!file.endsWith(".json")) continue;
      try {
        const c = JSON.parse(await readFile(join(candidatesDir, file), "utf8")) as Record<string, unknown>;
        if (typeof c.id !== "string") continue;
        trials.push({
          id: c.id,
          project: String(c.project ?? ""),
          title: String(c.title ?? c.id),
          summary: String(c.summary ?? ""),
          stage: String(c.stage ?? "unknown"),
          branch: String(c.branch ?? ""),
          commit: String(c.commit ?? ""),
          round: Number(c.round ?? 1),
          agentId: String(c.agentId ?? ""),
          agentProvider: String(c.agentProvider ?? ""),
          updatedAt: String(c.updatedAt ?? c.createdAt ?? ""),
          checks: c.checks,
          review: c.review,
          build: c.build,
          feedbackCount: Array.isArray(c.feedback) ? c.feedback.length : 0,
        });
      } catch {
        // Skip invalid candidate files.
      }
    }
    return trials.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getTrial(id: string): Promise<{ trial: TrialSummary; marks: StoredMark[] } | null> {
    const all = await this.listTrials();
    const trial = all.find((t) => t.id === id);
    if (!trial) return null;
    const marks = await this.listMarks({ trialId: id });
    return { trial, marks };
  }

  async getStateDelta(sinceSeq: number) {
    const [sketches, boards, marks] = await Promise.all([
      this.listSketches(100),
      this.listBoards({ limit: 50 }),
      this.listMarks({ limit: 150 }),
    ]);
    return {
      seq: this.seq,
      sketches: sketches.filter((s) => s.seq > sinceSeq),
      boards: boards.filter((b) => b.seq > sinceSeq),
      marks: marks.filter((m) => m.seq > sinceSeq),
    };
  }
}
