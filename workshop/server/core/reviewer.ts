// Who reviews a candidate. The project may name a reviewer, then the owner's config by the author's provider;
// without either, a provider Paseo reports as available, another family than the author's when there is one.
import { printed, run } from "./run.ts";

/** Provider ids Paseo can start now, in its own order. */
export async function availableProviders(): Promise<string[]> {
  const listed = await run("paseo", ["provider", "ls", "--json"], { timeoutMs: 20000 });
  if (listed.code !== 0) return [];
  try {
    return (printed<{ provider?: string; status?: string; enabled?: string }[]>(listed.out) ?? [])
      .filter((entry) => entry.provider && entry.status === "available" && !/^disabled$/i.test(entry.enabled ?? ""))
      .map((entry) => entry.provider!);
  } catch {
    return [];
  }
}

export function chooseReviewer(author: string, named: string | undefined, configured: Record<string, string>, available: string[]): string | null {
  const family = author.split("/")[0];
  if (named) return named;
  if (configured[family]) return configured[family];
  if (configured.default) return configured.default;
  return available.find((provider) => provider !== family) ?? available[0] ?? null;
}
