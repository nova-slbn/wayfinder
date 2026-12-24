import { DESTINATIONS } from "./destinations.ts";
// What the Line screen asks the daemon. The server decides which buttons a card has; the screen only draws.
import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import { LIVE_CHUNK, MAX_LIVE_HTML, MAX_FRAME_BASE64, MAX_MARKS, MAX_NOTE, MAX_POINTS, MAX_TEXT } from "./markup.ts";

import { intents, MAX_FEEDBACK_BYTES, MAX_FEEDBACK_FILES } from "./feedback.ts";

const intent = z.enum(intents);
export const historyRpc = defineRpc({
  name: "line.feedback_history",
  input: z.object({id: z.string().regex(/^[a-z0-9][a-z0-9._-]*$/)}),
  output: z.array(z.object({
    agentId: z.string().optional(), intent: intent.optional(), round: z.number(), commit: z.string(), text: z.string(), files: z.number(),
    marks: z.array(z.object({ item: z.number(), verdict: z.string(), note: z.string().optional() })),
    next: z.object({ round: z.number(), commit: z.string(), summary: z.string(),
      evidence: z.object({checks: z.string(), review: z.string(), unverified: z.string().optional()}).optional(),
    }).optional(),
  })),
});
export type History = z.infer<typeof historyRpc.output>;
export const laterRpc = defineRpc({
  name: "line.later",
  input: z.object({ dismiss: z.string().uuid().optional() }),
  output: z.array(z.object({ key: z.string(), id: z.string(), revision: z.string(), round: z.number(),
    project: z.string(), title: z.string(), text: z.string() })),
});

export const cardSchema = z.object({
  id: z.string(),
  project: z.string(),
  title: z.string(),
  summary: z.string(),
  gaps: z.array(z.string()).optional(),
  branch: z.string(),
  commit: z.string(),
  revision: z.string(),
  round: z.number(),
  stage: z.string(),
  stageLabel: z.string(),
  tone: z.enum(["idle", "busy", "ready", "warn", "done"]),
  note: z.string(),
  updatedAt: z.string(),
  /** waiting: the owner's turn; running: in motion; decided: accepted, rejected, superseded or abandoned. */
  attention: z.enum(["waiting", "running", "decided"]),
  review: z.string().nullable(),
  checkEvidence: z.object({ ok: z.boolean(), url: z.string(), commandsChanged: z.boolean().optional() }).optional(),
  findings: z.array(z.string()),
  detail: z.string().nullable(),
  previousRevision: z.string().optional(),
  sameRevision: z.boolean().optional(),
  dependency: z.object({ id: z.string(), revision: z.string(), state: z.enum(["pending", "unverified", "diverged"]) }).optional(),
  acceptRefusal: z.string().optional(),
  buildName: z.string().optional(),
  build: z.string().nullable(),
  launcher: z.string().nullable(),
  url: z.string().nullable(),
  /** What the owner can download or open, and whether the build can be started on the daemon's desktop. */
  links: z.array(z.object({ label: z.string(), url: z.string(), open: z.boolean(), media: z.enum(["image", "video", "text"]).nullable() })),
  /** The page where the owner sends feedback with files, while the card takes feedback. */
  compactUrl: z.string().optional(),
  canCapture: z.boolean().optional(),
  nativeFrames: z.array(z.object({key:z.string(), revision:z.string(), round:z.number()})).optional(),
  marksUrl: z.string().optional(),
  feedbackUrl: z.string().nullable(),
  githubReview: z.string().optional(),
  unavailableDestinations: z.array(z.enum(DESTINATIONS)).optional(),
  launchable: z.boolean(),
  /** Accept merged but the accepted version is not installed; the launch button finishes it. */
  installPending: z.boolean(),
  setupOnly: z.boolean().optional(),
  tryIt: z.string().nullable(),
  /** How this candidate is tried and judged, and the things to try, numbered from 1 as marks name them. */
  trial: z.object({
    form: z.string(),
    label: z.string(),
    intro: z.string(),
    works: z.string(),
    fails: z.string(),
    items: z.array(z.object({
      title: z.string(),
      expect: z.string(),
      proof: z.object({ url: z.string(), media: z.enum(["image", "video", "text"]).nullable(), live: z.boolean().optional(), markup: z.boolean().optional() }).nullable(),
      before: z.object({ url: z.string(), media: z.enum(["image", "video", "text"]).nullable(), live: z.boolean().optional(), markup: z.boolean().optional() }).nullable(),
      passage: z.object({ file: z.string(), before: z.string(), after: z.string() }).nullable(),
    })),
    joined: z.array(z.object({ id: z.string(), title: z.string(), stage: z.string() })),
  }).nullable(),
  /** What the owner sent back last, with marks, so the card shows what the agent is working from. */
  pendingFeedback: z.object({ token: z.string(), agentId: z.string(), round: z.number() }).optional(),
  lastFeedbackAt: z.string().optional(),
  lastFeedback: z.object({ round: z.number(), text: z.string(), marks: z.array(z.object({ item: z.number(), verdict: z.enum(["works", "fails"]), note: z.string().optional() })) }).nullable(),
  agentId: z.string(),
  actions: z.array(z.string()),
});
export type Card = z.infer<typeof cardSchema>;

