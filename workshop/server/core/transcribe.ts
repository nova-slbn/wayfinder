// What the owner said in a recording sent with feedback, as text the agent can read. An OpenAI-compatible
// transcription service (OpenAI by default; any service or local server with the same API works), or a command
// of the owner's choosing. The key is read from a file only the owner can read, or OPENAI_API_KEY; it is never
// stored in a candidate or shown on a card.
import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import type { Config } from "./config.ts";
import { run } from "./run.ts";

export const AUDIO = /\.(webm|ogg|oga|opus|m4a|mp3|mp4|wav|flac)$/i;

export interface Heard {
  text?: string;
  /** Why this recording has no text, in a few words. */
  problem?: string;
}

function key(config: Config): string | null {
  const file = config.transcription.apiKeyFile;
  if (file && existsSync(file)) {
    const value = readFileSync(file, "utf8").trim();
    if (value) return value;
  }
  return process.env.OPENAI_API_KEY?.trim() || null;
}

/** Whether recordings will be written out: a command is set, or the service has a key. */
export function canTranscribe(config: Config): boolean {
  return !!config.transcribe?.length || (config.transcription.enabled && !!key(config));
}

const AUDIO_TYPES: Record<string, string> = {
  webm: "audio/webm", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", m4a: "audio/mp4", mp3: "audio/mpeg",
  mp4: "audio/mp4", wav: "audio/wav", flac: "audio/flac",
};

/** The compact editor accepts the same audio containers as the host transcriber. */
export const recordingFormats: Record<string, string> = Object.fromEntries(
  Object.entries(AUDIO_TYPES).map(([extension, mime]) => [mime, extension])
);
Object.assign(recordingFormats, { "audio/x-wav": "wav", "audio/x-m4a": "m4a", "audio/opus": "opus" });

export async function transcribe(config: Config, file: string): Promise<Heard> {
  if (config.transcribe?.length) {
    const done = await run(config.transcribe[0], [...config.transcribe.slice(1), file], { timeoutMs: 180000 });
    return done.code === 0 && done.out.trim() ? { text: done.out.trim() } : { problem: `the transcribe command ended with ${done.code}` };
  }
  if (!config.transcription.enabled) return { problem: "transcription is off" };
  const secret = key(config);
  if (!secret) return { problem: "no transcription key is set" };
  // Node's own FormData and Blob; React Native declares different ones, so they are reached untyped.
  const node = globalThis as unknown as {
    FormData: new () => { append(name: string, value: unknown, filename?: string): void };
    Blob: new (parts: unknown[], options: { type: string }) => unknown;
  };
  const form = new node.FormData();
  const extension = (file.split(".").pop() ?? "").toLowerCase();
  form.append("model", config.transcription.model);
  if (config.transcription.language !== "auto") form.append("language", config.transcription.language);
  form.append("response_format", "text");
  form.append("file", new node.Blob([readFileSync(file)], { type: AUDIO_TYPES[extension] ?? "application/octet-stream" }), basename(file));
  try {
    const response = await fetch(`${config.transcription.baseUrl.replace(/\/+$/, "")}/audio/transcriptions`, {
      method: "POST", redirect: "error", headers: { Authorization: `Bearer ${secret}` }, body: form as never,
      signal: (AbortSignal as unknown as { timeout(ms: number): AbortSignal }).timeout(120000),
    });
    const body = (await response.text()).trim();
    if (!response.ok) return { problem: `the transcription service answered ${response.status}` };
    let text = body;
    if (body.startsWith("{")) {
      try {
        text = String((JSON.parse(body) as { text?: unknown }).text ?? "");
      } catch {
        text = body;
      }
    }
    return text ? { text } : { problem: "nothing was heard" };
  } catch (error) {
    return { problem: `the transcription service did not answer (${String((error as Error).name ?? "error")})` };
  }
}

export function transcriptionDestination(config: Config): string | undefined {
  if (!canTranscribe(config)) return undefined;
  if (config.transcribe?.length) return "configured host command";
  try { return new URL(config.transcription.baseUrl).origin; }
  catch { return undefined; }
}
