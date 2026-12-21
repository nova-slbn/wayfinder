// Optional test driver only. Never resolve a running host, discover its profiles,
// or register this branch there. Compilation and timeline data stay in this process.
import { resolve, basename } from "node:path";
import { pathToFileURL } from "node:url";
import { readFileSync, mkdtempSync, mkdirSync, rmdirSync } from "node:fs";
import assert from "node:assert/strict";
import { question, seats } from "./room.mjs";

export async function compileFixture(paseoServer, project) {
  const { version } = JSON.parse(readFileSync(resolve(paseoServer, "package.json"), "utf8"));
  const load = (name) =>
    import(pathToFileURL(resolve(paseoServer, "dist/server/server/plugins", name + ".js")));
  const { compileDirectoryPlugin } = await load("compiler-build");
  const { evaluateBundle } = await load("bundle-evaluator");
  const { clientBundle, serverBundle, manifest } = await compileDirectoryPlugin(resolve(project), version);
  assert.equal(manifest.id, "wayfinder");
  const hooks = new Map();
  const stop = evaluateBundle(serverBundle)({
    addHook: (name, hook) => hooks.set(name, hook),
    // 9cc085a registered the same tool via the old event names.
    before: (name, hook) => hooks.set(name, hook),
    on: (name, hook) => hooks.set(name, hook),
    registerSettings: () => ({
      read: async () => ({
        status: "ready",
        values: { webLookups: false, autoInstructions: true, extraFolders: "" },
      }),
      subscribe: () => () => {},
    }),
    handle: () => {},
  });
  const rows = [];
  const base = "/tmp/opencode/genui-storage";
  mkdirSync(base, { recursive: true });
  const scratch = mkdtempSync(base + "/genui-offline-");
  try {
    const agent = { id: basename(scratch), timeline: { append: async (item) => rows.push(item) } };
    const ctx = { agent, paseo: { agents: { ref: () => agent } } };
    const opened = await (hooks.get("agent.open.before") ?? hooks.get("agent.session_open"))(
      { request: { agentId: agent.id, env: {}, tools: [] } },
      ctx,
    );
    assert.equal(opened.env.BB_THREAD_STORAGE, scratch);
    const tool = opened.tools.find((t) => t.name === "render_ui");
    const run = (spec) => tool.execute({ answer: question, spec }, ctx);
    assert.equal((await run("Unknown()")).isError, true);
    assert.equal(rows.length, 0);
    await run(seats);
    assert.deepEqual(
      rows.map((r) => r.kind),
      ["genui-text", "genui-block"],
    );
  } finally {
    stop?.();
    rmdirSync(scratch);
  }
  const modules = [
    "react",
    "react-native",
    "react/jsx-runtime",
    "@getpaseo/plugin/client",
    "@getpaseo/plugin/client/react-native",
    "@getpaseo/plugin/client/ui",
    "@getpaseo/plugin",
    "zod",
  ];
  const bindings = modules.map((k) => JSON.stringify(k) + ":require(" + JSON.stringify(k) + ")").join(",");
  // Use the host compiler's factory with the same SDK replacements as the plain build.
  const contents =
    "const modules={" + bindings + "}; export default (" + clientBundle + ")(k=>modules[k]).default";
  console.log("Offline Paseo compiler", version, "checked server rows and built the client");
  return { rows, contents };
}
