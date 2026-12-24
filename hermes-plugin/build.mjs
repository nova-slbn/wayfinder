import { build } from "esbuild";
import { mkdir, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";

const project = resolve(import.meta.dirname, "..");
const outDir = join(project, "dist/hermes-plugin");
const outFile = join(outDir, "plugin.js");
const allowedExternal = new Set([
  "@hermes/plugin-sdk",
  "react",
  "react/jsx-runtime",
  "react/jsx-dev-runtime",
]);

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

await build({
  entryPoints: [join(project, "hermes-plugin/index.tsx")],
  bundle: true,
  format: "esm",
  platform: "browser",
  jsx: "automatic",
  tsconfig: join(project, "hermes-plugin/tsconfig.json"),
  external: [...allowedExternal],
  outfile: outFile,
});

const bundled = await readFile(outFile, "utf8");
const imports = [
  ...bundled.matchAll(/import\s+[^"'\n]*from\s*["']([^./][^"']*)["']/g),
].map((m) => m[1]);
const disallowed = [...new Set(imports)].filter((spec) => !allowedExternal.has(spec));
if (disallowed.length) {
  throw new Error(`Disallowed external imports in Hermes plugin bundle: ${disallowed.join(", ")}`);
}

console.log("Built dist/hermes-plugin/plugin.js");
