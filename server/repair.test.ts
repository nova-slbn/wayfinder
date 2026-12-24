import { it, expect, vi } from "vitest";
import { execFileSync } from "node:child_process";
import {
  mkdtemp,
  mkdir,
  readFile,
  writeFile,
  copyFile,
  readdir,
} from "node:fs/promises";
import { join } from "node:path";
import { createPaseoApi } from "@getpaseo/client";
import { canvas } from "./practice";
import { workspace, outcome } from "./repair";

it.runIf(process.platform === "linux")(
  "dispatches from installed SHA, verifies a disposable repair through the actual updater and stops before switching",
  async () => {
    const home = await mkdtemp("/tmp/wayfinder-repair-test-");
    const repo = join(home, "custom-source");
    const base = join(home, ".local/share/wayfinder-releases");
    const pkg = join(base, "first/package");
    for (const path of [
      pkg,
      repo + "/wayfinder/update",
      repo + "/trial",
      repo + "/wayfinder/star",
      home + "/.paseo",
    ])
      await mkdir(path, { recursive: true });
    const git = (cwd: string, ...args: string[]) =>
      execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();
    git(repo, "init", "-q", "-b", "fixture");
    git(repo, "config", "user.name", "Fixture");
    git(repo, "config", "user.email", "test@example.invalid");
    await copyFile(
      "wayfinder/update/verify.sh",
      repo + "/wayfinder/update/verify.sh",
    );
    for (const path of [
      "wayfinder/build.mjs",
      "trial/canvas.mjs",
      "wayfinder/star/canvas.tsx",
    ])
      await writeFile(repo + "/" + path, "");
    await writeFile(
      repo + "/package.json",
      JSON.stringify({
        name: "fixture",
        version: "1.0.0",
        scripts: { typecheck: "echo expected-stop; exit 42" },
      }),
    );
    await writeFile(
      repo + "/package-lock.json",
      JSON.stringify({
        name: "fixture",
        version: "1.0.0",
        lockfileVersion: 3,
        packages: { "": { name: "fixture", version: "1.0.0" } },
      }),
    );
    git(repo, "add", ".");
    git(repo, "commit", "-qm", "installed");
    const installed = git(repo, "rev-parse", "HEAD");
    git(repo, "commit", "--allow-empty", "-qm", "unrelated checkout");
    const workshop = "a".repeat(40);
    const provenance = {
      conversation: { clean: true, revision: installed },
      workshop: { revision: workshop },
      packageIdentity: installed + ":" + workshop,
    };
    await writeFile(pkg + "/provenance.json", JSON.stringify(provenance));
    const point = (path: string) =>
      writeFile(
        home + "/.paseo/config.json",
        JSON.stringify({
          plugins: {
            "wayfinder": { enabled: true, source: "directory", path },
          },
        }),
      );
    await writeFile(base+"/first/source",repo);
    await point(pkg);
    await writeFile(
      home + "/.paseo/paseo.pid",
      JSON.stringify({ serverId: "fixture" }),
    );
    const create = vi.fn(async (_req: any) => ({ id: "dedicated" }));
    const sdk = createPaseoApi({
      getLastServerInfoMessage: () => ({ serverId: "fixture" }),
      listProviderModels: async () => ({
        models: [{ id: "example", isDefault: true }],
      }),
      createAgent: create,
    } as never);
    const run = (action: "repair" | "status") =>
      canvas(
        {
          agentId: "original",
          action,
          operationId: "fixture-agent",
          mark: {
            text: "repair",
            source: "m",
            selection: "selected",
            revision: "v",
          },
        },
        sdk,
        home + "/state",
        (key) => workspace(key, home),
        "codex",
        (key) => outcome(key, home),
      );
    expect((await run("repair")).verification).toBe("dispatched");
    const { config, initialPrompt: prompt } = create.mock.calls[0][0];
    const { cwd } = config;
    expect(config).toMatchObject({ provider: "codex", model: "example" });
    expect(prompt).toContain(
      'bash wayfinder/update/verify.sh "$(git rev-parse HEAD)" --activate',
    );
    expect(git(cwd, "rev-parse", "HEAD")).toBe(installed);
    expect(git(repo, "rev-parse", "HEAD")).not.toBe(installed);
    await writeFile(cwd + "/change", "fixture");
    git(cwd, "add", "change");
    git(cwd, "commit", "-qm", "repair");
    const commit = git(cwd, "rev-parse", "HEAD");
    const verify = () =>
      execFileSync(
        "bash",
        ["wayfinder/update/verify.sh", commit, "--activate"],
        {
          cwd,
          env: { PATH: process.env.PATH, HOME: home, CHROME: "fixture" },
          stdio: "pipe",
        },
      );
    expect(verify).toThrow();
    expect(await run("status")).toMatchObject({
      verification: "failed",
      commit,
      targetAgentId: "dedicated",
    });
    if (execFileSync("hostname", { encoding: "utf8" }).trim() === "traverse") {
      const release = (await readdir(base)).find((n) =>
        n.startsWith("verified-"),
      );
      expect(
        await readFile(join(base, release!, "types.log"), "utf8"),
      ).toContain("expected-stop");
    }
    const beforeLock = await readdir(base);
    expect(() =>
      execFileSync(
        "flock",
        [
          base + "/verification.lock",
          "bash",
          "wayfinder/update/verify.sh",
          commit,
          "--activate",
        ],
        {
          cwd,
          env: { PATH: process.env.PATH, HOME: home, CHROME: "fixture" },
          stdio: "pipe",
        },
      ),
    ).toThrow();
    expect(await readdir(base)).toEqual(beforeLock);
    await mkdir(base + "/other/package", { recursive: true });
    await writeFile(
      base + "/other/package/provenance.json",
      JSON.stringify(provenance),
    );
    await writeFile(base+"/other/source",repo);
    await point(base + "/other/package");
    const before = await readdir(base);
    expect(verify).toThrow();
    expect(await readdir(base)).toEqual(before);
    expect(create).toHaveBeenCalledTimes(1);
    // Even a positive marker is insufficient if the daemon points at another revision.
    await writeFile(cwd + ".result", "activated " + commit + "\n");
    expect((await run("status")).verification).toBe("superseded");
    await writeFile(
      base + "/other/package/provenance.json",
      JSON.stringify({
        ...provenance,
        conversation: { clean: true, revision: commit },
        packageIdentity: commit + ":" + workshop,
      }),
    );
    expect((await run("status")).verification).toBe("activated");
  },
  20000,
);
