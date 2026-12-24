export interface UserNotice {
  code: string;
  heading: string;
  lines: string[];
}

export function coreUnavailableNotice(code?: string): UserNotice {
  if (code === "wayfinder-core-unconfigured") {
    return {
      code,
      heading: "Wayfinder Core token is missing",
      lines: [
        "The Hermes gateway proxy could not read its Wayfinder Core token.",
        "No sketch, board, or mark request was sent.",
        "Set WAYFINDER_CORE_TOKEN or place the token file on the gateway, then retry.",
      ],
    };
  }
  return {
    code: code || "wayfinder-core-unreachable",
    heading: "Wayfinder Core did not answer",
    lines: [
      "The sketch service on Traverse is unreachable from this gateway.",
      "Stored boards, sketches, and trials stay intact on Traverse.",
      "Check wayfinder-core.service on Traverse, then reload.",
    ],
  };
}

export function invalidDirectiveNotice(rawId: string): UserNotice {
  return {
    code: "wayfinder-invalid-directive",
    heading: "Wayfinder reference could not be opened",
    lines: [
      rawId
        ? `The identifier "${rawId}" does not match a Wayfinder sketch (sk-...) or board (bd-...) id.`
        : "The directive has no sketch or board id.",
      "Nothing was fetched.",
    ],
  };
}

export function markSaveFailedNotice(detail?: string): UserNotice {
  return {
    code: "wayfinder-mark-save-failed",
    heading: "Pin was not saved",
    lines: [
      detail || "Wayfinder Core rejected the annotation.",
      "Your note stays in the popover so you can retry.",
    ],
  };
}

export function markThreadFailedNotice(detail?: string): UserNotice {
  return {
    code: "wayfinder-mark-thread-failed",
    heading: "Pin thread was not updated",
    lines: [
      detail || "Wayfinder Core rejected the thread update.",
      "Existing replies and pin state remain unchanged.",
    ],
  };
}
