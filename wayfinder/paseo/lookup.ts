import { createHash } from "node:crypto";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { card, identity } from "./record";
import { lookup } from "./rpc";

type Reader = {
  get(id: string): unknown;
  list(): { id: string }[];
};

export function registerLookup(server: PluginServerContext, records: Reader) {
  server.handle(lookup, async ({ id }) => {
    try {
      if (!id) return { kind: "list" as const, ids: records.list().map(record => record.id) };
      const parsed = card.parse(records.get(id));
      const fingerprint = createHash("sha256").update(JSON.stringify(identity(parsed))).digest("hex");
      return { kind: "card" as const, record: parsed, fingerprint };
    } catch {
      return { kind: "unavailable" as const };
    }
  });
}
