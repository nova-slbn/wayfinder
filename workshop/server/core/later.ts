// Separate from candidate retention and agent prompts. One atomic file per observation.
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { LaterNote } from "../../shared/feedback.ts";
import type { Candidate } from "./store.ts";

export function keep(data: string, candidate: Candidate, text: string) {
  const dir = join(data, "later");
  mkdirSync(dir, {recursive: true, mode: 0o700});
  const { id, project, title, commit: revision, round } = candidate;
  const key = randomUUID();
  const note: LaterNote = { key, id, project, title, revision, round, text };
  const path = join(dir, key + ".json");
  writeFileSync(path + ".tmp", JSON.stringify({...note, at: Date.now()}), {mode: 0o600});
  renameSync(path + ".tmp", path);
}

export function later(data: string): LaterNote[] {
  const dir = join(data, "later");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(file => file.endsWith(".json"))
    .map(file => JSON.parse(readFileSync(join(dir, file), "utf8")))
    .sort((a,b) => b.at - a.at);
}

export function dismiss(data: string, key: string) {
  if (!/^[a-f0-9-]{36}$/.test(key)) throw Error("invalid note key");
  rmSync(join(data, "later", key + ".json"), {force: true});
}
