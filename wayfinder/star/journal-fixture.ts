// A synthetic journal and three maps for the offline preview. Invented
// entries only; nothing is read from or written to a real profile.
import type { Request, Response } from "../evidence/contract";

type Sheet = Extract<Response, { kind: "map" }>;
type Note = Sheet["entries"][number];
const uid = (n: number) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const COLORS = "--ground:#000000;--main:#363D4A;--branch:#32760A;--handoff:#1C2026;--retry:#1C2026;--work:#64EC14;--decision:#1363EC;--human:#7A7BB3;--name:#DDD9E2;--caption:#ACA9B3;--district:#ACA9B3";
const AREAS = ["conversation", "sketches", "maps", "trials", "feedback", "delivery", "other"];

export function sampleEvidence(template: string) {
  const build = "bc14d13af8df" + "0".repeat(28) + ":" + "4c89f0305d1a" + "0".repeat(28);
  const source = (path: string, symbol: string, span: string, text: string, test?: boolean) => ({ repository: "sleight", revision: "4c89f0305d1a" + "0".repeat(28), path, symbol, span, text, test });
  const routes: Record<string, { title: string; scope: string; revision: string; freshness: string; candidate?: string; stations: Record<string, object>; routes: string[][]; positions: Record<string, number[]> }> = {
    sleight: {
      title: "sleight · changing the output",
      scope: "Windows process capture. Source inspection and a fake watcher test. Physical audio remains unobserved.",
      revision: "4c89f0305d1a" + "0".repeat(28),
      freshness: "current",
      candidate: "sample-case",
      stations: {
        switch: { role: "decision", label: "Change output", question: "A capture is still opening as the speakers change. Will the old request ever finish?", method: "Stopping the previous watcher leaves its requests without a reply. Rebinding clears the pending set before opening the replacement device.", sources: [source("src/sleight/windows_tap.py", "Tap.rebind", "860-873", "def rebind(self, device):\n    self.watcher.stop()\n    self.pending.clear()\n    self.open(device)")] },
        scan: { role: "work", label: "Look for players", question: "Can the same process be requested again?", method: "A pending process is skipped. After the set is cleared, a process that still meets the other conditions can be requested again.", gap: "Eligibility does not establish that the replacement device opened or that audio was heard.", sources: [source("src/sleight/windows_tap.py", "watcher.request", "958-965", "if pid in self.pending:\n    return\nself.pending.add(pid)")] },
        check: { role: "work", label: "Check the reset", method: "The regression test starts with two pending processes. It checks that the set is empty and the old watcher stopped once.", sources: [source("tests/test_windows_tap.py", "test_an_output_switch_forgets", "590-600", "assert tap.pending == set()\nassert old.stopped == 1", true)] },
      },
      routes: [["switch", "scan", "main", "replacement opens"], ["switch", "check", "branch", "inspect the test"]],
      positions: { switch: [0, 0], scan: [0, 1], check: [1, 1] },
    },
    "wayfinder-delivery": {
      title: "wayfinder · delivery",
      scope: "The delivery rehearsal, archived.",
      revision: "bc14d13af8df" + "0".repeat(28),
      freshness: "different revision",
      stations: {
        start: { role: "human", label: "Submit a change", method: "A submission names the project and the commit under review.", sources: [source("workshop/submit.ts", "submit", "12-30", "export async function submit(title, summary) {}")] },
        chat: { role: "human", label: "Ask a question", method: "A question in the conversation reaches the same agent that built the trial.", sources: [source("workshop/ask.ts", "ask", "4-19", "export async function ask(text) {}")] },
      },
      routes: [["start", "chat", "main", "a trial is ready"]],
      positions: { start: [0, 0], chat: [0, 1] },
    },
    "wayfinder-daily": {
      title: "wayfinder · journal",
      scope: "The save, follow-up and restart code of this package.",
      revision: "bc14d13af8df" + "0".repeat(28),
      freshness: "archived",
      stations: {
        record: { role: "work", label: "Save an entry", question: "Does a saved entry say anything about delivery?", method: "Save privately writes one event under the journal. It sends nothing.", sources: [source("wayfinder/evidence/store.ts", "Atlas.handle", "486-550", "// Save privately\nawait atomic(join(folder, note.at + '-' + note.uid + '.json'), note);")] },
      },
      routes: [],
      positions: { record: [0, 0] },
    },
  };
  const basis: Record<string, string> = { daily: "d".repeat(64), sleight: "a".repeat(64), "wayfinder-delivery": "b".repeat(64), "wayfinder-daily": "c".repeat(64) };
  const note = (n: number, id: string, station: string, label: string, kind: Note["kind"], at: string, text: string, more: Partial<Note> = {}): Note => ({ uid: uid(n), kind, text, build, station, basis: basis[id], at, label, revision: id === "daily" ? build : routes[id].revision, ...more });
  const entries: Record<string, Note[]> = {
    daily: [
      note(1, "daily", "sketches", "sketches", "tried", "2026-12-14T09:30:00Z", "Sleeve replay is easier to judge at half speed.", { basis: "e".repeat(64), context: "room · sleeve movement" }),
      note(2, "daily", "maps", "maps", "challenge", "2026-12-15T16:05:00Z", "The reset test never opens real hardware. Flagged the station.", { basis: "e".repeat(64), context: "sleight · changing the output" }),
      note(3, "daily", "feedback", "feedback", "friction", "2026-12-17T10:00:00Z", "B drifts when I nudge it, and then A sounds late too.", { context: "sleight · last note · round 1" }),
      note(4, "daily", "trials", "trials", "changed", "2026-12-18T09:12:00Z", "A stays on the beat after moving B. The earlier three notes did not move.", { context: "sleight · last note · round 2", follows: uid(3) }),
    ],
    sleight: [note(5, "sleight", "check", "Check the reset", "challenge", "2026-12-15T16:04:00Z", "The fake watcher never opens a device, so the test cannot show the replacement opened.", { context: "source" })],
    "wayfinder-delivery": [],
    "wayfinder-daily": [],
  };
  let next = 10;
  const sheet = (id: string, recorded?: string): Response => {
    if (id === "daily")
      return { kind: "map", id, title: "journal", basis: basis.daily, freshness: "installed package", revision: build, page: "", labels: Object.fromEntries(AREAS.map((a) => [a, a])), entries: [...entries.daily], recorded };
    const map = routes[id];
    if (!map) return { kind: "unavailable" };
    const { freshness, candidate, ...data } = map;
    const content = { id, ...data, captions: [], freshness, round: candidate ? 2 : undefined, candidate };
    return {
      kind: "map",
      id,
      title: map.title,
      basis: basis[id],
      freshness,
      revision: map.revision,
      candidate,
      round: candidate ? 2 : undefined,
      agentId: candidate ? "fixture" : undefined,
      stage: candidate ? "ready" : undefined,
      page: template.replace("/*palette*/", COLORS).replace("/*content*/", () => JSON.stringify(content).replaceAll("<", "\\u003c")),
      labels: Object.fromEntries(Object.entries(map.stations).map(([k, v]) => [k, (v as { label: string }).label])),
      entries: [...entries[id]],
      recorded,
    };
  };
  return async (input: Request): Promise<Response> => {
    if (input.op === "list") return { kind: "list", maps: Object.entries(routes).map(([id, m]) => ({ id, title: m.title, candidate: m.candidate })) };
    const now = sheet(input.id);
    if (input.op === "read" || now.kind !== "map") return now;
    if (input.basis !== now.basis || !Object.hasOwn(now.labels, input.station)) return { kind: "changed" };
    const made = note(next++, input.id, input.station, now.labels[input.station], input.entry.kind, new Date().toISOString(), input.entry.text.trim(), { context: input.entry.context || undefined, follows: input.entry.follows });
    entries[input.id].push(made);
    return sheet(input.id, made.uid);
  };
}
