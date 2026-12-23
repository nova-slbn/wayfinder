import { intents } from "../shared/feedback.ts";
import { splitNotice } from "../shared/notice.ts";

export const authorCommands = ["capabilities", "doctor", "list", "show", "projects", "submit"] as const;
export const operatorCommands = ["accept", "reject", "feedback", "retry", "rebuild", "repair", "file", "resolve",
  "cleared", "recover", "feedback-recover", "launch", "check", "status", "onboard", "test-preview"] as const;

export const capabilities = {
  protocol: 1,
  application: "wayfinder",
  projectFile: "workshop.json",
  configVariable: "WORKSHOP_CONFIG",
  compatibility: { command: "assembly", projectFile: "assembly.json", configVariable: "ASSEMBLY_CONFIG" },
  commands: { author: authorCommands, operator: operatorCommands },
  feedbackIntents: intents,
  identityFields: ["id", "revision", "round", "run", "lastFeedback"],
  recipient: { default: "PASEO_AGENT_ID", explicit: "--agent", transport: "Paseo" },
  richRendering: "Paseo plugin",
} as const;

export function failure(code: string, state: string, cause: string, action: string, heading = "Things left as they were") {
  return [[heading, state, cause, action, code].join("\n\n"), code] as const;
}

export function result(command: string, code: number, value: unknown, message?: string, errorCode?: string) {
  const notice = message && splitNotice(message);
  return {
    protocol: capabilities.protocol,
    command,
    ok: code === 0,
    ...(code === 0 ? { data: value } : { error: {
      code: errorCode ?? (notice ? notice.code : undefined) ?? "operation-refused",
      ...(message ? { message } : {}),
      ...(value === undefined ? {} : { data: value }),
    } }),
  };
}
