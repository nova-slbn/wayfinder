import { deflateSync } from "node:zlib";
import { designTokensStyleTag } from "./design-md";
import type { BoardRendererConfig, BoardRendererMode, BoardRendererProvider } from "./config";

export type BoardNodeKind = "ui" | "diagram" | "raster" | "comparison";

export interface StructuredDiagramNode {
  id: string;
  label: string;
  detail?: string;
  tone?: "neutral" | "good" | "warn" | "bad" | "info";
}

export interface StructuredDiagramEdge {
  from: string;
  to: string;
  label?: string;
}

export interface StructuredDiagramData {
  nodes?: StructuredDiagramNode[];
  edges?: StructuredDiagramEdge[];
  metrics?: Record<string, string | number>;
  notes?: string[];
}

export interface RenderBoardNodeRequest {
  title?: string;
  kind?: BoardNodeKind;
  brief: string;
  data?: StructuredDiagramData;
  width?: number;
  height?: number;
  overrideSpec?: string;
  designMd?: string;
}

export interface RenderBoardNodeResult {
  html: string;
  imageBase64?: string;
  rendererId: string;
  kind: BoardNodeKind;
  title: string;
  width: number;
  height: number;
}

export type FetchLike = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string> }>;

function escHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Valid minimal RFC-2083 PNG fallback so canonical PNG snapshots always exist
 * even when running headless tests without Chromium or when a check runner stub omits screenshots.
 */
export function buildFallbackPngBase64(seedText: string, width = 64, height = 40): string {
  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const rBase = 228 + (hash & 15);
  const gBase = 233 + ((hash >> 4) & 15);
  const bBase = 242 + ((hash >> 8) & 13);
  const accentR = 45 + ((hash >> 12) & 127);
  const accentG = 85 + ((hash >> 16) & 95);
  const accentB = 140 + ((hash >> 20) & 95);

  const rowStride = 1 + width * 3;
  const raw = Buffer.alloc(rowStride * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * rowStride;
    raw[rowStart] = 0;
    const isHeader = y < 8;
    const isBorder = y === 0 || y === height - 1;
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * 3;
      const edge = isBorder || x === 0 || x === width - 1;
      if (edge || isHeader) {
        raw[px] = accentR;
        raw[px + 1] = accentG;
        raw[px + 2] = accentB;
      } else {
        raw[px] = rBase;
        raw[px + 1] = gBase;
        raw[px + 2] = bBase;
      }
    }
  }

  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf: Buffer) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeAndData = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(typeAndData), 0);
    return Buffer.concat([len, typeAndData, crc]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return png.toString("base64");
}

export function wrapRasterImageAsHtml(title: string, mimeType: string, base64: string): string {
  const safeTitle = escHtml(title || "Board image");
  const safeSrc = `data:${mimeType};base64,${base64.replace(/\s+/g, "")}`;
  return [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    `<title>${safeTitle}</title>`,
    "<style>",
    "*{box-sizing:border-box}body{margin:0;background:#f4f6fa;color:#18202c;font:13px/1.4 system-ui,sans-serif;display:flex;flex-direction:column;min-height:100vh}",
    "figure{margin:0;flex:1;display:flex;align-items:center;justify-content:center;padding:8px}",
    "img{max-width:100%;height:auto;display:block;border-radius:6px;box-shadow:0 1px 4px rgba(15,23,42,.12)}",
    "</style></head><body>",
    `<figure id="raster-frame" data-testid="raster-frame"><img id="board-image" src="${safeSrc}" alt="${safeTitle}"></figure>`,
    "</body></html>",
  ].join("");
}

