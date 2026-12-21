// Keep the reviewed Git revision and Entire's trail/change identities together.
import { git, gitOut, run, tail } from "./run.ts";

export interface Binding {
  id: string;
  change: string;
  branch: string;
  base: string;
  commit: string;
}
export interface EntireResult {
  ok: boolean;
  notes: string;
  binding?: Binding;
  stale?: boolean;
  conflict?: boolean;
  details?: string;
}
export interface Entire {
  ensureTrail(cwd: string, branch: string, base: string, title: string, body: string, commit: string): Promise<EntireResult>;
  approveAndMerge(cwd: string, binding: Binding): Promise<EntireResult>;
  closeTrail(cwd: string, branch: string, binding?: Binding): Promise<EntireResult>;
  login(): Promise<EntireResult>;
}

async function entire(cwd: string, args: string[], timeoutMs = 120000): Promise<EntireResult> {
  const done = await run("entire", args, { cwd, timeoutMs, keep: 300000, env: { ACCESSIBLE: "1" } });
  return { ok: done.code === 0, notes: done.code ? tail(done.out, 14) : done.out.trim() };
}

interface Gate { gate_key?: string; status?: string; rationale?: string; reviewers?: { reason?: string }[] }
interface Change {
  id: string; branch: string; base: string; status: string;
  mergeability?: { conflict_status?: string; gates?: Gate[] };
}
interface Trail { id: string; status: string; phase?: string; changes?: Change[] }

function confirmedConflict(change: Change): boolean {
  return ["conflicting", "conflict", "conflicted"].includes(change.mergeability?.conflict_status ?? "");
}

export function blockers(change: Change): string {
  const lines = [];
  if (confirmedConflict(change)) lines.push("Entire confirmed a conflict with the base. Send the change back to the agent for a new review and trial.");
  for (const gate of change.mergeability?.gates ?? []) {
    if (gate.status !== "failed") continue;
    lines.push(gate.reviewers?.some(r => r.reason === "self_approval_not_allowed")
      ? 'The repository’s “Count author approvals” gate excludes your approval.'
      : `The ${gate.gate_key ?? "merge"} gate failed. ${gate.rationale ?? ""}`.trim());
  }
  return lines.join(" ");
}

function select(trail: Trail, branch: string, base: string) {
  const matches = trail.changes?.filter(c => c.branch === branch && c.base === base) ?? [];
  return matches.length === 1 ? matches[0] : undefined;
}

function usable(trail: Trail, change?: Change) {
  return trail.status === "open" && trail.phase !== "complete" && change?.status === "open";
}

async function inspect(cwd: string, args: string[]) {
  const result = await entire(cwd, ["trail", "show", ...args, "--json"]);
  if (!result.ok) return { result };
  try { return { result, trail: JSON.parse(result.notes) as Trail }; }
  catch { return { result: { ok: false, notes: "Entire returned an unreadable trail record." } }; }
}

async function tip(cwd: string, branch: string) {
  return (await gitOut(cwd, "ls-remote", "origin", `refs/heads/${branch}`)).split(/\s/)[0];
}

const stale = (notes: string): EntireResult => ({ ok: false, stale: true, notes });

export const entireCli: Entire = {
  async ensureTrail(cwd, branch, base, title, body, commit) {
    if (await tip(cwd, branch) !== commit) return stale("The working branch moved after review.");
    const repo = await gitOut(cwd, "remote", "get-url", "origin");
    // A separate ref prevents subsequent work on the agent's branch from changing the submission.
    let pinned = `assembly-trials/${branch}/${commit}`;
    for (let attempt = 0; attempt < 8; attempt++) {
      const existing = await tip(cwd, pinned);
      if (existing && existing !== commit) return stale("The submission branch points to a different commit.");
      if (!existing) {
        const ref = `refs/heads/${pinned}`;
        const pushed = await git(cwd, "push", `--force-with-lease=${ref}:`, "origin", `${commit}:${ref}`);
        if (pushed.code && await tip(cwd, pinned) !== commit) return { ok: false, notes: pushed.out };
      }
      let shown = await inspect(cwd, ["--repo", repo, "--branch", pinned]);
      if (!shown.trail) {
        if (!/not found|no trail|not linked|no (?:discoverable )?project trail|404/i.test(shown.result.notes)) return shown.result;
        const created = await entire(cwd, ["trail", "create", "--repo", repo, "--branch", pinned, "--base", base,
          "--title", title, "--body", body, "--type", "task", "--idempotency-key", pinned, "--json"]);
        shown = await inspect(cwd, ["--repo", repo, "--branch", pinned]);
        if (!shown.trail) return created.ok ? shown.result : created;
      }
      const trail = shown.trail;
      const change = select(trail, pinned, base);
      if (!change?.id || !trail.id) return stale("Entire returned a different change or base for this revision.");
      if (!usable(trail, change)) {
        if (!/^[a-zA-Z0-9-]+$/.test(change.id)) return stale("Entire returned an unrecognized change ID.");
        pinned = `assembly-trials/${branch}/${commit}-${change.id}`;
        continue;
      }
      return { ok: true, notes: "", binding: { id: trail.id, change: change.id, branch: pinned, base, commit } };
    }
    return stale("Entire returned repeated completed records. See details before retrying.");
  },
  async approveAndMerge(cwd, binding) {
    const repo = await gitOut(cwd, "remote", "get-url", "origin");
    const args = [binding.id, "--repo", repo, "--branch", binding.branch];
    const check = async () => {
      const shown = await inspect(cwd, [binding.id, "--repo", repo]);
      if (!shown.trail) return { error: shown.result };
      const change = select(shown.trail, binding.branch, binding.base);
      if (shown.trail.id !== binding.id || change?.id !== binding.change || !usable(shown.trail, change)
        || await tip(cwd, binding.branch) !== binding.commit) return { error: stale("Entire’s change no longer matches this trial.") };
      return { change };
    };
    const first = await check();
    if (first.error) return first.error;
    const approved = await entire(cwd, ["trail", "approve", ...args, "-m", "Accepted by the owner in assembly"]);
    const beforeMerge = await check();
    if (beforeMerge.error) return beforeMerge.error;
    const merged = await entire(cwd, ["trail", "merge", ...args, "--json"], 300000);
    if (merged.ok) return merged;
    const after = await check();
    const details = [merged.notes, approved.ok ? "" : approved.notes].filter(Boolean).join("\n");
    if (after.error?.stale) return { ...after.error, details };
    return { ok: false, conflict: !!after.change && confirmedConflict(after.change), notes: (after.change && blockers(after.change)) || "Entire could not complete the merge. See details.", details };
  },
  closeTrail(cwd, branch, binding) {
    return entire(cwd, ["trail", "update", ...(binding ? [binding.id] : ["--branch", branch]), "--status", "closed"]);
  },
  login() { return entire(process.cwd(), ["auth", "status"], 30000); },
};
