// The sketches point: what this conversation has drawn, and an example
// to try when it has drawn nothing. The chosen sketch runs on the floor.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Modal, Pressable, Text, View } from "react-native";
import { usePaseo, useRpc, type PluginAgentPanelProps, type PluginScreenProps } from "@getpaseo/plugin/client";
import { sketchTitle } from "../../shared/logic/preview";
import movement from "../movement.html";
import sleeves from "../sleeves.html";
import { CALM, fragmentsIn, heard, isReceiving, settled, sketchesIn, stateWord, type Sketch } from "./found";
import { ink, type } from "./ink";
import type { Destination } from "./shell";
import { lookup, type Lookup } from "./sketches-lookup";
import { body, fact, head, useStudio } from "./sketches-room";
import { TRIAL, arrive, cardEvidence, cardFacts, trialScope, turns } from "./sketches-trial";
import { UiSketch } from "./sketches-ui";
import { Notice, Verb } from "./sketches-words";
import { Squares } from "./kit";

const EXAMPLES: Sketch[] = [{ id: "example:sleeve-movement", title: "Sleeve movement", kind: "app", source: sleeves + movement }];
// The closed star's fact and the leaf's heading, worded for however many there are.
const SOLE = EXAMPLES.length === 1, EXAMPLE_FACT = SOLE ? "1 example" : EXAMPLES.length + " examples", EXAMPLE_HEAD = SOLE ? "example" : "examples";
type Surface = PluginScreenProps | PluginAgentPanelProps;
type Entries = Parameters<typeof sketchesIn>[0];
const L = ink.leaf;