function parseBriefIntoNodes(brief: string): {
  nodes: StructuredDiagramNode[];
  edges: StructuredDiagramEdge[];
  notes: string[];
} {
  const lines = brief
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const nodes: StructuredDiagramNode[] = [];
  const edges: StructuredDiagramEdge[] = [];
  const notes: string[] = [];
  const nodeByLabel = new Map<string, string>();

  const ensureNode = (rawLabel: string): string => {
    const clean = rawLabel.replace(/^[-*•\d.)\s]+/, "").trim().slice(0, 64) || "step";
    const existing = nodeByLabel.get(clean.toLowerCase());
    if (existing) return existing;
    const id = `n${nodes.length + 1}`;
    const tone: StructuredDiagramNode["tone"] = /\b(fail|error|bug|race|leak|block|reject)\b/i.test(clean)
      ? "bad"
      : /\b(warn|risk|drift|stale|timeout)\b/i.test(clean)
        ? "warn"
        : /\b(pass|ok|verified|fixed|clean)\b/i.test(clean)
          ? "good"
          : "info";
    nodes.push({ id, label: clean, tone });
    nodeByLabel.set(clean.toLowerCase(), id);
    return id;
  };

  for (const line of lines) {
    const arrowParts = line.split(/\s*(?:->|→|=>)\s*/).filter(Boolean);
    if (arrowParts.length >= 2) {
      for (let i = 0; i < arrowParts.length - 1; i++) {
        const left = arrowParts[i];
        const rightRaw = arrowParts[i + 1];
        const colonIdx = rightRaw.indexOf(":");
        const rightLabel = colonIdx > 0 ? rightRaw.slice(0, colonIdx) : rightRaw;
        const edgeLabel = colonIdx > 0 ? rightRaw.slice(colonIdx + 1).trim().slice(0, 40) : undefined;
        const from = ensureNode(left);
        const to = ensureNode(rightLabel);
        edges.push({ from, to, ...(edgeLabel ? { label: edgeLabel } : {}) });
      }
    } else if (/^[-*•\d.)]+\s+/.test(line) && nodes.length < 8) {
      const parts = line.replace(/^[-*•\d.)]+\s+/, "").split(/\s*[:—–-]\s*/, 2);
      const id = ensureNode(parts[0]);
      if (parts[1]) {
        const target = nodes.find((n) => n.id === id);
        if (target) target.detail = parts[1].slice(0, 96);
      }
    } else {
      notes.push(line.slice(0, 180));
    }
  }

  if (nodes.length === 0) {
    const sentences = brief
      .split(/(?<=[.?!;])\s+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 4);
    for (const s of sentences.length ? sentences : ["Observation"]) {
      const id = ensureNode(s.slice(0, 44));
      if (s.length > 44) {
        const n = nodes.find((x) => x.id === id);
        if (n) n.detail = s.slice(44, 140);
      }
    }
    for (let i = 0; i < nodes.length - 1; i++) {
      edges.push({ from: nodes[i].id, to: nodes[i + 1].id });
    }
  }

  return { nodes: nodes.slice(0, 10), edges: edges.slice(0, 16), notes: notes.slice(0, 4) };
}

