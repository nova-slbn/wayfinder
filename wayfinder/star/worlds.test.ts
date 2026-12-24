import { describe, expect, it } from "vitest";
import type { ProjectSetup } from "../../workshop/shared/contracts.ts";
import { focusRequest, policyInput, request, routesRpc, type Page, type Policy } from "../worlds/rpc";
import * as w from "./worlds-state";

it("displays reports without renaming the stored destination", () => {
  expect(w.routeLabel("Evidence")).toBe("reports");
  expect(w.routeLabel("Host")).toBe("host");
});

const project = (over: Partial<ProjectSetup> = {}): ProjectSetup => ({ id: "sleight", link: "https://entire.com/nova/sleight", running: false, confirmed: false, updatedAt: "2026-12-01T00:00:00Z", steps: [], ...over });
const step = (state: ProjectSetup["steps"][number]["state"], over: object = {}) => ({ label: "Branch protection", state, note: "Set on main.", ...over });
const row = (n: number, over: Partial<Page["rows"][number]> = {}): Page["rows"][number] => ({
  id: "trial-" + n, title: "Trial " + n, stage: "ready", revision: "abcdef0123456789", round: 2, branch: "b" + n, agent: "agent", updated: "2026-12-10T09:00:00Z", remote: "entire",
  dependency: "", pin: String(n).padStart(64, "0"), archivePin: String(n).padStart(64, "a"), signals: "", dependents: "", archived: false, eligible: true, stale: false, ...over,
});
const page = (over: Partial<Page> = {}): Page => ({ total: 30, rows: [row(1), row(2)], offset: 12, map: false, ...over });

