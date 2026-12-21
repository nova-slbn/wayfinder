// Build-time byte budgets. Video crosses the plugin bridge as base64.
export const previewLimits = { html: 4 * 1024 ** 2, video: 25 * 1024 ** 2 } as const;

// Match the confined reader's bounded-size refusal, never arbitrary errors.
export function exceedsLimit(error: unknown) {
  return /^\d+ bytes is over the \d+-byte limit$/.test(String(error));
}
