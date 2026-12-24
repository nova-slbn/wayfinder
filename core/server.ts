import { randomUUID, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { z } from "zod";
import { runCheck, type CheckReport } from "../server/check-tool";
import { buildFullInstructions, UI_REFERENCE, UI_REFERENCE_MORE } from "../shared/instructions";
import { previewLimits } from "../shared/preview-limits";
import { runtimeGuide } from "../shared/runtime";
import { signViewToken, verifyViewToken, type CoreConfig } from "./config";
import { captureLocalRoute, type CaptureRunner } from "./capture";
import { extractDesignMdFromRepo } from "./design-md";
import { Dispatcher } from "./dispatch";
import {
  createBoardRenderer,
  wrapRasterImageAsHtml,
  type BoardRenderer,
} from "./renderer";
import {
  CoreStore,
  scrubWithCanaries,
  toPublicBoard,
  type PublicBoard,
  type StoredMark,
  type StoredSketch,
} from "./store";
import { recordTelemetry, summarizeTelemetry } from "./telemetry";

export type CheckRunner = (req: {
  html: string;
  clicks?: string[];
  expectText?: string;
  width?: number;
  reducedMotion?: boolean;
  screenshot?: boolean;
  dualViewport?: boolean;
}) => Promise<CheckReport>;

export interface CoreServerOptions {
  config: CoreConfig;
  token: string;
  store?: CoreStore;
  dispatcher?: Dispatcher;
  checkRunner?: CheckRunner;
  boardRenderer?: BoardRenderer;
  captureRunner?: CaptureRunner;
}

const rectSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
});

const checkInputSchema = z.object({
  html: z.string().min(1).max(previewLimits.html),
  clicks: z.array(z.string().min(1).max(200)).max(5).optional(),
  expectText: z.string().min(1).max(200).optional(),
  width: z.number().int().min(280).max(1920).optional(),
  reducedMotion: z.boolean().optional(),
  screenshot: z.boolean().optional(),
  dualViewport: z.boolean().optional(),
  caller: z.string().max(80).optional(),
});

const sketchInputSchema = checkInputSchema.extend({
  title: z.string().max(120).optional(),
});

const sketchPatchInputSchema = z.object({
  id: z.string().min(4).max(80),
  edits: z
    .array(
      z.object({
        target: z.string().min(1).max(previewLimits.html),
        replacement: z.string().max(previewLimits.html),
      }),
    )
    .min(1)
    .max(25),
  title: z.string().max(120).optional(),
  clicks: z.array(z.string().min(1).max(200)).max(5).optional(),
  expectText: z.string().min(1).max(200).optional(),
  caller: z.string().max(80).optional(),
});

const diagramDataSchema = z
  .object({
    nodes: z
      .array(
        z.object({
          id: z.string().min(1).max(64),
          label: z.string().min(1).max(120),
          detail: z.string().max(200).optional(),
          tone: z.enum(["neutral", "good", "warn", "bad", "info"]).optional(),
        }),
      )
      .max(24)
      .optional(),
    edges: z
      .array(
        z.object({
          from: z.string().min(1).max(64),
          to: z.string().min(1).max(64),
          label: z.string().max(80).optional(),
        }),
      )
      .max(40)
      .optional(),
    metrics: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
    notes: z.array(z.string().max(300)).max(8).optional(),
  })
  .optional();

const boardNodePostSchema = z.object({
  nodeId: z.string().max(40).optional(),
  title: z.string().max(120).optional(),
  kind: z.enum(["ui", "diagram", "raster", "comparison"]).optional(),
  brief: z.string().max(8000).optional(),
  data: diagramDataSchema,
  html: z.string().max(previewLimits.html).optional(),
  imageBase64: z.string().max(4 * 1024 * 1024).optional(),
  width: z.number().int().min(240).max(1920).optional(),
  height: z.number().int().min(180).max(1440).optional(),
  x: z.number().int().min(-10000).max(50000).optional(),
  y: z.number().int().min(-10000).max(50000).optional(),
  group: z.string().max(60).optional(),
  flowTo: z.array(z.string().max(40)).max(12).optional(),
  summary: z.string().max(400).optional(),
});

const boardPostInputSchema = z.object({
  boardId: z.string().max(80).optional(),
  title: z.string().max(140).optional(),
  matchId: z.string().max(120).optional(),
  readerPolicy: z.enum(["image_only", "image_and_pins", "full_source"]).optional(),
  allowedRoles: z.array(z.string().min(1).max(60)).max(16).optional(),
  canaryStrings: z.array(z.string().min(3).max(200)).max(32).optional(),
  designMd: z.string().max(32000).optional(),
  renderer: z.string().max(120).optional(),
  caller: z.string().max(80).optional(),
  callerRole: z.string().max(60).optional(),
  nodes: z.array(boardNodePostSchema).min(1).max(10),
});

const boardReadInputSchema = z.object({
  boardId: z.string().min(4).max(80),
  nodeIds: z.array(z.string().max(80)).max(12).optional(),
  includeImages: z.boolean().optional(),
  caller: z.string().max(80).optional(),
  callerRole: z.string().max(60).optional(),
});

const boardLayoutPatchSchema = z.object({
  title: z.string().max(140).optional(),
  readerPolicy: z.enum(["image_only", "image_and_pins", "full_source"]).optional(),
  designMd: z.string().max(32000).optional(),
  nodes: z
    .array(
      z.object({
        nodeId: z.string().min(2).max(40),
        x: z.number().int().min(-10000).max(50000).optional(),
        y: z.number().int().min(-10000).max(50000).optional(),
        group: z.string().max(60).optional(),
        flowTo: z.array(z.string().max(40)).max(12).optional(),
      }),
    )
    .max(50)
    .optional(),
});

const designSystemInputSchema = z.object({
  action: z.enum(["extract", "set", "get"]),
  boardId: z.string().max(80).optional(),
  repoPath: z.string().max(500).optional(),
  designMd: z.string().max(32000).optional(),
  caller: z.string().max(80).optional(),
});

const captureInputSchema = z.object({
  url: z.string().max(500).optional(),
  urls: z.array(z.string().max(500)).max(6).optional(),
  boardId: z.string().max(80).optional(),
  title: z.string().max(140).optional(),
  width: z.number().int().min(280).max(1920).optional(),
  height: z.number().int().min(180).max(1440).optional(),
  waitMs: z.number().int().min(0).max(3000).optional(),
  matchId: z.string().max(120).optional(),
  readerPolicy: z.enum(["image_only", "image_and_pins", "full_source"]).optional(),
  allowedRoles: z.array(z.string().min(1).max(60)).max(16).optional(),
  canaryStrings: z.array(z.string().min(3).max(200)).max(32).optional(),
  caller: z.string().max(80).optional(),
  callerRole: z.string().max(60).optional(),
});

const markInputSchema = z.object({
  boardId: z.string().max(80).optional(),
  sketchId: z.string().max(80).optional(),
  trialId: z.string().max(80).optional(),
  intent: z.enum(["observe", "understand", "experiment", "refine"]),
  status: z.enum(["open", "resolved"]).optional(),
  authorType: z.enum(["human", "agent"]).optional(),
  authorRole: z.string().max(60).optional(),
  note: z.string().max(2000).default(""),
  selector: z.string().max(300).optional(),
  tag: z.string().max(60).optional(),
  rect: rectSchema.optional(),
  normRect: rectSchema.optional(),
  viewport: z.object({ width: z.number(), height: z.number() }).optional(),
  textSnippet: z.string().max(400).optional(),
  state: z.unknown().optional(),
  strokes: z.array(z.array(z.object({ x: z.number(), y: z.number() }))).max(64).optional(),
  imageBase64: z.string().max(3 * 1024 * 1024).optional(),
  target: z.string().max(200).optional(),
  operationId: z.string().max(120).optional(),
  caller: z.string().max(80).optional(),
});

const markThreadPatchSchema = z.object({
  status: z.enum(["open", "resolved"]).optional(),
  reply: z.string().max(1500).optional(),
  caller: z.string().max(80).optional(),
  authorRole: z.string().max(60).optional(),
});

const markThreadMcpSchema = z.object({
  action: z.enum(["create", "reply", "resolve", "reopen"]),
  markId: z.string().max(80).optional(),
  boardId: z.string().max(80).optional(),
  sketchId: z.string().max(80).optional(),
  trialId: z.string().max(80).optional(),
  intent: z.enum(["observe", "understand", "experiment", "refine"]).optional(),
  note: z.string().max(2000).optional(),
  selector: z.string().max(300).optional(),
  normRect: rectSchema.optional(),
  caller: z.string().max(80).optional(),
  callerRole: z.string().max(60).optional(),
});

const VIEW_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; frame-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";