export function renderDeterministicHtml(req: RenderBoardNodeRequest): string {
  const title = (req.title?.trim() || req.brief.split(/\r?\n/)[0]?.slice(0, 56) || "Wayfinder Diagram").trim();
  const parsed = req.data?.nodes?.length
    ? {
        nodes: req.data.nodes.slice(0, 12),
        edges: (req.data.edges ?? []).slice(0, 20),
        notes: (req.data.notes ?? (req.brief ? [req.brief.slice(0, 220)] : [])).slice(0, 4),
      }
    : parseBriefIntoNodes(req.brief);

  const metrics = Object.entries(req.data?.metrics ?? {}).slice(0, 6);
  const cols = parsed.nodes.length <= 3 ? parsed.nodes.length || 1 : Math.min(3, Math.ceil(Math.sqrt(parsed.nodes.length)));
  const rows = Math.max(1, Math.ceil(parsed.nodes.length / cols));
  const boxW = 220;
  const boxH = 68;
  const gapX = 56;
  const gapY = 48;
  const pad = 24;
  const svgW = Math.max(340, pad * 2 + cols * boxW + Math.max(0, cols - 1) * gapX);
  const svgH = pad * 2 + rows * boxH + Math.max(0, rows - 1) * gapY;

  const toneColors: Record<NonNullable<StructuredDiagramNode["tone"]>, { fill: string; stroke: string; badge: string }> = {
    neutral: { fill: "#ffffff", stroke: "#64748b", badge: "#475569" },
    info: { fill: "#f0f7ff", stroke: "#2563eb", badge: "#1d4ed8" },
    good: { fill: "#ecfdf5", stroke: "#059669", badge: "#047857" },
    warn: { fill: "#fffbeb", stroke: "#d97706", badge: "#b45309" },
    bad: { fill: "#fef2f2", stroke: "#dc2626", badge: "#b91c1c" },
  };

  const coords = new Map<string, { x: number; y: number; cx: number; cy: number }>();
  parsed.nodes.forEach((node, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = pad + col * (boxW + gapX);
    const y = pad + row * (boxH + gapY);
    coords.set(node.id, { x, y, cx: x + boxW / 2, cy: y + boxH / 2 });
  });

  const edgeSvg = parsed.edges
    .map((e, idx) => {
      const a = coords.get(e.from);
      const b = coords.get(e.to);
      if (!a || !b) return "";
      const mx = Math.round((a.cx + b.cx) / 2);
      const my = Math.round((a.cy + b.cy) / 2);
      return [
        `<g id="edge-${idx + 1}">`,
        `<line x1="${a.cx}" y1="${a.cy}" x2="${b.cx}" y2="${b.cy}" stroke="#475569" stroke-width="2" marker-end="url(#wf-arrow)" />`,
        e.label
          ? `<rect x="${mx - 44}" y="${my - 11}" width="88" height="20" rx="4" fill="#f8fafc" stroke="#cbd5e1" /><text x="${mx}" y="${my + 3}" text-anchor="middle" font-size="11" fill="#334155">${escHtml(e.label.slice(0, 16))}</text>`
          : "",
        "</g>",
      ].join("");
    })
    .join("");

  const nodeSvg = parsed.nodes
    .map((node) => {
      const pos = coords.get(node.id)!;
      const palette = toneColors[node.tone || "info"] || toneColors.info;
      const label = escHtml(node.label.slice(0, 28));
      const detail = node.detail ? escHtml(node.detail.slice(0, 34)) : "";
      return [
        `<g id="node-${escHtml(node.id)}" data-testid="node-${escHtml(node.id)}">`,
        `<rect x="${pos.x}" y="${pos.y}" width="${boxW}" height="${boxH}" rx="8" fill="${palette.fill}" stroke="${palette.stroke}" stroke-width="2" />`,
        `<text x="${pos.x + 12}" y="${pos.y + (detail ? 26 : 38)}" font-size="13" font-weight="600" fill="#0f172a">${label}</text>`,
        detail
          ? `<text x="${pos.x + 12}" y="${pos.y + 47}" font-size="11" fill="#475569">${detail}</text>`
          : "",
        "</g>",
      ].join("");
    })
    .join("");

  const metricsHtml = metrics.length
    ? `<div class="metrics">${metrics
        .map(([k, v]) => `<div class="metric" data-testid="metric-${escHtml(k)}"><span class="mk">${escHtml(k)}</span><span class="mv">${escHtml(String(v))}</span></div>`)
        .join("")}</div>`
    : "";

  const notesHtml = parsed.notes.length
    ? `<ul class="notes">${parsed.notes.map((n, i) => `<li id="note-${i + 1}">${escHtml(n)}</li>`).join("")}</ul>`
    : "";

  return [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    `<title>${escHtml(title)}</title>`,
    designTokensStyleTag(req.designMd),
    "<style>",
    "*{box-sizing:border-box}body{margin:0;padding:14px;background:var(--wf-bg,#f8fafc);color:var(--wf-fg,#0f172a);font:13px/1.45 system-ui,-apple-system,sans-serif}",
    "header{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:8px;margin-bottom:10px;border-bottom:1px solid var(--wf-border,#e2e8f0);padding-bottom:8px}",
    "h1{margin:0;font-size:15px;font-weight:650}.tag{font:11px ui-monospace,monospace;color:var(--wf-muted,#475569);background:var(--wf-border,#e2e8f0);padding:2px 6px;border-radius:4px}",
    ".stage{width:100%;overflow-x:auto;background:var(--wf-surface,#ffffff);border:1px solid var(--wf-border,#e2e8f0);border-radius:8px;padding:8px}",
    "svg{display:block;width:100%;max-width:100%;height:auto}",
    ".metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:8px;margin-top:10px}",
    ".metric{background:var(--wf-surface,#ffffff);border:1px solid var(--wf-border,#e2e8f0);border-radius:6px;padding:6px 8px;display:flex;flex-direction:column}",
    ".mk{font-size:11px;color:var(--wf-muted,#64748b)}.mv{font:600 13px ui-monospace,monospace;color:var(--wf-fg,#0f172a)}",
    ".notes{margin:10px 0 0;padding-left:18px;color:var(--wf-fg,#334155);font-size:12px}.notes li{margin-bottom:4px}",
    "</style></head><body>",
    `<header><h1 id="diagram-title">${escHtml(title)}</h1><span class="tag">${escHtml(req.kind || "diagram")}</span></header>`,
    `<div class="stage"><svg viewBox="0 0 ${svgW} ${svgH}" role="img" aria-label="${escHtml(title)}">`,
    '<defs><marker id="wf-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#475569"/></marker></defs>',
    edgeSvg,
    nodeSvg,
    "</svg></div>",
    metricsHtml,
    notesHtml,
    "</body></html>",
  ].join("");
}

