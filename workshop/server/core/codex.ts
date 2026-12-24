// Codex asks its user to approve a repository's hooks before it runs them, and keeps the answer in
// ~/.codex/config.toml as one hash per hook. The hash does not depend on the repository, so a hook
// the owner approved in one clone can be approved in another when its definition is identical.
// Nothing here approves a hook the owner has not approved somewhere already.
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface CodexApproval {
  ok: boolean;
  /** How many approvals were written now. */
  added: number;
  note: string;
}

interface HookFile {
  hooks?: Record<string, { matcher?: unknown; hooks?: unknown[] }[]>;
}

const ENTRY = /\[hooks\.state\."([^"\n]+):([a-z_]+):(\d+):(\d+)"\]\s*\ntrusted_hash = "([^"\n]+)"/g;

/** Every hook in a hooks.json as its config key suffix (`event:group:index`) and its exact definition. */
function definitions(file: string): Map<string, string> {
  const found = new Map<string, string>();
  const parsed = JSON.parse(readFileSync(file, "utf8")) as HookFile;
  for (const [event, groups] of Object.entries(parsed.hooks ?? {})) {
    const key = event.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
    groups.forEach((group, g) => (group.hooks ?? []).forEach((hook, h) => {
      found.set(`${key}:${g}:${h}`, JSON.stringify({ event: key, matcher: group.matcher ?? null, hook }));
    }));
  }
  return found;
}

export function approveCodexHooks(clone: string, configFile = join(homedir(), ".codex/config.toml")): CodexApproval {
  const hooksFile = join(clone, ".codex/hooks.json");
  if (!existsSync(hooksFile)) return { ok: true, added: 0, note: "the repository has no Codex hooks" };
  if (!existsSync(configFile)) return { ok: false, added: 0, note: `${configFile} does not exist; start Codex once first` };
  const config = readFileSync(configFile, "utf8");

  // What the owner has approved before: definition -> hash, read from the files the config names.
  const approved = new Map<string, string>();
  const have = new Set<string>();
  const cache = new Map<string, Map<string, string>>();
  for (const [, file, event, group, index, hash] of config.matchAll(ENTRY)) {
    have.add(`${file}:${event}:${group}:${index}`);
    if (!cache.has(file)) {
      try {
        cache.set(file, existsSync(file) ? definitions(file) : new Map());
      } catch {
        cache.set(file, new Map());
      }
    }
    const definition = cache.get(file)!.get(`${event}:${group}:${index}`);
    // That file may have changed since it was approved; then two files disagree and neither is used.
    if (definition) approved.set(definition, approved.has(definition) && approved.get(definition) !== hash ? "" : hash);
  }

  const wanted = definitions(hooksFile);
  const lines: string[] = [];
  const unknown: string[] = [];
  for (const [key, definition] of wanted) {
    if (have.has(`${hooksFile}:${key}`)) continue;
    const hash = approved.get(definition);
    if (hash) lines.push(`[hooks.state."${hooksFile}:${key}"]\ntrusted_hash = "${hash}"\n`);
    else unknown.push(key.split(":")[0]);
  }
  if (unknown.length) {
    return { ok: false, added: 0, note: `${unknown.length} hook(s) differ from any you have approved before (${[...new Set(unknown)].join(", ")}); approve them in a Codex session there with /hooks` };
  }
  const trusted = config.includes(`[projects."${clone}"]`);
  if (!lines.length && trusted) return { ok: true, added: 0, note: "approved already" };
  if (/["\n\\]/.test(clone)) return { ok: false, added: 0, note: "the clone's path cannot be written into Codex's config" };
  let next = config.endsWith("\n") ? config : `${config}\n`;
  if (!trusted) next += `\n[projects."${clone}"]\ntrust_level = "trusted"\n`;
  if (lines.length && !/^\[hooks\.state\]/m.test(next)) next += "\n[hooks.state]\n";
  for (const line of lines) next += `\n${line}`;
  // Codex may have written its config meanwhile; then leave it and let the next run try again.
  if (readFileSync(configFile, "utf8") !== config) return { ok: false, added: 0, note: "Codex changed its config just now; run this again" };
  writeFileSync(`${configFile}.workshop-tmp`, next, { mode: 0o600 });
  chmodSync(`${configFile}.workshop-tmp`, 0o600);
  renameSync(`${configFile}.workshop-tmp`, configFile);
  return { ok: true, added: lines.length, note: `${lines.length} hook(s) approved, identical to ones you approved before${trusted ? "" : "; the folder is trusted"}` };
}