describe("setting up a world", () => {
  it("sends only what the form says, and nothing a hidden field still holds", () => {
    expect(w.onboarding({ ...w.blankSetup, link: " https://entire.com/nova/sleight " })).toEqual({ link: " https://entire.com/nova/sleight ", destinations: undefined, inside: false, preview: undefined, check: undefined, copyToEntire: undefined, mirror: true });
    const hidden = { ...w.blankSetup, link: "https://entire.com/x/y", destinations: ["host" as const], preview: "trial.html", copy: true, entire: "copy", check: " npm test " };
    expect(w.onboarding(hidden)).toEqual({ link: hidden.link, destinations: ["host"], inside: false, preview: undefined, check: "npm test", copyToEntire: undefined, mirror: true });
    const full = { ...hidden, link: "git@github.com:nova/sleight.git", destinations: ["workshop" as const, "host" as const], entire: " sleight " };
    expect(w.onboarding(full)).toEqual({ link: full.link, destinations: ["workshop", "host"], inside: true, preview: "trial.html", check: "npm test", copyToEntire: "sleight", mirror: true });
    expect(w.onboarding({ ...w.blankSetup, link: "https://entire.com/nova/miraeproof-app" }).mirror).toBeUndefined();
    expect(w.onboarding({ ...w.blankSetup, link: "https://github.com/a/b" }).mirror).toBeUndefined();
    expect(w.onboarding({ ...w.blankSetup, link: "https://entire.com/nova/sleight", mirror: false }).mirror).toBe(false);
  });
  it("asks for a link, and for a destination when a GitHub repository is copied", () => {
    expect(w.canSetUp(w.blankSetup)).toBe(false);
    expect(w.canSetUp({ ...w.blankSetup, link: "https://github.com/a/b", copy: true })).toBe(false);
    expect(w.canSetUp({ ...w.blankSetup, link: "https://github.com/a/b", copy: true, entire: "b" })).toBe(true);
    expect(w.canSetUp({ ...w.blankSetup, link: "https://entire.com/a/b", copy: true })).toBe(true);
  });
  it("forgets the copy choice when the link changes, and keeps or replaces the world's destinations", () => {
    expect(w.relink({ ...w.blankSetup, link: "a", copy: true, entire: "x", check: "t" }, "b")).toEqual({ ...w.blankSetup, link: "b", check: "t" });
    const own = w.keepSetting(w.blankSetup);
    expect(own.destinations).toEqual([]);
    expect(w.keepSetting(own).destinations).toBeUndefined();
    const host = w.toggleDestination(w.blankSetup, "host");
    expect(host.destinations).toEqual(["host"]);
    expect(w.toggleDestination(host, "host").destinations).toEqual([]);
  });
  it("retries with the world's own record", () => {
    const p = project({ destinations: ["android"], inside: false, preview: "p.html", checks: ["npm test", "other"], copyToEntire: "s", mirror: true });
    expect(w.again(p)).toEqual({ link: p.link, destinations: ["android"], inside: false, preview: "p.html", check: "npm test", copyToEntire: "s", mirror: true });
  });
  it("names a world's standing by what matters first", () => {
    expect(w.standing(project({ running: true, steps: [step("failed")] }))).toEqual({ word: "setting up…", tone: "busy" });
    expect(w.standing(project({ steps: [step("failed"), step("yours")] }))).toEqual({ word: "setup stopped", tone: "stopped" });
    expect(w.standing(project({ trialCheck: { id: "t", state: "failed", message: "" } })).word).toBe("trial needs setup");
    expect(w.standing(project({ trialCheck: { id: "t", state: "checking", message: "" } })).word).toBe("checking trial…");
    expect(w.standing(project({ steps: [step("later", { url: "https://example.invalid" })] })).word).toBe("waiting for setup review");
    expect(w.standing(project({ steps: [step("yours")] }))).toEqual({ word: "set up; 1 step left for you", tone: "yours" });
    expect(w.standing(project({ steps: [step("yours"), step("yours")] })).word).toBe("set up; 2 steps left for you");
    expect(w.standing(project({ confirmed: true, steps: [step("yours")] }))).toEqual({ word: "in workshop", tone: "fine" });
  });
  it("shows the steps that need reading, and offers each step only what it can do", () => {
    const p = project({ steps: [step("done"), step("yours"), step("failed"), step("later", { url: "u", label: "Review setup on GitHub" })] });
    expect(w.shownSteps(p, false).map((s) => s.state)).toEqual(["yours", "failed"]);
    expect(w.shownSteps(p, true)).toHaveLength(4);
    expect(w.stepLine(step("yours"))).toBe("Branch protection · yours: Set on main.");
    const coded = "The hook is missing. Setup stopped.\n\nInstall it.\n\nsetup-hook-missing";
    expect(w.stepLine(step("failed", { note: coded }))).toBe(coded);
    expect(w.stepRetry(p, p.steps[2])).toBe("retry setup");
    expect(w.stepRetry(p, p.steps[3])).toBe("check setup again");
    expect(w.stepRetry(p, p.steps[1])).toBe("");
    expect(w.stepRetry({ ...p, running: true }, p.steps[2])).toBe("");
    expect(w.reviewWord(p.steps[3])).toBe("review setup on github");
    expect(w.reviewWord(p.steps[2])).toBe("review setup on entire");
    expect(w.canConfirm(p)).toBe(false);
    expect(w.canConfirm(project({ steps: [step("yours")] }))).toBe(true);
    expect(w.canConfirm(project({ confirmed: true, steps: [step("yours")] }))).toBe(false);
    expect(w.canConfirm(project({ running: true, steps: [step("yours")] }))).toBe(false);
  });
  it("keeps the unanswered messages and their codes", () => {
    expect(w.SETUP_UNANSWERED.endsWith("\n\nsetup-request-unanswered")).toBe(true);
    expect(w.TRIAL_UNANSWERED.endsWith("\n\ntrial-setup-unanswered")).toBe(true);
  });
});

