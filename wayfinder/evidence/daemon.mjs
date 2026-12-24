// Run in a private network namespace with a clean environment. No provider plugins.
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { mkdtempSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir, networkInterfaces } from "node:os";
import { setTimeout as pause } from "node:timers/promises";
import { test } from "node:test";

test("Paseo daemon loads wayfinder alone and shares the journal with the packaged CLI", async () => {
  assert.ok(
    Object.values(networkInterfaces())
      .flat()
      .every((n) => n.internal),
  );
  const pkg = resolve(process.argv[2]);
  const base = resolve(process.argv[3]);
  const fromServer = createRequire(join(base, "package.json"));
  const home = mkdtempSync(join(tmpdir(), "wayfinder-daemon-"));
  const data = join(home, "data");
  const paseo = join(home, "paseo");
  mkdirSync(paseo);
  process.chdir(home);
  process.env.HOME = home;
  process.env.PASEO_HOME = paseo;
  process.env.WORKSHOP_CONFIG = join(home, "profile.json");
  const listen = "127.0.0.1:26437";
  writeFileSync(
    join(paseo, "config.json"),
    JSON.stringify({
      pluginsEnabled: true,
      daemon: { listen, relay: { enabled: false } },
      plugins: { wayfinder: { source: "directory", path: pkg, enabled: true } },
    }),
  );
  writeFileSync(
    process.env.WORKSHOP_CONFIG,
    JSON.stringify({
      data,
      deck: join(home, "deck"),
      desktopNotify: false,
      notifyThroughAgent: false,
      downloads: { host: "127.0.0.1", port: 26438 },
    }),
  );
  const lib = join(base, "dist/server/server");
  const { createPaseoDaemon } = await import(join(lib, "bootstrap.js"));
  const { BuiltinPluginLoader } = await import(
    join(lib, "plugins/builtin/index.js")
  );
  const { loadConfig } = await import(join(lib, "config.js"));
  const { readLocalCredential } = await import(
    join(lib, "local-credential.js")
  );
  const { DaemonClient } = await import(
    join(base, "../client/dist/daemon-client.js")
  );
  const config = loadConfig(paseo);
  for (const provider of Object.values(config.speech?.providers ?? {}))
    provider.enabled = false;
  const daemon = await createPaseoDaemon(
    config,
    fromServer("pino")({ level: "info" }, process.stderr),
    {
      builtinPlugins: new BuiltinPluginLoader(undefined, []),
      lazyTerminalWorker: true,
    },
  );
  const client = new DaemonClient({
    url: "ws://" + listen + "/ws",
    clientId: "wayfinder-check",
    clientType: "cli",
    localCredential: () => readLocalCredential(paseo) ?? undefined,
    reconnect: { enabled: false },
  });
  try {
    await daemon.start();
    await client.connect();
    const receipt=await client.invokePluginRpc("wayfinder","wayfinder.canvas",{agentId:"library",operationId:"isolated-test",action:"list"});
    assert.deepEqual(receipt.items,[]);
    assert.equal(receipt.status,"done");
    // Exercise the real WebSocket and worker boundaries with synthetic bytes.
    const video = Buffer.alloc(14 * 1024 * 1024, 0xa5);
    const path = join(home, "transport.mp4");
    writeFileSync(path, video);
    const result = await client.invokePluginRpc("wayfinder", "wayfinder.load_video", {agentId:"isolated-media", path});
    assert.equal(result.ok, true, result.error);
    assert.ok(video.equals(Buffer.from(result.dataUrl.split(",")[1], "base64")));
    if (process.argv[4] === "--desk") {
      const { checkDesk } = await import("../browser/check-desk.mjs");
      await checkDesk({ home, paseo, listen, pkg });
    } else if (process.argv[4]) {
      const {transport}=await import("../../trial/media-transport.mjs");
      await transport(client,path,process.argv[4],process.argv[5]);
    }
    const listing = await client.invokePluginRpc("wayfinder", "line.list", {});
    assert.deepEqual(listing.cards, []);
    const alive = join(data, "plugin.alive");
    for (let n = 0; n < 40 && !existsSync(alive); n++) await pause(250);
    assert.ok(existsSync(alive), "no delivery lease in the isolated profile");

    const rpc = (payload) =>
      client.invokePluginRpc("wayfinder", "wayfinder.evidence", payload);
    const map = await rpc({ op: "read", id: "daily" });
    assert.equal(map.kind, "map");
    const saved = await rpc({
      op: "record",
      id: "daily",
      station: "maps",
      basis: map.basis,
      entry: { kind: "tried", text: "Disposable daemon trial" },
    });
    const history = JSON.parse(
      execFileSync(
        join(pkg, "bin/wayfinder"),
        ["--json", "map", "history", "daily"],
        { encoding: "utf8" },
      ),
    );
    assert.equal(history.data.length, 1);
    assert.equal(saved.entries[0].uid, history.data[0].uid);
  } finally {
    await client.close();
    await daemon.stop();
  }
});
