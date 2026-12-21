import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import { schema, card } from "./record";
export const lookup = defineRpc({
  name: "wayfinder.lookup",
  input: z.object({ id: schema.shape.id.optional() }),
  output: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("list"), ids: z.array(z.string()) }),
    z.object({
      kind: z.literal("card"),
      record: card,
      fingerprint: z.string(),
    }),
    z.object({ kind: z.literal("unavailable") }),
  ]),
});
