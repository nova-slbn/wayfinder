import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
const metric = z.number().int().nonnegative().max(100000);
const run = z.object({ corrections: metric, retries: metric, minutes: metric, passed: z.boolean() });
const fields = z.object({ name: z.string().min(1), task: z.string().trim().min(1).max(180), bundle: z.string(), before: run, after: run });
const item = z.object({
  name: z.string(),
  kind: z.string(),
  id: z.string().optional(),
  bundle: z.string(),
  date: z.string(),
  evidence: z.string(),
  proposal: z.string(),
  check: z.string(),
  result: z.string().optional(),
  current: z.boolean().optional(),
});
const report = z.object({
  date: z.string(),
  skills: metric,
  count: metric,
  waiting: metric,
  proposed: z.array(z.string()),
  cases: z.array(item),
  latest: item.nullable(),
  names: z.record(z.string(), z.string()),
  readAt: z.string(),
});
const output = z.object({
  report: report.nullable(),
  pairs: z.array(fields.extend({ date: z.string() })),
  offline: z.boolean(),
  today: z.string(),
});
const input = z.discriminatedUnion("op", [z.object({ op: z.literal("reviews") }), fields.extend({ op: z.literal("compare") })]);
export type Reading = z.infer<typeof output>;
export type Comparison = z.infer<typeof fields>;
export const reviewRpc = defineRpc({ name: "wayfinder.reviews", input, output });
