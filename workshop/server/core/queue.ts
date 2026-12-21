import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

type Job = { id: string; run: number; from: "checks" | "build" };

export function enqueue(data: string, id: string, run: number, from: Job["from"]): void {
  const queue = join(data, "queue");
  mkdirSync(queue, { recursive: true });
  const staged = join(queue, `.${randomUUID()}.tmp`);
  try {
    writeFileSync(staged, JSON.stringify({ id, run, from } satisfies Job), { mode: 0o600 });
    renameSync(staged, join(queue, `${id}.json`));
  } finally {
    rmSync(staged, { force: true });
  }
}

/** Called only by the process holding the profile's delivery-worker lock. */
export function takeJobs(data: string): Job[] {
  const queue = join(data, "queue");
  mkdirSync(queue, { recursive: true });
  const jobs: Job[] = [];
  for (const name of readdirSync(queue).filter(entry => entry.endsWith(".json"))) {
    const file = join(queue, name);
    const taken = join(queue, `.${name}.reading`);
    try {
      renameSync(file, taken);
      const job = JSON.parse(readFileSync(taken, "utf8")) as Job;
      if (typeof job.id !== "string" || !/^[a-z0-9][a-z0-9._-]*$/.test(job.id) ||
          !Number.isSafeInteger(job.run) || job.run < 0 || !["checks", "build"].includes(job.from))
        throw new Error("Invalid job identity");
      jobs.push(job);
    } catch (error) {
      console.error(`assembly queue ${name}:`, error);
    } finally {
      rmSync(taken, { force: true });
    }
  }
  return jobs;
}
