// A short observation, the next action, then the stable support identifier.
export function notice(code: string, state: string, cause: string, action: string): string {
  return [[cause, state].filter(Boolean).join(" "), action, code].join("\n\n");
}

export function splitNotice(message: string): { body: string; code?: string } {
  const end = message.lastIndexOf("\n\n");
  const code = message.slice(end + 2);
  if (end <= 0 || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/.test(code)) return { body: message };
  const body = message.slice(0, end);
  const parts = body.split("\n\n");
  // Saved candidate and onboarding records can still carry a category title.
  if (parts.length >= 4 && parts[0].startsWith("Things ")) {
    const [, state, cause, ...rest] = parts;
    return { body: [cause + " " + state, ...rest].join("\n\n"), code };
  }
  return parts.length >= 2 ? { body, code } : { body: message };
}

export const closedTrial = notice("compact-trial-changed",
  "The candidate is unchanged.", "This trial is no longer current.", "Open the current trial from its workshop card.");
