// The workshop point: trials waiting for a verdict. The leaf carries the
// reading, the floor carries the proof, and the draft outlives both.
import { terms } from "../../shared/terms";
import React, { createElement, useEffect, useRef, useState } from "react";
import { Platform, Pressable, Text, View, useWindowDimensions } from "react-native";
import { openExternalUrl, useRpc } from "@getpaseo/plugin/client";
import { TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { stacked } from "./geometry";
import { actRpc, compactWindowRpc, launchRpc, listRpc, liveRpc, markupRpc, settleFeedbackRpc, type Card } from "../../workshop/shared/contracts.ts";
import { intents, intentLabels } from "../../workshop/shared/feedback.ts";
import type { MarkupTarget } from "../../workshop/shared/markup.ts";
import { routesRpc, type Preference } from "../worlds/rpc";
import { annotate, ask, asksTwice, attach, canJudge, canKeep, canSend, carry, current, decision, delivery, detach, include, judge, keeping, prune, receipt, savedBatch, sendable, sendWord, settlement, verdictWords, word, written, type Draft } from "./review";
import { readProof } from "./proof";
import { ink, type } from "./ink";
import type { Destination } from "./shell";
import { SAID, SECTIONS, ZOOMS, acceptBlocked, apkUrl, dependencyLine, evidence, trialName, facts, frameLine, frameTime, groups, headline, joinedLine, launching, noteShown, outside, pick, reports, stripWays, unavailable, ways, wordWidth, windowing, type Report, type Section, type Way } from "./workshop-words";
import { FIELD, projectHead, trialGap, L, Name, Row, room as reserve, Said, Still, Unsent, Verb, body, fact, head, written as writing } from "./workshop-parts";
import { SavedMark, Shown } from "./workshop-media";
import { Files, encode } from "./workshop-files";
import { Foot, Memos, Sent, Versions } from "./workshop-shelf";
import { Worlds, type Surface } from "./worlds";
import { MarkActions } from "./marks";
import { offerPicture } from "./marks-pictures";
import { NOT_CAPTURED, captureRequest, session, type Session, type Tool } from "./workshop-markup";
import { MarkFloor, MarkPanel, snapshot } from "./workshop-marking";
import { QUIET as STILL, finish, heard, type Adjust, type Pin, type Step } from "./workshop-adjust";
import { AdjustPanel, AdjustVerbs, Arrive, Cover, More } from "./workshop-adjusting";
import { Framed } from "./kit";

type Listing = { cards: Card[]; decks: { command: string; current: string | null; versions: string[] }[]; projects: { id: string }[] };
type Outcome = { ok: boolean; message: string };
type Setup = { message: string; inputs: { name: string; label: string; secret?: boolean }[]; values: Record<string, string>; preparing: boolean };
/** What the floor holds instead of the proof of the item in view. */
type Floor = { report: Report } | { frame: NonNullable<Card["nativeFrames"]>[number] } | { edit: MarkupTarget; tool?: Tool; pin?: Pin };
type ProofFrame = { contentWindow?: { postMessage(message: unknown, origin: string): void } | null; focus?(): void };
type Told = { source: unknown; data: Record<string, unknown> | null };
type Listening = { addEventListener?(name: "message", f: (e: Told) => void): void; removeEventListener?(name: "message", f: (e: Told) => void): void };
const drafts = new Map<string, Draft>();
const LABELS: Record<string, string> = {
  resolve: "send conflict to agent",
  repair: "repair submission",
  accept: "accept change",
  file: "retry filing",
  cleared: "i removed it",
  reject: "reject",
  rebuild: "build again",
  retry: "run again",
};
const QUIET: Setup = { message: "", inputs: [], values: {}, preparing: false };
const DARK = "#0f151b";

function Proof({ target, shown, name, onFrames, at }: { target: MarkupTarget; shown: boolean; name: string; onFrames(frames: string[]): void; at(frame: ProofFrame | null): void }) {
  const ask = useRpc(liveRpc);
  const [state, set] = useState<{ document?: string; message?: string }>({});
  const frame = useRef<ProofFrame | null>(null);
  useEffect(() => {
    let wanted = true;
    // The frames already marked on this proof come with its opening answer.
    const opening: typeof ask = async (request) => {
      const answer = await ask(request);
      if (wanted && request.action === "open" && answer.ok) onFrames(answer.frames ?? (answer.frame ? [answer.frame] : []));
      return answer;
    };
    readProof(opening, target, () => wanted).then(
      (r) => r && wanted && set(r.ok ? { document: r.document } : { message: r.message }),
      () => wanted && set({ message: "" }),
    );
    return () => {
      wanted = false;
    };
  }, [target.id, target.revision, target.round, target.item, target.side]);
  const running = !!state.document && Platform.OS === "web";
  // While it is on the floor, the proof can hand a picture of itself to a mark.
  useEffect(() => {
    if (!shown || !running) return;
    return offerPicture({ name, take: async () => "data:image/png;base64," + (await snapshot(frame.current)).png });
  }, [shown, running, name]);
  return (
    <View style={{ display: shown ? "flex" : "none", flex: 1, backgroundColor: DARK }}>
      {state.document && Platform.OS === "web"
        ? createElement("iframe", { ref: (node: ProofFrame | null) => ((frame.current = node), at(node)), title: "Live proof", sandbox: "allow-scripts", referrerPolicy: "no-referrer", srcDoc: state.document, style: { width: "100%", height: "100%", border: 0, background: DARK } })
        : state.document
          ? // On a phone the proof runs in the host's own frame. Marking it there is not offered yet.
            <Framed html={state.document} title="Live proof" testID="wayfinder-proof" ground={DARK} otherwise={<Text selectable style={{ ...body, color: "#e9edff", padding: 16 }}>This proof did not open here.</Text>} />
          : state.message !== undefined && (
            <Text selectable style={{ ...body, color: "#e9edff", padding: 16 }}>
              {state.message || "This proof did not open here."}
            </Text>
          )}
    </View>
  );
}

export function useWorkshop({ active, surface, candidate }: { active: boolean; surface?: unknown; candidate?: string }): Destination {
  const list = useRpc(listRpc),
    act = useRpc(actRpc),
    markup = useRpc(markupRpc),
    settle = useRpc(settleFeedbackRpc),
    launch = useRpc(launchRpc),
    liveCall = useRpc(liveRpc),
    compactWindow = useRpc(compactWindowRpc),
    routes = useRpc(routesRpc),
    toast = useToast();
  const narrow = stacked(useWindowDimensions().width);
  const [listing, setListing] = useState<Listing>();
  const [unread, setUnread] = useState("");
  const [section, setSection] = useState<Section>("trials");
  const [chosen, choose] = useState(candidate);
  const [items, setItems] = useState<Record<string, number>>({});
  const [side, setSide] = useState<"proof" | "before">("proof");
  const [floor, setFloor] = useState<Floor>();
  const [zoomAt, setZoom] = useState(ZOOMS.indexOf(1));
  const [visited, visit] = useState<string[]>([]);
  const [confirm, setConfirm] = useState("");
  const [showDone, setShowDone] = useState(false);
  const [unfolded, unfold] = useState<Record<string, boolean>>({});
  const [setup, setSetup] = useState<Setup>(QUIET);
  const [settling, setSettling] = useState(false);
  const [recording, setRecording] = useState(false);
  const [preference, prefer] = useState<{ project: string; value: Preference }>();
  const [, redraw] = useState(0);
  const [marking, setMarking] = useState<Session>();
  const [marked, setMarked] = useState<Record<string, string[]>>({});
  const [capture, setCapture] = useState({ busy: false, message: "" });
  const [room, setRoom] = useState(0);
  const [adjusts, setAdjusts] = useState<Record<string, Adjust>>({});
  const [expanded, setExpanded] = useState(false);
  const adjustsNow = useRef<Record<string, Adjust>>({});
  const hearNow = useRef<(key: string, data: Record<string, unknown>) => void>(() => undefined);
  const proofFrames = useRef<Record<string, ProofFrame | null>>({});
  const keyNow = useRef("");
  const alive = useRef(true);
  const ticket = useRef(0);
  const refresh = async () => {
    const mine = ++ticket.current;
    try {
      const next = await list(chosen ? { candidate: chosen } : {});
      // A slower, older answer never replaces a newer one.
      if (!alive.current || mine !== ticket.current) return;
      prune(drafts, next.cards);
      if (active && !chosen) {
        const first = pick(next.cards);
        if (first) choose(first.id);
      }
      setListing(next);
      setUnread("");
    } catch (failure) {
      if (alive.current && mine === ticket.current) setUnread(String((failure as Error)?.message ?? failure));
    }
  };
  useEffect(() => {
    alive.current = true;
    void refresh();
    if (!active) return;
    const timer = setInterval(refresh, 4000);
    return () => {
      alive.current = false;
      clearInterval(timer);
    };
  }, [active, chosen]);
  useEffect(() => {
    if (candidate) choose(candidate), setSection("trials");
  }, [candidate]);
  const cards = listing?.cards;
  const card = cards && pick(cards, chosen);
  const trial = card?.trial?.items ?? [];
  const first = Math.max(0, trial.findIndex((i) => i.proof?.live));
  const at = card ? Math.min(items[card.id] ?? first, Math.max(0, trial.length - 1)) : 0;
  const item = trial[at];
  const link = item ? (side === "before" ? item.before : item.proof) : null;
  const key = card && item ? [card.id, card.revision, card.round, at, side].join(":") : "";
  useEffect(() => {
    setSide("proof");
    setFloor(undefined);
    setZoom(ZOOMS.indexOf(1));
    setConfirm("");
    setCapture({ busy: false, message: "" });
    setExpanded(false);
  }, [card?.id, at]);
  keyNow.current = key;
  /** Take one step in adjusting the proof with this key: keep what it leaves, and tell the proof what it asks. */
  const stepAt = (k: string, make: (state: Adjust) => Step) => {
    const before = adjustsNow.current[k] ?? STILL;
    const step = make(before);
    if (step.state !== before) setAdjusts((adjustsNow.current = { ...adjustsNow.current, [k]: step.state }));
    const frame = proofFrames.current[k];
    for (const command of step.send ?? []) frame?.contentWindow?.postMessage(command, "*");
    if (step.focus === "proof") frame?.focus?.();
    return step;
  };
  // Every proof that is open tells this one listener what happened inside it.
  useEffect(() => {
    const host = globalThis as unknown as Listening;
    if (Platform.OS !== "web" || !host.addEventListener) return;
    const hear = (e: Told) => {
      if (!e.data || typeof e.data.proofEvent !== "string") return;
      const from = Object.keys(proofFrames.current).find((k) => proofFrames.current[k]?.contentWindow === e.source);
      if (from) hearNow.current(from, e.data);
    };
    host.addEventListener("message", hear);
    return () => host.removeEventListener?.("message", hear);
  }, []);
  // A proof that leaves the floor stops waiting for a control to be chosen. Its changes stay in it.
  const proofShown = !!key && !floor;
  useEffect(() => {
    if (!proofShown) return;
    const k = key;
    return () => {
      const left = adjustsNow.current[k];
      if (left && (left.picking || left.picked || left.said)) stepAt(k, finish);
    };
  }, [key, proofShown]);
  // One frame is marked at a time. Leaving it writes its last words and ends it.
  const editing = floor && "edit" in floor ? floor : undefined;
  const editKey = editing ? JSON.stringify(editing.edit) : "";
  useEffect(() => {
    if (!editing) return setMarking(undefined);
    const next = session(editing.edit, markup, { tool: editing.tool, pin: editing.pin });
    setMarking(next);
    void next.load();
    return () => void next.end();
  }, [editKey]);
  const more = card ? isOpenFor(unfolded, card.id, "ways") : false;
  useEffect(() => {
    if (key && link?.live) visit((v) => (v.includes(key) ? v : [...v, key]));
  }, [key, link?.live]);
  useEffect(() => setSetup(QUIET), [card?.id, card?.revision, card?.stage, card?.round]);
  const project = card?.project;
  useEffect(() => {
    if (!active || !project || preference?.project === project) return;
    let live = true;
    routes({ project }).then(
      (r: { settings: Preference }) => live && prefer({ project, value: r.settings }),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [active, project]);
  const open = (id: string) => {
    choose(id);
    setSection("trials");
  };
  const surfaced = surface as Surface | undefined;
  const navigation = (surfaced as { navigation?: { openAgent(ref: { agentId: string }): void } } | undefined)?.navigation;
  const openAgent = navigation ? (agentId: string) => navigation.openAgent({ agentId }) : undefined;
  const isOpen = (name: string, otherwise = false) => isOpenFor(unfolded, card?.id, name, otherwise);
  const toggle = (name: string, otherwise = false) => unfold((u) => ({ ...u, [card?.id + ":" + name]: !(u[card?.id + ":" + name] ?? otherwise) }));

  const words = (
    <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 18 }}>
      {SECTIONS.map((s) => (
        <Verb key={s} label={s} strong={section === s} onPress={() => setSection(s)} />
      ))}
    </View>
  );
  const shelf = (content: React.ReactNode) => (
    <View>
      {words}
      {content}
      <Foot refresh={refresh} />
    </View>
  );
  const worlds = surfaced && (
    // Kept mounted, so what was typed or found there waits behind the other words.
    <View style={{ display: section === "worlds" ? "flex" : "none" }}>
      <Worlds surface={surfaced} active={active && section === "worlds"} openTrial={open} />
    </View>
  );
  const other = (
    <>
      {section === "memos" && <Memos open={open} />}
      {section === "versions" && <Versions decks={listing?.decks} refresh={refresh} />}
      {worlds}
    </>
  );
  const shelfFact = headline(cards);
  if (!card || !cards)
    return {
      fact: shelfFact,
      leaf: shelf(
        <>
          {section === "trials" &&
            (unread ? (
              <Text selectable style={{ ...body, color: L.open }}>{SAID.unread(unread)}</Text>
            ) : !listing ? (
              <Still says="Reading the trials" />
            ) : (
              <>
                {!!chosen && <Text style={{ ...body, color: L.quiet }}>{SAID.gone}</Text>}
                <Text style={head}>needs attention</Text>
                <Still says={SAID.noneWaiting} />
                {!listing.projects.length && <Verb label="add a world" tone={L.accent} onPress={() => setSection("worlds")} />}
              </>
            ))}
          {other}
        </>,
      ),
    };

  const { draft, earlier } = current(card, drafts.get(card.id));
  const editable = canJudge(card) && !earlier && !draft.sending;
  const keep = (next: Draft) => {
    drafts.set(card.id, next);
    redraw((n) => n + 1);
  };
  const send = async () => {
    if (!canSend(card, draft) || recording) return;
    keep({ ...draft, sending: true });
    let delivered = false;
    try {
      const attachments = await Promise.all((draft.files as File[]).map(encode));
      const result: Outcome = draft.captures.length ? await markup(savedBatch(card, draft, attachments)) : await act(delivery(card, draft, attachments));
      delivered = result.ok;
      toast.show(result.message, { variant: result.ok ? "success" : "warning" });
    } catch {
      toast.show(SAID.unanswered, { variant: "warning" });
    }
    if (delivered) drafts.delete(card.id);
    else drafts.set(card.id, { ...draft, sending: false });
    redraw((n) => n + 1);
    if (delivered) await refresh();
  };
  const later = async () => {
    if (!canKeep(draft) || recording) return;
    keep({ ...draft, sending: true });
    let kept = false;
    try {
      const result: Outcome = await act(keeping(card, draft));
      kept = result.ok;
      toast.show(result.message, { variant: result.ok ? "success" : "error" });
    } catch (failure) {
      toast.error(String((failure as Error)?.message ?? failure));
    }
    keep({ ...draft, sending: false, text: kept ? "" : draft.text });
    void refresh();
  };
  const decide = async (action: string) => {
    if (asksTwice(action) && confirm !== action) return setConfirm(action);
    setConfirm("");
    try {
      const result = await act(decision(card, action));
      toast.show(result.message, { variant: result.ok ? "success" : "warning" });
    } catch {
      toast.show(SAID.unanswered, { variant: "warning" });
    }
    await refresh();
  };
  const settleAs = async (outcome: "delivered" | "unsent") => {
    const request = settlement(card, outcome);
    if (settling || !request) return;
    setSettling(true);
    try {
      const result: Outcome = await settle(request);
      toast.show(result.message, { variant: result.ok ? "success" : "error" });
      await refresh();
    } catch {
      toast.show(SAID.recovery, { variant: "warning" });
    } finally {
      if (alive.current) setSettling(false);
    }
  };
  const start = async (compact = false) => {
    if (setup.preparing) return;
    const basis = [card.id, card.revision, card.round].join(":");
    // An answer for a trial that has since moved on is not shown on the new one.
    const mine = (next: (s: Setup) => Setup) => setSetup((s) => (basisNow.current === basis ? next(s) : s));
    setSetup((s) => ({ ...s, preparing: true, message: "Preparing build…" }));
    try {
      if (compact) {
        const result: Outcome = await compactWindow(windowing(card));
        return mine((s) => ({ ...s, message: result.message }));
      }
      const result: Outcome & { requiredInputs?: Setup["inputs"] } = await launch(launching(card, setup.values));
      mine((s) => ({ ...s, inputs: result.requiredInputs ?? [], message: result.message, values: result.ok ? {} : s.values }));
    } catch (failure) {
      mine((s) => ({ ...s, message: String((failure as Error)?.message ?? failure) }));
    } finally {
      mine((s) => ({ ...s, preparing: false }));
    }
  };
  basisNow.current = [card.id, card.revision, card.round].join(":");
  const go = (way: Way["id"]) => {
    if (way === "Workshop") {
      setFloor(undefined);
      setSide("proof");
      setItems((m) => ({ ...m, [card.id]: first }));
    } else if (way === "Browser") void openExternalUrl(card.compactUrl!);
    else if (way === "Android") void openExternalUrl(apkUrl(card)!);
    else if (way === "Evidence") toggle("evidence", card.tone === "warn");
    else void start(way === "Window");
  };

  /** Take a frame of the running proof and open it for marking. A place the proof pointed at becomes the first pin. */
  const markProof = async (tool: Tool, pin?: Pin) => {
    const basis = key;
    if (capture.busy || !basis) return;
    const target: MarkupTarget = { id: card.id, revision: card.revision, round: card.round, item: at + 1, side };
    setCapture({ busy: true, message: "" });
    const stopped = (message: string) => alive.current && keyNow.current === basis && setCapture({ busy: false, message });
    try {
      const result = await liveCall(captureRequest(target, marked[basis] ?? [], await snapshot(proofFrames.current[basis])));
      // An answer for a proof no longer in view opens nothing.
      if (!alive.current || keyNow.current !== basis) return;
      if (!result.ok || !result.frame) return stopped(result.message);
      const frame = result.frame;
      setMarked((m) => ({ ...m, [basis]: result.frames ?? [frame] }));
      setCapture({ busy: false, message: "" });
      setZoom(ZOOMS.indexOf(1));
      setFloor({ edit: { ...target, frame }, tool, pin });
    } catch (failure) {
      const said = String((failure as Error)?.message ?? "");
      stopped(said.endsWith("live-preview-unavailable") ? said : NOT_CAPTURED);
    }
  };
  const adjust = adjusts[key] ?? STILL;
  const tune = (make: (state: Adjust) => Step) => void stepAt(key, make);
  hearNow.current = (k, data) => {
    if (!alive.current) return;
    // Escape pressed inside the proof is heard there, not here.
    if (data.proofEvent === "exit") setExpanded(false);
    const step = stepAt(k, (state) => heard(state, data, editable));
    if (step.pin && k === keyNow.current) void markProof("pin", step.pin);
  };
  const says = verdictWords(card.trial);
  const mark = draft.marks[at + 1];
  const prior = card.lastFeedback;
  const tone = (c: Card) => (c.tone === "ready" || c.tone === "done" ? L.works : c.tone === "warn" ? L.open : L.quiet);
  const pending = receipt(card);
  const note = noteShown(card);
  const proofs = reports(card);
  const links = outside(card);
  const shown = evidence(card);
  const frames = card.nativeFrames ?? [];
  const onFloor = (r: Report) => !!floor && "report" in floor && floor.report.url === r.url;
  const zoom = ZOOMS[zoomAt];
  // The strip keeps the ways used most; the rest unfold in the leaf under "more".
  const taken = !!floor;
  const width = room || (narrow ? 320 : 480);
  const split = stripWays(ways(card, Platform.OS === "web", preference && preference.project === card.project ? preference.value : undefined, setup.message), taken ? 0 : narrow ? width - MARKS : width - wordWidth("shown in"), narrow ? 1 : 3);
  // Evidence has its own fold lower in the leaf.
  const behind = split.more.filter((w) => w.id !== "Evidence");
  const way = (w: Way, onFloor: boolean) => (
    <Verb key={w.id} floor={onFloor} label={w.word} strong={w.id === "Workshop" ? !floor && side === "proof" && !!link?.live : w.id === "Evidence" && isOpen("evidence", card.tone === "warn")} disabled={setup.preparing && w.id !== "Evidence" && w.id !== "Workshop"} onPress={() => go(w.id)} />
  );

  const destination = card.project + " · " + card.revision.slice(0, 7);
  const trialHeading = (
    <View>
      <Text style={projectHead}>{trialName(card)}</Text>
      <Text accessibilityRole="header" style={{ ...type.name, fontSize: 20, lineHeight: 24, color: L.text }}>{card.title}</Text>
      <Row gap={10}>
        <Text style={{ ...fact, color: tone(card) }}>{card.stageLabel.toLowerCase()}</Text>
        <Text style={fact}>{facts(card)}</Text>
      </Row>
    </View>
  );
  const reading = (
    <View>
      {trialHeading}
      {!!card.summary && <Text style={{ ...body, color: L.quiet, marginTop: 4 }}>{card.summary}</Text>}
      {!!card.gaps?.length && (
        <>
          <Text style={{ ...head, color: L.open }}>open questions</Text>
          <Text selectable style={body}>{card.gaps.join("\n")}</Text>
        </>
      )}
      {!!note && (
        <Said text={note}>{card.githubReview && <Verb label="open pull request on github" onPress={() => void openExternalUrl(card.githubReview!)} />}</Said>
      )}
      {pending && (
        <Said text={pending}>
          <Row>
            {openAgent && <Verb label="open agent session" name="open the agent session that should hold the feedback" onPress={() => openAgent(card.pendingFeedback!.agentId)} />}
            <Verb label="found in conversation" disabled={settling} onPress={() => void settleAs("delivered")} />
            <Verb label="confirmed unsent" disabled={settling} onPress={() => void settleAs("unsent")} />
          </Row>
        </Said>
      )}
      {prior && (
        <>
          <Text style={head}>{"your feedback · round " + prior.round}</Text>
          {!!prior.text && <Text selectable style={body}>{prior.text}</Text>}
          {prior.marks.map((m) => (
            <Text key={m.item} style={fact}>
              {[trial[m.item - 1]?.title ?? "item " + m.item, word(m.verdict, says), m.note].filter(Boolean).join(" · ")}
            </Text>
          ))}
        </>
      )}
      {canJudge(card) && earlier && !earlier.sending && (
        <>
          <Text style={head}>{"written for round " + earlier.round}</Text>
          <Text style={fact}>{["unsent feedback", earlier.captures.length + " saved marks", earlier.files.length + " files"].join(" · ")}</Text>
          <Text selectable style={body}>{[earlier.text, ...Object.values(earlier.marks).map((m) => [trial[m.item - 1]?.title ?? "item " + m.item, word(m.verdict, says), m.note].filter(Boolean).join(" · "))].filter(Boolean).join("\n")}</Text>
          <Text style={{ ...body, color: L.quiet }}>This draft belongs to an earlier version of the trial.</Text>
          <Verb label="use the current trial" tone={L.accent} onPress={() => keep(carry(card, earlier))} />
        </>
      )}
      {!!card.trial && !trial.length && !!card.trial.intro && <Text selectable style={{ ...body, marginTop: 8 }}>{card.trial.intro}</Text>}
      {!!joinedLine(card) && <Text selectable style={{ ...body, color: L.quiet, marginTop: 8 }}>{joinedLine(card)}</Text>}
      {trial.map((t, i) => {
        const verdict = draft.marks[i + 1]?.verdict;
        if (i !== at)
          return (
            <Pressable key={i} accessibilityRole="button" accessibilityLabel={t.title + (verdict ? ", " + word(verdict, says) : "")} onPress={() => setItems((m) => ({ ...m, [card.id]: i }))} style={{ flexDirection: "row", alignItems: "baseline", gap: 10, marginTop: i === at + 1 || i === 0 ? 14 : 2, minHeight: 30 }}>
              {({ pressed, hovered, focused }: { pressed: boolean; hovered?: boolean; focused?: boolean }) => (
                <>
                  <Name focused={focused} color={pressed ? L.accent : hovered ? "#ffffff" : L.text}>{t.title}</Name>
                  <Text style={{ ...fact, color: verdict === "works" ? L.works : L.open }}>{word(verdict, says)}</Text>
                </>
              )}
            </Pressable>
          );
        const outsideProof = [t.before && !t.before.live && !t.before.media ? { word: "open: before " + (i + 1), url: t.before.url } : null, t.proof && !t.proof.live && !t.proof.media ? { word: "open: " + (t.before ? "after " : "proof ") + (i + 1), url: t.proof.url } : null];
        return (
          <View key={i}>
            <Text style={head}>try this</Text>
            {!!t.passage?.before && (
              <Text selectable style={{ ...body, color: L.quiet }}>
                <Text style={fact}>{"was  "}</Text>
                {t.passage.before}
              </Text>
            )}
            <Text selectable style={body}>{t.passage ? t.passage.after || "(removed)" : t.expect}</Text>
            <View style={{ flexDirection: "row", alignItems: "baseline", gap: 10, marginTop: 8 }}>
              <Text accessibilityRole="header" style={{ ...type.name, fontSize: 22, lineHeight: 28, color: L.accent }}>{t.title}</Text>
              <Text style={fact}>{i + 1 + " of " + trial.length}</Text>
            </View>
            {(!!t.before || outsideProof.some(Boolean)) && (
              <Row>
                {t.before && (t.before.live || t.before.media) && <Verb label="before" strong={!floor && side === "before"} onPress={() => (setFloor(undefined), setSide("before"))} />}
                {t.before && (t.before.live || t.before.media) && <Verb label="after" strong={!floor && side === "proof"} onPress={() => (setFloor(undefined), setSide("proof"))} />}
                {outsideProof.map((o) => o && <Verb key={o.word} label={o.word} onPress={() => void openExternalUrl(o.url)} />)}
              </Row>
            )}
            {canJudge(card) && (
              <View style={{ flexDirection: "row", gap: 18 }}>
                <Verb label={says.works} strong={verdict === "works"} tone={L.works} disabled={!editable} onPress={() => keep(judge(draft, i + 1, "works"))} />
                <Verb label={says.fails} strong={verdict === "fails"} tone={L.open} disabled={!editable} onPress={() => keep(judge(draft, i + 1, "fails"))} />
              </View>
            )}
            {Platform.OS === "web" && !!link?.live && !floor && (
              <>
                {editable && (
                  <Row>
                    <Verb label={capture.busy ? "capturing…" : "mark on the proof"} disabled={capture.busy} onPress={() => (tune(finish), void markProof("pin"))} />
                    <Verb label="draw on the proof" disabled={capture.busy} onPress={() => (tune(finish), void markProof("draw"))} />
                    {(marked[key] ?? []).map((frame, n) => (
                      <Verb key={frame} label={"marked frame " + (n + 1)} onPress={() => (setZoom(ZOOMS.indexOf(1)), setFloor({ edit: { id: card.id, revision: card.revision, round: card.round, item: at + 1, side, frame } }))} />
                    ))}
                  </Row>
                )}
                <AdjustVerbs state={adjust} editable={editable} busy={capture.busy} act={tune} expand={() => setExpanded(true)} />
                <AdjustPanel key={key} state={adjust} act={tune} />
              </>
            )}
            {!!capture.message && <Said text={capture.message} />}
            {mark && (
              <TextInput
                value={mark.note ?? ""}
                editable={editable}
                multiline
                onChangeText={(text: string) => keep(annotate(draft, i + 1, text))}
                placeholder={mark.verdict === "fails" ? "What needs another look?" : "How did it work?"}
                placeholderTextColor={L.quiet}
                accessibilityLabel={"Note on " + t.title}
                style={writing}
              />
            )}
          </View>
        );
      })}
      {!!card.tryIt && <Text selectable style={{ ...body, marginTop: 10 }}>{card.tryIt}</Text>}
      {canJudge(card) && !earlier && (
        <>
          <Text style={head}>the whole trial · {trialName(card)}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 16 }}>
            {intents.map((k) => (
              <Verb key={k} label={intentLabels[k].toLowerCase()} strong={draft.intent === k} disabled={!editable || recording} onPress={() => keep({ ...draft, intent: k })} />
            ))}
          </View>
          <Files
            files={draft.files as File[]}
            busy={!editable}
            onRecording={setRecording}
            remove={(index) => keep(detach(draft, index))}
            add={(added) => {
              // Read the draft again: a recording or a paste can land after other edits.
              const now = current(card, drafts.get(card.id));
              if (now.earlier || now.draft.sending) return;
              const next = attach(now.draft, added);
              if (next.refused) toast.show(next.refused, { variant: "warning" });
              else keep(next.draft);
            }}
          >
            <TextInput
              value={draft.text}
              editable={editable}
              multiline
              onChangeText={(text: string) => keep({ ...draft, text })}
              placeholder={ask(draft)}
              placeholderTextColor={L.quiet}
              accessibilityLabel={"Feedback for revision " + card.revision.slice(0, 7) + ", " + trialName(card)}
              style={writing}
            />
          </Files>
          {sendable(card).map((f) => (
            <Verb key={f.key} label={(draft.captures.includes(f.key) ? "remove" : "include") + " saved mark · " + frameTime(f.key)} strong={draft.captures.includes(f.key)} disabled={!editable || recording} onPress={() => keep(include(card, draft, f.key))} />
          ))}
          {written(draft) && (
            <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", columnGap: 10 }}>
              <Unsent />
              <Verb label={draft.sending ? "sending…" : sendWord(draft, destination)} tone={L.accent} disabled={!canSend(card, draft) || recording} onPress={send} />
              {!!draft.text.trim() && <Verb label="save text to memos" disabled={!canKeep(draft) || recording} onPress={later} />}
            </View>
          )}
        </>
      )}
      <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 18, marginTop: 14 }}>
        {card.actions.filter((a) => a !== "feedback").map((a) => (
          <Verb key={a} label={(confirm === a ? "confirm " : "") + (LABELS[a] ?? a.toLowerCase())} tone={a === "accept" ? L.accent : L.text} strong={confirm === a} disabled={a === "accept" && (acceptBlocked(card) || draft.sending)} onPress={() => decide(a)} />
        ))}
        {!!confirm && <Verb label="cancel" onPress={() => setConfirm("")} />}
      </View>
      {!!card.acceptRefusal && <Said text={card.acceptRefusal} />}
      {card.dependency && (
        <>
          <Text selectable style={{ ...body, color: L.quiet, marginTop: 6 }}>{dependencyLine(card.dependency)}</Text>
          <Verb label="open parent trial" onPress={() => open(card.dependency!.id)} />
        </>
      )}
      {((more && !!behind.length) || !!setup.message || !!setup.inputs.length || !!card.unavailableDestinations?.length) && (
        <>
          <Arrive when={more && !!behind.length}>
            <Text style={head}>shown in</Text>
            {more && !!behind.length && <Row>{behind.map((w) => way(w, false))}</Row>}
          </Arrive>
          {card.unavailableDestinations?.map((d) => (
            <Text key={d} selectable style={{ ...body, color: L.quiet }}>{unavailable(d)}</Text>
          ))}
          {(!!setup.message || !!setup.inputs.length) && (
            <Said text={setup.message}>
              {setup.inputs.map((input) => (
                <View key={input.name}>
                  <Text style={{ ...fact, marginTop: 6 }}>{input.label}</Text>
                  <TextInput
                    value={setup.values[input.name] ?? ""}
                    accessibilityLabel={input.label}
                    secureTextEntry={input.secret}
                    autoCapitalize="none"
                    autoCorrect={false}
                    editable={!setup.preparing}
                    placeholder="…"
                    placeholderTextColor={L.quiet}
                    onChangeText={(value: string) => setSetup((s) => ({ ...s, values: { ...s.values, [input.name]: value } }))}
                    style={{ ...type.fact, fontSize: 14, color: L.text, minHeight: 30, ...FIELD }}
                  />
                </View>
              ))}
              {!!setup.inputs.length && <Verb label={setup.preparing ? "preparing…" : "continue setup"} tone={L.accent} disabled={setup.preparing} onPress={() => void start()} />}
            </Said>
          )}
        </>
      )}
      {(card.canCapture || !!frames.length) && (
        <>
          <Verb label="trial marks" strong={isOpen("frames")} expanded={isOpen("frames")} onPress={() => toggle("frames")} />
          {isOpen("frames") && !frames.length && <Text style={{ ...body, color: L.quiet }}>Choose Mark screen in the running trial. Saved frames appear here.</Text>}
          {isOpen("frames") &&
            frames.map((f) => {
              const line = frameLine(card, f);
              const on = !!floor && ("frame" in floor ? floor.frame.key === f.key && floor.frame.round === f.round && floor.frame.revision === f.revision : "edit" in floor && floor.edit.capture === f.key);
              // A mark of the trial in view can still be written on; an archived one is only read.
              const next: Floor = line.archived || !editable ? { frame: f } : { edit: { id: card.id, revision: f.revision, round: f.round, capture: f.key, item: 0, side: "proof" } };
              return <Verb key={[f.revision, f.round, f.key].join("/")} label={line.line} strong={on} onPress={() => (setZoom(ZOOMS.indexOf(1)), setFloor(on ? undefined : next))} />;
            })}
        </>
      )}
      {(!!proofs.length || !!links.length) && <Text style={head}>report files</Text>}
      {proofs.map((r) => {
        const unfoldedHere = isOpen("report:" + r.url);
        return (
          <View key={r.url}>
            <Pressable accessibilityRole="button" accessibilityLabel={(unfoldedHere ? "Hide " : "Show ") + r.name} accessibilityState={{ expanded: unfoldedHere }} aria-expanded={unfoldedHere} onPress={() => toggle("report:" + r.url)} style={{ flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", columnGap: 10, minHeight: 30 }}>
              {({ pressed, hovered, focused }: { pressed: boolean; hovered?: boolean; focused?: boolean }) => (
                <>
                  <Name focused={focused} color={unfoldedHere || pressed ? L.accent : hovered ? "#ffffff" : L.text}>{r.name}</Name>
                  <Text style={fact}>{r.kind}</Text>
                </>
              )}
            </Pressable>
            {unfoldedHere && (
              <View>
                {!!r.detail && <Text style={{ ...body, color: L.quiet }}>{r.detail}</Text>}
                {r.name !== r.label && <Text style={{ ...body, color: L.quiet }}>{r.label}</Text>}
                {!onFloor(r) && <Shown report={r} where="leaf" />}
                <Row>
                  <Verb label={onFloor(r) ? "back to the proof" : "show on the floor"} strong={onFloor(r)} onPress={() => (setZoom(ZOOMS.indexOf(1)), setFloor(onFloor(r) ? undefined : { report: r }))} />
                  <Verb label="download the original" onPress={() => void openExternalUrl(r.url)} />
                </Row>
              </View>
            )}
          </View>
        );
      })}
      {links.map((l) => (
        <Verb key={l.url} label={l.word} onPress={() => void openExternalUrl(l.url)} />
      ))}
      <Verb label={terms.reports} strong={isOpen("evidence", card.tone === "warn")} expanded={isOpen("evidence", card.tone === "warn")} onPress={() => toggle("evidence", card.tone === "warn")} />
      {isOpen("evidence", card.tone === "warn") && (
        <View>
          {shown.fact.map((line) => (
            <Text key={line} selectable style={fact}>{line}</Text>
          ))}
          {shown.text.map((line, i) => (
            <Text key={i} selectable style={body}>{line}</Text>
          ))}
          {shown.quiet.map((line, i) => (
            <Text key={i} selectable style={{ ...body, color: L.quiet }}>{line}</Text>
          ))}
        </View>
      )}
      {prior && <Sent card={card} openAgent={openAgent} />}
      {openAgent && <Verb label="open agent session" onPress={() => openAgent(card.agentId)} />}
    </View>
  );

  const session_ = marking && editing && JSON.stringify(marking.target) === editKey ? marking : undefined;
  const marks = session_ && (
    <View key={card.id} style={{ marginTop: 4 }}>
      {trialHeading}
      <MarkPanel key={editKey} session={session_} destination={destination} subject={editing!.edit.capture ? frameTime(editing!.edit.capture) : (item?.title ?? "")} close={() => setFloor(undefined)} />
    </View>
  );
  const g = groups(cards);
  const doneOpen = showDone || card.attention === "decided";
  const row = (c: Card, index: number) => (
    <View key={c.id} style={{ marginTop: index ? trialGap : 0 }}>
      {c.id === card.id ? (
        (marks ?? <View key={c.id} style={{ marginTop: 4 }}>{reading}</View>)
      ) : (
        <Pressable key={c.id} accessibilityRole="button" accessibilityLabel={"open trial " + c.title + ", " + c.stageLabel.toLowerCase() + ", " + trialName(c) + ", " + c.revision.slice(0, 7)} onPress={() => open(c.id)} style={{ minHeight: 30 }}>
          {({ pressed, hovered, focused }: { pressed: boolean; hovered?: boolean; focused?: boolean }) => (
            <>
              <Text style={projectHead}>{trialName(c)}</Text>
              <Name size={20} focused={focused} color={pressed ? L.accent : hovered ? "#ffffff" : L.text}>{c.title}</Name>
              <Text style={{ ...fact, color: tone(c) }}>{c.stageLabel.toLowerCase()}</Text>
              {!!drafts.get(c.id) && written(drafts.get(c.id)!) && <Unsent />}
            </>
          )}
        </Pressable>
      )}
    </View>
  );
  const trials = (
    <View>
      {!!unread && <Text selectable style={{ ...body, color: L.open }}>{SAID.unread(unread)}</Text>}
      {!!chosen && chosen !== card.id && <Text style={{ ...body, color: L.quiet }}>{SAID.gone}</Text>}
      <Text style={{ ...head, marginTop: 8 }}>needs attention</Text>
      {g.waiting.length ? g.waiting.map(row) : <Still says={SAID.noneWaiting} />}
      {!!g.running.length && <Text style={head}>in progress</Text>}
      {g.running.map(row)}
      {!!g.decided.length && (
        <Pressable accessibilityRole="button" accessibilityLabel={"decided (" + g.decided.length + ")"} accessibilityState={{ expanded: doneOpen }} aria-expanded={doneOpen} onPress={() => setShowDone(!doneOpen)} style={{ minHeight: 30, justifyContent: "flex-end" }}>
          {({ pressed, focused }: { pressed: boolean; focused?: boolean }) => (
            <View>
              <Text aria-hidden style={{ ...head, fontWeight: "800", opacity: 0 }}>{reserve("decided (" + g.decided.length + ")" + (doneOpen ? "" : " · folded"))}</Text>
              <Text style={{ ...head, position: "absolute", left: 0, bottom: 0, fontWeight: focused ? "800" : "600", color: pressed ? "#ffffff" : L.head }}>{"decided (" + g.decided.length + ")" + (doneOpen ? "" : " · folded")}</Text>
            </View>
          )}
        </Pressable>
      )}
      {doneOpen && g.decided.map(row)}
    </View>
  );

  const live = visited.filter((k) => k.startsWith(card.id + ":" + card.revision + ":" + card.round + ":"));
  const zoomable = !!floor || (!!link && !link.live && (link.media === "image" || link.media === "text"));
  const moreVerb = !!behind.length && <More on={more} show={(next) => unfold((u) => ({ ...u, [card.id + ":ways"]: next }))} />;
  const tools = (
    <>
      {!!floor && <Verb floor label={narrow ? "proof" : "back to the proof"} name="back to the proof" onPress={() => setFloor(undefined)} />}
      {zoomable && (
        <>
          <Verb floor label="−" name="Zoom out" disabled={zoomAt === 0} onPress={() => setZoom(Math.max(0, zoomAt - 1))} />
          <Verb floor label="+" name="Zoom in" disabled={zoomAt === ZOOMS.length - 1} onPress={() => setZoom(Math.min(ZOOMS.length - 1, zoomAt + 1))} />
          {zoom !== 1 && <Verb floor label="fit" onPress={() => setZoom(ZOOMS.indexOf(1))} />}
          {(!narrow || zoom !== 1) && <Text style={{ ...type.fact, fontSize: 11, color: ink.floor.quiet }}>{Math.round(zoom * 100) + "%"}</Text>}
        </>
      )}
      {surfaced && <MarkActions surface={surfaced} agentId={card.agentId} subject={[card.title, item?.title].filter(Boolean).join(" · ")} project={card.project} trial={{ id: card.id, revision: card.commit, round: card.round }} />}
    </>
  );
  const line = { flexDirection: "row" as const, alignItems: "center" as const, columnGap: narrow ? 12 : 16 };
  const measured = (e: { nativeEvent: { layout: { width: number } } }) => setRoom(Math.floor(e.nativeEvent.layout.width) - 8);
  const title = floor ? ("report" in floor ? floor.report.name : "frame" in floor ? "trial mark · " + frameTime(floor.frame.key) : "marks · " + (floor.edit.capture ? frameTime(floor.edit.capture) : (item?.title ?? card.title))) : (item?.title ?? card.title);
  return {
    fact: shelfFact,
    leaf: shelf(
      <>
        {section === "trials" && trials}
        {other}
      </>,
    ),
    work: {
      key: card.id,
      title,
      facts: [card.project, "round " + card.round, card.commit.slice(0, 12)].join(" · "),
      body: (
        <Cover on={expanded && !floor && !!link?.live} title={title} close={() => setExpanded(false)}>
          {live.map((k) => {
            const bits = k.split(":");
            return <Proof key={k} shown={k === key && !floor} name="proof" onFrames={(frames) => setMarked((m) => ({ ...m, [k]: frames }))} at={(node) => void (proofFrames.current[k] = node)} target={{ id: card.id, revision: card.revision, round: card.round, item: Number(bits[bits.length - 2]) + 1, side: bits[bits.length - 1] as "proof" | "before" }} />;
          })}
          {floor ? (
            "report" in floor ? (
              <Shown key={floor.report.url} report={floor.report} where="floor" zoom={zoom} />
            ) : "edit" in floor ? (
              session_ && <MarkFloor key={editKey} session={session_} zoom={zoom} />
            ) : (
              <SavedMark zoom={zoom} target={{ id: card.id, revision: floor.frame.revision, round: floor.frame.round, capture: floor.frame.key, item: 0, side: "proof" }} />
            )
          ) : link?.live ? null : link?.media ? (
            <Shown key={link.url} report={{ url: link.url, media: link.media }} where="floor" zoom={zoom} />
          ) : (
            <Text selectable style={{ ...type.name, fontSize: 20, lineHeight: 28, color: "#e9edff", padding: 24 }}>
              {item ? (item.passage ? item.passage.after || "(removed)" : item.expect) : card.trial?.intro || card.summary}
            </Text>
          )}
        </Cover>
      ),
      actions: narrow ? (
        // A phone has one line, so the proof's ways give way to what is on the floor.
        <View testID="workshop-strip" onLayout={measured} style={{ ...line, height: 30, paddingHorizontal: 4 }}>
          {!taken && split.shown.map((w) => way(w, true))}
          {!taken && moreVerb}
          {tools}
          {taken && moreVerb}
        </View>
      ) : (
        // Two lines and no more: below them the floor narrows to its point.
        <View testID="workshop-strip" onLayout={measured} style={{ paddingHorizontal: 4, maxHeight: 64 }}>
          {!taken && (
            <View style={line}>
              <Text style={{ ...type.act, fontSize: 12, fontWeight: "600", color: ink.floor.head }}>shown in</Text>
              {split.shown.map((w) => way(w, true))}
              {moreVerb}
            </View>
          )}
          <View style={{ ...line, flexWrap: "wrap", paddingLeft: taken ? 0 : 22 }}>
            {tools}
            {taken && moreVerb}
          </View>
        </View>
      ),
    },
  };
}
const basisNow = { current: "" };
// Room kept on a phone's one line for "mark" and "draw".
const MARKS = 150;
const isOpenFor = (unfolded: Record<string, boolean>, id: string | undefined, name: string, otherwise = false) => unfolded[id + ":" + name] ?? otherwise;
