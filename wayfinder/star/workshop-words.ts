// What the workshop says about its cards, apart from any view: the groups,
// the ways a trial opens, the lines of a report. Pure, so it can be tested.
import { terms } from "../../shared/terms";
import type { Card, History } from "../../workshop/shared/contracts.ts";
import { destinationLabels, type Destination as Place } from "../../workshop/shared/destinations.ts";
import { intentLabels, type LaterNote } from "../../workshop/shared/feedback.ts";
import { order, type Choice, type Preference } from "../worlds/rpc";

export const SECTIONS = [terms.trials, terms.memos, terms.versions, terms.worlds] as const;
export type Section = (typeof SECTIONS)[number];

export function groups(cards: readonly Card[]) {
  return {
    waiting: cards.filter((c) => c.attention === "waiting"),
    running: cards.filter((c) => c.attention === "running"),
    decided: cards.filter((c) => c.attention === "decided"),
  };
}
/** The card in view: the one asked for, else the first that waits, else the first. */
export const pick = (cards: readonly Card[], chosen?: string) =>
  cards.find((c) => c.id === chosen) ?? cards.find((c) => c.attention === "waiting") ?? cards[0];
export function headline(cards?: readonly Card[]) {
  if (!cards) return "";
  const n = groups(cards).waiting.length;
  return n ? n + (n === 1 ? " trial ready" : " trials ready") : "nothing waiting";
}
export function ago(iso: string, now = Date.now()) {
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return minutes + " min ago";
  if (minutes < 60 * 24) return Math.round(minutes / 60) + " h ago";
  return Math.round(minutes / 1440) + " d ago";
}
export const trialName = (trial: { project: string; round: number }) => trial.project + " · round " + trial.round;
export function facts(card: Card, now?: number) {
  return [card.buildName, ago(card.updatedAt, now)].filter(Boolean).join(" · ");
}
export const noteShown = (card: Card) => (card.note && card.note.toLowerCase() !== card.stageLabel.toLowerCase() ? card.note : "");

export const acceptBlocked = (card: Card) => card.dependency?.state === "pending" || card.dependency?.state === "diverged";
export function dependencyLine(d: NonNullable<Card["dependency"]>) {
  const r = d.revision.slice(0, 7);
  return d.state === "pending" ? "Waiting for parent revision " + r : d.state === "diverged" ? "The parent changed after revision " + r : "Parent revision " + r + " awaits a base check";
}
export const joinedLine = (card: Card) =>
  card.trial?.joined.length ? "Accepted together with " + card.trial.joined.map((o) => `${o.title} (${o.id}, ${o.stage})`).join("; ") + "." : "";

