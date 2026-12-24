import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { lookup } from "./rpc";
import { card, identity } from "./record";

const read = promisify(execFile);

export default function setup(server: PluginServerContext) {
  server.handle(lookup, async ({ id }) => {
    try {
      const { stdout } = await read("wayfinder", id ? ["show", id] : ["list"], {
        timeout: 5000,
        maxBuffer: 4194304,
      });
      if (!id) {
        const ids = stdout
          .split("\n")
          .flatMap((line) => /^([a-z0-9-]+)  \[/.exec(line)?.[1] ?? []);
        return { kind: "list" as const, ids };
      }
      const record = card.parse(JSON.parse(stdout));
      if (record.id !== id) throw Error();
      const fingerprint = createHash("sha256")
        .update(JSON.stringify(identity(record)))
        .digest("hex");
      return { kind: "card" as const, record, fingerprint };
    } catch {
      return { kind: "unavailable" as const };
    }
  });
  return () => {};
}
