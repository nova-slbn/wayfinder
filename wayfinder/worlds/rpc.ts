import { discrepancy } from "./map-review";
import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
export const filters = [
  "current",
  "active",
  "attention",
  "possibly stale",
  "decided",
  "superseded",
  "archived",
  "all",
] as const;
export const request = z
  .object({
    project: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,100}$/),
    query: z.string().max(200),
    filter: z.enum(filters),
    offset: z.number().int().nonnegative(),
    change: z
      .object({
        archive: z.boolean(),
        pins: z
          .array(z.string().regex(/^[0-9a-f]{64}$/))
          .min(1)
          .max(12),
      })
      .optional(),
  })
  .strict();
const row = z.object({
  id: z.string(),
  title: z.string(),
  stage: z.string(),
  revision: z.string(),
  round: z.number(),
  branch: z.string(),
  agent: z.string(),
  updated: z.string(),
  remote: z.string(),
  dependency: z.string(),
  pin: z.string(),
  archivePin: z.string(),
  signals: z.string(),
  dependents: z.string(),
  archived: z.boolean(),
  eligible: z.boolean(),
  stale: z.boolean(),
});
export const result = z.object({
  total: z.number(),
  rows: z.array(row),
  offset: z.number(),
  map: z.boolean(),
  review: z
    .object({
      basis: z.string(),
      scope: z.string(),
      editable: z.boolean(),
      stations: z.array(
        z.object({ id: z.string(), label: z.string(), method: z.string() }),
      ),
    })
    .optional(),
  workspace: z.object({ pin: z.string(), revision: z.string() }).optional(),
});
export type Query = z.infer<typeof request>;
export type Page = z.infer<typeof result>;
export const worldsRpc = defineRpc({
  name: "wayfinder.worlds",
  input: request,
  output: result,
});
export const tasks = [
  "Continue",
  "Outstanding work",
  "Review stale trials",
  "Review map",
  "Create map",
  "Repair preview",
  "Reconcile repositories",
] as const;
export const focusRequest = z.object({
  project: request.shape.project,
  pin: z.string().regex(/^[0-9a-f]{64}$/),
  task: z.enum(tasks),
  action: z.enum(["inspect", "start", "refresh"]),
  attempt: z.number().int().min(0).max(9999).optional(),
});
export const correctionRpc = defineRpc({
  name: "wayfinder.correct_map",
  input: z.object({
    project: request.shape.project,
    basis: z.string().regex(/^[a-f0-9]{64}$/),
    finding: discrepancy,
    apply: z.boolean(),
  }),
  output: z.object({ done: z.boolean() }),
});
export const receipt = z.object({
  state: z.enum(["ready", "unknown", "started", "unavailable"]),
  provider: z.string().optional(),
  agent: z.string().optional(),
  finding: z.string().optional(),
  attempt: z.number().optional(),
  repeatable: z.boolean().optional(),
});
export type Focus = z.infer<typeof focusRequest>;
export type Receipt = z.infer<typeof receipt>;
export const focusRpc = defineRpc({
  name: "wayfinder.focus",
  input: focusRequest,
  output: receipt,
});
export const choices = [
  "Auto",
  "Workshop",
  "Browser",
  "Host",
  "Android",
  "Evidence",
] as const;
export type Choice = (typeof choices)[number];
const preference = z.object({
  first: z.enum(choices),
  fallback: z.enum(choices),
});
export type Preference = z.infer<typeof preference>;
export const routesRpc = defineRpc({
  name: "wayfinder.routes",
  input: z.object({
    project: request.shape.project,
    save: preference.optional(),
    previous: preference.optional(),
  }),
  output: z.object({ settings: preference, conflict: z.boolean() }),
});
export function order(settings: Preference, available: Choice[]) {
  const result: Choice[] = [];
  for (const item of [settings.first, settings.fallback, ...available]) {
    const choice =
      item === "Auto" ? available.find((c) => !result.includes(c)) : item;
    if (choice && available.includes(choice) && !result.includes(choice))
      result.push(choice);
  }
  return result;
}
export const operations = [
  "read",
  "sync",
  "push",
  "review",
  "merge",
  "delete",
  "force",
] as const;
export const hosts = ["GitHub", "Entire"] as const;
export const operation = z.enum(operations);
export const host = z.enum(hosts);
export const rule = z.enum(["inherit", "allow", "deny"]);
export const policyInput = z.object({
  global: z.boolean().optional(),
  project: request.shape.project,
  edit: z.object({ host, operation, rule, version: z.string() }).optional(),
});
export const policyOutput = z.object({
  version: z.string(),
  conflict: z.boolean(),
  rules: z.array(z.object({ host, operation, rule, allowed: z.boolean() })),
  refs: z.array(z.string()),
});
export const policyRpc = defineRpc({
  name: "wayfinder.policy",
  input: policyInput,
  output: policyOutput,
});
export type PolicyInput = z.infer<typeof policyInput>;
export type Policy = z.infer<typeof policyOutput>;
export const createMapRpc = defineRpc({
  name: "wayfinder.create_world_map",
  input: z.object({ project: request.shape.project }),
  output: z.object({ created: z.boolean() }),
});
export const recordRpc = defineRpc({
  name: "wayfinder.trial_record",
  input: z.object({
    project: request.shape.project,
    pin: z.string().regex(/^[a-f0-9]{64}$/),
  }),
  output: z.object({ lines: z.array(z.string()) }),
});
export const mirrorOutput = z.object({
  eligible: z.boolean(),
  enabled: z.boolean(),
  slug: z.string().optional(),
  entireProject: z.string().optional(),
  state: z.enum(["ok", "waiting", "off", "error"]),
  detail: z.string(),
  lastRun: z.string().optional(),
});
export const mirrorRpc = defineRpc({
  name: "wayfinder.mirror",
  input: z.object({
    project: request.shape.project,
    enable: z.boolean().optional(),
    sync: z.boolean().optional(),
  }),
  output: mirrorOutput,
});
export type MirrorState = z.infer<typeof mirrorOutput>;
