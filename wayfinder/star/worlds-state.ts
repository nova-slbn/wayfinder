// What a world's reading decides before anything is drawn: the setup
// request, a world's standing, history paging and selection, session
// receipts, map findings and the permission rule choice.
import type { ProjectSetup } from "../../workshop/shared/contracts.ts";
import type { Destination } from "../../workshop/shared/destinations.ts";
import { notice, splitNotice } from "../../workshop/shared/notice.ts";
import { terms } from "../../shared/terms";
import { mapReview } from "../worlds/map-review";
import { tasks, type Focus, type MirrorState, type Page, type Policy, type PolicyInput, type Preference, type Query, type Receipt } from "../worlds/rpc";

// ---- setup ---------------------------------------------------------------
export type Setup = { link: string; destinations?: Destination[]; preview: string; check: string; copy: boolean; entire: string; mirror?: boolean };
export const blankSetup: Setup = { link: "", preview: "", check: "", copy: false, entire: "" };
export const isGitHub = (link: string) => /^(?:https?:\/\/github\.com\/|git@github\.com:)/i.test(link.trim());
export const isEntireTarget = (s: Setup) => !!s.link.trim() && (!isGitHub(s.link) || s.copy);
export const isMiraeproof = (s: Setup) => /miraeproof/i.test(s.link);
export const mirrorEnabled = (s: Setup) => isEntireTarget(s) && !isMiraeproof(s) && (s.mirror ?? true);
export const inside = (s: Setup) => s.destinations?.includes("workshop") ?? false;
/** A changed link forgets the copy choice made for the earlier one. */
export const relink = (s: Setup, link: string): Setup => ({ ...s, link, copy: false, entire: "", mirror: undefined });
/** Undefined keeps the world's own setting; a list replaces it. */
export const keepSetting = (s: Setup): Setup => ({ ...s, destinations: s.destinations === undefined ? [] : undefined });
export const toggleDestination = (s: Setup, d: Destination): Setup => ({
  ...s,
  destinations: s.destinations?.includes(d) ? s.destinations.filter((v) => v !== d) : [...(s.destinations ?? []), d],
});
export const canSetUp = (s: Setup) => !!s.link.trim() && !(isGitHub(s.link) && s.copy && !s.entire.trim());
export const onboarding = (s: Setup) => ({
  link: s.link,
  destinations: s.destinations,
  inside: inside(s),
  preview: (inside(s) && s.preview.trim()) || undefined,
  check: s.check.trim() || undefined,
  copyToEntire: isGitHub(s.link) && s.copy ? s.entire.trim() : undefined,
  mirror: isEntireTarget(s) && !isMiraeproof(s) ? mirrorEnabled(s) : undefined,
});
/** Retrying sends what the world was set up with, never the open form. */
export const again = (p: ProjectSetup) => ({
  link: p.link,
  destinations: p.destinations,
  inside: p.inside,
  preview: p.preview,
  check: p.checks?.[0],
  copyToEntire: p.copyToEntire,
  mirror: p.mirror,
});
export const linkNote = (s: Setup) =>
  isGitHub(s.link)
    ? s.copy
      ? "Creates or uses a private Entire repository and configures its branch protection and hooks."
      : "Keep GitHub as origin. New setup files go on a branch for pull request review."
    : s.link.trim()
      ? "Entire setup configures session hooks, pushes setup files and sets branch protection."
      : "";
export const SETUP_UNANSWERED = notice("setup-request-unanswered", "I could not confirm whether setup started.", "The host did not return a setup result.", "Check the world in workshop before retrying setup.");
export const TRIAL_UNANSWERED = notice("trial-setup-unanswered", "I could not confirm the trial check.", "The host did not return a result.", "Check the world in workshop before retrying.");

export type Tone = "busy" | "stopped" | "yours" | "fine";
const stepsLeft = (p: ProjectSetup) => (p.confirmed ? 0 : p.steps.filter((s) => s.state === "yours").length);
const stopped = (p: ProjectSetup) => p.steps.some((s) => s.state === "failed");
const inReview = (p: ProjectSetup) => p.steps.some((s) => s.url);
/** One fact about a world, and the role its ink takes. */
export function standing(p: ProjectSetup): { word: string; tone: Tone } {
  const yours = stepsLeft(p);
  const tone: Tone = p.running ? "busy" : stopped(p) ? "stopped" : yours ? "yours" : "fine";
  const word = p.running
    ? "setting up…"
    : stopped(p)
      ? "setup stopped"
      : p.trialCheck?.state === "failed"
        ? "trial needs setup"
        : p.trialCheck?.state === "checking"
          ? "checking trial…"
          : inReview(p)
            ? "waiting for setup review"
            : yours
              ? `set up; ${yours} step${yours === 1 ? "" : "s"} left for you`
              : "in workshop";
  return { word, tone };
}
export const shownSteps = (p: ProjectSetup, all: boolean) => p.steps.filter((s) => all || s.state === "failed" || s.state === "yours");
export const stepLine = (s: ProjectSetup["steps"][number]) => (splitNotice(s.note).code ? s.note : `${s.label} · ${s.state}: ${s.note}`);
export const reviewWord = (s: ProjectSetup["steps"][number]) => (s.label === "Review setup on GitHub" ? "review setup on github" : "review setup on entire");
export const stepRetry = (p: ProjectSetup, s: ProjectSetup["steps"][number]) =>
  (s.state === "failed" || s.url) && !p.running ? (s.state === "failed" ? "retry setup" : "check setup again") : "";
