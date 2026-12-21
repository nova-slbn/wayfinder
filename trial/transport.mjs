// Exercise the compiled practice handler with requests recorded by the browser.
// Only in-memory destinations, a disposable library and a fake repair resolver.
import { build } from "esbuild";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
const root = resolve(process.argv[2] ?? ".");
const dir = await mkdtemp(join(tmpdir(), "wayfinder-transport-"));
const outfile = join(dir, "fixture.mjs");
await build({
  stdin: {
    contents:
      'export {canvas} from "./server/practice";export {canvasRpc} from "./shared/canvas-rpc"',
    resolveDir: root,
  },
  bundle: true,
  platform: "node",
  format: "esm",
  outfile,
});
const { canvas, canvasRpc } = await import(outfile);
const send = [],
  repair = [];
const host = {
  agents: {
    ref: () => ({
      refresh: async () => {},
      current: () => ({ provider: "codex" }),
      send: async (text) => send.push(text),
    }),
    create: async (args) => {
      repair.push(args);
      return { id: "fixture" };
    },
  },
};
const call = async (request) =>
  canvasRpc.output.parse(
    await canvas(
      canvasRpc.input.parse(request),
      host,
      dir,
      async () => dir,
      "codex/fixture",
      async () => ({ verification: "checking" }),
    ),
  );
const requests = JSON.parse(
  await readFile(
    join(process.env.OUT ?? "/tmp", "canvas-360-requests.json"),
    "utf8",
  ),
);
for (const request of requests) {
  const result = await call(request);
  assert.equal(result.operationId, request.operationId);
  assert.equal(result.status, "done", request.action);
  if (request.action === "status")
    assert.equal(result.verification, "checking");
  if (request.action === "keep") {
    const list = await call({
      action: "list",
      agentId: "fixture",
      operationId: "read-fixture",
    });
    assert.equal(list.items[0].sample, request.mark.selection);
    for (const later of requests)
      if (later.itemId === request.operationId) later.itemId = list.items[0].id;
  }
}
assert.equal(send.length, 2);
assert.equal(repair.length, 1);
const request = requests.find((r) => r.action === "send");
assert.ok(send[0].includes(request.mark.ink));
assert.equal((await call(request)).status, "done");
assert.equal(send.length, 2);
const source =
  '<svg xmlns="http://www.w3.org/2000/svg"></svg>@media ' + ".".repeat(80000);
const long = {
  ...request,
  operationId: "offline-long",
  action: "keep",
  mark: { ...request.mark, selection: source },
};
assert.equal((await call(long)).status, "done");
assert.ok(
  (
    await call({ action: "list", agentId: "fixture", operationId: "read-long" })
  ).items.some((i) => i.sample === source),
);
assert.equal(
  canvasRpc.input.safeParse({
    ...long,
    mark: { ...long.mark, selection: "x".repeat(2000001) },
  }).success,
  false,
);
assert.equal(
  (
    await call({
      ...request,
      operationId: "bad-image",
      mark: { ...request.mark, photos: ["data:image/gif;base64,YQ=="] },
    })
  ).code,
  "photos",
);
assert.equal(send.length, 2);
console.log(
  "Scoped browser requests, original IDs, retry, repair, selection integrity and unsupported photo passed.",
);