const MCP_TOOLS = [
  {
    name: "wayfinder_check",
    description:
      "Privately test complete offline HTML/React sketch in isolated Chromium (1280px + 390px) before showing it.",
    annotations: { readOnlyHint: true, idempotentHint: true },
    inputSchema: {
      type: "object",
      properties: {
        html: { type: "string", description: "Complete offline HTML document" },
        clicks: { type: "array", items: { type: "string" }, maxItems: 5 },
        expectText: { type: "string" },
        width: { type: "integer", minimum: 280, maximum: 1920 },
        reducedMotion: { type: "boolean" },
        screenshot: { type: "boolean" },
        caller: { type: "string" },
      },
      required: ["html"],
    },
  },
  {
    name: "wayfinder_sketch",
    description:
      "Verify and persist an offline HTML/React sketch, returning a ::wayfinder{id=\"...\"} directive to emit in chat.",
    annotations: { readOnlyHint: false, idempotentHint: true },
    inputSchema: {
      type: "object",
      properties: {
        html: { type: "string", description: "Complete offline HTML document" },
        title: { type: "string" },
        clicks: { type: "array", items: { type: "string" }, maxItems: 5 },
        expectText: { type: "string" },
        caller: { type: "string" },
      },
      required: ["html"],
    },
  },
  {
    name: "wayfinder_sketch_patch",
    description:
      "Apply targeted search-and-replace edits to an existing sk-... sketch in place, preserving its board position, revision history, and open pin threads.",
    annotations: { readOnlyHint: false, idempotentHint: false },
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Sketch id (sk-...)" },
        edits: {
          type: "array",
          items: {
            type: "object",
            properties: {
              target: { type: "string" },
              replacement: { type: "string" },
            },
            required: ["target", "replacement"],
          },
        },
        title: { type: "string" },
        clicks: { type: "array", items: { type: "string" }, maxItems: 5 },
        expectText: { type: "string" },
        caller: { type: "string" },
      },
      required: ["id", "edits"],
    },
  },
  {
    name: "wayfinder_board_post",
    description:
      "Create or append 1-10 visual frames on a shared 2D board (bd-...). Accepts model-neutral brief + structured data (rendered via Core's swappable BoardRenderer and screenshotted to PNG) or direct offline HTML/PNG.",
    annotations: { readOnlyHint: false, idempotentHint: false },
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string", description: "Existing bd-... id to append to; omit to create a new board" },
        title: { type: "string" },
        matchId: { type: "string", description: "Optional Sentai match scope" },
        readerPolicy: { type: "string", enum: ["image_only", "image_and_pins", "full_source"] },
        allowedRoles: { type: "array", items: { type: "string" } },
        canaryStrings: { type: "array", items: { type: "string" } },
        renderer: {
          type: "string",
          description: "Optional renderer override (e.g. deterministic, gemini/gemini-2.5-flash-image, openai/gpt-4.1-mini)",
        },
        caller: { type: "string" },
        callerRole: { type: "string" },
        nodes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              nodeId: { type: "string" },
              title: { type: "string" },
              kind: { type: "string", enum: ["ui", "diagram", "raster", "comparison"] },
              brief: { type: "string", description: "Model-neutral visual brief or arrow transitions (A -> B: why)" },
              data: { type: "object", description: "Optional { nodes, edges, metrics, notes }" },
              html: { type: "string", description: "Optional direct offline HTML" },
              imageBase64: { type: "string", description: "Optional direct PNG base64" },
              width: { type: "integer" },
              height: { type: "integer" },
              x: { type: "integer" },
              y: { type: "integer" },
              group: { type: "string" },
              flowTo: { type: "array", items: { type: "string" } },
              summary: { type: "string" },
            },
          },
        },
      },
      required: ["nodes"],
    },
  },
  {
    name: "wayfinder_board_read",
    description:
      "Read a shared Wayfinder board (bd-...) and receive canonical PNG image blocks plus policy-permitted pins or source.",
    annotations: { readOnlyHint: true, idempotentHint: true },
    inputSchema: {
      type: "object",
      properties: {
        boardId: { type: "string", description: "Board id (bd-...)" },
        nodeIds: { type: "array", items: { type: "string" }, description: "Optional nodeId or sketchId filter" },
        includeImages: { type: "boolean", description: "Include MCP image/png content blocks (default true)" },
        caller: { type: "string" },
        callerRole: { type: "string" },
      },
      required: ["boardId"],
    },
  },
  {
    name: "wayfinder_guide",
    description:
      "Request Wayfinder runtime capabilities, board/design workflows (explore, edit, critique, board), or trial delivery guidance.",
    annotations: { readOnlyHint: true, idempotentHint: true },
    inputSchema: {
      type: "object",
      properties: {
        topic: {
          type: "string",
          enum: ["start", "reference", "trial", "board", "explore", "edit", "critique", "design-system", "capture"],
        },
        medium: { type: "string" },
        intent: { type: "string" },
      },
    },
  },
  {
    name: "wayfinder_design_system",
    description:
      "Extract a DESIGN.md (colors, fonts, spacing tokens) from a local repo read-only, or set/get the DESIGN.md attached to a board so renders honor it.",
    annotations: { readOnlyHint: false, idempotentHint: true },
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["extract", "set", "get"] },
        boardId: { type: "string" },
        repoPath: { type: "string", description: "Local repo directory (extract only)" },
        designMd: { type: "string", description: "DESIGN.md text (set only; empty string clears)" },
        caller: { type: "string" },
      },
      required: ["action"],
    },
  },
  {
    name: "wayfinder_capture",
    description:
      "Capture 1-6 running localhost routes (http://127.0.0.1 or localhost only) as offline editable frames on a board, with PNG screenshots.",
    annotations: { readOnlyHint: false, idempotentHint: false },
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string" },
        urls: { type: "array", items: { type: "string" }, maxItems: 6 },
        boardId: { type: "string" },
        title: { type: "string" },
        width: { type: "integer" },
        height: { type: "integer" },
        waitMs: { type: "integer" },
        matchId: { type: "string" },
        readerPolicy: { type: "string", enum: ["image_only", "image_and_pins", "full_source"] },
        allowedRoles: { type: "array", items: { type: "string" } },
        canaryStrings: { type: "array", items: { type: "string" } },
        caller: { type: "string" },
        callerRole: { type: "string" },
      },
    },
  },
  {
    name: "wayfinder_trials",
    description:
      "List local Workshop trials or inspect a specific trial and its visual marks.",
    annotations: { readOnlyHint: true, idempotentHint: true },
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Optional trial candidate id" },
      },
    },
  },
  {
    name: "wayfinder_mark_read",
    description:
      "Read full structured pin thread, normalized [0..1000] bounds, DOM selector, state, replies, and screenshot path for a [wf:m-<id>] mark token.",
    annotations: { readOnlyHint: true, idempotentHint: true },
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Mark id (m-... or wf:m-...)" },
      },
      required: ["id"],
    },
  },
  {
    name: "wayfinder_mark_thread",
    description:
      "Create an anchored visual/DOM pin on a board frame, reply to an existing pin thread, or mark a thread resolved/open.",
    annotations: { readOnlyHint: false, idempotentHint: false },
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["create", "reply", "resolve", "reopen"] },
        markId: { type: "string", description: "Required for reply, resolve, reopen" },
        boardId: { type: "string" },
        sketchId: { type: "string" },
        trialId: { type: "string" },
        intent: { type: "string", enum: ["observe", "understand", "experiment", "refine"] },
        note: { type: "string" },
        selector: { type: "string" },
        normRect: {
          type: "object",
          description: "Normalized [0..1000] bounding box { x, y, width, height } on the frame",
          properties: {
            x: { type: "number" },
            y: { type: "number" },
            width: { type: "number" },
            height: { type: "number" },
          },
        },
        caller: { type: "string" },
        callerRole: { type: "string" },
      },
      required: ["action"],
    },
  },
] as const;

function sendJson(res: ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

async function readBody(req: IncomingMessage, maxBytes = 8 * 1024 * 1024): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw Object.assign(new Error("Payload too large"), { statusCode: 413 });
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function isAllowedHost(hostHeader: string | undefined, config: CoreConfig): boolean {
  if (!hostHeader) return false;
  if (config.allowedHosts.has(hostHeader)) return true;
  const withoutPort = hostHeader.startsWith("[")
    ? hostHeader.replace(/:\d+$/, "")
    : hostHeader.split(":")[0];
  return config.allowedHosts.has(withoutPort);
}

function isAuthorized(req: IncomingMessage, token: string): boolean {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith("Bearer ")) return false;
  const presented = Buffer.from(auth.slice(7).trim());
  const expected = Buffer.from(token);
  return presented.length === expected.length && timingSafeEqual(presented, expected);
}

function escHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildStandaloneBoardHtml(
  board: PublicBoard,
  sketches: Map<string, { wrappedHtml: string; pngB64?: string }>,
  marks: StoredMark[],
): string {
  const cards = board.nodes
    .map((node) => {
      const sk = sketches.get(node.sketchId);
      const nodeMarks = marks.filter((m) => m.sketchId === node.sketchId && m.status === "open");
      const badges = nodeMarks
        .map((m, idx) => {
          const left = m.normRect ? `${Math.round(m.normRect.x / 10)}%` : "8px";
          const top = m.normRect ? `${Math.round(m.normRect.y / 10)}%` : `${8 + idx * 24}px`;
          return `<div class="pin" style="left:${left};top:${top}" title="${escHtml(m.intent + ": " + m.note)}">${idx + 1}</div>`;
        })
        .join("");
      const preview = sk?.pngB64
        ? `<img src="data:image/png;base64,${sk.pngB64}" alt="${escHtml(node.title)}" />`
        : `<div class="empty">Preview stored</div>`;
      return [
        `<section class="node" id="${escHtml(node.nodeId)}">`,
        `<div class="nh"><span class="nt">${escHtml(node.title)}</span><span class="nm">${escHtml(node.renderer)}</span></div>`,
        `<div class="stage">${preview}${badges}</div>`,
        node.summary ? `<p class="ns">${escHtml(node.summary)}</p>` : "",
        "</section>",
      ].join("");
    })
    .join("");

  return [
    "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">",
    "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">",
    `<title>${escHtml(board.title)}</title>`,
    "<style>",
    "*{box-sizing:border-box}body{margin:0;padding:16px;background:#0f172a;color:#e2e8f0;font:13px/1.45 system-ui,sans-serif}",
    "header{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:16px}",
    "h1{margin:0;font-size:18px}.meta{font:11px ui-monospace,monospace;color:#94a3b8}",
    ".grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px}",
    ".node{background:#1e293b;border:1px solid #334155;border-radius:10px;overflow:hidden;display:flex;flex-direction:column}",
    ".nh{display:flex;justify-content:space-between;gap:8px;padding:8px 12px;border-bottom:1px solid #334155}",
    ".nt{font-weight:600;color:#f8fafc}.nm{font:11px ui-monospace,monospace;color:#94a3b8}",
    ".stage{position:relative;background:#f8fafc;min-height:200px;display:flex;align-items:center;justify-content:center}",
    ".stage img{width:100%;height:auto;display:block}",
    ".pin{position:absolute;width:22px;height:22px;border-radius:999px;background:#dc2626;color:#fff;font:700 11px/22px ui-monospace,monospace;text-align:center;box-shadow:0 2px 6px rgba(0,0,0,.35)}",
    ".ns{margin:0;padding:8px 12px;font-size:12px;color:#cbd5e1;border-top:1px solid #334155}",
    "</style></head><body>",
    `<header><h1>${escHtml(board.title)}</h1><span class="meta">${escHtml(board.id)} · ${board.nodes.length} frames · policy: ${escHtml(board.readerPolicy)}</span></header>`,
    `<main class="grid">${cards}</main>`,
    "</body></html>",
  ].join("");
}

export class CoreServer {
  readonly store: CoreStore;
  readonly dispatcher: Dispatcher;
  readonly boardRenderer: BoardRenderer;
  private readonly checkRunner: CheckRunner;
  private readonly captureRunner: CaptureRunner;
  private readonly servers: Server[] = [];
  private listeningPort = 0;

  constructor(private readonly opts: CoreServerOptions) {
    this.store = opts.store ?? new CoreStore(opts.config.dataDir, opts.config.workshopDir);
    this.dispatcher = opts.dispatcher ?? new Dispatcher(this.store.receiptsDir);
    this.checkRunner =
      opts.checkRunner ?? ((req) => runCheck(req, opts.config.runtimeDir));
    this.boardRenderer =
      opts.boardRenderer ?? createBoardRenderer(opts.config.renderer);
    this.captureRunner = opts.captureRunner ?? captureLocalRoute;
  }

  private roleForbidden(allowedRoles: string[] | undefined, callerRole?: string) {
    return Boolean(
      allowedRoles?.length &&
        callerRole !== "owner" &&
        (!callerRole || !allowedRoles.includes(callerRole)),
    );
  }

  private disallowedPorts(): ReadonlySet<number> {
    return new Set([this.opts.config.port, this.listeningPort].filter((n) => n > 0));
  }

  private async captureToBoard(parsed: z.infer<typeof captureInputSchema>) {
    const targetUrls = parsed.urls?.length ? parsed.urls : parsed.url ? [parsed.url] : [];
    if (!targetUrls.length) {
      return { ok: false as const, status: 400, code: "capture-invalid-url", detail: "Provide url or urls." };
    }
    const existingBoard = parsed.boardId ? await this.store.getBoard(parsed.boardId) : null;
    if (parsed.boardId && !existingBoard) {
      return { ok: false as const, status: 404, code: "board-not-found" };
    }
    if (this.roleForbidden(parsed.allowedRoles ?? existingBoard?.allowedRoles, parsed.callerRole)) {
      await recordTelemetry(this.store.telemetryFile, {
        type: "capture",
        caller: parsed.caller || "unknown",
        callerRole: parsed.callerRole,
        ok: false,
        boardId: existingBoard?.id,
        problems: ["board-role-forbidden"],
      });
      return { ok: false as const, status: 403, code: "board-role-forbidden" };
    }
    const canaries = [...(existingBoard?.canaryStrings ?? []), ...(parsed.canaryStrings ?? [])];
    const enforceMatch = Boolean(parsed.matchId || existingBoard?.matchId || canaries.length);
    let canaryHits = 0;
    const scrubOut = (t: string) => {
      const r = scrubWithCanaries(t, canaries, enforceMatch);
      canaryHits += r.canaryHits;
      return r.text;
    };
    const targetBoardId = existingBoard?.id ?? `bd-${randomUUID().replace(/-/g, "").slice(0, 10)}`;
    const nodes: Parameters<CoreStore["upsertBoard"]>[0]["nodes"] = [];
    for (const u of targetUrls) {
      const cap = await this.captureRunner({
        url: u,
        width: parsed.width,
        height: parsed.height,
        waitMs: parsed.waitMs,
        disallowedPorts: this.disallowedPorts(),
      });
      if (!cap.ok) {
        await recordTelemetry(this.store.telemetryFile, {
          type: "capture",
          caller: parsed.caller || "unknown",
          callerRole: parsed.callerRole,
          ok: false,
          boardId: existingBoard?.id,
          renderer: "capture/playwright",
          problems: [cap.code],
        });
        const status = cap.code === "capture-invalid-url" ? 400 : /forbidden/.test(cap.code) ? 403 : 422;
        return { ok: false as const, status, code: cap.code, detail: cap.detail };
      }
      const html = scrubOut(cap.html);
      const title = scrubOut(parsed.title?.trim() || cap.title || "Captured page");
      const check = await this.runPreflight({ html, width: cap.width, screenshot: false, caller: parsed.caller });
      if (!check.ok) {
        await recordTelemetry(this.store.telemetryFile, {
          type: "capture",
          caller: parsed.caller || "unknown",
          callerRole: parsed.callerRole,
          ok: false,
          boardId: targetBoardId,
          renderer: "capture/playwright",
          problems: check.problems,
        });
        return { ok: false as const, status: 422, code: "sketch-check-failed", check };
      }
      const sketch = await this.store.saveSketch({
        id: `sk-${randomUUID().replace(/-/g, "").slice(0, 12)}`,
        html,
        title,
        caller: parsed.caller,
        check,
        imageBase64: cap.imageBase64,
        ensurePng: true,
        boardId: targetBoardId,
        renderer: "capture/playwright",
        width: cap.width,
        height: cap.height,
      });
      nodes.push({
        sketchId: sketch.id,
        title: sketch.title,
        kind: "ui",
        width: cap.width,
        height: cap.height,
        author: parsed.caller || "unknown",
        authorRole: parsed.callerRole,
        renderer: "capture/playwright",
        summary: `Captured from ${cap.url}`,
      });
    }
    const upserted = await this.store.upsertBoard({
      ...(existingBoard ? { boardId: existingBoard.id } : { newBoardId: targetBoardId }),
      title: parsed.title,
      matchId: parsed.matchId,
      readerPolicy: parsed.readerPolicy,
      allowedRoles: parsed.allowedRoles,
      canaryStrings: parsed.canaryStrings,
      caller: parsed.caller,
      nodes,
    });
    const totalHits = canaryHits + upserted.canaryHits;
    await recordTelemetry(this.store.telemetryFile, {
      type: "capture",
      caller: parsed.caller || "unknown",
      callerRole: parsed.callerRole,
      ok: true,
      boardId: upserted.board.id,
      matchId: upserted.board.matchId,
      renderer: "capture/playwright",
      readerPolicy: upserted.board.readerPolicy,
      canaryHits: totalHits,
    });
    const pub = toPublicBoard(upserted.board);
    return {
      ok: true as const,
      status: 201,
      board: pub,
      addedNodeIds: upserted.addedNodeIds,
      sketchIds: nodes.map((n) => n.sketchId),
      canaryHits: totalHits,
      sharePath: `/view/${signViewToken(pub.id, this.opts.token)}`,
      directive: `::wayfinder{board="${pub.id}"}`,
    };
  }

