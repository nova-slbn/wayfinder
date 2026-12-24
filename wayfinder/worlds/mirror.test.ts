import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { listMirrors, mirrorStatus, parseEntireOrigin, setMirror, type MirrorPaths } from "./mirror";

function makePaths(root: string): MirrorPaths {
  return {
    tsv: join(root, "repo-mirror/repos.tsv"),
    status: join(root, "state/status.tsv"),
    lastRun: join(root, "state/last-run"),
    script: join(root, "repo-mirror/mirror.sh"),
  };
}

it("parses Entire origins and rejects GitHub origins", () => {
  expect(parseEntireOrigin("entire://aws-us-east-2.entire.io/et/zeta/sleight")).toEqual({ entireProject: "zeta", slug: "sleight" });
  expect(parseEntireOrigin("https://github.com/ItsHikachu/agent-skills.git")).toBeNull();
});

it("enables, locks github pushurl, reports status, and disables without touching other rows", async () => {
  const root = mkdtempSync(join(tmpdir(), "wf-mirror-"));
  try {
    const paths = makePaths(root);
    const repo = join(root, "sleight");
    mkdirSync(repo, { recursive: true });
    execFileSync("git", ["-C", repo, "init", "-q", "-b", "soundmap"]);
    execFileSync("git", ["-C", repo, "remote", "add", "origin", "entire://aws-us-east-2.entire.io/et/zeta/sleight"]);

    mkdirSync(join(root, "repo-mirror"), { recursive: true });
    writeFileSync(paths.tsv, "bespoke\t/tmp/bespoke\tzeta\n");

    expect(mirrorStatus("sleight", repo, paths)).toMatchObject({ eligible: true, enabled: false, state: "off" });

    const enabled = await setMirror("sleight", repo, true, { syncNow: false, paths });
    expect(enabled).toMatchObject({ eligible: true, enabled: true, slug: "sleight", entireProject: "zeta", state: "waiting" });
    expect(execFileSync("git", ["-C", repo, "remote", "get-url", "--push", "github"], { encoding: "utf8" }).trim()).toBe("no_push");
    expect(readFileSync(paths.tsv, "utf8")).toContain("bespoke\t/tmp/bespoke\tzeta\n");
    expect(readFileSync(paths.tsv, "utf8")).toContain(`sleight\t${repo}\tzeta\n`);

    mkdirSync(join(root, "state"), { recursive: true });
    writeFileSync(paths.status, "sleight\tok\tsoundmap:5987503588\n");
    writeFileSync(paths.lastRun, "2026-12-24T19:00:00Z\n");
    expect(mirrorStatus("sleight", repo, paths)).toMatchObject({ state: "ok", detail: "soundmap:5987503588", lastRun: "2026-12-24T19:00:00Z" });
    expect(listMirrors(paths).find((r) => r.slug === "sleight")).toMatchObject({ state: "ok", detail: "soundmap:5987503588" });

    const disabled = await setMirror("sleight", repo, false, { paths });
    expect(disabled).toMatchObject({ eligible: true, enabled: false, state: "off" });
    expect(readFileSync(paths.tsv, "utf8")).toBe("bespoke\t/tmp/bespoke\tzeta\n");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it("refuses miraeproof and non-Entire repositories", async () => {
  const root = mkdtempSync(join(tmpdir(), "wf-mirror-refuse-"));
  try {
    const paths = makePaths(root);
    const ghRepo = join(root, "agent-skills");
    mkdirSync(ghRepo, { recursive: true });
    execFileSync("git", ["-C", ghRepo, "init", "-q", "-b", "main"]);
    execFileSync("git", ["-C", ghRepo, "remote", "add", "origin", "https://github.com/ItsHikachu/agent-skills.git"]);

    expect(mirrorStatus("miraeproof", undefined, paths)).toMatchObject({ eligible: false, enabled: false });
    expect(await setMirror("miraeproof", ghRepo, true, { syncNow: false, paths })).toMatchObject({ eligible: false, enabled: false });
    expect(mirrorStatus("agent-skills", ghRepo, paths)).toMatchObject({ eligible: false, enabled: false });
    expect(await setMirror("agent-skills", ghRepo, true, { syncNow: false, paths })).toMatchObject({ eligible: false, enabled: false, state: "error" });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
