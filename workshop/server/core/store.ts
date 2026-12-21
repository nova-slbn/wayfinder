// One JSON file per candidate. The files are the state; nothing else remembers a candidate.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type Stage =
  | "submitted"
  | "checking"
  | "reviewing"
  | "building"
  | "ready"
  | "changes" // sent back to the agent
  | "working" // the owner gave feedback; the agent is on it
  | "accepting"
  | "deployed"
  | "rejected"
  | "superseded" // its commit reached the base through another accepted candidate
  | "abandoned" // its branch was deleted, or merged outside the line
  | "failed"; // stopped: a step failed or ran past its time limit; the owner decides

/** Stages that end a candidate. Nothing changes a candidate in one of these. */
export const TERMINAL: ReadonlySet<Stage> = new Set<Stage>(["deployed", "rejected", "superseded", "abandoned"]);

/** What happened, as a fact. `code` says what; `detail` is only ever another party's exact words or a reason. */
export interface Event {
  code: string;
  detail?: string;
}

export interface Finding {
  severity: "high" | "medium" | "low";
  where?: string;
  text: string;
}

export interface Review {
  round: number;
  provider: string;
  verdict: "pass" | "changes" | "unavailable";
  summary: string;
  findings: Finding[];
  /** The commit it reviewed. */
  commit?: string;
  /** The round limit was reached with findings open; the owner decides. */
  unresolved?: boolean;
}

export interface Candidate {
  id: string;
  project: string;
  title: string;
  summary: string;
  unverified?: string;
  /** The worktree the agent works in. */
  worktree: string;
  /** The repository's main checkout. */
  checkout: string;
  branch: string;
  base: string;
  /** "entire", "git" (another remote) or "local" (no remote). */
  remote: "entire" | "git" | "local";
  /**
   * Only on records made before trial-only projects were removed: the candidate was kept local whatever
   * origin its checkout has, and its branch was never published. A new submission or Accept clears it.
   */
  trialOnly?: boolean;
  commit: string;
  agentId: string;
  agentProvider: string;
  round: number;
  stage: Stage;
  /** The last thing that happened to it. Text for people is rendered from this at read time (describe.ts). */
  event: Event;
  /** The commit an in-place resubmit replaced, for "replaces <sha>". */
  replaces?: string;
  sameRevision?: boolean;
  /** The submitted predecessor revision this branch builds on. */
  acceptRefusal?: { revision: string; round: number; message: string };
  after?: { id: string; title: string; commit: string };
  checkProgress?: import("./checks.ts").CheckProgress;
  checkWatchdogMinutes?: number;
  /** Why the agent could not be told about the last event, in the error's own words. */
  untold?: string;
  /** The branch tip when last reconciled; differs from `commit` when the agent moved on without submitting. */
  head?: string;
  review?: Review;
  checks?: { ok: boolean; output: string; commit?: string; reportUrl?: string; commandsChanged?: boolean };
  build?: {
    /** The commit it was built from. */
    commit?: string;
    kind: "deck" | "apk" | "artifact";
    /** What the owner can download or open. */
    links?: { label: string; url: string; open: boolean }[];
    /** The built tree and the command a Launch runs in it. */
    tree?: string;
    launch?: string[];
    setup?: import("./project.ts").SetupRecipe;
    setupCompleted?: string;
    /**
     * A trial setup was started for this candidate and has not been removed: its commit, when, and what
     * removes it (the tree, folder and recipe it ran from), which outlive a build record made again.
     */
    trialSetup?: { commit: string; at: string; tree?: string; dir?: string; setup?: import("./project.ts").SetupRecipe };
    /** A trial installation whose removal command stopped: its commit and what the command last said. */
    leftover?: { commit: string; notes: string };
    dir?: string;
    /** The project's steps for trying it. */
    try?: string;
    command?: string;
    version?: string;
    launcher?: string;
    url?: string;
    /** What the deck ran before this candidate's first build, to go back to on Reject. */
    previous?: string | null;
  };
  /** How the owner tries this round, and the things to try (trial.ts). Absent on records from before trial forms. */
  buildName?: string;
  trial?: import("./trial.ts").Trial;
  /** What the owner sent back, each round, in their own words and marks. */
  feedback?: import("./trial.ts").FeedbackRecord[];
  /** Written before Paseo is asked to send. A crash or lost acknowledgement leaves this for inspection. */
  pendingFeedback?: {
    token: string;
    agentId: string;
    target: import("./trial.ts").FeedbackRecord;
    historical: boolean;
    attachments?: string[];
  };
  trail?: { created: boolean; note?: string; binding?: import("./entire.ts").Binding };
  deployed?: { commit: string; version?: string; already?: boolean };
  /** Each pipeline run has a number; a newer submit makes an older run stop. */
  run: number;
  createdAt: string;
  updatedAt: string;
  history: { at: string; stage: Stage; code: string; detail?: string; submission?: { revision: string; round: number; destinations: NonNullable<import("./trial.ts").Trial["destinations"]> } }[];
}