const Still = ({ label }: { label: string }) => <Squares says={label} />;
export function useSketches({ active, surface, agentId, scope, openTrial }: { active: boolean; surface?: unknown; agentId?: string; scope: string; openTrial?: (id: string) => void }): Destination {
  const paseo = usePaseo(), find = useRpc(lookup);
  const host = surface as Surface | undefined;
  const [page, list] = useState<Entries>();
  // A reply is being written: its open fence is a sketch still arriving.
  const [writing, write] = useState(false);
  const [unread, fail] = useState(false);
  const [chosen, choose] = useState("");
  const [visited, visit] = useState<string[]>([]);
  const [result, show] = useState<Lookup>();
  const [changed, announce] = useState(false);
  const [busy, wait] = useState(false);
  const [browsing, browse] = useState(false);
  const line = useRef(turns()).current, pulse = useRef(turns()).current;
  const shown = useRef<Lookup | undefined>(undefined);

  const card = result?.kind === "card" ? result.record : undefined;
  // A trial's own conversation is read once the host has named it.
  const talk = card?.agentId ?? agentId;
  const room = card && result?.kind === "card" ? trialScope(host?.host.id ?? "", card, result.fingerprint) : scope;
  const read = async () => {
    if (!talk) return list([]);
    const mine = line.take();
    pulse.take();
    wait(true);
    fail(false);
    try {
      const agent = paseo.agents.ref(talk);
      const answer = await agent.timeline.refetch({ direction: "tail", limit: 100 });
      if (!line.holds(mine)) return;
      if (answer.error) throw Error();
      // Opened in the middle of a reply, the host's own record says so.
      if (agent.activeTurn) write(true);
      list(answer.entries as Entries);
    } catch {
      if (line.holds(mine)) fail(true);
    } finally {
      if (line.holds(mine)) wait(false);
    }
  };
  // The same page, read again because the reply grew. It disturbs nothing:
  // no waiting word, and a page that cannot be read leaves the list as it is.
  const reread = async (ended?: boolean) => {
    if (!talk) return;
    const mine = pulse.take();
    try {
      const answer = await paseo.agents.ref(talk).timeline.refetch({ direction: "tail", limit: 100 });
      if (!pulse.holds(mine)) return;
      if (!answer.error) list(answer.entries as Entries);
    } catch {
      /* the list stays; "refresh sketches" says what is wrong */
    }
    if (pulse.holds(mine) && ended) write(false);
  };
  const load = async (id?: string) => {
    const mine = line.take();
    wait(true);
    let next: Lookup;
    try {
      next = await find({ id });
    } catch {
      next = { kind: "unavailable" };
    }
    if (!line.holds(mine)) return;
    const effect = arrive(shown.current, next);
    if (effect.cleared) {
      choose(EXAMPLES[0].id);
      visit([]);
      list(undefined);
      write(false);
      fail(false);
    }
    announce(effect.changed);
    browse(effect.browsing);
    shown.current = next;
    show(next);
    wait(false);
  };
  useEffect(() => {
    if (active && !page) void read();
  }, [active, talk, room]);
  // While the leaf is open the host says when the reply grows or ends.
  useEffect(() => {
    if (!active || !talk) return;
    let timer: ReturnType<typeof setTimeout> | undefined, gone = false;
    const off = paseo.agents.ref(talk).timeline.subscribe?.((message) => {
      if (gone || message.agentId !== talk) return;
      const { writing: now, reread: again, ended } = heard(message.event);
      if (now) write(true);
      if (!again) return;
      if (ended) clearTimeout(timer), (timer = undefined), void reread(true);
      else timer ??= setTimeout(() => ((timer = undefined), void reread()), CALM);
    });
    off?.ready?.catch(() => {});
    return () => {
      gone = true;
      clearTimeout(timer);
      pulse.take();
      off?.();
    };
  }, [active, talk, room]);

  const found = useMemo(() => page && sketchesIn(page), [page]);
  const halves = useMemo(() => (page ? fragmentsIn(page, writing) : []), [page, writing]);
  const all = [...(found ?? []), ...halves, ...EXAMPLES];
  // The sketch being received keeps its place when it closes or stops.
  const arriving = useRef<Sketch | undefined>(undefined);
  const kept = arriving.current?.id === chosen ? settled(arriving.current, all) : chosen;
  const sketch = all.find((s) => s.id === kept) ?? (active ? all[0] : undefined);
  arriving.current = sketch && isReceiving(sketch) ? sketch : undefined;
  useEffect(() => {
    if (kept !== chosen) choose(kept);
  }, [kept, chosen]);
  useEffect(() => {
    if (sketch) visit((v) => (v.includes(sketch.id) ? v : [...v.slice(-3), sketch.id]));
  }, [sketch?.id, room]);

  const row = (s: Sketch) => (
    <Pressable key={s.id} accessibilityRole="button" accessibilityState={{ selected: s.id === sketch?.id }} onPress={() => choose(s.id)} style={{ flexDirection: "row", alignItems: "baseline", gap: 10, minHeight: 30 }}>
      {({ pressed, hovered, focused }: { pressed: boolean; hovered?: boolean; focused?: boolean }) => (
        <>
          <Text numberOfLines={1} style={{ ...type.name, flexShrink: 1, fontSize: 17, fontWeight: focused ? "700" : "400", color: s.id === sketch?.id || pressed ? L.accent : hovered ? "#ffffff" : L.text }}>{s.title}</Text>
          <Text style={{ ...type.fact, fontSize: 11, color: L.quiet }}>{[s.kind, stateWord(s)].filter(Boolean).join(" · ")}</Text>
        </>
      )}
    </Pressable>
  );
  const count = found?.length ?? 0;
  const studio = useStudio({ sketch, room, talk, host, project: card?.project, ui: UiSketch });
  const { app, edit, side, source, sides, tools, strip, stage, expanded, expand, zoom, setZoom } = studio;
  const lookups = (
    <>
      {card && (
        <>
          <Text accessibilityRole="header" style={{ ...type.name, fontSize: 24, lineHeight: 30, color: L.text }}>{card.title}</Text>
          <Text selectable style={fact}>{cardFacts(card)}</Text>
          <Text selectable style={fact}>{cardEvidence(card)}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 18 }}>
            {(openTrial || (host && "openScreen" in host && !agentId)) && (
              <Verb label="open trial" tone={L.accent} onPress={() => (openTrial ? openTrial(card.id) : (host as PluginScreenProps).openScreen({ screenId: "line", params: { candidate: card.id } }))} />
            )}
            <Verb label="recheck revision" disabled={busy} onPress={() => void load(card.id)} />
            {host?.navigation && <Verb label="open conversation" onPress={() => host.navigation!.openAgent({ agentId: card.agentId, serverId: host.host.id })} />}
          </View>
        </>
      )}
      {changed && <Notice message={TRIAL.changed} />}
      {result?.kind === "unavailable" && <Notice message={TRIAL.unavailable} />}
    </>
  );
  return {
    fact: !talk ? EXAMPLE_FACT : !found ? "" : count ? count + (count === 1 ? " sketch" : " sketches") : EXAMPLE_FACT,
    leaf: (
      <View>
        {lookups}
        {tools}
        {!!talk && (
          <>
            <Text style={card || tools ? head : { ...head, marginTop: 0 }}>this conversation</Text>
            {unread ? <Notice message={TRIAL.history} /> : count + halves.length ? [...found!, ...halves].map(row) : <Still label={found ? "No complete sketches in the last 100 entries" : "Reading"} />}
            <Verb label="refresh sketches" disabled={busy} onPress={() => void read()} />
          </>
        )}
        <Text style={talk || card || tools ? head : { ...head, marginTop: 0 }}>{EXAMPLE_HEAD}</Text>
        {EXAMPLES.map(row)}
        {!agentId && (
          <>
            <Text style={head}>trials</Text>
            <Verb label="browse trials" disabled={busy} expanded={browsing} strong={browsing} onPress={() => (result?.kind === "list" ? browse(!browsing) : void load())} />
            {busy && !talk && <Still label="Reading" />}
            {browsing && result?.kind === "list" && (
              <>
                <View style={{ flexDirection: "row", alignItems: "baseline", gap: 18 }}>
                  <Text style={{ ...body, color: L.quiet }}>{result.ids.length ? "recent trials" : "no trials listed"}</Text>
                  <Verb label="refresh trials" disabled={busy} onPress={() => void load()} />
                </View>
                {result.ids.map((id) => (
                  <Verb key={id} label={id} disabled={busy} onPress={() => void load(id)} />
                ))}
              </>
            )}
          </>
        )}
      </View>
    ),
    work: sketch && host && {
      key: "sketches",
      title: sketch.title.toLowerCase(),
      facts: (card ? card.project + " · " : "") + (sketch.id.startsWith("example:") ? "example · nothing is sent" : ["this conversation", sketch.kind, stateWord(sketch)].filter(Boolean).join(" · ")) + (edit.other !== undefined && app ? " · " + side : ""),
      body: (
        <View style={{ flex: 1 }}>
          {all.filter((s) => visited.includes(s.id) || s.id === sketch.id).map((s) => (expanded && s.id === sketch.id ? null : stage(s, s.id === sketch.id)))}
          {expanded && (
            <Modal visible animationType="none" onRequestClose={() => expand(false)}>
              <View style={{ flex: 1, backgroundColor: ink.ground }}>
                <View style={{ flexDirection: "row", alignItems: "center", columnGap: 18, paddingHorizontal: 16, minHeight: 44 }}>
                  <Verb label="back" tone={L.accent} onPress={() => expand(false)} />
                  <Text numberOfLines={1} style={{ ...type.name, flexShrink: 1, fontSize: 20, color: L.text }}>{side === "B" ? sketchTitle(source) : sketch.title}</Text>
                  {sides}
                  <Verb label={zoom ? "fit" : "zoom"} onPress={() => setZoom(!zoom)} />
                </View>
                {stage(sketch, true)}
              </View>
            </Modal>
          )}
        </View>
      ),
      actions: strip,
    },
  };
}
