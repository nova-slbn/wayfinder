// The trial lookup contract, by the same name and shape the host answers.
// wayfinder/paseo/rpc.ts declares it too; sketches.test.ts holds the two together.
import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

const id = z.string().regex(/^[a-z0-9][a-z0-9._-]*$/);
const sha = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/);
const round = z.number().int().positive();
const evidence = z.object({ commit: sha.optional() });
const card = z.object({
  id,
  project: z.string().min(1),
  commit: sha,
  round,
  stage: z.string().regex(/^[a-z-]+$/),
  run: z.number().int().nonnegative(),
  checks: evidence.extend({ ok: z.boolean() }).optional(),
  build: evidence.optional(),
  after: z.object({ id, commit: sha }).optional(),
  feedback: z.array(z.object({ commit: sha, round, at: z.string().min(1) })).optional(),
  title: z.string(),
  agentId: z.string().min(1),
});
export const lookup = defineRpc({
  name: "wayfinder.lookup",
  input: z.object({ id: id.optional() }),
  output: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("list"), ids: z.array(z.string()) }),
    z.object({ kind: z.literal("card"), record: card, fingerprint: z.string() }),
    z.object({ kind: z.literal("unavailable") }),
  ]),
});
export type Lookup = z.infer<typeof lookup.output>;
export type TrialCard = z.infer<typeof card>;
