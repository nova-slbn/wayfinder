// The desktop browser owns the microphone prompt. Only workshop's review surface opens here.
import { accessSync, constants } from "node:fs";
import { join } from "node:path";
import { notice } from "../../shared/notice.ts";

export function compactBrowser(): string {
  for (const name of ["google-chrome-stable", "chromium", "chromium-browser", "google-chrome"]) {
    for (const dir of (process.env.PATH ?? "").split(":").filter(Boolean)) {
      const binary = join(dir, name);
      try { accessSync(binary, constants.X_OK); return binary; } catch { /* Try the next installed browser. */ }
    }
  }
  throw new Error(notice("compact-browser-missing", "I left the trial closed.",
    "The desktop host has no Chrome or Chromium browser on its path.", "Install Chromium on the desktop host and open the trial again."));
}

export function compactCommand(url: URL, profile: string): string[] {
  if (!(url.protocol === "file:" || (url.protocol === "http:" && url.hostname === "127.0.0.1")))
    throw new Error("Compact windows require a local trial");
  return [compactBrowser(), "--app=" + url.href, "--window-size=530,740", "--no-first-run",
    "--no-default-browser-check", "--user-data-dir=" + profile];
}