describe("trial history", () => {
  const q = w.firstPage("sleight");
  it("opens on the current trials and every request it builds is one the daemon accepts", () => {
    expect(q).toEqual({ project: "sleight", query: "", filter: "current", offset: 0 });
    const p = page();
    for (const ask of [q, w.searching(q, "note"), w.searching(q, "note", "archived"), w.turn(q, p, 1), w.turn({ ...q, offset: 12 }, p, -1), w.moving(q, [row(1).archivePin])]) expect(request.safeParse(ask).success).toBe(true);
  });
  it("starts a search or a filter from the first page and keeps the typed text", () => {
    expect(w.searching({ ...q, offset: 24 }, "note")).toEqual({ ...q, query: "note", offset: 0 });
    expect(w.searching({ ...q, offset: 24, query: "old" }, "note", "decided")).toEqual({ ...q, query: "note", filter: "decided", offset: 0 });
  });
  it("pages by twelve from where the daemon says the page is", () => {
    expect(w.PAGE).toBe(12);
    const p = page({ offset: 12, total: 30 });
    expect(w.turn(q, p, 1).offset).toBe(24);
    expect(w.turn(q, p, -1).offset).toBe(0);
    expect([w.hasPrevious(p), w.hasNext(p)]).toEqual([true, true]);
    expect([w.hasPrevious(page({ offset: 0 })), w.hasNext(page({ offset: 24, total: 30 })), w.hasNext(page({ offset: 12, total: 24 }))]).toEqual([false, false, false]);
    expect(w.range(p, q)).toBe("13–14 of 30");
    expect(w.range(page({ total: 0, rows: [], offset: 0 }), { ...q, query: "zz" })).toBe("No matches · zz");
  });
  it("selects by the row's archive pin, so a reordered page keeps the same trials chosen", () => {
    let pins = w.toggle([], row(2).archivePin);
    pins = w.toggle(pins, row(5).archivePin);
    expect(pins).toEqual([row(2).archivePin, row(5).archivePin]);
    expect(w.toggle(pins, row(2).archivePin)).toEqual([row(5).archivePin]);
    const reordered = [row(5), row(2), row(1)];
    expect(reordered.filter((r) => pins.includes(r.archivePin)).map((r) => r.id)).toEqual(["trial-5", "trial-2"]);
  });
  it("offers archive on live listings and restore only among the archived", () => {
    const archived = { ...q, filter: "archived" as const };
    expect(w.selectable(row(1), q)).toBe(true);
    expect(w.selectable(row(1, { eligible: false }), q)).toBe(false);
    expect(w.selectable(row(1, { archived: true }), q)).toBe(false);
    expect(w.selectable(row(1, { archived: true }), archived)).toBe(true);
    expect(w.selectable(row(1), archived)).toBe(false);
    expect(w.moveWord(q, ["a", "b"])).toBe("archive 2 in workshop");
    expect(w.moveWord(archived, ["a"])).toBe("restore 1 in workshop");
    expect(w.moving(q, ["a"]).change).toEqual({ archive: true, pins: ["a"] });
    expect(w.moving(archived, ["a"]).change).toEqual({ archive: false, pins: ["a"] });
  });
  it("never keeps a sent change to send again", () => {
    const asked = w.moving({ ...q, offset: 24 }, ["a"]);
    expect(w.settled(asked, page({ offset: 12 }))).toEqual({ ...q, offset: 12, change: undefined });
  });
  it("writes a row's facts as the record gives them", () => {
    expect(w.rowFact(row(1, { signals: "possibly stale", archived: true }))).toBe("ready · abcdef012345 · possibly stale · archived");
    expect(w.rowTrail(row(1, { dependents: "trial-3", dependency: "trial-0" }))).toBe("entire · b1 · 2026-12-10\nagent\nNeeded by trial-3\nAfter trial-0");
    expect(w.recordLines("sleight", ["a"])).toEqual(["a"]);
    expect(w.recordLines("sleight", [])[0]).toMatch(/world-record-read$/);
    expect(w.historyUnread("sleight")).toMatch(/Decisions are unchanged\.\nReload to check the archive\.\nworld-history-read$/);
  });
});

