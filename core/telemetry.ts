import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";

export type TelemetryEventType =
  | "check"
  | "sketch_create"
  | "sketch_patch"
  | "board_post"
  | "board_read"
  | "mark_create"
  | "mark_thread"
  | "capture"
  | "design_system"
  | "dispatch";

export interface TelemetryEvent {
  at: string;
  type: TelemetryEventType;
  caller: string;
  callerRole?: string;
  ok: boolean;
  problems?: string[];
  warnings?: string[];
  overflow?: boolean;
  durationMs?: number;
  sketchId?: string;
  boardId?: string;
  matchId?: string;
  renderer?: string;
  readerPolicy?: string;
  canaryHits?: number;
  trialId?: string;
  markId?: string;
  target?: string;
}

export interface TelemetrySummary {
  totalChecks: number;
  checksPassed: number;
  checksFailed: number;
  firstPassRate: number;
  failureBreakdown: Record<string, number>;
  overflowCount: number;
  totalSketches: number;
  totalPatches: number;
  totalBoards: number;
  totalBoardReads: number;
  totalMarks: number;
  totalCaptures: number;
  totalDesignOps: number;
  canaryRedactions: number;
  marksPerTrial: Record<string, number>;
  byRenderer: Record<string, { posts: number; failed: number }>;
  byCaller: Record<
    string,
    { checks: number; passed: number; sketches: number; boards: number; marks: number }
  >;
}

export async function recordTelemetry(filePath: string, event: Omit<TelemetryEvent, "at">) {
  await mkdir(dirname(filePath), { recursive: true, mode: 0o700 });
  const line = JSON.stringify({ at: new Date().toISOString(), ...event }) + "\n";
  await appendFile(filePath, line, { mode: 0o600 });
}

export async function summarizeTelemetry(filePath: string): Promise<TelemetrySummary> {
  const raw = await readFile(filePath, "utf8").catch((e) => {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw e;
  });

  const failureBreakdown: Record<string, number> = {};
  const marksPerTrial: Record<string, number> = {};
  const byRenderer: Record<string, { posts: number; failed: number }> = {};
  const byCaller: Record<
    string,
    { checks: number; passed: number; sketches: number; boards: number; marks: number }
  > = {};

  let totalChecks = 0;
  let checksPassed = 0;
  let checksFailed = 0;
  let overflowCount = 0;
  let totalSketches = 0;
  let totalPatches = 0;
  let totalBoards = 0;
  let totalBoardReads = 0;
  let totalMarks = 0;
  let totalCaptures = 0;
  let totalDesignOps = 0;
  let canaryRedactions = 0;

  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    let ev: TelemetryEvent;
    try {
      ev = JSON.parse(line) as TelemetryEvent;
    } catch {
      continue;
    }
    const caller = ev.caller || "unknown";
    const bucket = (byCaller[caller] ??= {
      checks: 0,
      passed: 0,
      sketches: 0,
      boards: 0,
      marks: 0,
    });
    if (typeof ev.canaryHits === "number" && ev.canaryHits > 0) {
      canaryRedactions += ev.canaryHits;
    }

    if (ev.type === "check") {
      totalChecks++;
      bucket.checks++;
      if (ev.ok) {
        checksPassed++;
        bucket.passed++;
      } else {
        checksFailed++;
      }
      if (ev.overflow) overflowCount++;
      for (const problem of ev.problems ?? []) {
        failureBreakdown[problem] = (failureBreakdown[problem] ?? 0) + 1;
      }
    } else if (ev.type === "sketch_create") {
      if (ev.ok) {
        totalSketches++;
        bucket.sketches++;
      }
    } else if (ev.type === "sketch_patch") {
      if (ev.ok) totalPatches++;
    } else if (ev.type === "board_post") {
      const rKey = ev.renderer || "direct/html";
      const rBucket = (byRenderer[rKey] ??= { posts: 0, failed: 0 });
      if (ev.ok) {
        totalBoards++;
        bucket.boards++;
        rBucket.posts++;
      } else {
        rBucket.failed++;
      }
    } else if (ev.type === "capture") {
      const rKey = ev.renderer || "capture/playwright";
      const rBucket = (byRenderer[rKey] ??= { posts: 0, failed: 0 });
      if (ev.ok) {
        totalCaptures++;
        rBucket.posts++;
      } else {
        rBucket.failed++;
      }
    } else if (ev.type === "design_system") {
      if (ev.ok) totalDesignOps++;
    } else if (ev.type === "board_read") {
      if (ev.ok) totalBoardReads++;
    } else if (ev.type === "mark_create") {
      totalMarks++;
      bucket.marks++;
      if (ev.trialId) {
        marksPerTrial[ev.trialId] = (marksPerTrial[ev.trialId] ?? 0) + 1;
      }
    }
  }

  return {
    totalChecks,
    checksPassed,
    checksFailed,
    firstPassRate: totalChecks > 0 ? Math.round((checksPassed / totalChecks) * 1000) / 10 : 0,
    failureBreakdown,
    overflowCount,
    totalSketches,
    totalPatches,
    totalBoards,
    totalBoardReads,
    totalMarks,
    totalCaptures,
    totalDesignOps,
    canaryRedactions,
    marksPerTrial,
    byRenderer,
    byCaller,
  };
}