export function candidateIdentity(candidate: Candidate) {
  return {
    id: candidate.id, project: candidate.project, revision: candidate.commit,
    round: candidate.round, run: candidate.run, lastFeedback: candidate.feedback?.at(-1)?.at ?? "",
  };
}

export class Store {
  private dir: string;
  private listeners = new Set<() => void>();

  constructor(dataDir: string) {
    this.dir = join(dataDir, "candidates");
    mkdirSync(this.dir, { recursive: true });
  }

  private file(id: string): string {
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(id)) throw new Error(`bad candidate id ${id}`);
    return join(this.dir, `${id}.json`);
  }

  get(id: string): Candidate | null {
    const file = this.file(id);
    return existsSync(file) ? migrate(JSON.parse(readFileSync(file, "utf8"))) : null;
  }

  /** Remove a candidate's record. Only retention does this, for records Entire and git can stand in for. */
  remove(id: string): void {
    rmSync(this.file(id), { force: true });
  }

  list(): Candidate[] {
    return readdirSync(this.dir)
      .filter((name) => name.endsWith(".json") && !name.endsWith(".tmp"))
      .map((name) => migrate(JSON.parse(readFileSync(join(this.dir, name), "utf8"))))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  /** `touch: false` for housekeeping: the candidate's own clock (ordering, time limits) does not move. */
  save(candidate: Candidate, touch = true): Candidate {
    if (touch) candidate.updatedAt = new Date().toISOString();
    const file = this.file(candidate.id);
    writeFileSync(`${file}.tmp`, `${JSON.stringify(candidate, null, 2)}\n`);
    renameSync(`${file}.tmp`, file);
    for (const listener of this.listeners) listener();
    return candidate;
  }

  /** Move a candidate to a stage and record what happened. */
  move(candidate: Candidate, stage: Stage, code: string, detail?: string): Candidate {
    candidate.stage = stage;
    candidate.event = detail === undefined ? { code } : { code, detail };
    const submission = stage === "submitted" && candidate.trial?.destinations
      ? { revision: candidate.commit, round: candidate.round, destinations: candidate.trial.destinations } : undefined;
    candidate.history.push({ ...(submission ? { submission } : {}), at: new Date().toISOString(), stage, code, ...(detail === undefined ? {} : { detail }) });
    if (candidate.history.length > 200) candidate.history.splice(0, candidate.history.length - 200);
    return this.save(candidate);
  }

  /**
   * Take the candidate's decision lock; returns its release, or null when another process holds it.
   * A lock older than 30 minutes belonged to a process that died and is taken over.
   */
  lock(id: string): (() => void) | null {
    const path = `${this.file(id)}.lock`;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        mkdirSync(path);
        return () => rmSync(path, { recursive: true, force: true });
      } catch {
        let age = 0;
        try {
          age = Date.now() - statSync(path).mtimeMs;
        } catch {
          continue; // released between the two calls
        }
        if (age < 30 * 60000) return null;
        rmSync(path, { recursive: true, force: true });
      }
    }
    return null;
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

/** Records written before events existed: their stored sentences are not shown again. */
function migrate(raw: Candidate & { note?: string; history: ({ note?: string } & Candidate["history"][number])[] }): Candidate {
  if (!raw.event) {
    raw.event = { code: "recorded" };
    delete raw.note;
    raw.history = (raw.history as ({ note?: string } & Candidate["history"][number])[]).map(({ note: _note, ...entry }) => ({ ...entry, code: entry.code ?? "recorded" }));
  }
  return raw;
}

export function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "candidate"
  );
}
