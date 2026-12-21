import type { Request } from "./contract";

type Kind = Extract<Request, { op: "record" }>["entry"]["kind"];

// Stored kinds and station IDs also appear in older profiles and CLI requests.
export const journalKinds = {
  tried: "experience",
  friction: "friction",
  changed: "change",
  retested: "retest",
  challenge: "challenge",
} satisfies Record<Kind, string>;

export const journalArea = (key: string) =>
  key === "delivery" ? "workshop" : key;