  private async designSystem(d: z.infer<typeof designSystemInputSchema>) {
    const record = (ok: boolean, boardId?: string, problems?: string[]) =>
      recordTelemetry(this.store.telemetryFile, {
        type: "design_system",
        caller: d.caller || "unknown",
        ok,
        boardId,
        ...(problems ? { problems } : {}),
      });
    const board = d.boardId ? await this.store.getBoard(d.boardId) : null;
    if (d.boardId && !board) return { ok: false as const, status: 404, code: "board-not-found" };
    const enforce = Boolean(board?.matchId || board?.canaryStrings?.length);

    if (d.action === "get") {
      if (!board) return { ok: false as const, status: 400, code: "missing-board-id" };
      await record(true, board.id);
      return { ok: true as const, status: 200, boardId: board.id, designMd: board.designMd ?? null };
    }
    if (d.action === "set") {
      if (!board || d.designMd === undefined) {
        return { ok: false as const, status: 400, code: "missing-board-id-or-design" };
      }
      const updated = await this.store.updateBoardLayout(board.id, { designMd: d.designMd });
      await record(true, board.id);
      return { ok: true as const, status: 200, boardId: board.id, hasDesignMd: Boolean(updated?.designMd) };
    }
    if (!d.repoPath) return { ok: false as const, status: 400, code: "missing-repo-path" };
    const extracted = await extractDesignMdFromRepo(d.repoPath);
    if (!extracted.ok) {
      await record(false, board?.id, [extracted.code]);
      return {
        ok: false as const,
        status: extracted.code === "design-forbidden-path" ? 403 : 400,
        code: extracted.code,
        detail: extracted.detail,
      };
    }
    const designMd = scrubWithCanaries(extracted.designMd, board?.canaryStrings, enforce).text;
    if (board) await this.store.updateBoardLayout(board.id, { designMd });
    await record(true, board?.id);
    return {
      ok: true as const,
      status: 200,
      designMd,
      cssVariables: extracted.cssVariables,
      scannedFiles: extracted.scannedFiles,
      ...(board ? { boardId: board.id } : {}),
    };
  }

  private async runPreflight(parsed: z.infer<typeof checkInputSchema>) {
    const started = Date.now();
    const check = await this.checkRunner({
      html: parsed.html,
      clicks: parsed.clicks,
      expectText: parsed.expectText,
      width: parsed.width,
      reducedMotion: parsed.reducedMotion,
      screenshot: parsed.screenshot,
      dualViewport: parsed.dualViewport,
    });
    const durationMs = Date.now() - started;
    const overflow = Boolean(
      check.diagnostics?.viewports?.some((v) => v.horizontalOverflow),
    );
    await recordTelemetry(this.store.telemetryFile, {
      type: "check",
      caller: parsed.caller || "unknown",
      ok: check.ok,
      problems: check.problems,
      warnings: check.warnings,
      overflow,
      durationMs,
    });
    return check;
  }

  private async createSketch(parsed: z.infer<typeof sketchInputSchema>) {
    const check = await this.runPreflight({
      ...parsed,
      screenshot: parsed.screenshot ?? true,
    });
    if (!check.ok) {
      await recordTelemetry(this.store.telemetryFile, {
        type: "sketch_create",
        caller: parsed.caller || "unknown",
        ok: false,
        problems: check.problems,
      });
      return { ok: false as const, check };
    }
    const sketch = await this.store.saveSketch({
      html: parsed.html,
      title: parsed.title,
      caller: parsed.caller,
      check,
      ensurePng: true,
    });
    await recordTelemetry(this.store.telemetryFile, {
      type: "sketch_create",
      caller: sketch.caller,
      ok: true,
      sketchId: sketch.id,
    });
    const viewToken = signViewToken(sketch.id, this.opts.token);
    return {
      ok: true as const,
      id: sketch.id,
      title: sketch.title,
      revision: sketch.revision,
      check: sketch.check,
      wrappedHtml: sketch.wrappedHtml,
      sharePath: `/view/${viewToken}`,
      directive: `::wayfinder{id="${sketch.id}"}`,
      seq: sketch.seq,
    };
  }

  private async patchSketch(parsed: z.infer<typeof sketchPatchInputSchema>) {
    const existing = await this.store.getSketch(parsed.id);
    if (!existing) {
      return { ok: false as const, code: "sketch-not-found" as const };
    }
    let nextHtml = existing.html;
    const missingTargets: string[] = [];
    for (const edit of parsed.edits) {
      if (!nextHtml.includes(edit.target)) {
        missingTargets.push(edit.target.slice(0, 120));
      } else {
        nextHtml = nextHtml.split(edit.target).join(edit.replacement);
      }
    }
    if (missingTargets.length > 0) {
      await recordTelemetry(this.store.telemetryFile, {
        type: "sketch_patch",
        caller: parsed.caller || "unknown",
        ok: false,
        sketchId: existing.id,
        problems: ["patch-target-not-found"],
      });
      return {
        ok: false as const,
        code: "patch-target-not-found" as const,
        missingTargets,
      };
    }

    const check = await this.runPreflight({
      html: nextHtml,
      clicks: parsed.clicks,
      expectText: parsed.expectText,
      width: existing.width,
      screenshot: true,
      caller: parsed.caller,
    });
    if (!check.ok) {
      await recordTelemetry(this.store.telemetryFile, {
        type: "sketch_patch",
        caller: parsed.caller || "unknown",
        ok: false,
        sketchId: existing.id,
        problems: check.problems,
      });
      return { ok: false as const, code: "sketch-check-failed" as const, check };
    }

    const updated = await this.store.updateSketchInPlace({
      id: existing.id,
      html: nextHtml,
      title: parsed.title,
      caller: parsed.caller,
      check,
      ensurePng: true,
    });
    await recordTelemetry(this.store.telemetryFile, {
      type: "sketch_patch",
      caller: parsed.caller || "unknown",
      ok: true,
      sketchId: existing.id,
      boardId: existing.boardId,
    });
    return { ok: true as const, sketch: updated! };
  }

  private async postBoard(parsed: z.infer<typeof boardPostInputSchema>) {
    const existingBoard = parsed.boardId ? await this.store.getBoard(parsed.boardId) : null;
    if (parsed.boardId && !existingBoard) {
      return { ok: false as const, code: "board-not-found" as const };
    }
    const allowedRoles = parsed.allowedRoles ?? existingBoard?.allowedRoles;
    if (
      allowedRoles?.length &&
      parsed.callerRole !== "owner" &&
      (!parsed.callerRole || !allowedRoles.includes(parsed.callerRole))
    ) {
      await recordTelemetry(this.store.telemetryFile, {
        type: "board_post",
        caller: parsed.caller || "unknown",
        callerRole: parsed.callerRole,
        ok: false,
        boardId: existingBoard?.id,
        problems: ["board-role-forbidden"],
      });
      return { ok: false as const, code: "board-role-forbidden" as const };
    }

    const canaries = [
      ...(existingBoard?.canaryStrings ?? []),
      ...(parsed.canaryStrings ?? []),
    ];
    const enforceMatch = Boolean(parsed.matchId || existingBoard?.matchId || canaries.length);
    let preRenderCanaryHits = 0;
    const scrubOut = (s: string) => {
      const r = scrubWithCanaries(s, canaries, enforceMatch);
      preRenderCanaryHits += r.canaryHits;
      return r.text;
    };

    const targetBoardId =
      existingBoard?.id ?? `bd-${randomUUID().replace(/-/g, "").slice(0, 10)}`;
    const effectiveDesignMd =
      parsed.designMd !== undefined
        ? parsed.designMd
          ? scrubOut(parsed.designMd)
          : ""
        : existingBoard?.designMd;

    const preparedNodes: Array<{
      nodeId?: string;
      sketchId: string;
      title: string;
      kind: "ui" | "diagram" | "raster" | "comparison";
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
    }> = [];

    let lastRenderer = "direct/html";

    for (const item of parsed.nodes) {
      let html: string;
      let imageBase64: string | undefined;
      let rendererId: string;
      let kind = item.kind ?? "diagram";
      const width = item.width ?? (kind === "ui" ? 390 : 720);
      const height = item.height ?? (kind === "ui" ? 780 : 480);
      let title = item.title?.trim() || "";

      if (item.imageBase64) {
        const cleanB64 = item.imageBase64
          .replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "")
          .replace(/\s+/g, "");
        title = scrubOut(title || "Board image");
        html = wrapRasterImageAsHtml(title, "image/png", cleanB64);
        imageBase64 = cleanB64;
        rendererId = "direct/raster";
        kind = "raster";
      } else if (item.html) {
        html = scrubOut(item.html);
        title = scrubOut(title || "Board sketch");
        rendererId = "direct/html";
      } else if (item.brief || item.data) {
        const cleanBrief = scrubOut(item.brief || title || "Visual summary");
        const cleanData = item.data
          ? (JSON.parse(scrubOut(JSON.stringify(item.data))) as typeof item.data)
          : undefined;
        const rendered = await this.boardRenderer.render({
          title: title ? scrubOut(title) : undefined,
          kind,
          brief: cleanBrief,
          data: cleanData,
          width,
          height,
          overrideSpec: parsed.renderer,
          designMd: effectiveDesignMd || undefined,
        });
        html = rendered.html;
        imageBase64 = rendered.imageBase64;
        rendererId = rendered.rendererId;
        kind = rendered.kind;
        title = rendered.title;
      } else {
        return {
          ok: false as const,
          code: "invalid-board-node" as const,
          detail: "Each board node requires brief, data, html, or imageBase64.",
        };
      }

      lastRenderer = rendererId;

      const check = await this.runPreflight({
        html,
        width,
        screenshot: !imageBase64,
        caller: parsed.caller,
      });
      if (!check.ok) {
        await recordTelemetry(this.store.telemetryFile, {
          type: "board_post",
          caller: parsed.caller || "unknown",
          callerRole: parsed.callerRole,
          ok: false,
          boardId: targetBoardId,
          renderer: rendererId,
          problems: check.problems,
        });
        return {
          ok: false as const,
          code: "sketch-check-failed" as const,
          renderer: rendererId,
          check,
        };
      }

      const uniqueSketchId = `sk-${randomUUID().replace(/-/g, "").slice(0, 12)}`;
      const sketch = await this.store.saveSketch({
        id: uniqueSketchId,
        html,
        title,
        caller: parsed.caller,
        check,
        imageBase64,
        ensurePng: true,
        boardId: targetBoardId,
        renderer: rendererId,
        width,
        height,
      });

      preparedNodes.push({
        nodeId: item.nodeId,
        sketchId: sketch.id,
        title: sketch.title,
        kind,
        x: item.x,
        y: item.y,
        width,
        height,
        group: item.group,
        flowTo: item.flowTo,
        author: parsed.caller || "unknown",
        authorRole: parsed.callerRole,
        renderer: rendererId,
        summary: item.summary ?? (item.brief ? item.brief.slice(0, 220) : undefined),
      });
    }

