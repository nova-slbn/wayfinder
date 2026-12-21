// What the workshop keeps beside its trials: notes kept for later, filed
// desktop versions, the feedback already sent, and the foot of the leaf.
import React, { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { useRpc } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { historyRpc, laterRpc, outstandingRpc, statusRpc, useVersionRpc, type Card, type History } from "../../workshop/shared/contracts.ts";
import type { LaterNote } from "../../workshop/shared/feedback.ts";
import { type } from "./ink";
import { SAID, historyEntry, trialName, memoFacts, otherVersions, outstandingLine } from "./workshop-words";
import { L, Row, Still, Verb, projectHead, trialGap, body, fact, head } from "./workshop-parts";

const said = (failure: unknown) => String((failure as Error)?.message ?? failure);

/** Notes kept for later. Removing one asks twice. */
export function Memos({ open }: { open(id: string): void }) {
  const read = useRpc(laterRpc);
  const toast = useToast();
  const [notes, setNotes] = useState<LaterNote[]>();
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  const load = async (dismiss?: string) => {
    setBusy(true);
    try {
      const next = await read({ dismiss });
      if (!alive.current) return;
      setNotes(next);
      setConfirm("");
    } catch {
      toast.error(SAID.later);
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  useEffect(() => {
    alive.current = true;
    void load();
    return () => {
      alive.current = false;
    };
  }, []);
  if (!notes) return <Still says="Reading memos" />;
  if (!notes.length) return <Still says={SAID.noMemos} />;
  return (
    <View>
      {notes.map((n, i) => (
        <View key={n.key} style={{ marginTop: i ? trialGap : 4 }}>
          <Text style={projectHead}>{trialName(n)}</Text>
          <Text style={fact}>{memoFacts(n)}</Text>
          <Text selectable style={{ ...type.name, fontSize: 17, lineHeight: 23, color: L.text }}>{n.text}</Text>
          <Row>
            <Verb label="open trial" name={"open trial " + n.title + ", " + trialName(n)} onPress={() => open(n.id)} />
            <Verb label={confirm === n.key ? "confirm remove" : "remove memo"} strong={confirm === n.key} disabled={busy} onPress={() => (confirm === n.key ? void load(n.key) : setConfirm(n.key))} />
            {confirm === n.key && <Verb label="cancel" disabled={busy} onPress={() => setConfirm("")} />}
          </Row>
        </View>
      ))}
    </View>
  );
}

type Deck = { command: string; current: string | null; versions: string[] };
/** Filed desktop versions, and a way back to an earlier one. */
export function Versions({ decks, refresh }: { decks?: Deck[]; refresh(): Promise<void> }) {
  const use = useRpc(useVersionRpc);
  const toast = useToast();
  const [busy, setBusy] = useState("");
  if (!decks) return <Still says="Reading the filed versions" />;
  if (!decks.length) return <Still says={SAID.noVersions} />;
  return (
    <View>
      {decks.map((deck, i) => (
        <View key={deck.command} style={{ marginTop: i ? trialGap : 4 }}>
          <View style={{ flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", gap: 10 }}>
            <Text style={projectHead}>{deck.command}</Text>
            <Text style={fact}>{deck.current ?? "nothing filed yet"}</Text>
          </View>
          <Row>
            {otherVersions(deck).map((version) => (
              <Verb
                key={version}
                label={"use " + version}
                name={"use " + version + " for " + deck.command}
                disabled={!!busy}
                onPress={() => {
                  setBusy(deck.command);
                  void use({ command: deck.command, version })
                    .then(
                      (outcome: { ok: boolean; message: string }) => {
                        toast.show(outcome.message, { variant: outcome.ok ? "success" : "error" });
                        return refresh();
                      },
                      (failure: unknown) => toast.error(String(failure)),
                    )
                    .finally(() => setBusy(""));
                }}
              />
            ))}
          </Row>
        </View>
      ))}
    </View>
  );
}

/** What was sent before and what came back for it. Read when unfolded, and again when the trial moves. */
export function Sent({ card, openAgent }: { card: Card; openAgent?: (agentId: string) => void }) {
  const read = useRpc(historyRpc);
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<History>();
  useEffect(() => {
    let live = true;
    if (open)
      read({ id: card.id }).then(
        (rows: History) => live && setItems(rows),
        () => {
          if (!live) return;
          setOpen(false);
          toast.error(SAID.history);
        },
      );
    return () => {
      live = false;
    };
  }, [open, card.id, card.lastFeedbackAt, card.round, card.stage]);
  return (
    <View>
      <Verb label="feedback history" strong={open} expanded={open} onPress={() => setOpen(!open)} />
      {open && !items && <Still says="Reading the feedback history" />}
      {open &&
        items?.map((item, i) => {
          const e = historyEntry(item);
          return (
            <View key={i} style={{ marginBottom: 10 }}>
              <Text style={fact}>{e.head}</Text>
              {!!e.body && <Text selectable style={body}>{e.body}</Text>}
              {openAgent && item.agentId && <Verb label="open conversation" onPress={() => openAgent(item.agentId!)} />}
              {e.next && (
                <>
                  <Text style={fact}>{e.next.head}</Text>
                  <Text selectable style={body}>{e.next.summary}</Text>
                </>
              )}
              {!!e.checks && <Text selectable style={{ ...body, color: L.quiet }}>{e.checks}</Text>}
            </View>
          );
        })}
    </View>
  );
}

/** The foot of the leaf: work that never became a trial, and whether the host answers. */
export function Foot({ refresh }: { refresh(): Promise<void> }) {
  const lookFor = useRpc(outstandingRpc);
  const readStatus = useRpc(statusRpc);
  const toast = useToast();
  const [found, setFound] = useState<{ project: string; what: string; where: string }[]>();
  const [looking, setLooking] = useState(false);
  const [status, setStatus] = useState<{ host: string; rows: { label: string; value: string; tone: "ok" | "warn" }[] }>();
  const [checking, setChecking] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const look = async () => {
    setLooking(true);
    try {
      const next = (await lookFor({})).items;
      if (alive.current) setFound(next);
      void refresh();
    } catch (failure) {
      toast.error(said(failure));
    }
    if (alive.current) setLooking(false);
  };
  const check = async () => {
    setChecking(true);
    try {
      const next = await readStatus({});
      if (alive.current) setStatus(next);
    } catch (failure) {
      toast.error(said(failure));
    }
    if (alive.current) setChecking(false);
  };
  return (
    <View style={{ marginTop: 22 }}>
      <Verb label={looking ? "looking…" : "find unsubmitted work"} disabled={looking} onPress={look} />
      {found && !found.length && <Text selectable style={{ ...body, color: L.quiet }}>{SAID.nothingOutstanding}</Text>}
      {found?.map((item, i) => (
        <Text key={i} selectable style={{ ...body, color: L.open }}>{outstandingLine(item)}</Text>
      ))}
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 14 }}>
        <Text style={{ ...head, marginTop: 6 }}>host status</Text>
        <Verb label={checking ? "checking…" : "check now"} disabled={checking} onPress={check} />
      </View>
      {status && (
        <View>
          <Text style={fact}>{"answered by " + status.host}</Text>
          {status.rows.map((row) => (
            <View key={row.label} style={{ flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", columnGap: 10 }}>
              <Text style={{ ...body, color: row.tone === "ok" ? L.text : L.open }}>{row.label}</Text>
              <Text selectable style={{ ...fact, color: row.tone === "ok" ? L.quiet : L.open, flexShrink: 1 }}>{row.value}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}
