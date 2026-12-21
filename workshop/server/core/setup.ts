import { notice } from "../../shared/notice.ts";
// Preparation runs on the owner's first click for a trial and at Accept for the accepted version,
// from the exact retained build. A recipe may also say how a trial installation is taken away again.
// Projects own installers and must make them idempotent: a failed step is retried,
// never marked complete. Secrets are neither persisted nor included in diagnostics.
import { existsSync, realpathSync } from "node:fs";
import { join, sep } from "node:path";
import type { SetupRecipe, SetupInput } from "./project.ts";
import { run, tail } from "./run.ts";

/** The folder a recipe's command runs in: inside the retained build, or the reason it cannot. */
function folder(tree: string, dir: string | undefined): { cwd?: string; message: string } {
  if (!existsSync(tree)) return { message: "The built files are gone. Build this revision again." };
  const root = realpathSync(tree);
  const wanted = join(root, dir ?? ".");
  if (!existsSync(wanted)) return { message: "The setup folder is missing from this build." };
  const cwd = realpathSync(wanted);
  if (cwd !== root && !cwd.startsWith(root + sep)) return { message: "Setup must run inside this build." };
  return { cwd, message: "" };
}

/** Whether a recipe's command has a folder to run in: the retained build is there and holds it. */
export function setupFolder(tree: string, dir: string | undefined): boolean {
  return !!folder(tree, dir).cwd;
}

/** The declared inputs neither the daemon nor the owner has given yet. */
export function missingInputs(setup: SetupRecipe, supplied: Record<string, string>): SetupInput[] {
  return (setup.inputs ?? []).filter((input) => !(process.env[input.name] || supplied[input.name]));
}

export async function prepareBuild(
  tree: string, dir: string | undefined, setup: SetupRecipe,
  supplied: Record<string, string>, context: Record<string, string>,
): Promise<{ ok: boolean; message: string; requiredInputs?: SetupInput[]; diagnostic?: string }> {
  const { cwd, message } = folder(tree, dir);
  if (!cwd) return { ok: false, message, diagnostic: message };
  const env: Record<string, string> = { ...context };
  const requiredInputs: SetupInput[] = [];
  const secrets: string[] = [];
  for (const input of setup.inputs ?? []) {
    const value = process.env[input.name] || supplied[input.name];
    if (!value) requiredInputs.push(input);
    else { env[input.name] = value; if (input.secret) secrets.push(value); }
  }
  if (requiredInputs.length) return { ok: false, message: notice("setup-input-required", "I have not started this installation.", `The installer needs ${requiredInputs.map(input => input.label).join(", ")}.`, "Enter the missing values and choose Continue setup."), requiredInputs };
  const result = await run(setup.command[0], setup.command.slice(1), { cwd, env, timeoutMs: 15 * 60000 });
  let diagnostic = tail(result.out, 25);
  for (const secret of secrets) diagnostic = diagnostic.split(secret).join("[redacted]");
  return result.code === 0
    ? { ok: true, message: "All is prepared." }
    : { ok: false, diagnostic, message: `Setup ${result.timedOut ? "ran out of time" : "stopped"}. Try again after addressing the cause; setup must safely tolerate a retry.\n${diagnostic}` };
}

/**
 * Undo a trial installation with the recipe's removal command, from the build that made it. Declared inputs
 * the daemon inherited are passed on; nobody is asked for the rest, since no one may be there to answer.
 * `notes` is what the command last said, for the card.
 */
export async function removeBuild(
  tree: string, dir: string | undefined, setup: SetupRecipe, context: Record<string, string>,
): Promise<{ ok: boolean; notes: string }> {
  if (!setup.remove?.length) return { ok: true, notes: "" };
  const { cwd, message } = folder(tree, dir);
  if (!cwd) return { ok: false, notes: message };
  const env: Record<string, string> = { ...context };
  const secrets: string[] = [];
  for (const input of setup.inputs ?? []) {
    const value = process.env[input.name];
    if (value) { env[input.name] = value; if (input.secret) secrets.push(value); }
  }
  const result = await run(setup.remove[0], setup.remove.slice(1), { cwd, env, timeoutMs: 15 * 60000 });
  if (result.code === 0) return { ok: true, notes: "" };
  let notes = tail(result.out, 6) || (result.timedOut ? "it ran out of time" : `it ended with code ${result.code}`);
  for (const secret of secrets) notes = notes.split(secret).join("[redacted]");
  return { ok: false, notes };
}