export const canTest = (p: ProjectSetup) => !p.running;
export const canConfirm = (p: ProjectSetup) => !stopped(p) && !inReview(p) && !p.running && stepsLeft(p) > 0;

// ---- trial history -------------------------------------------------------
export const PAGE = 12;
export type Row = Page["rows"][number];
export const firstPage = (project: string): Query => ({ project, query: "", filter: "current", offset: 0 });
/** What the view holds once a page is confirmed: no change left to send again. */
export const settled = (asked: Query, page: Page): Query => ({ ...asked, change: undefined, offset: page.offset });
export const searching = (q: Query, text: string, filter = q.filter): Query => ({ ...q, filter, query: text, offset: 0 });
export const restoring = (q: Query) => q.filter === "archived";
/** A row can be chosen only for the move its listing offers. */
export const selectable = (row: Row, q: Query) => row.eligible && restoring(q) === row.archived;
/** Selection is by the row's archive pin, never by its place on the page. */
export const toggle = (pins: string[], pin: string) => (pins.includes(pin) ? pins.filter((p) => p !== pin) : [...pins, pin]);
export const moveWord = (q: Query, pins: string[]) => (restoring(q) ? "restore " : "archive ") + pins.length + " in workshop";
export const moving = (q: Query, pins: string[]): Query => ({ ...q, change: { archive: !restoring(q), pins } });
export const hasPrevious = (page: Page) => page.offset > 0;
export const hasNext = (page: Page) => page.offset + PAGE < page.total;
export const turn = (q: Query, page: Page, by: 1 | -1): Query => ({ ...q, offset: page.offset + by * PAGE });
export const range = (page: Page, q: Query) =>
  (page.total ? page.offset + 1 + "–" + (page.offset + page.rows.length) + " of " + page.total : "No matches") + (q.query ? " · " + q.query : "");
export const rowFact = (r: Row) => `${r.stage} · ${r.revision.slice(0, 12)}` + (r.signals ? " · " + r.signals : "") + (r.archived ? " · archived" : "");
export const rowTrail = (r: Row) =>
  `${r.remote} · ${r.branch} · ${r.updated.slice(0, 10)}\n${r.agent}` + (r.dependents ? "\nNeeded by " + r.dependents : "") + (r.dependency ? "\nAfter " + r.dependency : "");
export const historyUnread = (project: string) =>
  `Trial history · request unconfirmed\nI couldn't verify the listing for ${project}. Decisions are unchanged.\nReload to check the archive.\nworld-history-read`;
export const recordUnread = (project: string) => `Trial record unavailable\nI couldn't verify this revision in ${project}.\nSearch again to refresh the listing.\nworld-record-read`;
export const recordLines = (project: string, lines: string[]) => (lines.length ? lines : [recordUnread(project)]);

// ---- sessions ------------------------------------------------------------
export type Task = Focus["task"];
export const tasksFor = (review: Page["review"]) => tasks.filter((t) => t !== "Review map" || review);
/** When the daemon does not answer: a look found nothing, a launch is unknown. */
export const lost = (action: Focus["action"]): Receipt => ({ state: action === "inspect" ? "unavailable" : "unknown" });
export const focusing = (project: string, pin: string, task: Task, action: Focus["action"], attempt?: number): Focus => ({ project, pin, task, action, attempt });
export function receiptText(r: Receipt, task: Task, project: string) {
  if (r.state === "unavailable") return `Session unavailable\nI couldn't confirm the workspace or model for ${project}.\nCheck the trial and model before retrying.\nworld-session-unavailable`;
  if (r.state === "unknown") return `Session receipt missing\nI couldn't confirm the launch for ${project}.\nRefresh to look for the session.\nworld-session-unknown`;
  return [r.provider, r.agent, task === "Review map" ? undefined : r.finding].filter(Boolean).join("\n");
}
/** The one step a receipt offers next. */
export function following(r: Receipt, task: Task): { word: string; action: Focus["action"]; attempt?: number } {
  if (r.state === "ready") return { word: task === "Continue" || task === "Repair preview" ? "start worktree and submit for review" : "start investigation", action: "start", attempt: r.attempt };
  if (r.state === "unavailable") return { word: "retry", action: "inspect", attempt: r.attempt };
  return { word: "refresh findings", action: "refresh", attempt: r.attempt };
}
export const another = (r: Receipt) => (r.attempt ?? 0) + 1;

