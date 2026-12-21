import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadConfig } from "../server/core/config.ts";
import { transcribe } from "../server/core/transcribe.ts";

test("speech requests specify English for existing configs and honor explicit language choices", async t => {
  const dir = mkdtempSync(join(tmpdir(), "assembly-speech-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const clip = join(dir, "recording.webm");
  const configFile = join(dir, "config.json");
  const apiKeyFile = join(dir, "key");
  writeFileSync(apiKeyFile, "test");
  writeFileSync(clip, "audio fixture");

  const languages: (string | null)[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, options: { body: { get(name: string): string | null } }) => {
    languages.push(options.body.get("language"));
    return { ok: true, text: async () => "blue window" };
  });
  for (const language of [undefined, "it", "auto"]) {
    writeFileSync(configFile, JSON.stringify({ transcription: { apiKeyFile, language } }));
    assert.deepEqual(await transcribe(loadConfig(configFile), clip), { text: "blue window" });
  }
  assert.deepEqual(languages, ["en", "it", null]);
});
