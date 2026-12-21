// The caller supplies a reviewed snapshot, never an address to send to.
// Both transports use the pinned line's candidate lock, agent and receipt.
import { card } from "../paseo/record";
import type { Request, Response, Destination } from "./contract";

export function destination(value: unknown): Destination | undefined {
  const parsed = card.safeParse(value);
  if (
    !parsed.success ||
    parsed.data.stage !== "ready" ||
    (value as { pendingFeedback?: unknown }).pendingFeedback
  )
    return;
  const c = parsed.data;
  return {
    id: c.id,
    project: c.project,
    revision: c.commit,
    round: c.round,
    run: c.run,
    agentId: c.agentId,
    lastFeedback: c.feedback?.at(-1)?.at ?? "",
  };
}

type Reader = { get(id: string): unknown };
type Line = { act(...args: unknown[]): Promise<{ ok: boolean }> };
export async function handleMark(
  records: Reader,
  atlas: { handle(input: Request): Promise<Response> },
  input: Request,
  line: () => Line,
  valid = () => true,
): Promise<Response> {
  if (input.op === "read" && input.trial && input.id === "daily") {
    const result = await atlas.handle(input);
    if (result.kind === "map")
      result.destination = destination(records.get(input.trial));
    return result;
  }
  if (input.op !== "record" || !input.send) return atlas.handle(input);
  const { target, intent } = input.send;
  const matches = () => {
    const now = destination(records.get(target.id));
    return (
      now &&
      (Object.keys(now) as (keyof Destination)[]).every(
        (k) => now[k] === target[k],
      ) &&
      valid()
    );
  };
  if (input.id !== "daily" || !matches()) return { kind: "changed" };
  const result = await atlas.handle(input);
  if (result.kind !== "map") return result;
  const note = result.entries.find((e) => e.uid === result.recorded);
  if (!note) throw Error("missing mark");
  result.delivery = "unsent";
  if (!matches()) return result;
  const text = [note.context, note.text].filter(Boolean).join("\n");
  try {
    const outcome = await line().act(
      target.id,
      "feedback",
      text,
      note.files ?? [],
      target.revision,
      [],
      undefined,
      { ...target, valid },
      intent,
    );
    result.delivery = outcome.ok
      ? "sent"
      : (records.get(target.id) as { pendingFeedback?: unknown })
            ?.pendingFeedback
        ? "unknown"
        : "unsent";
  } catch {
    result.delivery = "unknown";
  }
  return result;
}
