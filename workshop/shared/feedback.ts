export const MAX_FEEDBACK_FILES = 8;
export const MAX_FEEDBACK_BYTES = 8 * 1024 * 1024;
export type FeedbackFile = { name: string; mime: string; base64: string };

export const intents = ["change", "observe", "understand", "experiment"] as const;
export type Intent = typeof intents[number];
export const intentLabels: Record<Intent, string> = {
  change: "Request changes", observe: "Observation", understand: "Understand this", experiment: "Try an experiment",
};
export type LaterNote = {
  key: string; id: string; revision: string; round: number; project: string; title: string; text: string;
};
