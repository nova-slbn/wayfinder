import { resolveDestinations, validChanges, type Destination, type DestinationIntent, type DestinationChanges } from "../../shared/destinations.ts";
// How a candidate is tried and judged. The build says what is made; the trial form says what the owner
// looks at, and how they answer. A project gives a default form in assembly.json ("trial": {"form": ...});
// each submit may choose another and must list the things to try. Before a candidate is recorded, the line
// checks the form can show every item, so a card never offers a trial that cannot show the change.
import { copyFileSync, existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { basename, isAbsolute, join, resolve, sep } from "node:path";
import { notice } from "../../shared/notice.ts";
import { isArtifact, type ArtifactRecipe, type ProjectConfig } from "./project.ts";
import { mediaKind } from "./media.ts";
import { PROJECT_PREVIEW } from "./preview.ts";
import { gitOut } from "./run.ts";

export const FORMS = ["run", "device", "host", "data", "looks", "words", "evidence"] as const;
export type TrialForm = (typeof FORMS)[number];

export function isForm(value: unknown): value is TrialForm {
  return typeof value === "string" && (FORMS as readonly string[]).includes(value);
}

/** What the agent hands in for one thing to try. `proof` and `before` are files (absolute, or in the worktree) or https links. */
export interface TrialItemInput {
  title: string;
  expect: string;
  proof?: string;
  before?: string;
}

export interface TrialInput {
  nativeMarks?: "qt" | "none";
  destinations?: DestinationChanges;
  inside?: boolean;
  form?: TrialForm;
  items?: TrialItemInput[];
  /** Candidates in other repositories that make up the same change, by id or "project:branch". */
  with?: string[];
}

export interface TrialItem {
  title: string;
  expect: string;
  /** A copy kept for this round, under <data>/proofs/<candidate>/, or an https link. */
  proof?: string;
  before?: string;
  /** The published addresses, set when the candidate reaches the owner. */
  proofUrl?: string;
  beforeUrl?: string;
  /** For the words form: one changed passage, as it was and as it is. */
  passage?: { file: string; before: string; after: string };
}

export function hostedProofImage(item: TrialItem | undefined, side: "proof" | "before"): string | undefined {
  const url = side === "before" ? item?.beforeUrl : item?.proofUrl;
  const source = side === "before" ? item?.before : item?.proof;
  return url && url !== source && mediaKind(url) === "image" ? url : undefined;
}

/** A local HTML proof is a self-contained web build staged with the round. */
export function hostedLiveProof(item: TrialItem | undefined, side: "proof" | "before"): string | undefined {
  const url = side === "proof" ? item?.proofUrl : item?.beforeUrl;
  const source = side === "proof" ? item?.proof : item?.before;
  return source && url && url !== source && /\.html?$/i.test(url) ? url : undefined;
}

export interface Trial {
  nativeMarks?: "qt" | "none";
  destinations?: DestinationIntent;
  inside?: boolean;
  form: TrialForm;
  /** False when nothing named a form: an older project, judged by what its build kind allows. */
  declared: boolean;
  items: TrialItem[];
  with: string[];
}

export type Verdict = "works" | "fails";
export interface Mark {
  /** 1-based, as the card numbers them. */
  item: number;
  verdict: Verdict;
  note?: string;
}

/** Feedback the owner sent, kept with the candidate, so it can be read after the agent has acted on it. */
export interface FeedbackRecord {
  agentId?: string;
  intent?: import("../../shared/feedback.ts").Intent;
  next?: { round: number; commit: string; summary: string; evidence?: { checks: string; review: string; unverified?: string } };
  round: number;
  commit: string;
  at: string;
  text: string;
  marks: Mark[];
  files: number;
}

/** How each form is introduced on the card and what its two answers are called. */
export const FORM_TEXT: Record<TrialForm, { label: string; intro: string; works: string; fails: string }> = {
  run: { label: "Run it", intro: "Open it and try each item.", works: "Works", fails: "Doesn't" },
  device: { label: "On a device", intro: "Put it on the device, then try each item there.", works: "Works", fails: "Doesn't" },
  host: { label: "In its host app", intro: "It opens in its host app on a spare profile. Your own profile is not touched.", works: "Works", fails: "Doesn't" },
  data: { label: "What it will do to your data", intro: "Nothing in your data changes until you accept. These are the effects it will have.", works: "Approve", fails: "Decline" },
  looks: { label: "Compare looks", intro: "Each scene as it was and as it is now.", works: "Keep", fails: "Change" },
  words: { label: "Read the redline", intro: "Each changed passage, as it was and as it is now.", works: "Keep", fails: "Change" },
  evidence: { label: "Check the evidence", intro: "Nothing to run. Each claim stands beside its proof.", works: "Confirmed", fails: "Disputed" },
};

/** A recipe that hands over the source itself (and perhaps its notes) is not something to try. */
export function sourceOnly(recipe: ArtifactRecipe): boolean {
  return !recipe.launch?.length && !recipe.setup &&
    recipe.outputs.every((output) => ["."].includes(output.path.replace(/\/+$/, "") || ".") || /\.(md|txt)$/i.test(output.path));
}

/** The form an older project gets when nothing names one: what its build can actually show. */
export function derivedForm(build: ProjectConfig["build"]): TrialForm {
  if (!build) return "evidence";
  if ("deck" in build) return "run";
  if ("apk" in build) return "device";
  return isArtifact(build) && sourceOnly(build) ? "evidence" : "run";
}

/** Whether the build behind a form gives the owner something to open. */
function buildProblem(form: TrialForm, build: ProjectConfig["build"]): string | null {
  const real = !!build && !(isArtifact(build) && sourceOnly(build));
  if (form === "run" && !real) return "The run form needs a build that opens, and this project's build is none or only its source.";
  if (form === "device" && !(build && ("apk" in build || (isArtifact(build) && !sourceOnly(build)))))
    return "The device form needs a phone package or a file to put on the device, and this project's build makes neither.";
  if (form === "host" && !(isArtifact(build) && (build.launch?.length || build.setup)))
    return "The host form needs a build with a launch or setup command that opens the host app on a spare profile.";
  return null;
}

const PROOF_FORMS: ReadonlySet<TrialForm> = new Set(["looks", "data", "evidence"]);
const MAX_PROOF = 200 * 1024 ** 2;

function located(top: string, path: string): string | null {
  if (/^https:\/\//.test(path)) return path;
  const file = isAbsolute(path) ? path : resolve(top, path);
  if (!isAbsolute(path) && !(file === top || file.startsWith(top + sep))) return null;
  return existsSync(file) && statSync(file).isFile() && statSync(file).size <= MAX_PROOF ? file : null;
}

/**
 * The plan for this submit, or the reason the form cannot show the change. Reads, never writes:
 * `stage` copies the proofs once the candidate is recorded.
 */
export async function planTrial(top: string, baseRef: string, commit: string, project: ProjectConfig, input: TrialInput = {}):
  Promise<{ ok: true; trial: Trial } | { ok: false; message: string }> {
  const nativeMarks = input.nativeMarks ?? project.trial?.nativeMarks;
  if (input.nativeMarks !== undefined && !["qt", "none"].includes(input.nativeMarks)) {
    return {ok:false, message:notice("trial-marking-invalid", "I did not record this submission.", "The native marking choice is unknown.", "Choose qt or none and submit again.")};
  }
  if (input.destinations !== undefined && !validChanges(input.destinations)) {
    const cause = "Destination edits need distinct assembly, host or android entries. Use only by itself or use add and exclude with separate entries.";
    return { ok: false, message: notice("trial-destinations-invalid", "I did not record this submission.", cause, "Correct the destination edit and submit again.") };
  }
  const build = project.build;
  const configured = project.trial?.destinations;
  const planned = resolveDestinations(configured ?? [], input.destinations);
  const declared = !!(input.form || project.trial?.form);
  const form = input.form ?? project.trial?.form ??
    (input.inside || planned.requested.includes("assembly") ? "run" : derivedForm(build));
  const interactive = form === "run" || form === "looks";
  const legacyInside = input.inside ?? (interactive && (project.trial?.inside ?? !!project.trial?.preview));
  const given = (input.items ?? []).map((item) => ({
    title: String(item.title ?? "").trim(), expect: String(item.expect ?? "").trim(),
    proof: item.proof?.trim() || undefined, before: item.before?.trim() || undefined,
  }));
  const causes: string[] = [];
  const inferred: Destination[] = [];
  const outputs = isArtifact(build) ? build.outputs : [];
  const htmlOutputs = outputs.filter(output => /\.html?$/i.test(output.path));
  const htmlOutput = htmlOutputs.length === 1 && !!htmlOutputs[0].label;
  const attachedLive = given.some(item => item.proof && !/^https:/.test(item.proof) && (/\.html?$/i.test(item.proof) || /^(build:|project:preview$)/.test(item.proof)));
  if (legacyInside || attachedLive || (form === "looks" && htmlOutput)) inferred.push("assembly");
  if (build && ("deck" in build || (isArtifact(build) && build.launch?.length))) inferred.push("host");
  const destinations = configured ? planned : input.destinations ? resolveDestinations(inferred, input.destinations) : undefined;
  const inside = destinations ? interactive && destinations.requested.includes("assembly") &&
    !!(project.trial?.preview || attachedLive || htmlOutput || input.inside) : legacyInside;
  if (inside && !interactive) causes.push("An inside trial needs the run or looks form.");
  const problem = declared && !((inside || destinations) && form === "run") ? buildProblem(form, project.build) : null;
  if (problem) causes.push(problem);
  if (given.some((item) => !item.title || !item.expect)) causes.push("Every thing to try needs a title and what should happen.");

  const items: TrialItem[] = [];
  if (form === "words") {
    const passages = await changedPassages(top, baseRef, commit);
    if (!passages.length) causes.push("The words form shows changed passages of text, and this change has none.");
    for (const passage of passages) items.push({ title: passage.file, expect: "Reads right.", passage });
  } else if (declared && !given.length) {
    causes.push(`The ${FORM_TEXT[form].label.toLowerCase()} form needs the things to try, each with what should happen.`);
  }
  const missing: string[] = [];
  const defaultProof = (inside || form === "looks") && (inside || given.length === 1) && htmlOutputs.length === 1 && htmlOutputs[0].label
    ? `build:${htmlOutputs[0].label}` : undefined;
  const proofFile = (value: string) => {
    if (!value.startsWith("build:")) return located(top, value);
    const matched = outputs.filter(output => output.label === value.slice(6) && /\.html?$/i.test(output.path));
    return matched.length === 1 ? value : null;
  };
  for (const item of given) {
    const source = item.proof || (inside && project.trial?.preview ? PROJECT_PREVIEW : defaultProof);
    const proof = source === PROJECT_PREVIEW && project.trial?.preview ? source : source ? proofFile(source) : null;
    if (inside && !(proof === PROJECT_PREVIEW || proof?.startsWith("build:") || (proof && !/^https:/.test(proof) && /\.html?$/i.test(proof)))) {
      causes.push(`“${item.title}” needs a standalone HTML build to run inside assembly. Set trial.preview in assembly.json or attach an HTML proof.`);
    }
    const before = item.before ? proofFile(item.before) : null;
    if (item.proof && !proof) missing.push(item.proof);
    if (item.before && !before) missing.push(item.before);
    if (declared && PROOF_FORMS.has(form) && !source) missing.push(`(no proof for "${item.title}")`);
    if (form === "looks" && proof && proof !== PROJECT_PREVIEW && !/^https:/.test(proof) && !proof.startsWith("build:") && !/\.html?$/i.test(proof) && !["image", "video"].includes(mediaKind(proof) ?? "")) missing.push(`${item.proof} (not a picture or recording)`);
    items.push({ title: item.title, expect: item.expect, ...(proof ? { proof } : {}), ...(before ? { before } : {}) });
  }
  if (missing.length) {
    causes.push(form === "looks"
      ? `Each scene needs a picture or recording of how it looks now; ${missing.length} could not be used: ${missing.join(", ")}.`
      : `${missing.length} proof file(s) could not be used (missing, outside the worktree, over 200 MB, or not given): ${missing.join(", ")}.`);
  }
  if (inside && !given.length && !declared) causes.push("The live trial needs an item naming the action and expected result.");
  if (causes.length) {
    return {
      ok: false,
      message: notice("trial-unshowable", "I did not record this submission.",
        causes.join(" "),
        `Choose a form that can show the change, or add what it needs, then submit again. Forms: ${FORMS.join(", ")}.`),
    };
  }
  const linked = [...new Set((input.with ?? []).map((ref) => ref.trim()).filter(Boolean))];
  const snapshot = destinations ?? { ...resolveDestinations(inferred), automatic: true };
  return { ok: true, trial: { form, declared, items, with: linked, ...(nativeMarks ? {nativeMarks} : {}), destinations: snapshot, ...(inside ? { inside: true } : {}) } };
}

/** Copy the round's proof files under the line's own data, so a later change to the originals does not alter the record. */
export function stageProofs(data: string, id: string, round: number, trial: Trial): Trial {
  const dir = join(data, "proofs", id);
  rmSync(dir, { recursive: true, force: true });
  const copy = (file: string | undefined, n: number, which: string): string | undefined => {
    if (!file || file === PROJECT_PREVIEW || /^(https:|build:)/.test(file)) return file;
    mkdirSync(dir, { recursive: true });
    const target = join(dir, `r${round}-${n}-${which}-${basename(file).replace(/[^A-Za-z0-9._-]/g, "-")}`);
    copyFileSync(file, target);
    return target;
  };
  return { ...trial, items: trial.items.map((item, index) => ({ ...item, proof: copy(item.proof, index + 1, "proof"), before: copy(item.before, index + 1, "before") })) };
}

const TEXT_LIMIT = 60;

/** The passages a change rewrites in text files: one per hunk, with the lines removed and the lines added. */
export async function changedPassages(top: string, baseRef: string, commit: string): Promise<{ file: string; before: string; after: string }[]> {
  const numstat = await gitOut(top, "diff", "--numstat", `${baseRef}...${commit}`);
  const text = numstat.split("\n").filter(Boolean).map((line) => line.split("\t"))
    .filter(([added, removed, file]) => added !== "-" && removed !== "-" && file && file !== "workshop.json" && file !== "assembly.json").map(([, , file]) => file);
  const passages: { file: string; before: string; after: string }[] = [];
  for (const file of text) {
    const diff = await gitOut(top, "diff", "--unified=0", `${baseRef}...${commit}`, "--", file);
    let current: { before: string[]; after: string[] } | null = null;
    const flush = () => {
      if (current && (current.before.length || current.after.length)) passages.push({ file, before: current.before.join("\n"), after: current.after.join("\n") });
      current = null;
    };
    for (const line of diff.split("\n")) {
      if (line.startsWith("@@")) { flush(); current = { before: [], after: [] }; continue; }
      if (!current || line.startsWith("---") || line.startsWith("+++")) continue;
      if (line.startsWith("-")) (current as { before: string[] }).before.push(line.slice(1));
      else if (line.startsWith("+")) (current as { after: string[] }).after.push(line.slice(1));
    }
    flush();
    if (passages.length >= TEXT_LIMIT) break;
  }
  return passages.slice(0, TEXT_LIMIT);
}

/** Every address the line published for a candidate: its build's links and its trial's proofs. */
export function publishedUrls(candidate: { checks?: { reportUrl?: string }; build?: { links?: { url: string }[] }; trial?: Trial }): string[] {
  return [
    ...(candidate.checks?.reportUrl ? [candidate.checks.reportUrl] : []),
    ...(candidate.build?.links ?? []).map((link) => link.url),
    ...(candidate.trial?.items ?? []).flatMap((item) => [item.proofUrl, item.beforeUrl]).filter((url): url is string => !!url),
  ];
}

/** "1=fails:the wheel scrolls the wrong way" and the like, from the command line. */
export function parseMark(text: string): Mark | null {
  const match = /^(\d+)=(works|fails)(?::([\s\S]*))?$/.exec(text.trim());
  if (!match) return null;
  return { item: Number(match[1]), verdict: match[2] as Verdict, ...(match[3]?.trim() ? { note: match[3].trim() } : {}) };
}

/** The owner's marks, written out for the agent with each item named. */
export function marksForAgent(trial: Trial | undefined, marks: Mark[]): string {
  if (!marks.length) return "";
  const text = trial ? FORM_TEXT[trial.form] : FORM_TEXT.run;
  const lines = marks.map((mark) => {
    const item = trial?.items[mark.item - 1];
    const name = item ? `${mark.item}. ${item.title}${item.passage ? "" : ` (expected: ${item.expect})`}` : `${mark.item}.`;
    return `- ${name}: ${mark.verdict === "works" ? text.works : text.fails}${mark.note ? ` — ${mark.note}` : ""}`;
  });
  const failing = marks.filter((mark) => mark.verdict === "fails").length;
  return `The owner went through the things to try (${failing} marked ${text.fails.toLowerCase()}):\n${lines.join("\n")}` +
    (failing ? `\n\nChange what is marked ${text.fails.toLowerCase()}; keep what is marked ${text.works.toLowerCase()} as it is.` : "");
}

/**
 * The trial from `assembly submit` flags: --form F, then --item "Title => what should happen" for each thing to try,
 * each followed by its own --proof and --before; --with REF for each joined candidate. Or --trial JSON (or @file).
 */
export function trialFromArgs(args: string[], readFile: (path: string) => string): TrialInput | { error: string } {
  const input: TrialInput = {};
  const items: TrialItemInput[] = [];
  for (let at = 0; at < args.length; at += 1) {
    const flag = args[at];
    const value = args[at + 1];
    if (!["--form", "--item", "--proof", "--before", "--with", "--trial", "--surface", "--native-marks"].includes(flag)) continue;
    if (value === undefined) return { error: `${flag} needs a value` };
    at += 1;
    if (flag === "--trial") {
      try {
        const given = JSON.parse(value.startsWith("@") ? readFile(value.slice(1)) : value) as TrialInput;
        Object.assign(input, given);
        items.push(...(given.items ?? []));
      } catch (error) {
        return { error: `--trial is not JSON: ${String((error as Error).message)}` };
      }
    } else if (flag === "--native-marks") {
      if (value !== "qt" && value !== "none") return {error:"--native-marks needs qt or none"};
      input.nativeMarks = value;
    } else if (flag === "--surface") {
      if (value !== "inside" && value !== "auto") return { error: "--surface needs inside or auto" };
      input.inside = value === "inside";
    } else if (flag === "--form") {
      if (!isForm(value)) return { error: `--form must be one of ${FORMS.join(", ")}` };
      input.form = value;
    } else if (flag === "--item") {
      const split = value.indexOf("=>");
      if (split < 0) return { error: `--item needs "what to try => what should happen"` };
      items.push({ title: value.slice(0, split).trim(), expect: value.slice(split + 2).trim() });
    } else if (flag === "--with") {
      input.with = [...(input.with ?? []), value];
    } else {
      const last = items.at(-1);
      if (!last) return { error: `${flag} belongs after the --item it shows` };
      last[flag === "--proof" ? "proof" : "before"] = value;
    }
  }
  if (items.length) input.items = items;
  return input;
}
