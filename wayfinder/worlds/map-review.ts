import { z } from "zod";

// Shared by Review map, the findings view, correct_map and the map CLI.
// Keep the worked example in wayfinder/operator/MAPS.md covered by tests.
export const discrepancy = z
  .object({
    station: z.string().regex(/^[a-z][a-z0-9_-]{0,70}$/),
    evidence: z
      .string()
      .trim()
      .min(1)
      .max(2500)
      .describe(
        "Cite the counterexample, revision, file and lines. Length is checked after trimming whitespace.",
      ),
    method: z
      .string()
      .trim()
      .min(1)
      .max(1400)
      .describe(
        "Corrected station explanation. Length is checked after trimming whitespace.",
      ),
  })
  .strict();
export const mapReview = discrepancy.array().max(50);
export const reviewSchema = () => z.toJSONSchema(mapReview, { io: "input" });
