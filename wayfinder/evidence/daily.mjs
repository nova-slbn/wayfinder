// Resolve the installed route from the same files the builder is bundling.
// Missing or ambiguous anchors stop the build instead of silently shifting a citation.
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export async function dailyRoute(root, revision) {
  async function excerpt(file, symbol, start, end) {
    // A name with a folder is taken from the package root, a bare one from here.
    const path = file.includes("/") ? file : "wayfinder/evidence/" + file;
    const raw = await readFile(join(root, path), "utf8");
    const offset = raw.indexOf(start),
      finish = raw.indexOf(end, offset);
    if (
      offset < 0 ||
      offset !== raw.lastIndexOf(start) ||
      finish < 0 ||
      finish !== raw.lastIndexOf(end)
    )
      throw Error("anchor " + symbol);
    const first = raw.slice(0, offset).split("\n").length;
    const last = raw.slice(0, finish + end.length).split("\n").length;
    return {
      repository: "wayfinder",
      revision,
      path,
      symbol,
      span: first + "-" + last,
      text: raw
        .split("\n")
        .slice(first - 1, last)
        .join("\n"),
      test: file.endsWith(".mjs"),
    };
  }
  return {
    id: "wayfinder-daily",
    title: "wayfinder · journal",
    revision,
    scope:
      "Follow a private observation through this package. Trace the separate decision to send a mark to a trial agent.",
    stations: {
      record: {
        label: "Save a note",
        role: "human",
        question: "Does saving a note send it to the agent?",
        method:
          "The journal page sends a record request to this host with the selected area, the exact map identity and your words.",
        sources: [
          await excerpt(
            "wayfinder/star/journal-book.tsx",
            "Deeds",
            "export function Deeds(",
            'label="save privately"',
          ),
        ],
      },
      guard: {
        label: "Check the target",
        role: "decision",
        method:
          "A different map identity, a missing station or a changed trial stops the write. A follow-up must refer to a note in this journal.",
        gap: "A matching identity says which explanation you read. It cannot establish whether the explanation was right.",
        sources: [
          await excerpt(
            "store.ts",
            "Atlas.handle",
            "const folder = join(this.folder(op.id)",
            'throw Error("unknown entry")',
          ),
        ],
      },
      save: {
        label: "Keep the original",
        role: "work",
        method:
          "Each observation gets its own identifier, build, time and file in this delivery profile. A later note leaves that file in place.",
        sources: [
          await excerpt(
            "store.ts",
            "Atlas.handle",
            "if (!stored.root) await atomicSnapshot",
            "const entries = [];",
          ),
        ],
      },
      revisit: {
        label: "Try the fix",
        role: "human",
        method:
          "Continue keeps the original area and links the new note to the earlier one. A recorded change suggests a retest next.",
        sources: [
          await excerpt(
            "wayfinder/star/journal-book.tsx",
            "Entries",
            '<Verb label="continue"',
            '<Verb label="preview for conversation"',
          ),
        ],
      },
      draft: {
        label: "Share by choice",
        role: "human",
        method:
          "A separate control checks the target and inserts only the preview into the composer. Sending is a separate decision.",
        gap: "Someone else with access to this daemon profile can read the journal.",
        sources: [
          await excerpt(
            "wayfinder/star/journal-book.tsx",
            "Insert",
            "export function Insert(",
            "void composer.focus()",
          ),
        ],
      },
      send: {
        label: "Send a reviewed mark",
        role: "decision",
        question: "What stops a mark from going to the wrong agent?",
        method:
          "The recipient, run, revision, round and previous feedback must match the trial. The delivery core repeats the check under its lock. Saving a private entry never asks it to send.",
        gap: "Even a stored mark can have an uncertain delivery. Inspect the conversation before resolving its receipt.",
        sources: [
          await excerpt(
            "delivery.ts",
            "handleMark",
            "export async function handleMark",
            "return result;\n}",
          ),
        ],
      },
      receipt: {
        label: "Recover the receipt",
        role: "work",
        method:
          "The disposable recipient records the message but returns failure. The same browser request cannot send again. The test checks the original token and records the observed outcome.",
        gap: "The fixture exercises the packaged CLI. It cannot establish that a provider acted on the request.",
        sources: [
          await excerpt(
            "transition.mjs",
            "lost reply",
            'writeFileSync(join(home, "drop")',
            '"delivered"',
          ),
        ],
      },
      test: {
        label: "Check a restart",
        role: "work",
        method:
          "The test closes the plugin, starts it again and links a retest through the CLI. The plugin then reads that link.",
        gap: "This test uses a disposable profile and a simulated host context. It does not cover loss of the storage device.",
        sources: [
          await excerpt(
            "check.mjs",
            "shared records",
            "daily friction persists across a restart",
            "assert.equal(result.entries[1].follows, first.uid)",
          ),
        ],
      },
    },
    positions: {
      record: [0, 0],
      guard: [0, 1],
      save: [0, 2],
      revisit: [0, 3.5],
      draft: [1, 3],
      test: [1, 4.5],
      send: [0, 5.8],
      receipt: [1, 7],
    },
    routes: [
      ["record", "guard", "main", "save privately"],
      ["guard", "save", "main", "same target"],
      ["guard", "record", "retry", "changed target · review again"],
      ["save", "revisit", "main", "after a change"],
      ["save", "draft", "branch", "preview a single entry"],
      ["revisit", "test", "branch", "check the link"],
      ["save", "send", "branch", "save and send only"],
      ["send", "receipt", "handoff", "missing confirmation"],
    ],
    captions: [],
  };
}