/** A repository being put on the line, or already on it, with what each setup step did. */
export const projectSchema = z.object({
  id: z.string(),
  link: z.string(),
  checks: z.array(z.string()).optional(),
  destinations: z.array(z.enum(DESTINATIONS)).optional(), inside: z.boolean().optional(), preview: z.string().optional(),
  trialCheck: z.object({ id: z.string(), state: z.enum(["checking", "passed", "failed"]), message: z.string() }).optional(),
  copyToEntire: z.string().optional(),
  mirror: z.boolean().optional(),
  running: z.boolean(),
  confirmed: z.boolean(),
  updatedAt: z.string(),
  steps: z.array(z.object({ label: z.string(), state: z.enum(["done", "already", "later", "yours", "failed"]), note: z.string(), url: z.string().optional() })),
});
export type ProjectSetup = z.infer<typeof projectSchema>;

export const listRpc = defineRpc({
  name: "line.list",
  input: z.object({ candidate: z.string().regex(/^[a-z0-9][a-z0-9._-]*$/).optional() }),
  output: z.object({
    cards: z.array(cardSchema),
    decks: z.array(z.object({ command: z.string(), current: z.string().nullable(), versions: z.array(z.string()) })),
    projects: z.array(projectSchema),
  }),
});

export const onboardRpc = defineRpc({
  name: "line.onboard",
  input: z.object({ link: z.string(), destinations: z.array(z.enum(DESTINATIONS)).optional(), inside: z.boolean().optional(), preview: z.string().max(512).optional(), check: z.string().optional(), copyToEntire: z.string().optional(), mirror: z.boolean().optional() }),
  output: z.object({ ok: z.boolean(), message: z.string() }),
});

const feedbackFiles = z.array(z.object({
  name: z.string().min(1).max(255), mime: z.string().max(160),
  base64: z.string().max(4 * Math.ceil(MAX_FEEDBACK_BYTES / 3)).base64(),
})).max(MAX_FEEDBACK_FILES);

const verdicts = z.array(z.object({ item: z.number(), verdict: z.enum(["works", "fails"]), note: z.string().optional() }));

export const actRpc = defineRpc({
  name: "line.act",
  input: z.object({
    id: z.string(), action: z.string(), text: z.string().optional(), revision: z.string().optional(),
    expected: z.object({ round: z.number().int().positive(), lastFeedback: z.string() }).optional(),
    intent: intent.optional(), attachments: feedbackFiles.optional(),
    /** Feedback item by item: the number on the card, works or fails, and an optional note or rewrite. */
    marks: verdicts.optional(),
  }),
  output: z.object({ ok: z.boolean(), message: z.string() }),
});

export const settleFeedbackRpc = defineRpc({
  name: "line.settle_feedback",
  input: z.object({ id: z.string(), token: z.string().uuid(), outcome: z.enum(["delivered", "unsent"]) }),
  output: z.object({ ok: z.boolean(), message: z.string() }),
});

export const testTrialRpc = defineRpc({
  name: "line.test_trial_setup",
  input: z.object({ id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/) }),
  output: z.object({ ok: z.boolean(), message: z.string() }),
});

export const confirmProjectRpc = defineRpc({
  name: "line.project_confirm",
  input: z.object({ id: z.string() }),
  output: z.object({ ok: z.boolean(), message: z.string() }),
});

export const compactWindowRpc = defineRpc({
  name: "line.compact_window",
  input: z.object({ id: z.string(), revision: z.string(), round: z.number().int().positive() }),
  output: z.object({ ok: z.boolean(), message: z.string() }),
});

export const launchRpc = defineRpc({
  name: "line.launch",
  input: z.object({ id: z.string(), revision: z.string().optional(), round: z.number().int().positive().optional(), values: z.record(z.string(), z.string()).optional() }),
  output: z.object({ ok: z.boolean(), message: z.string(), requiredInputs: z.array(z.object({ name: z.string(), label: z.string(), secret: z.boolean().optional() })).optional() }),
});

export const useVersionRpc = defineRpc({
  name: "line.use_version",
  input: z.object({ command: z.string(), version: z.string() }),
  output: z.object({ ok: z.boolean(), message: z.string() }),
});

