import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { mapReview, reviewSchema } from "./map-review";
import { execute, help } from "../evidence/cli";

it("keeps the operator example, CLI and findings validator together", async () => {
  const docs = readFileSync(
    new URL("../operator/MAPS.md", import.meta.url),
    "utf8",
  );
  const example = docs
    .split("## Map review findings")[1]
    .split("```json")[1]
    .split("```")[0];
  const rows = mapReview.parse(JSON.parse(example));
  expect(rows[0].station).toBe("checks");
  expect(mapReview.safeParse([{ ...rows[0], extra: true }]).success).toBe(
    false,
  );
  expect(mapReview.safeParse(Array(51).fill(rows[0])).success).toBe(false);
  expect(help).toContain("wayfinder map review-schema");
  expect(await execute({} as never, ["review-schema"])).toEqual(reviewSchema());
});