export function extractHtmlDocument(rawText: string, fallbackTitle: string): string {
  const fenced = /```(?:html|svg|xml)?\s*([\s\S]*?)```/i.exec(rawText)?.[1]?.trim();
  const candidate = (fenced || rawText).trim();
  if (/^<svg[\s>]/i.test(candidate)) {
    return [
      "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">",
      "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">",
      `<title>${escHtml(fallbackTitle)}</title>`,
      "<style>*{box-sizing:border-box}body{margin:0;padding:12px;background:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh}svg{max-width:100%;height:auto}</style>",
      `</head><body>${candidate}</body></html>`,
    ].join("");
  }
  if (/<!doctype html>|<html[\s>]|<body[\s>]|<div[\s>]/i.test(candidate)) {
    return candidate.includes("<title>")
      ? candidate
      : `<title>${escHtml(fallbackTitle)}</title>\n` + candidate;
  }
  return renderDeterministicHtml({ title: fallbackTitle, brief: candidate });
}

function parseOverrideSpec(
  base: BoardRendererConfig,
  overrideSpec?: string,
): BoardRendererConfig {
  if (!overrideSpec?.trim()) return base;
  const spec = overrideSpec.trim();
  const slash = spec.indexOf("/");
  if (slash <= 0) {
    if (spec === "deterministic") {
      return { provider: "deterministic", model: "svg-diagram-v1", mode: "html" };
    }
    return { ...base, model: spec };
  }
  const prov = spec.slice(0, slash).toLowerCase();
  const rest = spec.slice(slash + 1).trim();
  const [modelPart, modePart] = rest.split(":");
  const provider: BoardRendererProvider =
    prov === "gemini" || prov === "openai" ? prov : "deterministic";
  const mode: BoardRendererMode =
    modePart === "raster" || modePart === "html" ? modePart : base.mode;
  return {
    ...base,
    provider,
    model: modelPart || base.model,
    mode,
  };
}

function isRasterMode(cfg: BoardRendererConfig, kind?: BoardNodeKind): boolean {
  if (cfg.mode === "raster") return true;
  if (cfg.mode === "html") return false;
  if (kind === "raster") return true;
  return /\b(image|imagen|nano-banana|dall-e|flux)\b/i.test(cfg.model);
}

function buildHtmlPrompt(req: RenderBoardNodeRequest, width: number, height: number): string {
  return [
    "Produce a single self-contained offline HTML5 document (inline CSS and inline SVG/JS only).",
    "Hard constraints: NO external <link>, NO external <script src>, NO external images/fonts (CSP is default-src 'none').",
    `Target frame viewport: ${width}x${height}px, and must also reflow without horizontal overflow at 390px mobile width.`,
    "Give interactive or key visual blocks clear id or data-testid attributes so other agents and humans can pin notes to them.",
    'Optional offline design system: add <meta name="wayfinder-runtime" content="ui-css"> to use .wf-shell, .wf-grid, .wf-card, .wf-row, .wf-badge, .wf-kpi and --wf-* CSS variables without any external CSS.',
    ...(req.designMd ? ["Honor this board DESIGN.md token specification:\n" + req.designMd.slice(0, 4000)] : []),
    `Artifact kind: ${req.kind || "diagram"}`,
    `Title: ${req.title || "Visual Summary"}`,
    `Brief: ${req.brief}`,
    ...(req.data ? [`Structured data JSON: ${JSON.stringify(req.data)}`] : []),
    "Return ONLY the complete HTML document.",
  ].join("\n");
}

export interface BoardRenderer {
  render(req: RenderBoardNodeRequest): Promise<RenderBoardNodeResult>;
}