export const statusRpc = defineRpc({
  name: "line.status",
  input: z.object({}),
  output: z.object({
    host: z.string(),
    rows: z.array(z.object({ label: z.string(), value: z.string(), tone: z.enum(["ok", "warn"]) })),
  }),
});

export const outstandingRpc = defineRpc({
  name: "line.outstanding",
  input: z.object({}),
  output: z.object({ items: z.array(z.object({ project: z.string(), what: z.string(), where: z.string() })) }),
});

/** A picture, recording or text from a card's links, small enough to show in the card. */
export const mediaRpc = defineRpc({
  name: "line.media",
  input: z.object({ url: z.string(), part: z.enum(["image", "stills", "video", "text"]) }),
  output: z.object({ items: z.array(z.object({ at: z.number().nullable(), mime: z.string(), base64: z.string(), text: z.string().optional() })) }),
});

const point = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) });
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const take = z.object({ format: z.enum(["webm", "mp4", "ogg"]), audio: z.string().min(4).max(96000) });
const draft = z.object({
  intent: intent.optional(),
  marks: z.array(z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("draw"), color, points: z.array(point).min(1).max(MAX_POINTS) }),
    z.object({ kind: z.literal("fill"), color, start: point, end: point }),
    z.object({ kind: z.literal("text"), color, at: point, text: z.string().max(MAX_TEXT) }),
    z.object({ kind: z.literal("comment"), color, at: point, text: z.string().max(MAX_TEXT), take: take.optional(), includeAudio: z.boolean().optional(), subject: z.string().max(300).optional() }),
  ])).max(MAX_MARKS),
  note: z.string().max(MAX_NOTE),
  files: feedbackFiles.optional(),
});
export const reviewRevision = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9._-]*$/), revision: z.string().regex(/^[0-9a-f]{40,64}$/), round: z.number().int().positive(),
});
const markupTarget = reviewRevision.extend({
  item: z.number().int().positive(), side: z.enum(["proof", "before"]), frame: z.string().uuid().optional(),
});
const captureKey = z.string().regex(/^\d{8}-\d{6}-\d{3}-[a-f0-9]{8}$/);
const editorTarget = z.union([markupTarget, reviewRevision.extend({
  item: z.literal(0), side: z.literal("proof"), capture: captureKey,
})]);
export const markupRpc = defineRpc({
  name: "line.markup",
  input: z.discriminatedUnion("action", [
    z.object({ action: z.literal("load"), target: editorTarget }),
    z.object({ action: z.literal("sendSavedBatch"), intent: intent.optional(), target: reviewRevision.strict(),
      captures: z.array(captureKey).min(1).max(MAX_MARKS), lastFeedback: z.string().optional(), text: z.string().max(4000), files: feedbackFiles, verdicts }),
    z.object({ action: z.literal("sendSaved"), intent: intent.optional(), target: editorTarget, text: z.string().max(4000), files:feedbackFiles, verdicts }),
    z.object({ action: z.literal("transcribe"), target: editorTarget, format: z.enum(["webm", "mp4", "ogg"]),
      audio: z.string().min(4).max(96000), destination: z.string().max(512) }),
    z.object({ action: z.literal("save"), intent: intent.optional(), target: editorTarget, draft }),
    z.object({ action: z.literal("send"), intent: intent.optional(), target: editorTarget, draft }),
  ]),
  output: z.object({
    ok: z.boolean(), message: z.string(), draft: draft.optional(), destination: z.string().optional(), transcript: z.string().optional(),
    image: z.object({ mime: z.string(), base64: z.string(), width: z.number(), height: z.number() }).optional(),
  }),
});

export const liveRpc = defineRpc({
  name: "line.live",
  input: z.discriminatedUnion("action", [
    z.object({ action: z.literal("open"), target: markupTarget }),
    z.object({ action: z.literal("chunk"), target: markupTarget, fileKey: z.string().length(64), offset: z.number().int().nonnegative().max(MAX_LIVE_HTML) }),
    z.object({ action: z.literal("capture"), target: markupTarget, png: z.string().min(32).max(MAX_FRAME_BASE64),
      before: z.string().min(32).max(MAX_FRAME_BASE64).optional(), changes: z.string().max(MAX_NOTE), preserve: z.boolean().optional(), previous: z.string().uuid().optional() }),
  ]),
  output: z.object({ ok: z.boolean(), message: z.string(), html: z.string().max(LIVE_CHUNK).optional(), data: z.string().max(LIVE_CHUNK * 4 / 3).optional(),
    poster: z.string().max(180000).optional(), frames: z.array(z.string().uuid()).optional(), size: z.number().optional(), fileKey: z.string().optional(), frame: z.string().uuid().optional() }),
});
