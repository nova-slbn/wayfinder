import { scripts } from "../runtime/build.mjs";
import { build } from "esbuild";
import { cp, mkdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";

const project = resolve(import.meta.dirname, "..");
const outDir = join(project, "dist/core");
const runtime = await scripts();

await rm(outDir, { recursive: true, force: true });
await mkdir(join(outDir, "runtime"), { recursive: true });

await build({
  entryPoints: [join(project, "runtime/check.mjs")],
  platform: "node",
  format: "esm",
  bundle: true,
  minify: true,
  external: ["./playwright-core", "playwright-core"],
  define: runtime,
  outfile: join(outDir, "runtime/check.mjs"),
});

await cp(
  join(project, "node_modules/playwright-core"),
  join(outDir, "runtime/playwright-core"),
  { recursive: true },
);

await build({
  entryPoints: [join(project, "core/cli.ts")],
  platform: "node",
  format: "esm",
  bundle: true,
  packages: "external",
  define: runtime,
  outfile: join(outDir, "cli.mjs"),
});

console.log("Built dist/core");