export function createBoardRenderer(
  baseConfig: BoardRendererConfig,
  fetchImpl: FetchLike = globalThis.fetch as unknown as FetchLike,
): BoardRenderer {
  return {
    async render(req: RenderBoardNodeRequest): Promise<RenderBoardNodeResult> {
      const cfg = parseOverrideSpec(baseConfig, req.overrideSpec);
      const width = req.width ?? (req.kind === "ui" ? 390 : 720);
      const height = req.height ?? (req.kind === "ui" ? 780 : 480);
      const kind: BoardNodeKind = req.kind ?? "diagram";
      const title =
        req.title?.trim() ||
        req.brief.split(/\r?\n/)[0]?.slice(0, 64).trim() ||
        "Wayfinder Board Node";

      if (cfg.provider === "deterministic") {
        return {
          html: renderDeterministicHtml({ ...req, title, kind, width, height }),
          rendererId: `deterministic/${cfg.model}`,
          kind,
          title,
          width,
          height,
        };
      }

      if (!cfg.apiKey && !cfg.endpoint) {
        throw Object.assign(
          new Error(`Renderer ${cfg.provider}/${cfg.model} requires WAYFINDER_BOARD_API_KEY or WAYFINDER_BOARD_ENDPOINT`),
          { code: "renderer-unconfigured" },
        );
      }

      const raster = isRasterMode(cfg, kind);

      if (cfg.provider === "gemini") {
        const baseUrl = (cfg.endpoint || "https://generativelanguage.googleapis.com/v1beta").replace(/\/+$/, "");
        const url = `${baseUrl}/models/${encodeURIComponent(cfg.model)}:generateContent`;
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
          ...(cfg.apiKey ? { "x-goog-api-key": cfg.apiKey } : {}),
        };
        const body = raster
          ? {
              contents: [
                {
                  role: "user",
                  parts: [
                    {
                      text: `Create a clear, high-contrast visual diagram or sketch (${width}x${height}): ${title}. ${req.brief}${
                        req.data ? ` Data: ${JSON.stringify(req.data)}` : ""
                      }`,
                    },
                  ],
                },
              ],
              generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
            }
          : {
              contents: [{ role: "user", parts: [{ text: buildHtmlPrompt(req, width, height) }] }],
              generationConfig: { temperature: 0.2 },
            };

        const resp = await fetchImpl(url, { method: "POST", headers, body: JSON.stringify(body) });
        if (!resp.ok) {
          throw Object.assign(new Error(`Gemini renderer HTTP ${resp.status}`), { code: "renderer-upstream-error" });
        }
        const json = (await resp.json()) as {
          candidates?: Array<{
            content?: {
              parts?: Array<{
                text?: string;
                inlineData?: { mimeType?: string; data?: string };
              }>;
            };
          }>;
        };
        const parts = json.candidates?.[0]?.content?.parts ?? [];
        const imgPart = parts.find((p) => p.inlineData?.data);
        if (imgPart?.inlineData?.data) {
          const mime = imgPart.inlineData.mimeType || "image/png";
          const b64 = imgPart.inlineData.data.replace(/\s+/g, "");
          return {
            html: wrapRasterImageAsHtml(title, mime, b64),
            imageBase64: b64,
            rendererId: `gemini/${cfg.model}:raster`,
            kind: "raster",
            title,
            width,
            height,
          };
        }
        const textOut = parts.map((p) => p.text || "").join("\n").trim();
        return {
          html: extractHtmlDocument(textOut, title),
          rendererId: `gemini/${cfg.model}:html`,
          kind,
          title,
          width,
          height,
        };
      }

      // OpenAI-compatible chat/completions or images/generations
      const baseUrl = (cfg.endpoint || "https://api.openai.com/v1").replace(/\/+$/, "");
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
      };

      if (raster) {
        const resp = await fetchImpl(`${baseUrl}/images/generations`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            model: cfg.model,
            prompt: `${title}: ${req.brief}${req.data ? ` (${JSON.stringify(req.data)})` : ""}`.slice(0, 3800),
            response_format: "b64_json",
            n: 1,
          }),
        });
        if (!resp.ok) {
          throw Object.assign(new Error(`OpenAI image renderer HTTP ${resp.status}`), { code: "renderer-upstream-error" });
        }
        const json = (await resp.json()) as { data?: Array<{ b64_json?: string }> };
        const b64 = json.data?.[0]?.b64_json?.replace(/\s+/g, "");
        if (!b64) {
          throw Object.assign(new Error("OpenAI image renderer returned no b64_json"), { code: "renderer-empty-image" });
        }
        return {
          html: wrapRasterImageAsHtml(title, "image/png", b64),
          imageBase64: b64,
          rendererId: `openai/${cfg.model}:raster`,
          kind: "raster",
          title,
          width,
          height,
        };
      }

      const resp = await fetchImpl(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: cfg.model,
          temperature: 0.2,
          messages: [
            {
              role: "system",
              content:
                "You generate complete, offline, self-contained HTML5/SVG visual sketches with zero external network assets.",
            },
            { role: "user", content: buildHtmlPrompt(req, width, height) },
          ],
        }),
      });
      if (!resp.ok) {
        throw Object.assign(new Error(`OpenAI chat renderer HTTP ${resp.status}`), { code: "renderer-upstream-error" });
      }
      const json = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = json.choices?.[0]?.message?.content?.trim() || "";
      return {
        html: extractHtmlDocument(content, title),
        rendererId: `openai/${cfg.model}:html`,
        kind,
        title,
        width,
        height,
      };
    },
  };
}
