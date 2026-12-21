// The gate's one browser pass over a built client: node wayfinder/star/journeys.mjs [package directory]
// The check-*.mjs journeys are deeper, keyed by wording, and run by hand.
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
const here = import.meta.dirname;

export function journeys(pkg) {
  const out = mkdtempSync(join(tmpdir(), "wf-star-"));
  const page = join(out, "star.html");
  const run = (file, args, env = {}) =>
    execFileSync(process.execPath, [join(here, file), ...args], { cwd: resolve(here, "../.."), env: { ...process.env, ...env }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 120000 });
  run("preview.mjs", [page], { WF_PACKAGE: pkg ? resolve(pkg) : "" });
  run("smoke.mjs", [page]);
  return 1;
}
if (import.meta.url === new URL(process.argv[1], "file://").href) console.log(journeys(process.argv[2]), "journey passed");
