// Use the width of the answer, including inside a nested layout or Explorer.
export function lanes(width: number, minimum: number, count: number, gap: number, scale: number) {
  return Math.max(
    1,
    Math.min(count, Math.floor((width + gap) / (Math.max(80, minimum) * Math.max(1, scale) + gap))),
  );
}
