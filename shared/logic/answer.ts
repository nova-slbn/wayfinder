/** Stored as a block's answer when the user dismisses it; no Send text can equal it. */
export const DISMISSED_ANSWER = "\u0000dismissed";

/** Acknowledgement belongs to the snapshot that actually went out. */
export async function confirmAnswer(
  text: string,
  deliver: () => Promise<void>,
  confirm: (text: string) => void,
) {
  await deliver();
  confirm(text);
}
