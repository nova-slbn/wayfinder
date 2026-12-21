import { z } from "zod";

const id = z.string().regex(/^[a-z0-9][a-z0-9._-]*$/);
const sha = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/);
const round = z.number().int().positive();
const evidence = z.object({ commit: sha.optional() });
export const schema = z.object({
  id,
  project: z.string().min(1),
  commit: sha,
  round,
  stage: z.string().regex(/^[a-z-]+$/),
  run: z.number().int().nonnegative(),
  checks: evidence.extend({ ok: z.boolean() }).optional(),
  build: evidence.optional(),
  after: z.object({ id, commit: sha }).optional(),
  feedback: z
    .array(z.object({ commit: sha, round, at: z.string().min(1) }))
    .optional(),
});
export const card = schema.extend({
  title: z.string(),
  agentId: z.string().min(1),
});
export function identity(c: z.infer<typeof schema>) {
  const last = c.feedback?.at(-1);
  return {
    project: c.project,
    id: c.id,
    revision: c.commit,
    round: c.round,
    run: c.run,
    lastFeedback: last ?? null,
    parent: c.after ?? null,
  };
}
