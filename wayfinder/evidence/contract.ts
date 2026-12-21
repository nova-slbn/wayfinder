import { z } from "zod";

export const key = z
  .string()
  .regex(/^[a-z][a-z0-9_-]{0,70}$/)
  .refine((k) => !Object.hasOwn(Object.prototype, k));
export const entry = z
  .object({
    kind: z.enum(["tried", "friction", "changed", "retested", "challenge"]),
    text: z.string().trim().min(1).max(4000),
    follows: z.string().uuid().optional(),
    context: z.string().trim().max(500).optional(),
    author: z.string().trim().max(120).optional(),
  })
  .strict();
// Media belongs to a private journal event. Clients supply no file paths.
export const maxMedia = 6 * 1024 * 1024;
const media = z
  .object({
    type: z.enum([
      "image/png",
      "audio/webm",
      "video/webm",
      "audio/mp4",
      "video/mp4",
      "audio/ogg",
    ]),
    base64: z
      .string()
      .min(4)
      .max((maxMedia * 4) / 3)
      .regex(/^[A-Za-z0-9+/]+={0,2}$/),
  })
  .strict();
export type Media = z.infer<typeof media>;
export const destinationSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9._-]*$/),
    project: z.string().min(1),
    agentId: z.string().min(1),
    revision: z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/),
    round: z.number().int().positive(),
    run: z.number().int().nonnegative(),
    lastFeedback: z.string(),
  })
  .strict();
export type Destination = z.infer<typeof destinationSchema>;
export const intentSchema = z.enum([
  "change",
  "observe",
  "understand",
  "experiment",
]);
export type Intent = z.infer<typeof intentSchema>;
export const request = z.discriminatedUnion("op", [
  z.object({ op: z.literal("list") }),
  z.object({
    op: z.literal("read"),
    id: key,
    trial: destinationSchema.shape.id.optional(),
  }),
  z.object({
    op: z.literal("record"),
    id: key,
    station: key,
    basis: z.string().regex(/^[a-f0-9]{64}$/),
    entry,
    send: z
      .object({ target: destinationSchema, intent: intentSchema })
      .optional(),
    media: z
      .array(media)
      .max(8)
      .refine(
        (items) =>
          items.reduce((n, item) => n + item.base64.length, 0) <=
          (maxMedia * 4) / 3,
      )
      .optional(),
  }),
]);
export const event = entry.extend({
  uid: z.string().uuid(),
  files: z.array(z.string()).max(8).optional(),
  build: z.string(),
  station: key,
  basis: z.string(),
  at: z.string(),
  label: z.string(),
  revision: z.string(),
});
export const reply = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("list"),
    maps: z.array(
      z.object({
        id: key,
        title: z.string(),
        candidate: z.string().optional(),
      }),
    ),
  }),
  z.object({
    kind: z.literal("map"),
    id: key,
    title: z.string(),
    basis: z.string(),
    freshness: z.string(),
    revision: z.string(),
    candidate: z.string().optional(),
    round: z.number().optional(),
    agentId: z.string().optional(),
    stage: z.string().optional(),
    awaitingReceipt: z.boolean().optional(),
    entire: z
      .object({ id: z.string(), change: z.string(), commit: z.string() })
      .optional(),
    page: z.string(),
    labels: z.record(z.string(), z.string()),
    entries: z.array(event),
    destination: destinationSchema.optional(),
    delivery: z.enum(["sent", "unknown", "unsent"]).optional(),
    recorded: z.string().uuid().optional(),
  }),
  z.object({ kind: z.literal("changed") }),
  z.object({ kind: z.literal("unavailable") }),
]);
export type Request = z.infer<typeof request>;
export type Response = z.infer<typeof reply>;
