import { run } from "./run.ts";

interface Ref {
  ref: string;
  sha: string;
  repo: { full_name: string } | null;
}

interface Pull {
  number: number;
  head: Ref;
  base: Ref;
  merged_at?: string;
  merge_commit_sha?: string;
}

export interface GitHubChange {
  repo: string;
  branch: string;
  base: string;
  commit: string;
}

async function api<T>(cwd: string, args: string[], payload?: object): Promise<T | undefined> {
  const result = await run("gh", ["api", ...args, ...(payload ? ["--input", "-"] : [])], {
    cwd, timeoutMs: 20000, keep: 400000, input: payload ? JSON.stringify(payload) : undefined,
  });
  if (result.code !== 0) return;
  try { return JSON.parse(result.out) as T; } catch { return; }
}

function matches(pull: Pull, change: GitHubChange): boolean {
  return pull.head?.ref === change.branch && pull.head?.sha === change.commit &&
    pull.base?.ref === change.base && pull.head.repo?.full_name.toLowerCase() === change.repo &&
    pull.base.repo?.full_name.toLowerCase() === change.repo && Number.isSafeInteger(pull.number) && pull.number > 0;
}

export async function landedGitHubChange(cwd: string, change: GitHubChange): Promise<string | undefined> {
  const pulls = await api<Pull[]>(cwd, [`repos/${change.repo}/commits/${change.commit}/pulls`]);
  const sha = Array.isArray(pulls) ? pulls.find(pull => matches(pull, change) && pull.merged_at)?.merge_commit_sha : undefined;
  return sha && /^[0-9a-f]{40}$/.test(sha) ? sha : undefined;
}

export async function mergeGitHubChange(cwd: string, change: GitHubChange, title: string, body: string):
  Promise<{ pull?: number; merged?: string }> {
  const endpoint = `repos/${change.repo}/pulls`;
  const [owner] = change.repo.split("/");
  const opened = await api<Pull[]>(cwd, ["-X", "GET", endpoint, "-f", "state=open",
    "-f", `head=${owner}:${change.branch}`, "-f", `base=${change.base}`]);
  if (!Array.isArray(opened) || opened.length > 1) return {};
  const pull = opened[0] ?? await api<Pull>(cwd, ["-X", "POST", endpoint],
    { title, body, head: change.branch, base: change.base });
  if (!pull || !matches(pull, change)) return {};

  // Keep the reviewed commit in the history where the repository allows it.
  const settings = await api<{ allow_merge_commit?: boolean; allow_squash_merge?: boolean; allow_rebase_merge?: boolean }>(
    cwd, [`repos/${change.repo}`]);
  const method = settings?.allow_merge_commit ? "merge" : settings?.allow_squash_merge ? "squash" :
    settings?.allow_rebase_merge ? "rebase" : undefined;
  if (!method) return { pull: pull.number };
  const result = await api<{ merged: boolean; sha: string }>(cwd, ["-X", "PUT", `${endpoint}/${pull.number}/merge`],
    { sha: change.commit, merge_method: method });
  return { pull: pull.number, merged: result?.merged && /^[0-9a-f]{40}$/.test(result.sha) ? result.sha : undefined };
}