describe("sessions", () => {
  const pin = "0".repeat(64);
  it("offers the map review only where there is a map to review", () => {
    expect(w.tasksFor(undefined)).not.toContain("Review map");
    expect(w.tasksFor({ basis: "b", scope: "s", editable: true, stations: [] })).toContain("Review map");
  });
  it("builds requests the daemon accepts", () => {
    expect(focusRequest.safeParse(w.focusing("sleight", pin, "Continue", "inspect")).success).toBe(true);
    expect(w.focusing("sleight", pin, "Continue", "start", 2)).toEqual({ project: "sleight", pin, task: "Continue", action: "start", attempt: 2 });
  });
  it("offers one next step for each receipt", () => {
    expect(w.following({ state: "ready", attempt: 1 }, "Continue")).toEqual({ word: "start worktree and submit for review", action: "start", attempt: 1 });
    expect(w.following({ state: "ready" }, "Repair preview").word).toBe("start worktree and submit for review");
    expect(w.following({ state: "ready" }, "Outstanding work")).toEqual({ word: "start investigation", action: "start", attempt: undefined });
    expect(w.following({ state: "unavailable" }, "Continue")).toEqual({ word: "retry", action: "inspect", attempt: undefined });
    expect(w.following({ state: "started", attempt: 3 }, "Continue")).toEqual({ word: "refresh findings", action: "refresh", attempt: 3 });
    expect(w.following({ state: "unknown" }, "Continue").action).toBe("refresh");
    expect(w.another({ state: "started", attempt: 3 })).toBe(4);
    expect(w.another({ state: "started" })).toBe(1);
  });
  it("says a look that failed is unavailable and a launch that failed is unknown", () => {
    expect(w.lost("inspect").state).toBe("unavailable");
    expect(w.lost("start").state).toBe("unknown");
    expect(w.lost("refresh").state).toBe("unknown");
    expect(w.receiptText(w.lost("inspect"), "Continue", "sleight")).toMatch(/^Session unavailable\n.*sleight\.\n.*\nworld-session-unavailable$/);
    expect(w.receiptText(w.lost("start"), "Continue", "sleight")).toMatch(/^Session receipt missing\n.*sleight\.\n.*\nworld-session-unknown$/);
  });
  it("reads a receipt, leaving a map review's finding to the findings", () => {
    const r = { state: "started" as const, provider: "codex", agent: "agent-1", finding: "[]" };
    expect(w.receiptText(r, "Continue", "sleight")).toBe("codex\nagent-1\n[]");
    expect(w.receiptText(r, "Review map", "sleight")).toBe("codex\nagent-1");
  });
});

describe("map findings", () => {
  const review = { basis: "f".repeat(64), scope: "Submission map", editable: true, stations: [{ id: "intake", label: "Intake", method: "Reads the form." }] };
  const finding = { station: "intake", evidence: "form.ts:12 reads the query.", method: "Reads the query string." };
  it("reads a fenced list, an empty list, and prose as written", () => {
    expect(w.findingsIn("```json\n" + JSON.stringify([finding]) + "\n```")).toEqual({ list: [finding] });
    expect(w.findingsIn("[]")).toEqual({ list: [] });
    expect(w.findingsIn("The map looks right.")).toEqual({ raw: "The map looks right." });
    expect(w.findingsIn(JSON.stringify([{ ...finding, extra: 1 }]))).toHaveProperty("raw");
  });
  it("flags before it applies, and applies only on an editable map", () => {
    expect(w.findingStep(review, [], finding)).toBe("flag");
    expect(w.findingStep(review, [w.findingKey(finding)], finding)).toBe("apply");
    expect(w.findingStep({ ...review, editable: false }, [w.findingKey(finding)], finding)).toBe("flagged");
    expect(w.correcting("sleight", review, finding, false)).toEqual({ project: "sleight", basis: review.basis, finding, apply: false });
  });
  it("shows a known station with its explanation and an unknown one by its id", () => {
    expect(w.findingText(review, finding)).toBe("Intake · Reads the form.\nform.ts:12 reads the query.\nProposed · Reads the query string.");
    const other = { ...finding, station: "elsewhere" };
    expect(w.stationOf(review, other)).toBeUndefined();
    expect(w.findingText(review, other)).toBe("elsewhere · form.ts:12 reads the query.");
  });
  it("keeps the map messages", () => {
    expect(w.mapFact(page({ map: true, review }))).toBe("Submission map · revision status only · accuracy unverified");
    expect(w.mapFact(page({ map: true }))).toBe("Map · revision status only · accuracy unverified");
    expect(w.mapUnmade("sleight")).toMatch(/world-map-create$/);
    expect(w.mapUnchanged("sleight")).toMatch(/world-map-update$/);
  });
});

