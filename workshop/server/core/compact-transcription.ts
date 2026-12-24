// Both compact pages post a single take to their own signed review URL.
import type { IncomingMessage, ServerResponse } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Config } from "./config.ts";
import { recordingFormats, transcriptionDestination, transcribe } from "./transcribe.ts";
import { MAX_FEEDBACK_BYTES } from "../../shared/feedback.ts";

export async function compactTranscription(config: Config, req: IncomingMessage, res: ServerResponse) {
  const destination = transcriptionDestination(config);
  if (!destination || req.headers["x-transcribe-with"] !== encodeURIComponent(destination)) return res.writeHead(409).end();
  const mime = req.headers["content-type"]?.split(";")[0].toLowerCase() ?? "";
  const format = Object.hasOwn(recordingFormats, mime) && recordingFormats[mime];
  if (!format) return res.writeHead(415).end();
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_FEEDBACK_BYTES) return res.writeHead(413).end();
    chunks.push(chunk);
  }
  if (!size) return res.writeHead(400).end();
  const dir = mkdtempSync(join(tmpdir(), "workshop-voice-"));
  try {
    const file = join(dir, "take." + format);
    writeFileSync(file, Buffer.concat(chunks), { mode: 0o600 });
    const heard = await transcribe(config, file);
    res.writeHead(heard.text ? 200 : 422, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }).end(heard.text);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
