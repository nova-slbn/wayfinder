// A project can build its trial independently of its release artifact. The same
// revision archive and build sandbox serve HTML apps and packaged emulator pages.
import { existsSync, lstatSync, readFileSync, mkdirSync, mkdtempSync, copyFileSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { MAX_LIVE_HTML } from "../../shared/markup.ts";
import { notice } from "../../shared/notice.ts";
import { buildArtifact } from "./artifact.ts";
import { git, gitOut } from "./run.ts";
import { runCapped, withSlot } from "./slots.ts";
import { parseProject, isArtifact, type ArtifactRecipe } from "./project.ts";
import type { Config } from "./config.ts";

export interface PreviewRecipe {
  path: string;
  command?: string[];
  preset?: "vite";
  check?: { ready?: string; click?: string; expect?: string };
}

export const PROJECT_PREVIEW = "project:preview";

export function previewPath(value: unknown): value is string {
  return typeof value === "string" && value.length <= 512 && !/[\\:\x00-\x1f]/.test(value) &&
    value.split("/").every(part => part && part !== "." && part !== "..") && /\.html?$/i.test(value);
}

export function previewRecipe(value: unknown): value is PreviewRecipe {
  if (!value || typeof value !== "object" || !("path" in value) || !previewPath(value.path)) return false;
  if ("preset" in value && (value.preset !== "vite" || "command" in value || value.path !== ".assembly-preview/index.html")) return false;
  if ("check" in value) {
    const check = value.check;
    if (!check || typeof check !== "object" || Array.isArray(check) ||
        Object.entries(check).some(([key, selector]) => !["ready", "click", "expect"].includes(key) ||
          typeof selector !== "string" || !selector.trim() || selector.length > 512) ||
        (("click" in check) !== ("expect" in check))) return false;
  }
  return !("command" in value) || (Array.isArray(value.command) && value.command.length > 0 &&
    value.command.every(arg => typeof arg === "string" && arg.length > 0));
}

export function discoverPreview(top: string, detectApp = false): PreviewRecipe | undefined {
  for (const path of ["assembly/trial.html", "assembly-trial.html"]) {
    const file = join(top, path);
    if (existsSync(file) && lstatSync(file).isFile()) return { path };
  }
  if (!detectApp || !existsSync(join(top, "index.html"))) return;
  if (!existsSync(join(top, "package.json"))) return { path: "index.html" };
  if (!existsSync(join(top, "package-lock.json"))) return;
  try {
    const manifest = JSON.parse(readFileSync(join(top, "package.json"), "utf8"));
    const lock = JSON.parse(readFileSync(join(top, "package-lock.json"), "utf8"));
    const version = lock.packages?.["node_modules/vite"]?.version ?? "";
    if ((manifest.devDependencies?.vite || manifest.dependencies?.vite) && /^(?:6|7|8)\./.test(version))
      return { preset: "vite", path: ".assembly-preview/index.html" };
  } catch { /* An incomplete manifest leaves discovery to the project. */ }
}

// Vite loads the app’s own configuration and framework plugins. Only the
// disposable copy gets the extra output plugin and overridden output folder.
const viteBuild = [
  "sh", "-ec",
  "npm ci && npm install --no-save --package-lock=false --ignore-scripts vite-plugin-singlefile@2.3.4 && " +
    "node --input-type=module -e \"import { build } from 'vite'; import { viteSingleFile } from 'vite-plugin-singlefile'; " +
    "await build({plugins:[viteSingleFile()],build:{outDir:'.assembly-preview'}})\"",
];

export const previewPathNotice = notice("trial-preview-path",
  "I left the trial setup as it was.", "The trial needs a repository-relative HTML path and an optional build command.",
  "Name the standalone HTML file the project produces.");

export async function stageProjectPreview(config: Config, checkout: string, commit: string, recipe: PreviewRecipe, destination: string) {
  return stageHtml(config, checkout, commit, {
    command: recipe.preset === "vite" ? viteBuild : recipe.command, outputs: [{ path: recipe.path }],
  }, destination);
}

async function stageHtml(config: Config, checkout: string, commit: string, recipe: ArtifactRecipe, destination: string) {
  // A rebuild and a superseding round can overlap. Give each attempt its own folder.
  const root = join(config.data, "work");
  mkdirSync(root, { recursive: true });
  const work = mkdtempSync(join(root, "preview-"));
  try {
    const built = await buildArtifact(config, checkout, commit, recipe, "preview", {privateWork:work});
    if (!built.ok) throw new Error(built.notes);
    const output = built.outputs[0];
    const info = statSync(output.path);
    if (!info.isFile() || output.open || !info.size || info.size > MAX_LIVE_HTML)
      throw new Error("The live trial must be one nonempty HTML file within the viewer’s 64 MiB limit.");
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(output.path, destination);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

export async function verifyPreview(config: Config, file: string, check?: PreviewRecipe["check"]) {
  const size = statSync(file).size;
  if (!size || size > MAX_LIVE_HTML) throw new Error("The viewer accepts a nonempty standalone HTML file up to 64 MiB.");
  const result = await runCapped(config, ["npm","exec", "--yes", "--prefer-offline", "--package=playwright-core@1.65.2",
    "--", "node", join(config.repo, "tools/live/verify-preview.mjs"), file, JSON.stringify(check ?? {})],
    { cwd: config.repo, timeoutMs: 8 * 60000 });
  if (result.code) throw new Error(result.out.slice(-3000));
  return result.out.trim();
}

/** Exercise a committed project without creating a candidate or installing a release. */
export async function testPreviewSetup(config: Config, checkout: string, ref = "HEAD") {
  const commit = await gitOut(checkout, "rev-parse", "--verify", ref + "^{commit}");
  const rawProject = await git(checkout, "show", commit + ":workshop.json");
  const project = parseProject(rawProject.code === 0 ? rawProject.out : await gitOut(checkout, "show", commit + ":assembly.json"));
  const recipe = project.trial?.preview;
  const build = project.build;
  const outputs = isArtifact(build) ? build.outputs.filter(output => /\.html?$/i.test(output.path)) : [];
  const artifact = isArtifact(build) && outputs.length === 1 ? { ...build, outputs } : undefined;
  if (!recipe && !artifact) throw new Error(notice("trial-preview-missing",
    "The project’s live trial is waiting for a build.", "This revision has no project preview or single HTML build output.",
    "Add trial.preview to assembly.json and run Test trial setup again."));
  const root = join(config.data, "work");
  mkdirSync(root, { recursive: true });
  const dir = mkdtempSync(join(root, "check-preview-"));
  try {
    const file = join(dir, "trial.html");
    const result = await withSlot(config, "builds", async () => {
      if (recipe) await stageProjectPreview(config, checkout, commit, recipe, file);
      else await stageHtml(config, checkout, commit, artifact!, file);
      return verifyPreview(config, file, recipe?.check);
    });
    return { commit, result };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