// ---- map -----------------------------------------------------------------
export const mapFact = (page: Page) => (page.review?.scope ?? "Map") + " · revision status only · accuracy unverified";
export const mapUnmade = (project: string) => `Map unavailable\nI couldn't confirm a new map for ${project}.\nCheck the committed workshop.json and any existing map.\nworld-map-create`;
export const mapUnchanged = (project: string) => `Map review\nI couldn't confirm this update for ${project}.\nRefresh the map and check the journal.\nworld-map-update`;
export type Finding = ReturnType<typeof mapReview.parse>[number];
/** A review answer is a list of discrepancies, or prose to show as written. */
export function findingsIn(text: string): { raw: string } | { list: Finding[] } {
  try {
    return { list: mapReview.parse(JSON.parse(text.trim().replace(/^```(?:json)?/, "").replace(/```$/, ""))) };
  } catch {
    return { raw: text };
  }
}
type Review = NonNullable<Page["review"]>;
export const stationOf = (review: Review, f: Finding) => review.stations.find((s) => s.id === f.station);
export const findingText = (review: Review, f: Finding) => {
  const s = stationOf(review, f);
  return s ? s.label + " · " + s.method + "\n" + f.evidence + "\nProposed · " + f.method : f.station + " · " + f.evidence;
};
export const findingKey = (f: Finding) => JSON.stringify(f);
/** A finding is flagged first; only a flagged one on an editable map can be applied. */
export const findingStep = (review: Review, flagged: string[], f: Finding): "flag" | "apply" | "flagged" =>
  !flagged.includes(findingKey(f)) ? "flag" : review.editable ? "apply" : "flagged";
export const correcting = (project: string, review: Review, finding: Finding, apply: boolean) => ({ project, basis: review.basis, finding, apply });

// ---- destinations --------------------------------------------------------
export const routeLabel = (choice: Preference["first"]) => choice === "Evidence" ? terms.reports : choice.toLowerCase();
export const ROUTE_WORDS = { first: "preferred", fallback: "fallback" } as const;
export const routing = (project: string, known?: Preference, save?: Preference) => ({ project, save, previous: known });
export const routesUnread = (project: string) => `Destination settings\nI couldn't confirm the selection for ${project}.\nReload before choosing again.\nworld-route-read`;

// ---- permissions ---------------------------------------------------------
export const OPERATION_WORDS = {
  read: "Read / fetch",
  sync: "Pull / sync",
  push: "Development push",
  review: "Pull request / trail",
  merge: "Merge",
  delete: "Delete branch",
  force: "Force push",
} as const;
export const RULES = ["inherit", "allow", "deny"] as const;
export type Edit = NonNullable<PolicyInput["edit"]>;
type Rule = Policy["rules"][number];
/** Choosing the rule already in force withdraws the pending change. */
export const chooseRule = (policy: Policy, host: Edit["host"], row: Rule, rule: Edit["rule"]): Edit | undefined =>
  rule === row.rule ? undefined : { host, operation: row.operation, rule, version: policy.version };
export const shownRule = (edit: Edit | undefined, row: Rule) => (edit?.operation === row.operation ? edit.rule : row.rule);
export const ruleWord = (global: boolean, rule: Edit["rule"]) => (global && rule === "inherit" ? "built-in" : rule);
export const saveWord = (global: boolean, edit: Edit) => (global ? "set default · " : "save ") + edit.rule;
export const rowFactOf = (row: Rule) => OPERATION_WORDS[row.operation] + " · " + (row.allowed ? "permitted" : "blocked");
export const policing = (project: string, global: boolean, edit?: Edit): PolicyInput => ({ project, global, edit });
export const policyUnread = (project: string) => `Repository settings\nI couldn't confirm the rules for ${project}.\nRefresh before editing.\nworld-policy-read`;
export const POLICY_NOTE = "Wayfinder delivery only. Remote access and credentials unknown. Repository rules and owner approval still apply.";

// ---- github mirror -------------------------------------------------------
export const mirrorNote = (m?: MirrorState) =>
  !m ? "" : !m.eligible ? "not eligible" : !m.enabled ? "off" : m.state === "ok" ? "mirrored · " + m.detail : m.state + " · " + m.detail;
export const mirrorUnread = (project: string) => `GitHub mirror\nI couldn't confirm the mirror status for ${project}.\nReload before changing it.\nworld-mirror-read`;
