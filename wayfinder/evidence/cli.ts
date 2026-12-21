import { reviewSchema } from "../worlds/map-review";
import { readFile, writeFile } from "node:fs/promises";
import { type Atlas } from "./store";
import { journalKinds } from "./terms";
import { request } from "./contract";

export const help = `wayfinder map list
wayfinder map review-schema      JSON Schema for Review map findings
wayfinder map import MANIFEST REPOSITORY [TRIAL_ID]
wayfinder map show MAP [STATION]
wayfinder map record MAP STATION BASIS '{"kind":"friction","text":"…"}'
wayfinder map export MAP NEW_FILE.html
wayfinder map history MAP [BASIS]
Use MAP daily for journal. The workshop area uses station delivery.
Stored kinds and labels
${Object.entries(journalKinds).map(([id,label]) => "  " + id + " → " + label).join("\n")}
Optional author, context and follows (prior uid).
Use --json before map for structured responses. Exports contain source excerpts and omit private notes.`;

export async function execute(atlas: Atlas, args: string[]) {
  const [action, id, station, basis, payload] = args;
  if (!action || action === "--help" || action === "help")
    return { usage: help };
  if (action === "review-schema" && args.length === 1) return reviewSchema();
  if (action === "list") return atlas.handle({ op: "list" });
  if (action === "import" && id && station && !payload)
    return atlas.materialize(
      JSON.parse(await readFile(id, "utf8")),
      station,
      basis,
    );
  if (action === "history" && station && /^[a-f0-9]{64}$/.test(station)) {
    return atlas.snapshot(id, station);
  }
  if (action === "record" && args.length === 5) {
    const result = await atlas.handle(
      request.parse({
        op: "record",
        id,
        station,
        basis,
        entry: JSON.parse(payload),
      }),
    );
    if (result.kind !== "map") throw Error("changed");
    return {
      basis,
      station,
      entries: result.entries.filter(
        (e) => e.basis === basis && e.station === station,
      ),
    };
  }
  const record = await atlas.handle({ op: "read", id });
  if (record.kind !== "map") throw Error();
  const { page, ...details } = record;
  if (action === "export" && page && station && args.length === 3) {
    await writeFile(station, page, { flag: "wx", mode: 0o600 });
    return { file: station, basis: record.basis };
  }
  if (action === "history" && !station) return details.entries;
  if (action === "show" && !basis) {
    const map = await atlas.snapshot(id, record.basis);
    const { target, ...route } = map;
    if (!station) return { ...details, route };
    if (!Object.hasOwn(map.stations, station)) throw Error();
    return {
      ...details,
      station,
      claim: map.stations[station],
      entries: record.entries.filter((e) => e.station === station),
      routes: map.routes.filter(([a, b]) => a === station || b === station),
    };
  }
  throw Error("usage");
}

export async function main(atlas: Atlas, args: string[], json: boolean) {
  try {
    const data = await execute(atlas, args);
    console.log(
      !json && "usage" in data
        ? data.usage
        : JSON.stringify(
            json ? { protocol: 1, command: "map", ok: true, data } : data,
            null,
            2,
          ),
    );
  } catch (e) {
    const code =
      "wayfinder-map-" +
      (e instanceof Error &&
      [
        "changed",
        "anchor",
        "route",
        "layout",
        "trial",
        "span",
        "snapshot",
        "usage",
        "reserved",
      ].includes(e.message)
        ? e.message
        : "operation");
    const message =
      "I could not confirm this map operation. The delivery queue is unchanged.\n\nInspect the saved records before trying again.\nwayfinder map list\n\n" +
      code;
    if (json)
      console.log(
        JSON.stringify({
          protocol: 1,
          command: "map",
          ok: false,
          error: { code, message },
        }),
      );
    else console.error(message);
    process.exitCode = 1;
  }
}