    const upserted = await this.store.upsertBoard({
      ...(existingBoard ? { boardId: existingBoard.id } : { newBoardId: targetBoardId }),
      title: parsed.title,
      matchId: parsed.matchId,
      readerPolicy: parsed.readerPolicy,
      allowedRoles: parsed.allowedRoles,
      canaryStrings: parsed.canaryStrings,
      ...(parsed.designMd !== undefined ? { designMd: effectiveDesignMd } : {}),
      caller: parsed.caller,
      nodes: preparedNodes,
    });

    const totalCanaryHits = preRenderCanaryHits + upserted.canaryHits;
    await recordTelemetry(this.store.telemetryFile, {
      type: "board_post",
      caller: parsed.caller || "unknown",
      callerRole: parsed.callerRole,
      ok: true,
      boardId: upserted.board.id,
      matchId: upserted.board.matchId,
      renderer: lastRenderer,
      readerPolicy: upserted.board.readerPolicy,
      canaryHits: totalCanaryHits,
    });

    const pub = toPublicBoard(upserted.board);
    const sharePath = `/view/${signViewToken(pub.id, this.opts.token)}`;
    return {
      ok: true as const,
      board: pub,
      addedNodeIds: upserted.addedNodeIds,
      sketchIds: preparedNodes.map((n) => n.sketchId),
      renderer: lastRenderer,
      canaryHits: totalCanaryHits,
      sharePath,
      directive: `::wayfinder{board="${pub.id}"}`,
    };
  }

  private async readBoardForMcp(parsed: z.infer<typeof boardReadInputSchema>) {
    const board = await this.store.getBoard(parsed.boardId);
    if (!board) {
      return {
        isError: true,
        content: [{ type: "text", text: JSON.stringify({ ok: false, code: "board-not-found" }) }],
      };
    }

    if (
      board.allowedRoles?.length &&
      parsed.callerRole !== "owner" &&
      (!parsed.callerRole || !board.allowedRoles.includes(parsed.callerRole))
    ) {
      await recordTelemetry(this.store.telemetryFile, {
        type: "board_read",
        caller: parsed.caller || "unknown",
        callerRole: parsed.callerRole,
        ok: false,
        boardId: board.id,
        matchId: board.matchId,
        problems: ["board-role-forbidden"],
      });
      return {
        isError: true,
        content: [{ type: "text", text: JSON.stringify({ ok: false, code: "board-role-forbidden" }) }],
      };
    }

    const filterSet = parsed.nodeIds?.length
      ? new Set(parsed.nodeIds.map((x) => x.replace(/^wf:/, "")))
      : null;
    const selectedNodes = filterSet
      ? board.nodes.filter((n) => filterSet.has(n.nodeId) || filterSet.has(n.sketchId))
      : board.nodes;

    const policy = board.readerPolicy;
    const allMarks =
      policy === "image_only"
        ? []
        : await this.store.listMarks({ boardId: board.id, limit: 200 });

    const nodeProjections: Array<Record<string, unknown>> = [];
    const imageBlocks: Array<{ type: "image"; data: string; mimeType: string }> = [];

    for (const node of selectedNodes) {
      const sk = await this.store.getSketch(node.sketchId);
      const baseNode: Record<string, unknown> = {
        nodeId: node.nodeId,
        sketchId: node.sketchId,
        title: node.title,
        kind: node.kind,
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
        ...(node.group ? { group: node.group } : {}),
        ...(node.flowTo ? { flowTo: node.flowTo } : {}),
        ...(node.authorRole ? { authorRole: node.authorRole } : {}),
        renderer: node.renderer,
      };
      if (policy !== "image_only" && node.summary) {
        baseNode.summary = node.summary;
      }
      if (policy === "full_source" && sk) {
        baseNode.html = sk.html;
        baseNode.revision = sk.revision;
      }
      nodeProjections.push(baseNode);

      if (parsed.includeImages !== false) {
        const png = await this.store.readSketchPng(node.sketchId);
        if (png) {
          imageBlocks.push({
            type: "image",
            data: png.toString("base64"),
            mimeType: "image/png",
          });
        }
      }
    }

    const selectedSketchIds = new Set(selectedNodes.map((n) => n.sketchId));
    const filteredMarks = allMarks
      .filter((m) => !m.sketchId || selectedSketchIds.has(m.sketchId))
      .map((m) => ({
        id: m.id,
        sketchId: m.sketchId,
        intent: m.intent,
        status: m.status,
        authorType: m.authorType,
        ...(m.authorRole ? { authorRole: m.authorRole } : {}),
        note: m.note,
        ...(m.normRect ? { normRect: m.normRect } : {}),
        ...(policy === "full_source" && m.selector ? { selector: m.selector } : {}),
        replies: m.replies,
      }));

    await recordTelemetry(this.store.telemetryFile, {
      type: "board_read",
      caller: parsed.caller || "unknown",
      callerRole: parsed.callerRole,
      ok: true,
      boardId: board.id,
      matchId: board.matchId,
      readerPolicy: policy,
    });

    const payload = {
      ok: true,
      board: {
        id: board.id,
        title: board.title,
        ...(board.matchId ? { matchId: board.matchId } : {}),
        readerPolicy: policy,
        hasDesignMd: Boolean(board.designMd),
        ...(policy === "full_source" && board.designMd ? { designMd: board.designMd } : {}),
        nodes: nodeProjections,
      },
      ...(policy !== "image_only" ? { marks: filteredMarks } : {}),
      imageCount: imageBlocks.length,
    };

    return {
      isError: false,
      content: [
        { type: "text", text: JSON.stringify(payload) },
        ...imageBlocks,
      ],
    };
  }

  private async callMcpTool(name: string, args: unknown) {
    if (name === "wayfinder_check") {
      const parsed = checkInputSchema.safeParse(args);
      if (!parsed.success) {
        return { isError: true, content: [{ type: "text", text: JSON.stringify({ error: parsed.error.message }) }] };
      }
      const report = await this.runPreflight(parsed.data);
      return { isError: !report.ok, content: [{ type: "text", text: JSON.stringify(report) }] };
    }

    if (name === "wayfinder_sketch") {
      const parsed = sketchInputSchema.safeParse(args);
      if (!parsed.success) {
        return { isError: true, content: [{ type: "text", text: JSON.stringify({ error: parsed.error.message }) }] };
      }
      const created = await this.createSketch(parsed.data);
      if (!created.ok) {
        return {
          isError: true,
          content: [{ type: "text", text: JSON.stringify({ ok: false, code: "sketch-check-failed", check: created.check }) }],
        };
      }
      return {
        isError: false,
        content: [
          {
            type: "text",
            text: JSON.stringify({
              ok: true,
              id: created.id,
              title: created.title,
              revision: created.revision,
              directive: created.directive,
              sharePath: created.sharePath,
              check: created.check,
              note: "Emit the directive verbatim on its own line in your reply to render this sketch in Hermes.",
            }),
          },
        ],
      };
    }

    if (name === "wayfinder_sketch_patch") {
      const parsed = sketchPatchInputSchema.safeParse(args);
      if (!parsed.success) {
        return { isError: true, content: [{ type: "text", text: JSON.stringify({ error: parsed.error.message }) }] };
      }
      const patched = await this.patchSketch(parsed.data);
      if (!patched.ok) {
        return {
          isError: true,
          content: [{ type: "text", text: JSON.stringify(patched) }],
        };
      }
      return {
        isError: false,
        content: [
          {
            type: "text",
            text: JSON.stringify({
              ok: true,
              id: patched.sketch.id,
              title: patched.sketch.title,
              revision: patched.sketch.revision,
              boardId: patched.sketch.boardId,
              check: patched.sketch.check,
            }),
          },
        ],
      };
    }

    if (name === "wayfinder_board_post") {
      const parsed = boardPostInputSchema.safeParse(args);
      if (!parsed.success) {
        return { isError: true, content: [{ type: "text", text: JSON.stringify({ error: parsed.error.message }) }] };
      }
      try {
        const posted = await this.postBoard(parsed.data);
        if (!posted.ok) {
          return { isError: true, content: [{ type: "text", text: JSON.stringify(posted) }] };
        }
        return {
          isError: false,
          content: [
            {
              type: "text",
              text: JSON.stringify({
                ok: true,
                boardId: posted.board.id,
                title: posted.board.title,
                addedNodeIds: posted.addedNodeIds,
                sketchIds: posted.sketchIds,
                renderer: posted.renderer,
                directive: posted.directive,
                sharePath: posted.sharePath,
                note: "Emit the directive verbatim on its own line in your reply to render this multi-frame board.",
              }),
            },
          ],
        };
      } catch (err) {
        const code = (err as { code?: string })?.code || "renderer-failed";
        return {
          isError: true,
          content: [{ type: "text", text: JSON.stringify({ ok: false, code, detail: String((err as Error)?.message || err) }) }],
        };
      }
    }

    if (name === "wayfinder_board_read") {
      const parsed = boardReadInputSchema.safeParse(args);
      if (!parsed.success) {
        return { isError: true, content: [{ type: "text", text: JSON.stringify({ error: parsed.error.message }) }] };
      }
      return this.readBoardForMcp(parsed.data);
    }

    if (name === "wayfinder_guide") {
      const topic = (args as { topic?: string })?.topic || "start";
      const medium = (args as { medium?: string })?.medium || "";
      const intent = (args as { intent?: string })?.intent || "";
      let text: string;
      if (topic === "reference") {
        text = [buildFullInstructions(true, []), UI_REFERENCE, UI_REFERENCE_MORE].join("\n");
      } else if (topic === "trial") {
        text = [
          "Use wayfinder list to inspect local trials and wayfinder show ID to check revision, round, and latest feedback.",
          "Submit committed branch work via wayfinder submit from the owning session.",
        ].join("\n");
      } else if (topic === "board" || topic === "explore") {
        text = [
          "Use wayfinder_board_post to create or append 2-8 side-by-side variants, multi-step screen flows, or verifier diagrams on a shared board (bd-...).",
          "Pass model-neutral brief + structured data ({ nodes, edges, metrics, notes }) to delegate rendering to Core's configured BoardRenderer without spending tokens on raw HTML/CSS.",
          "Or pass complete offline html frames directly when crafting custom interactive React/DOM UI prototypes.",
          "Emit ::wayfinder{board=\"bd-...\"} on its own line so the user sees the inline strip and can open the 2D board.",
        ].join("\n");
      } else if (topic === "design-system") {
        text = [
          "Call wayfinder_design_system with action 'extract' and a local repoPath to read colors, fonts and spacing tokens (read-only; secrets and hidden match paths are skipped).",
          "Attach the result to a board (boardId) or use action 'set'. Board renders then honor the --wf-* tokens.",
          'In your own HTML add <meta name="wayfinder-runtime" content="ui-css"> for offline .wf-shell/.wf-grid/.wf-card utilities and --wf-* variables.',
        ].join("\n");
      } else if (topic === "capture") {
        text = [
          "Call wayfinder_capture with a running local dev route (http://127.0.0.1:PORT/... or http://localhost:PORT/...) to import it as an offline, editable frame with a PNG screenshot.",
          "Only loopback targets are allowed; Core's own port, redirects elsewhere, file: and private network addresses are refused. Scripts are stripped from the captured copy.",
        ].join("\n");
      } else if (topic === "edit") {
        text = [
          "For targeted copy, style, or layout changes on an existing sk-... node, prefer wayfinder_sketch_patch over regenerating the whole screen.",
          "When addressing open pin threads, reply and mark addressed pins resolved via wayfinder_mark_thread.",
        ].join("\n");
      } else if (topic === "critique") {
        text = [
          "Call wayfinder_board_read to inspect canonical PNG frames and existing pins.",
          "Pin prioritized UX, visual, or state-machine findings onto specific [0..1000] normRect regions or DOM selectors using wayfinder_mark_thread (action: 'create').",
        ].join("\n");
      } else {
        text = [
          runtimeGuide([medium, intent].join(" ")) || runtimeGuide("html react"),
          "Prefer window.wayfinder.remember(value) (window.genui.remember alias supported).",
          "Use wayfinder_board_post for multi-frame boards or model-neutral diagrams, wayfinder_sketch_patch for surgical edits, and wayfinder_check for private preflight.",
        ].join("\n");
      }
      return { isError: false, content: [{ type: "text", text }] };
    }

    if (name === "wayfinder_design_system") {
      const parsed = designSystemInputSchema.safeParse(args);
      if (!parsed.success) {
        return { isError: true, content: [{ type: "text", text: JSON.stringify({ error: parsed.error.message }) }] };
      }
      const { status: _s, ...out } = await this.designSystem(parsed.data);
      return { isError: !out.ok, content: [{ type: "text", text: JSON.stringify(out) }] };
    }

    if (name === "wayfinder_capture") {
      const parsed = captureInputSchema.safeParse(args);
      if (!parsed.success) {
        return { isError: true, content: [{ type: "text", text: JSON.stringify({ error: parsed.error.message }) }] };
      }
      const { status: _s, ...out } = await this.captureToBoard(parsed.data);
      return {
        isError: !out.ok,
        content: [
          {
            type: "text",
            text: JSON.stringify(
              out.ok
                ? {
                    ok: true,
                    boardId: out.board.id,
                    title: out.board.title,
                    addedNodeIds: out.addedNodeIds,
                    sketchIds: out.sketchIds,
                    directive: out.directive,
                    sharePath: out.sharePath,
                    note: "Emit the directive verbatim on its own line in your reply to render this board.",
                  }
                : out,
            ),
          },
        ],
      };
    }

    if (name === "wayfinder_trials") {
      const id = (args as { id?: string })?.id;
      if (id) {
        const detail = await this.store.getTrial(id);
        if (!detail) {
          return { isError: true, content: [{ type: "text", text: JSON.stringify({ ok: false, code: "trial-not-found" }) }] };
        }
        return { isError: false, content: [{ type: "text", text: JSON.stringify(detail) }] };
      }
      const trials = await this.store.listTrials();
      return { isError: false, content: [{ type: "text", text: JSON.stringify({ trials }) }] };
    }

    if (name === "wayfinder_mark_read") {
      const id = String((args as { id?: string })?.id || "");
      const mark = await this.store.getMark(id);
      if (!mark) {
        return { isError: true, content: [{ type: "text", text: JSON.stringify({ ok: false, code: "mark-not-found" }) }] };
      }
      return { isError: false, content: [{ type: "text", text: JSON.stringify(mark) }] };
    }

    if (name === "wayfinder_mark_thread") {
      const parsed = markThreadMcpSchema.safeParse(args);
      if (!parsed.success) {
        return { isError: true, content: [{ type: "text", text: JSON.stringify({ error: parsed.error.message }) }] };
      }
      const d = parsed.data;
      if (d.action === "create") {
        const created = await this.store.saveMark({
          boardId: d.boardId,
          sketchId: d.sketchId,
          trialId: d.trialId,
          intent: d.intent ?? "observe",
          status: "open",
          authorType: "agent",
          authorRole: d.callerRole,
          note: d.note ?? "",
          selector: d.selector,
          normRect: d.normRect,
          caller: d.caller || "agent",
        });
        await recordTelemetry(this.store.telemetryFile, {
          type: "mark_create",
          caller: created.caller,
          callerRole: d.callerRole,
          ok: true,
          boardId: created.boardId,
          sketchId: created.sketchId,
          trialId: created.trialId,
          markId: created.id,
          canaryHits: created.canaryHits,
        });
        return {
          isError: false,
          content: [{ type: "text", text: JSON.stringify({ ok: true, mark: created, summaryLine: created.summaryLine }) }],
        };
      }

      if (!d.markId) {
        return {
          isError: true,
          content: [{ type: "text", text: JSON.stringify({ ok: false, code: "missing-mark-id" }) }],
        };
      }
      const status =
        d.action === "resolve"
          ? "resolved"
          : d.action === "reopen"
            ? "open"
            : undefined;
      const updated = await this.store.updateMarkThread({
        id: d.markId,
        status,
        reply: d.note,
        caller: d.caller || "agent",
        authorRole: d.callerRole,
      });
      if (!updated) {
        return {
          isError: true,
          content: [{ type: "text", text: JSON.stringify({ ok: false, code: "mark-not-found" }) }],
        };
      }
      await recordTelemetry(this.store.telemetryFile, {
        type: "mark_thread",
        caller: d.caller || "agent",
        callerRole: d.callerRole,
        ok: true,
        boardId: updated.boardId,
        sketchId: updated.sketchId,
        markId: updated.id,
        canaryHits: updated.canaryHits,
      });
      return {
        isError: false,
        content: [{ type: "text", text: JSON.stringify({ ok: true, mark: updated }) }],
      };
    }

    return null;
  }

  private async handleMcp(req: IncomingMessage, res: ServerResponse) {
    let msg: { jsonrpc?: string; id?: unknown; method?: string; params?: Record<string, unknown> };
    try {
      msg = JSON.parse(await readBody(req));
    } catch {
      return sendJson(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
    }
    const id = msg.id ?? null;
    if (msg.method === "notifications/initialized") {
      res.writeHead(204);
      res.end();
      return;
    }
    if (msg.method === "initialize") {
      return sendJson(res, 200, {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "wayfinder-core", version: "2.1.0" },
        },
      });
    }
    if (msg.method === "ping") {
      return sendJson(res, 200, { jsonrpc: "2.0", id, result: {} });
    }
    if (msg.method === "tools/list") {
      return sendJson(res, 200, { jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } });
    }
    if (msg.method === "tools/call") {
      const toolName = String(msg.params?.name || "");
      const result = await this.callMcpTool(toolName, msg.params?.arguments ?? {});
      if (!result) {
        return sendJson(res, 200, {
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: `Unknown tool: ${toolName}` },
        });
      }
      return sendJson(res, 200, { jsonrpc: "2.0", id, result });
    }
    return sendJson(res, 200, {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${String(msg.method)}` },
    });
  }

  private async hydrateBoardDetail(boardId: string) {
    const raw = await this.store.getBoard(boardId);
    if (!raw) return null;
    const board = toPublicBoard(raw);
    const sketches: Record<string, StoredSketch & { pngBase64?: string }> = {};
    for (const n of board.nodes) {
      const sk = await this.store.getSketch(n.sketchId);
      if (sk) {
        const png = await this.store.readSketchPng(n.sketchId);
        sketches[n.sketchId] = {
          ...sk,
          ...(png ? { pngBase64: png.toString("base64") } : {}),
        };
      }
    }
    const marks = await this.store.listMarks({ boardId: board.id, limit: 200 });
    return {
      board,
      sketches,
      marks,
      sharePath: `/view/${signViewToken(board.id, this.opts.token)}`,
    };
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse) {
    if (!isAllowedHost(req.headers.host, this.opts.config)) {
      return sendJson(res, 403, { ok: false, code: "forbidden-host" });
    }

    const method = req.method || "GET";
    if (method !== "GET" && method !== "HEAD") {
      if (req.headers.origin !== undefined) {
        return sendJson(res, 403, { ok: false, code: "forbidden-origin" });
      }
      const ctype = req.headers["content-type"] || "";
      if (!ctype.toLowerCase().startsWith("application/json")) {
        return sendJson(res, 415, { ok: false, code: "unsupported-media-type" });
      }
    }

    const url = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
    const pathname = url.pathname;

    if (method === "GET" && pathname === "/health") {
      return sendJson(res, 200, {
        ok: true,
        version: "2.1.0",
        seq: this.store.currentSeq(),
        renderer: `${this.opts.config.renderer.provider}/${this.opts.config.renderer.model}`,
      });
    }

    if (method === "GET" && pathname.startsWith("/view/")) {
      const signed = pathname.slice("/view/".length);
      const targetId = verifyViewToken(signed, this.opts.token);
      if (!targetId) {
        res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Invalid or expired Wayfinder view link.");
        return;
      }
      if (targetId.startsWith("bd-")) {
        const rawBoard = await this.store.getBoard(targetId);
        if (!rawBoard) {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Board not found.");
          return;
        }
        const sketches = new Map<string, { wrappedHtml: string; pngB64?: string }>();
        for (const n of rawBoard.nodes) {
          const sk = await this.store.getSketch(n.sketchId);
          const png = await this.store.readSketchPng(n.sketchId);
          if (sk) {
            sketches.set(n.sketchId, {
              wrappedHtml: sk.wrappedHtml,
              pngB64: png?.toString("base64"),
            });
          }
        }
        const marks = await this.store.listMarks({ boardId: rawBoard.id, limit: 200 });
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Security-Policy": VIEW_CSP,
          "Cache-Control": "no-store",
        });
        res.end(buildStandaloneBoardHtml(toPublicBoard(rawBoard), sketches, marks));
        return;
      }

      const sketch = await this.store.getSketch(targetId);
      if (!sketch) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Sketch not found.");
        return;
      }
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": VIEW_CSP,
        "Cache-Control": "no-store",
      });
      res.end(sketch.wrappedHtml);
      return;
    }

    if (!isAuthorized(req, this.opts.token)) {
      return sendJson(res, 401, { ok: false, code: "unauthorized" });
    }

    if (method === "POST" && pathname === "/mcp") {
      return this.handleMcp(req, res);
    }

    if (method === "POST" && pathname === "/api/check") {
      const parsed = checkInputSchema.safeParse(JSON.parse(await readBody(req)));
      if (!parsed.success) return sendJson(res, 400, { ok: false, code: "invalid-input", detail: parsed.error.message });
      const check = await this.runPreflight(parsed.data);
      return sendJson(res, 200, check);
    }

    if (method === "POST" && pathname === "/api/sketches") {
      const parsed = sketchInputSchema.safeParse(JSON.parse(await readBody(req)));
      if (!parsed.success) return sendJson(res, 400, { ok: false, code: "invalid-input", detail: parsed.error.message });
      const created = await this.createSketch(parsed.data);
      if (!created.ok) {
        return sendJson(res, 422, { ok: false, code: "sketch-check-failed", check: created.check });
      }
      return sendJson(res, 201, created);
    }

    if (method === "GET" && pathname === "/api/sketches") {
      const sketches = await this.store.listSketches();
      return sendJson(res, 200, {
        sketches: sketches.map((s) => ({
          id: s.id,
          title: s.title,
          caller: s.caller,
          createdAt: s.createdAt,
          updatedAt: s.updatedAt,
          revision: s.revision,
          boardId: s.boardId,
          renderer: s.renderer,
          width: s.width,
          height: s.height,
          seq: s.seq,
          check: s.check,
          sharePath: `/view/${signViewToken(s.id, this.opts.token)}`,
        })),
      });
    }

    if (method === "GET" && pathname.startsWith("/api/sketches/") && pathname.endsWith("/image")) {
      const id = pathname.slice("/api/sketches/".length, -"/image".length);
      const png = await this.store.readSketchPng(id);
      if (!png) return sendJson(res, 404, { ok: false, code: "not-found" });
      res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "no-store" });
      res.end(png);
      return;
    }

    if (method === "PATCH" && pathname.startsWith("/api/sketches/")) {
      const id = pathname.slice("/api/sketches/".length);
      const body = JSON.parse(await readBody(req)) as Record<string, unknown>;
      const parsed = sketchPatchInputSchema.safeParse({ ...body, id });
      if (!parsed.success) return sendJson(res, 400, { ok: false, code: "invalid-input", detail: parsed.error.message });
      const patched = await this.patchSketch(parsed.data);
      if (!patched.ok) {
        const status = patched.code === "sketch-not-found" ? 404 : 422;
        return sendJson(res, status, patched);
      }
      return sendJson(res, 200, {
        ok: true,
        sketch: {
          ...patched.sketch,
          sharePath: `/view/${signViewToken(patched.sketch.id, this.opts.token)}`,
        },
      });
    }

    if (method === "GET" && pathname.startsWith("/api/sketches/")) {
      const id = pathname.slice("/api/sketches/".length);
      const sketch = await this.store.getSketch(id);
      if (!sketch) return sendJson(res, 404, { ok: false, code: "not-found" });
      const png = await this.store.readSketchPng(sketch.id);
      return sendJson(res, 200, {
        ...sketch,
        ...(png ? { pngBase64: png.toString("base64") } : {}),
        sharePath: `/view/${signViewToken(sketch.id, this.opts.token)}`,
      });
    }

    if (method === "GET" && pathname === "/api/boards") {
      const matchId = url.searchParams.get("matchId") || undefined;
      const boards = await this.store.listBoards({ matchId });
      return sendJson(res, 200, {
        boards: boards.map((b) => ({
          ...b,
          sharePath: `/view/${signViewToken(b.id, this.opts.token)}`,
        })),
      });
    }

    if (method === "POST" && pathname === "/api/boards") {
      const parsed = boardPostInputSchema.safeParse(JSON.parse(await readBody(req)));
      if (!parsed.success) return sendJson(res, 400, { ok: false, code: "invalid-input", detail: parsed.error.message });
      try {
        const posted = await this.postBoard(parsed.data);
        if (!posted.ok) {
          const status =
            posted.code === "board-not-found"
              ? 404
              : posted.code === "board-role-forbidden"
                ? 403
                : 422;
          return sendJson(res, status, posted);
        }
        return sendJson(res, 201, posted);
      } catch (err) {
        const code = (err as { code?: string })?.code || "renderer-failed";
        return sendJson(res, 502, { ok: false, code, detail: String((err as Error)?.message || err) });
      }
    }

    if (method === "POST" && pathname === "/api/design-system") {
      const parsed = designSystemInputSchema.safeParse(JSON.parse(await readBody(req)));
      if (!parsed.success) return sendJson(res, 400, { ok: false, code: "invalid-input", detail: parsed.error.message });
      const { status, ...out } = await this.designSystem(parsed.data);
      return sendJson(res, status, out);
    }

    if (method === "POST" && pathname === "/api/capture") {
      const parsed = captureInputSchema.safeParse(JSON.parse(await readBody(req)));
      if (!parsed.success) return sendJson(res, 400, { ok: false, code: "invalid-input", detail: parsed.error.message });
      const { status, ...out } = await this.captureToBoard(parsed.data);
      return sendJson(res, status, out);
    }

    if (method === "GET" && pathname.startsWith("/api/boards/")) {
      const id = pathname.slice("/api/boards/".length);
      const detail = await this.hydrateBoardDetail(id);
      if (!detail) return sendJson(res, 404, { ok: false, code: "not-found" });
      return sendJson(res, 200, detail);
    }

    if (method === "PATCH" && pathname.startsWith("/api/boards/")) {
      const id = pathname.slice("/api/boards/".length);
      const parsed = boardLayoutPatchSchema.safeParse(JSON.parse(await readBody(req)));
      if (!parsed.success) return sendJson(res, 400, { ok: false, code: "invalid-input", detail: parsed.error.message });
      const updated = await this.store.updateBoardLayout(id, parsed.data);
      if (!updated) return sendJson(res, 404, { ok: false, code: "not-found" });
      return sendJson(res, 200, {
        ok: true,
        board: toPublicBoard(updated),
        sharePath: `/view/${signViewToken(updated.id, this.opts.token)}`,
      });
    }

    if (method === "GET" && pathname === "/api/trials") {
      return sendJson(res, 200, { trials: await this.store.listTrials() });
    }

    if (method === "GET" && pathname.startsWith("/api/trials/")) {
      const id = decodeURIComponent(pathname.slice("/api/trials/".length));
      const detail = await this.store.getTrial(id);
      if (!detail) return sendJson(res, 404, { ok: false, code: "not-found" });
      return sendJson(res, 200, detail);
    }

    if (method === "GET" && pathname === "/api/marks") {
      const boardId = url.searchParams.get("boardId") || undefined;
      const sketchId = url.searchParams.get("sketchId") || undefined;
      const trialId = url.searchParams.get("trialId") || undefined;
      const statusParam = url.searchParams.get("status");
      const status = statusParam === "open" || statusParam === "resolved" ? statusParam : undefined;
      return sendJson(res, 200, { marks: await this.store.listMarks({ boardId, sketchId, trialId, status }) });
    }

    if (method === "POST" && pathname === "/api/marks") {
      const parsed = markInputSchema.safeParse(JSON.parse(await readBody(req)));
      if (!parsed.success) return sendJson(res, 400, { ok: false, code: "invalid-input", detail: parsed.error.message });
      const mark = await this.store.saveMark(parsed.data);
      await recordTelemetry(this.store.telemetryFile, {
        type: "mark_create",
        caller: mark.caller,
        callerRole: mark.authorRole,
        ok: true,
        boardId: mark.boardId,
        sketchId: mark.sketchId,
        trialId: mark.trialId,
        markId: mark.id,
        canaryHits: mark.canaryHits,
      });
      let dispatch;
      if (parsed.data.target) {
        dispatch = await this.dispatcher.dispatch(parsed.data.target, {
          mark,
          operationId: parsed.data.operationId,
        });
        await recordTelemetry(this.store.telemetryFile, {
          type: "dispatch",
          caller: mark.caller,
          ok: dispatch.ok,
          markId: mark.id,
          target: parsed.data.target,
        });
      }
      return sendJson(res, 201, { ok: true, mark, summaryLine: mark.summaryLine, ...(dispatch ? { dispatch } : {}) });
    }

    if (method === "PATCH" && pathname.startsWith("/api/marks/")) {
      const id = pathname.slice("/api/marks/".length);
      const parsed = markThreadPatchSchema.safeParse(JSON.parse(await readBody(req)));
      if (!parsed.success) return sendJson(res, 400, { ok: false, code: "invalid-input", detail: parsed.error.message });
      const updated = await this.store.updateMarkThread({ id, ...parsed.data });
      if (!updated) return sendJson(res, 404, { ok: false, code: "not-found" });
      await recordTelemetry(this.store.telemetryFile, {
        type: "mark_thread",
        caller: parsed.data.caller || "hermes-ui",
        callerRole: parsed.data.authorRole,
        ok: true,
        boardId: updated.boardId,
        sketchId: updated.sketchId,
        markId: updated.id,
        canaryHits: updated.canaryHits,
      });
      return sendJson(res, 200, { ok: true, mark: updated });
    }

    if (method === "GET" && pathname.startsWith("/api/marks/") && pathname.endsWith("/image")) {
      const id = pathname.slice("/api/marks/".length, -"/image".length);
      const mark = await this.store.getMark(id);
      if (!mark?.screenshotPath) return sendJson(res, 404, { ok: false, code: "not-found" });
      const img = await readFile(mark.screenshotPath).catch(() => null);
      if (!img) return sendJson(res, 404, { ok: false, code: "not-found" });
      res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "no-store" });
      res.end(img);
      return;
    }

    if (method === "GET" && pathname.startsWith("/api/marks/")) {
      const id = pathname.slice("/api/marks/".length);
      const mark = await this.store.getMark(id);
      if (!mark) return sendJson(res, 404, { ok: false, code: "not-found" });
      return sendJson(res, 200, { mark });
    }

    if (method === "GET" && pathname === "/api/telemetry/summary") {
      return sendJson(res, 200, await summarizeTelemetry(this.store.telemetryFile));
    }

    if (method === "GET" && pathname === "/api/state") {
      const since = Number(url.searchParams.get("since") || 0);
      return sendJson(res, 200, await this.store.getStateDelta(Number.isFinite(since) ? since : 0));
    }

    return sendJson(res, 404, { ok: false, code: "not-found" });
  }

  async start(): Promise<{ port: number; hosts: string[] }> {
    await this.store.init();
    const bindHosts = [this.opts.config.host];
    if (this.opts.config.tailscaleHost && this.opts.config.tailscaleHost !== this.opts.config.host) {
      bindHosts.push(this.opts.config.tailscaleHost);
    }
    let assignedPort = this.opts.config.port;
    for (const host of bindHosts) {
      const srv = createServer((req, res) => {
        void this.handleRequest(req, res).catch((err) => {
          const status = (err as { statusCode?: number })?.statusCode || 500;
          if (!res.headersSent) {
            sendJson(res, status, { ok: false, code: status === 413 ? "payload-too-large" : "internal-error" });
          }
        });
      });
      await new Promise<void>((resolve, reject) => {
        srv.once("error", reject);
        srv.listen(assignedPort, host, () => {
          srv.off("error", reject);
          const addr = srv.address();
          if (addr && typeof addr === "object") assignedPort = addr.port;
          resolve();
        });
      });
      this.servers.push(srv);
    }
    this.listeningPort = assignedPort;
    return { port: assignedPort, hosts: bindHosts };
  }

  async stop() {
    await Promise.all(
      this.servers.map(
        (srv) =>
          new Promise<void>((resolve) => {
            srv.close(() => resolve());
          }),
      ),
    );
    this.servers.length = 0;
  }
}