describe("destinations and permissions", () => {
  const policy: Policy = { version: "v7", conflict: false, refs: [], rules: [{ host: "GitHub", operation: "merge", rule: "inherit", allowed: false }, { host: "GitHub", operation: "read", rule: "allow", allowed: true }] };
  const [merge, read] = policy.rules;
  it("sends the destinations last confirmed with a save, so a conflict can be seen", () => {
    const known = { first: "Auto" as const, fallback: "Host" as const }, save = { first: "Browser" as const, fallback: "Host" as const };
    expect(w.routing("sleight")).toEqual({ project: "sleight", save: undefined, previous: undefined });
    expect(w.routing("sleight", known, save)).toEqual({ project: "sleight", save, previous: known });
    expect(routesRpc.input.safeParse(w.routing("sleight", known, save)).success).toBe(true);
  });
  it("holds a rule change as a pending edit pinned to the version it was read at", () => {
    expect(w.chooseRule(policy, "GitHub", merge, "allow")).toEqual({ host: "GitHub", operation: "merge", rule: "allow", version: "v7" });
    expect(policyInput.safeParse(w.policing("sleight", false, w.chooseRule(policy, "GitHub", merge, "deny"))).success).toBe(true);
  });
  it("withdraws the edit when the rule in force is chosen again", () => {
    expect(w.chooseRule(policy, "GitHub", merge, "inherit")).toBeUndefined();
    expect(w.chooseRule(policy, "GitHub", read, "allow")).toBeUndefined();
  });
  it("shows the pending rule on its own operation and the rule in force on the others", () => {
    const edit = w.chooseRule(policy, "GitHub", merge, "deny");
    expect(w.shownRule(edit, merge)).toBe("deny");
    expect(w.shownRule(edit, read)).toBe("allow");
    expect(w.shownRule(undefined, merge)).toBe("inherit");
  });
  it("names inherit as built-in among the defaults, and says what a save does", () => {
    const edit = w.chooseRule(policy, "GitHub", merge, "deny")!;
    expect([w.ruleWord(true, "inherit"), w.ruleWord(false, "inherit"), w.ruleWord(true, "deny")]).toEqual(["built-in", "inherit", "deny"]);
    expect([w.saveWord(false, edit), w.saveWord(true, edit)]).toEqual(["save deny", "set default · deny"]);
    expect(w.policing("sleight", true)).toEqual({ project: "sleight", global: true, edit: undefined });
  });
  it("states each operation and whether delivery may use it", () => {
    expect(w.rowFactOf(merge)).toBe("Merge · blocked");
    expect(w.rowFactOf(read)).toBe("Read / fetch · permitted");
    expect(w.policyUnread("sleight")).toMatch(/world-policy-read$/);
    expect(w.routesUnread("sleight")).toMatch(/world-route-read$/);
    expect(w.mirrorUnread("sleight")).toMatch(/world-mirror-read$/);
    expect(w.mirrorNote({ eligible: true, enabled: true, slug: "sleight", state: "ok", detail: "soundmap:5987503588" })).toBe("mirrored · soundmap:5987503588");
    expect(w.mirrorNote({ eligible: true, enabled: false, slug: "sleight", state: "off", detail: "Not mirrored" })).toBe("off");
    expect(w.mirrorNote({ eligible: false, enabled: false, state: "off", detail: "Not Entire" })).toBe("not eligible");
  });
});
