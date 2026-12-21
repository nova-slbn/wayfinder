import { nativeAttachments, readNativeMarks } from "./native-marks.ts";
import { defaults, type Config } from "./config.ts";
import { compactTranscription } from "./compact-transcription.ts";
import { transcriptionDestination } from "./transcribe.ts";
import { readCompactMedia, pinFeedback } from "./compact-feedback.ts";
import { MAX_FEEDBACK_BYTES, MAX_FEEDBACK_FILES } from "../../shared/feedback.ts";
import type { File } from "node:buffer";
// Trial builds are fetched from here: one address, files and pages under an unguessable folder name, nothing else.
import { createHmac, randomBytes } from "node:crypto";
import { copyFileSync, cpSync, createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { escapeHtml } from "./markup.ts";
import { closedTrial, notice } from "../../shared/notice.ts";
import { intents, type Intent } from "../../shared/feedback.ts";
import { intentField, compactHtml, proofHeaders, type CompactDraft, type CompactTrial } from "./compact.ts";
import type { Mark } from "./trial.ts";
import { MAX_LIVE_HTML } from "../../shared/markup.ts";
import { Readable } from "node:stream";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";

const TYPES: Record<string, string> = {
  ".apk": "application/vnd.android.package-archive", ".zip": "application/zip", ".pdf": "application/pdf",
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".json": "application/json", ".wasm": "application/wasm",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
  ".gif": "image/gif", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8", ".log": "text/plain; charset=utf-8", ".md": "text/plain; charset=utf-8",
  ".mp4": "video/mp4", ".webm": "video/webm", ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".woff2": "font/woff2",
};
const WEB = new Set([".html", ".css", ".js", ".mjs", ".json", ".wasm", ".svg", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico", ".mp4", ".webm", ".mp3", ".ogg", ".woff2", ".txt", ".pdf"]);

/** What the feedback page hands over: the candidate, the owner's words and the files saved for the agent. */
export type FeedbackHandler = (candidate: string, text: string, files: string[], revision?: string, marks?: Mark[], expected?: { round: number; lastFeedback: string }, intent?: Intent) => Promise<{ ok: boolean; message: string; retainFeedbackFiles?: boolean }>;
/** The candidate's title while it can take feedback, else null. */
export type FeedbackTitle = (candidate: string) => { title: string; revision: string } | string | null;

const MAX_UPLOAD = 512 * 1024 * 1024;

export function removeUnsentFeedbackFiles(data: string, id: string, files: string[]): void {
  const root = resolve(data, "feedback", id);
  const folders = new Set<string>();
  for (const file of files) {
    const folder = dirname(file);
    const part = relative(root, folder);
    if (!/^(?:[0-9a-f]{24}|markup-[A-Za-z0-9]+)$/.test(part)) continue;
    rmSync(file, { force: true });
    folders.add(folder);
  }
  for (const folder of folders) {
    if (existsSync(folder) && !readdirSync(folder).length) rmSync(folder, { recursive: true, force: true });
  }
}

export class Downloads {
  private dir: string;
  private feedbackDir: string;
  private token: string;
  onFeedback: FeedbackHandler | null = null;
  feedbackTitle: FeedbackTitle | null = null;
  compactTrial: ((id: string) => CompactTrial | null) | null = null;
  private drafts = new Map<string, CompactDraft>();
  private sending = new Set<string>();
  private desktopServer: Server | null = null;
  private desktopOrigin: Promise<string> | null = null;
  private host: string;
  private port: number;
  private server: Server | null = null;
  /** Why the server is not listening, when it is not. */
  problem: string | null = "not started";

  private config: Config;

  constructor(dataDir: string, host: string, port: number, config = defaults()) {
    this.config = config;
    this.dir = join(dataDir, "downloads");
    this.feedbackDir = join(dataDir, "feedback");
    this.host = host;
    this.port = port;
    mkdirSync(this.dir, { recursive: true });
    mkdirSync(this.feedbackDir, { recursive: true });
    // The feedback page's address is fixed per installation and unguessable, like the downloads.
    const keyFile = join(dataDir, "keys", "feedback-token");
    mkdirSync(join(dataDir, "keys"), { recursive: true });
    if (!existsSync(keyFile)) writeFileSync(keyFile, randomBytes(16).toString("hex"), { mode: 0o600 });
    this.token = readFileSync(keyFile, "utf8").trim();
  }

  /** The page where the owner sends feedback with files for a candidate. */
  feedbackUrl(candidate: string, revision?: string): string {
    return `http://${this.host}:${this.port}/f/${this.token}/${encodeURIComponent(candidate)}${revision ? `/${encodeURIComponent(revision)}` : ""}`;
  }

  compactUrl(id: string, revision: string, round: number): string {
    const key = createHmac("sha256", this.token).update(JSON.stringify([id, revision, round])).digest("hex");
    return `http://${this.host}:${this.port}/trial/${key}/${id}/${revision}/${round}`;
  }

  /** The published file an address from publish serves, or null. */
  fileOf(url: string): string | null {
    const at = url.indexOf("/d/");
    return at < 0 ? null : this.resolve(url.slice(at));
  }

  /** A desktop opens its own listener, even when phone downloads use a tailnet address. */
  async desktopUrl(id: string, revision: string, round: number): Promise<URL> {
    if (!this.server) throw new Error("Trial server is offline");
    const path = new URL(this.compactUrl(id, revision, round)).pathname;
    if (this.host === "127.0.0.1") return new URL(path, `http://127.0.0.1:${this.port}`);
    if (!this.desktopOrigin) {
      this.desktopOrigin = new Promise<string>((resolve, reject) => {
        const local = createServer((req, res) => {
          const addr = local.address();
          if (!addr || typeof addr === "string" || req.headers.host !== `127.0.0.1:${addr.port}` ||
              !/^\/(?:trial\/|trial-sent$|offline\/d\/)/.test(req.url ?? "")) {
            res.writeHead(404).end();
            return;
          }
          this.serve(req, res);
        });
        this.desktopServer = local;
        local.once("error", reject);
        local.listen(0, "127.0.0.1", () => {
          const addr = local.address();
          if (addr && typeof addr !== "string") resolve(`http://127.0.0.1:${addr.port}`);
        });
      }).catch(error => { this.desktopOrigin = null; throw error; });
    }
    return new URL(path, await this.desktopOrigin);
  }

  private serve(request: IncomingMessage, response: ServerResponse) {
    const path = request.url ?? "";
    if (path === "/trial-sent" && request.method === "GET") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }).end(pageHtml("Feedback sent", "<h1>Feedback sent</h1><p>The Line card shows what the agent received.</p>"));
      return;
    }
    const compact = /^\/trial\/[0-9a-f]{64}\/([a-z0-9][a-z0-9._-]*)\/([0-9a-f]{40,64})\/(\d+)$/.exec(path);
    if (compact && new URL(this.compactUrl(compact[1], compact[2], Number(compact[3]))).pathname === path) {
      void this.compactPage(compact[1], compact[2], Number(compact[3]), request, response).catch(error => {
        console.error("assembly compact trial:", error);
        if (!response.headersSent) response.writeHead(500);
        response.end();
      });
      return;
    }
    if (path.startsWith("/offline/d/")) {
      const file = this.resolve(path.slice("/offline".length));
      if (request.method !== "GET" || !file || !/\.html?$/i.test(file) || statSync(file).size > MAX_LIVE_HTML) {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, proofHeaders);
      createReadStream(file).on("error", () => response.destroy()).pipe(response);
      return;
    }
    const page = new RegExp(`^/f/${this.token}/([^/?#]+)(?:/([0-9a-f]{40,64}))?$`).exec(request.url ?? "");
    if (page) {
      void this.feedbackPage(decodeURIComponent(page[1]), request, response, page[2]).catch((error) => {
        if (!response.headersSent) response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
        response.end(`Could not take the feedback: ${String((error as Error).message ?? error)}`);
      });
      return;
    }
    const file = this.resolve(request.url ?? "");
    if (request.method !== "GET" || !file) {
      response.writeHead(404).end();
      return;
    }
    const type = TYPES[extname(file).toLowerCase()];
    response.writeHead(200, {
      "Content-Type": type ?? "application/octet-stream",
      "Content-Length": statSync(file).size,
      // A page and its parts are shown; everything else is saved.
      ...(type && WEB.has(extname(file).toLowerCase()) ? {} : { "Content-Disposition": `attachment; filename="${basename(file)}"` }),
      "X-Content-Type-Options": "nosniff",
    });
    createReadStream(file).pipe(response);
  }

  start(): Promise<void> {
    return new Promise((resolve) => {
      const server = createServer((request, response) => this.serve(request, response));
      server.on("error", (error) => {
        this.problem = `cannot listen on ${this.host}:${this.port}: ${error.message}`;
        this.server = null;
        resolve();
      });
      server.listen(this.port, this.host, () => {
        this.server = server;
        this.problem = null;
        resolve();
      });
    });
  }

  async stop(): Promise<void> {
    if (this.desktopServer) {
      const local = this.desktopServer;
      this.desktopServer = null;
      this.desktopOrigin = null;
      await new Promise<void>(resolve => local.close(() => resolve()));
    }
    return new Promise((resolve) => {
      if (!this.server) return resolve();
      this.server.close(() => resolve());
      this.server = null;
      this.problem = "stopped";
    });
  }

  private async compactPage(id: string, revision: string, round: number, request: IncomingMessage, response: ServerResponse) {
    const trial = this.compactTrial?.(id);
    const key = request.url!;
    response.setHeader("Referrer-Policy", "origin");
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-src 'self'; img-src data:; media-src data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
    if (!trial || trial.revision !== revision || trial.round !== round || !this.onFeedback) {
      response.writeHead(409, { "Content-Type": "text/plain; charset=utf-8" }).end(closedTrial);
      return;
    }
    const captures = readNativeMarks(trial.nativeMarks);
    const nativeMarkup = (value: CompactDraft) => trial.nativeMarks ? '<fieldset><legend>Trial marks</legend>' + (captures.length
      ? captures.map((mark, i) => `<details><summary>${escapeHtml(mark.note || "Mark " + (i + 1))}</summary>
        <img style="max-width:100%;display:block" alt="Marked trial window" src="data:image/png;base64,${mark.image.toString("base64")}">
        <label><input type="checkbox" name="nativeMark" value="${mark.key}" ${value.nativeSelection?.includes(mark.key) ? "checked" : ""}> Send this mark</label></details>`).join("")
      : '<p>Use Mark screen in the desktop trial to capture a view.</p>') + '</fieldset>' : "";
    const draft = this.drafts.get(key) ?? { text: "", marks: [] };
    const render = (value: CompactDraft, message = "", status = 200) =>
      response.writeHead(status, { "Content-Type": "text/html; charset=utf-8" }).end(compactHtml(trial, value, message, transcriptionDestination(this.config), nativeMarkup(value)));
    if (request.method === "GET") return render(draft);
    if (request.method !== "POST") return response.writeHead(405).end();
    // A browser POST must originate on the trial host. Bound the encoded form before parsing attachments.
    const desktop = this.desktopServer?.address();
    const origin = desktop && typeof desktop !== "string" && request.socket.localPort === desktop.port && request.socket.localAddress === "127.0.0.1"
      ? `http://127.0.0.1:${desktop.port}` : new URL(this.compactUrl(id, revision, round)).origin;
    if (request.headers.origin !== origin) return response.writeHead(403).end();
    if (request.headers["x-transcribe-with"]) return compactTranscription(this.config, request, response);
    if (request.headers["content-type"]?.split(";")[0] !== "application/x-www-form-urlencoded") return response.writeHead(415).end();
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > 4 * MAX_FEEDBACK_BYTES + 2 * 1024 * 1024) return response.writeHead(413).end();
      chunks.push(chunk);
    }
    const form = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
    const current = this.compactTrial?.(id);
    if (!current || current.revision !== revision || current.round !== round || form.get("lastFeedback") !== current.lastFeedback)
      return response.writeHead(409, { "Content-Type": "text/plain; charset=utf-8" }).end(closedTrial);
    const media = readCompactMedia(form.get("media") ?? '{"pins":[],"files":[]}', trial.items.length);
    if (!media || media.pins.some(pin => !trial.items[pin.item - 1]?.proofPath)) {
      return response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" }).end(notice("compact-media-invalid",
        "I kept the saved draft.", "The pins or attachments do not fit this trial.",
        "Reopen the saved draft and attach up to eight files totalling 8 MiB."));
    }
    const notes = trial.items.map((_, i) => (form.get(`note${i + 1}`) ?? "").slice(0, 4000));
    const marks: Mark[] = [];
    trial.items.forEach((_, index) => {
      const verdict = form.get(`mark${index + 1}`);
      if (verdict === "works" || verdict === "fails") marks.push({ item: index + 1, verdict, ...(notes[index] ? { note: notes[index] } : {}) });
    });
    const nativeSelection = form.getAll("nativeMark").filter(k => captures.some(record => record.key === k));
    const intent = (form.get("intent") ?? "change") as Intent;
    if (!intents.includes(intent)) return response.writeHead(400).end();
    const next = { intent, text: (form.get("text") ?? "").slice(0, 4000), marks, media, notes, nativeSelection };
    const action = form.get("action");
    if (action !== "save" && action !== "send") return response.writeHead(400).end();
    if (this.sending.has(key)) return response.writeHead(409).end();
    this.drafts.set(key, next);
    if (action === "save") {
      response.writeHead(303, { Location: key + "#saved" }).end();
      return;
    }
    this.sending.add(key);
    try {
      const uploads = media.files.map(file => ({ name: file.name, arrayBuffer: async () => Uint8Array.from(Buffer.from(file.base64, "base64")).buffer }));
      const unmarkedNotes = notes.flatMap((note, i) => note && !marks.some(mark => mark.item === i + 1) ? [`Item ${i + 1}: ${note}`] : []);
      const selected = new Set(nativeSelection);
      const native = captures.filter(mark => selected.has(mark.key));
      let bytes = media.files.reduce((n, f) => n + Buffer.byteLength(f.base64, "base64"), 0);
      for (const mark of native) {
        try {
          for (const file of nativeAttachments(trial.nativeMarks!, mark.key)) {
            const data = Buffer.from(file.base64, "base64");
            bytes += data.length;
            uploads.push({name:file.name, arrayBuffer:async () => Uint8Array.from(data).buffer});
          }
        } catch {
          return render(next, notice("native-mark-file", "I kept the feedback draft.",
            "A saved mark has an unreadable attachment.", "Reopen the mark on the trial card."), 400);
        }
      }
      if (uploads.length + native.length > MAX_FEEDBACK_FILES ||
          bytes +
          native.reduce((n, mark) => n + mark.image.length, 0) > MAX_FEEDBACK_BYTES)
        return render(next, notice("native-marks-limit", "I kept the feedback draft.",
          "These marks and attachments exceed eight files or 8 MiB.", "Clear one or more marks or attachments and send again."), 400);
      const nativeNotes = native.map((mark, i) => `Native mark ${i + 1}: ${mark.note}`);
      uploads.push(...native.map((mark, i) => ({ name: `native-mark-${i + 1}.png`, arrayBuffer: async () => Uint8Array.from(mark.image).buffer })));
      const result = await this.withFeedbackFiles(id, uploads, paths =>
        this.onFeedback!(id, pinFeedback([next.text, ...unmarkedNotes, ...nativeNotes].filter(Boolean).join("\n"), media), paths, revision, next.marks, { round, lastFeedback: current.lastFeedback }, intent));
      if (!result.ok) return render(next, result.message, 409);
      this.drafts.delete(key);
      response.writeHead(303, { Location: "/trial-sent" }).end();
    } finally {
      this.sending.delete(key);
    }
  }

  private feedbackFolder(candidate: string): string {
    return join(this.feedbackDir, candidate.replace(/[^A-Za-z0-9._-]/g, "_"), randomBytes(12).toString("hex"));
  }

  private async feedbackPage(candidate: string, request: IncomingMessage, response: ServerResponse, revision?: string): Promise<void> {
    const target = this.feedbackTitle?.(candidate) ?? null;
    const title = typeof target === "string" ? target : target?.title;
    const pinned = revision ?? (typeof target === "object" ? target?.revision : undefined);
    const html = (body: string, status = 200) => {
      response.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" });
      response.end(pageHtml(title ?? "Feedback", body));
    };
    if (!title || !this.onFeedback) return html(`<p>This candidate is not taking feedback now. Look at the Line screen in Paseo.</p>`, 404);
    if (request.method === "GET") return html(formHtml(title, pinned));
    if (request.method !== "POST") return html("<p>Not supported.</p>", 405);
    if (Number(request.headers["content-length"] ?? 0) > MAX_UPLOAD) return html("<p>That is more than 512 MB; send fewer or smaller files.</p>", 413);
    const form = await readForm(request);
    const intent = (form.get("intent") ?? "change") as Intent;
    if (!intents.includes(intent)) { response.writeHead(400).end(); return; }
    const text = String(form.get("text") ?? "");
    const submitted = revision ?? String(form.get("revision") ?? "");
    if (pinned && !submitted) return html(formHtml(title, pinned), 409);
    const uploads = form.getAll("files").filter((entry): entry is File => typeof entry !== "string" && entry.size > 0);
    const outcome = await this.withFeedbackFiles(candidate, uploads, files =>
      this.onFeedback!(candidate, text, files, submitted || undefined, undefined, undefined, intent));
    html(outcome.ok
      ? `<p class="ok">Sent to the agent${uploads.length ? ` with ${uploads.length} file${uploads.length === 1 ? "" : "s"}` : ""}.</p><p>You can close this page; the card in Paseo shows what happens next.</p>`
      : `<p class="bad">${escapeHtml(outcome.message)}</p><p><a href="">Back</a></p>`, outcome.ok ? 200 : 409);
  }

  /** Keep one sending together. A successful or unconfirmed handoff retains its files. */
  async withFeedbackFiles(candidate: string, uploads: { name: string; arrayBuffer(): Promise<ArrayBuffer> }[],
    deliver: (paths: string[]) => Promise<{ ok: boolean; message: string; retainFeedbackFiles?: boolean }>) {
    if (!uploads.length) return deliver([]);
    if (!/^[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(candidate)) throw new Error("Invalid candidate identifier");
    const folder = this.feedbackFolder(candidate);
    let delivered = false;
    try {
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      const paths: string[] = [];
      for (const [index, upload] of uploads.entries()) {
        const name = basename(upload.name).replace(/[^A-Za-z0-9._-]/g, "_").slice(-120);
        const path = join(folder, `${index + 1}-${name || "file"}`);
        writeFileSync(path, Buffer.from(await upload.arrayBuffer()), { mode: 0o600 });
        paths.push(path);
      }
      const outcome = await deliver(paths);
      delivered = outcome.ok || outcome.retainFeedbackFiles === true;
      return outcome;
    } finally {
      if (!delivered) rmSync(folder, { recursive: true, force: true });
    }
  }

  /** The file a request path names, or null: only inside a published folder, never above it. */
  private resolve(url: string): string | null {
    const match = /^\/d\/([0-9a-f]{32})\/([^?#]+)/.exec(url);
    if (!match) return null;
    let parts: string[];
    try {
      parts = decodeURIComponent(match[2]).split("/").filter(Boolean);
    } catch {
      return null;
    }
    if (!parts.length || parts.some((part) => part === "." || part === ".." || part.includes("\\") || part.includes("\0"))) return null;
    const root = join(this.dir, match[1]);
    let file = join(root, ...parts);
    if (!existsSync(file)) return null;
    if (statSync(file).isDirectory()) file = join(file, "index.html");
    if (!existsSync(file) || !statSync(file).isFile()) return null;
    const real = realpathSync(file);
    return real.startsWith(realpathSync(root) + sep) ? real : null;
  }

  /** Copy a folder that holds an index.html in and return the address that opens it. */
  publishTree(source: string, name: string): string {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) throw new Error(`bad download name ${name}`);
    const token = randomBytes(16).toString("hex");
    mkdirSync(join(this.dir, token));
    cpSync(source, join(this.dir, token, name), { recursive: true, dereference: false });
    return `http://${this.host}:${this.port}/d/${token}/${name}/index.html`;
  }

  /** Take back everything published except what these addresses serve. */
  sweep(keep: string[]): number {
    const tokens = new Set(keep.map((url) => /\/d\/([0-9a-f]{32})\//.exec(url)?.[1]).filter(Boolean));
    let removed = 0;
    for (const name of readdirSync(this.dir)) {
      if (/^[0-9a-f]{32}$/.test(name) && !tokens.has(name)) {
        rmSync(join(this.dir, name), { recursive: true, force: true });
        removed += 1;
      }
    }
    return removed;
  }

  /** Take back the files sent with feedback on candidates that are gone. */
  sweepFeedback(liveCandidates: string[]): void {
    const live = new Set(liveCandidates.map((id) => id.replace(/[^A-Za-z0-9._-]/g, "_")));
    for (const key of this.drafts.keys()) {
      const [, , , id, revision, round] = key.split("/");
      const current = live.has(id) && this.compactTrial?.(id);
      if (!current || current.revision !== revision || current.round !== Number(round)) this.drafts.delete(key);
    }
    for (const name of readdirSync(this.feedbackDir)) {
      if (!live.has(name)) rmSync(join(this.feedbackDir, name), { recursive: true, force: true });
    }
  }

  /** Take back what an address from publish or publishTree serves. */
  remove(url: string): void {
    const match = /\/d\/([0-9a-f]{32})\//.exec(url);
    if (match) rmSync(join(this.dir, match[1]), { recursive: true, force: true });
  }

  /** Copy a file in and return the address it can be fetched from. */
  publish(source: string, name: string): string {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) throw new Error(`bad download name ${name}`);
    const token = randomBytes(16).toString("hex");
    mkdirSync(join(this.dir, token));
    copyFileSync(source, join(this.dir, token, name));
    return `http://${this.host}:${this.port}/d/${token}/${name}`;
  }
}

function readForm(request: IncomingMessage) {
  // This daemon uses Node's built-in fetch. Keep the multipart surface local:
  // React Native declares different global types, and Paseo resolves even type
  // imports as plugin dependencies. No external fetch/type package is needed.
  const NodeRequest = Request as unknown as new (url: string, init: {
    method: string;
    headers: Record<string, string>;
    body: ReturnType<typeof Readable.toWeb>;
    duplex: "half";
  }) => { formData(): Promise<{
    get(name: string): string | File | null;
    getAll(name: string): (string | File)[];
  }> };
  return new NodeRequest("http://local/", {
    method: "POST", headers: { "content-type": String(request.headers["content-type"] ?? "") },
    body: Readable.toWeb(request), duplex: "half",
  }).formData();
}

function pageHtml(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title><style>
:root{color-scheme:light dark;font-family:system-ui,sans-serif}body{max-width:640px;margin:0 auto;padding:12px;line-height:1.45}
h1{font-size:1.15rem}textarea{width:100%;min-height:5rem;font:inherit;padding:0;box-sizing:border-box;border:0;color:inherit;background:none}
label{display:block;margin:14px 0 6px;font-weight:600}input[type=file]{width:100%}.hint{opacity:.75;font-size:.9rem}
button,input::file-selector-button{font:inherit;font-weight:600;padding:0;border:0;background:none;color:light-dark(#234ea8,#aac7ff);min-height:44px;cursor:pointer}input::file-selector-button{margin-right:1rem}
.ok{color:#2e9d57;font-weight:600}.bad{color:#d24b4b;font-weight:600}</style></head><body>${body}</body></html>`;
}

function formHtml(title: string, revision?: string): string {
  return `<h1>Feedback: ${escapeHtml(title)}</h1>
<form method="post" enctype="multipart/form-data" onsubmit="this.querySelector('button').disabled=true;this.querySelector('button').textContent='Sending…'">
${revision ? `<input type="hidden" name="revision" value="${escapeHtml(revision)}">
<p>Revision ${escapeHtml(revision.slice(0, 7))}</p>` : ""}
${intentField()}
<label for="text">Note</label>
<textarea id="text" name="text" placeholder="Type, or tap your keyboard's microphone to speak"></textarea>
<label for="files">Files: screenshots, recordings, logs, anything</label>
<input id="files" name="files" type="file" multiple>
<p class="hint">On a phone you can take a photo or video here too. Up to 512 MB in all.</p>
<button type="submit">Send to the agent</button></form>`;
}
