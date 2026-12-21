import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { identifyPackage, packagePath } from "./data-source";

test("a combined release resolves its own files even when an older renderer is installed first", async () => {
  const home = await mkdtemp(join(tmpdir(), "wayfinder-package-"));
  vi.stubEnv("PASEO_HOME", home);
  try {
    const old = join(home, "old");
    const candidate = join(home, "candidate");
    for (const root of [old, candidate]) {
      await mkdir(join(root, "gallery"), { recursive: true });
      await writeFile(join(root, "paseo-plugin.json"), "");
    }
    await writeFile(join(candidate, "provenance.json"), JSON.stringify({ packageIdentity: "candidate:delivery" }));
    await writeFile(join(home, "config.json"), JSON.stringify({ plugins: {
      old: { path: old, enabled: false }, candidate: { path: candidate },
    } }));
    identifyPackage("candidate:delivery");
    expect(packagePath("delivery")).toBe(join(candidate, "delivery"));
    identifyPackage("missing:delivery");
    expect(() => packagePath("delivery")).toThrow(/wayfinder-package-unlocated/);
  } finally {
    identifyPackage();
    vi.unstubAllEnvs();
    await rm(home, { recursive: true, force: true });
  }
});