/** "reversetrainer-live-quiz-recording-60534f7.mp4" reads as "Reversetrainer live quiz recording". */
export function shortName(url: string) {
  const file = decodeURIComponent(url.split("?")[0].split("/").pop() ?? url);
  const words = file.replace(/\.[A-Za-z0-9]+$/, "").replace(/[-_.]+[0-9a-f]{7,40}$/i, "").replace(/[-_.]+/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : file;
}
type Link = Card["links"][number];
export type Report = { name: string; label: string; url: string; media: "image" | "video" | "text"; kind: string; detail?: string };
export const kindWord = (media: Report["media"]) => (media === "video" ? "video" : media === "text" ? "text" : "picture");
const APK = /\.apk(?:$|[?#])/i;
/** The run log first, then every link the card can show in place. */
export function reports(card: Card): Report[] {
  const list: Report[] = [];
  const check = card.checkEvidence;
  if (check) {
    // The whole commit is in the evidence fold; a name this long would not fit a leaf.
    const name = `Workshop checks ${check.ok ? "passed" : "failed"} · ${card.commit.slice(0, 12)}`;
    list.push({
      name,
      label: name,
      url: check.url,
      media: "text",
      kind: check.commandsChanged ? "commands changed" : "run log",
      detail: "Workshop captured the commands, output and exit statuses. The submitted revision supplies the code and tests those commands exercise.",
    });
  }
  for (const link of card.links) if (link.media) list.push({ name: shortName(link.url), label: link.label, url: link.url, media: link.media, kind: kindWord(link.media) });
  return list;
}
/** Links that only open elsewhere. A live proof is on the floor already, so it is not offered twice. */
export const outside = (card: Card): { word: string; url: string }[] =>
  card.links
    .filter((l: Link) => !l.media && !card.trial?.items.some((i) => i.proof?.live && i.proof.url === l.url))
    .map((l) => ({ word: l.open ? "open: " + l.label : APK.test(l.url) ? "download apk" : "download: " + l.label, url: l.url }));
/** What the evidence fold holds, in reading order. */
export function evidence(card: Card): { fact: string[]; text: string[]; quiet: string[] } {
  return {
    fact: [[card.branch, card.commit, "round " + card.round].join(" · "), card.sameRevision ? "Same revision as last round" : card.previousRevision ? "Replaces " + card.previousRevision.slice(0, 7) : ""].filter(Boolean),
    text: [card.summary, card.review ?? "", ...card.findings].filter(Boolean),
    quiet: [card.detail ?? "", card.build ?? ""].filter(Boolean),
  };
}

export type Way = { id: Choice | "Window" | "Install"; word: string };
const apk = (card: Card) => card.links.find((l) => l.open && APK.test(l.url));
export const apkUrl = (card: Card) => apk(card)?.url;
const onHost = (card: Card) => card.launchable && !card.installPending && !card.setupOnly;
/** The ways this trial can be shown, in the project's preferred order, then the two that are not destinations. */
export function ways(card: Card, web: boolean, preference: Preference = { first: "Auto", fallback: "Auto" }, setupMessage = ""): Way[] {
  const words: Record<Choice, string> = {
    Auto: "",
    Workshop: "workshop preview",
    Browser: "browser preview",
    Host: setupMessage.endsWith("native-marks-required") ? "retry open on host" : "open on host",
    Android: "android download",
    Evidence: terms.reports,
  };
  const can: Choice[] = [];
  if (card.compactUrl && web) can.push("Workshop");
  if (card.compactUrl) can.push("Browser");
  if (onHost(card)) can.push("Host");
  if (apk(card)) can.push("Android");
  can.push("Evidence");
  const list: Way[] = order(preference, can).map((id) => ({ id, word: words[id] }));
  if (card.compactUrl && web) list.push({ id: "Window", word: "compact window" });
  if (card.launchable && !onHost(card)) list.push({ id: "Install", word: card.installPending ? "install accepted version" : "set up on host" });
  return list;
}
/** About how much of the strip a word takes, with the gap after it. Generous, so nothing is clipped. */
export const wordWidth = (word: string, gap = 16) => Math.ceil(word.length * 7.6) + gap;
/** The ways that stay on the floor's strip, in order, and the ones that wait behind "more". */
export function stripWays(list: Way[], room: number, most = 3): { shown: Way[]; more: Way[] } {
  const width = (ways: Way[]) => ways.reduce((sum, w) => sum + wordWidth(w.word), 0);
  if (list.length <= most && width(list) <= room) return { shown: list, more: [] };
  const shown: Way[] = [];
  let left = room - wordWidth("more");
  for (const way of list) {
    if (shown.length >= most || wordWidth(way.word) > left) break;
    left -= wordWidth(way.word);
    shown.push(way);
  }
  return { shown, more: list.slice(shown.length) };
}
export const launching = (card: Card, values: Record<string, string>) => ({ id: card.id, revision: card.revision, round: card.round, values });
export const windowing = (card: Card) => ({ id: card.id, revision: card.revision, round: card.round });
export const unavailable = (d: Place) =>
  destinationLabels[d] + " · " + (d === "android" ? "Device launch unavailable. An APK download is separate." : d === "workshop" ? "No live preview available for this round." : "No native launch available for this round.");

/** A saved trial mark is named by the time in its key. */
export const frameTime = (key: string) => key.slice(9, 11) + ":" + key.slice(11, 13) + ":" + key.slice(13, 15) + " UTC";
export function frameLine(card: Card, f: NonNullable<Card["nativeFrames"]>[number]) {
  const archived = f.revision !== card.revision || f.round !== card.round || !card.actions.includes("feedback");
  return { archived, line: `${frameTime(f.key)} · ${f.revision.slice(0, 7)} · round ${f.round}${archived ? " · archived" : ""}` };
}

export function historyEntry(item: History[number]) {
  const next = item.next;
  return {
    head: `${intentLabels[item.intent ?? "change"].toLowerCase()} · ${item.commit.slice(0, 7)} · round ${item.round}`,
    body: [item.text, ...item.marks.map((m) => `Item ${m.item} · ${m.verdict} ${m.note ?? ""}`.trim()), item.files ? `Attachments · ${item.files}` : ""].filter(Boolean).join("\n"),
    next: next ? { head: `next submission · ${next.commit.slice(0, 7)} · round ${next.round}`, summary: next.summary } : undefined,
    checks: next?.evidence ? `Checks · ${next.evidence.checks} · Review · ${next.evidence.review}` + (next.evidence.unverified ? `\nUnverified · ${next.evidence.unverified}` : "") : "",
  };
}
export const memoFacts = (n: LaterNote) => `${n.title} · ${n.revision.slice(0, 7)}`;
export const otherVersions = (deck: { current: string | null; versions: string[] }) => deck.versions.filter((v) => v !== deck.current);
export const outstandingLine = (item: { project: string; what: string; where: string }) => `${item.project} · ${item.where}: ${item.what}`;

export const SAID = {
  unanswered: ["Things that did not answer", "I kept your feedback draft.", "I could not confirm delivery of the selected material.", "Check the agent conversation before retrying.", "feedback-file-read"].join("\n\n"),
  history: ["Things that did not answer", "I left the trial as it was.", "The feedback history did not arrive.", "Open Feedback history again.", "history-unavailable"].join("\n\n"),
  later: ["Things that did not answer", "I could not confirm which memos are saved.", "The host did not return the list.", "Reopen memos to check.", "later-unavailable"].join("\n\n"),
  recovery: ["Things that did not answer", "I could not confirm the receipt update.", "Check the receipt on this card before choosing the outcome again.", "feedback-recovery-unconfirmed"].join("\n\n"),
  nothingOutstanding: "Nothing outstanding: every branch beyond its base has a candidate, and no worktree has uncommitted work.",
  noMemos: "No memos yet.",
  noVersions: "Desktop versions appear here when filed.",
  noneWaiting: "No trials need a decision.",
  gone: "This trial is no longer in the workshop.",
  unread: (error: string) => "Things that did not answer\n\nI could not read the workshop trials. No decision was made.\n\n" + error + "\n\nReopen the workshop.\n\nwayfinder-line-read",
};

/** How far a report can be drawn in or out on the floor; 1 fits it. */
export const ZOOMS = [0.5, 0.75, 1, 1.5, 2, 3, 4, 6];
/** Text is drawn a few hundred lines to a block, so a long log does not become one enormous element. */
export function blocks(text: string, size = 200) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const made: string[] = [];
  for (let from = 0; from < lines.length; from += size) made.push(lines.slice(from, from + size).join("\n"));
  return made;
}
export function clock(seconds: number) {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
/** A message in the owner's shape: its paragraphs and the stable code on the last line. */
export function parts(message: string): { lines: string[]; code?: string } {
  const lines = message.split("\n\n").filter(Boolean);
  const last = lines[lines.length - 1] ?? "";
  return lines.length >= 2 && /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/.test(last) ? { lines: lines.slice(0, -1), code: last } : { lines };
}
