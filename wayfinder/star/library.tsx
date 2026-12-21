// The library point: what has been saved, on two shelves. The leaf names
// the entries; the open one runs or reads on the floor and is edited in place.
import React, { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useRpc } from "@getpaseo/plugin/client";
import type { PluginAgentPanelProps, PluginScreenProps } from "@getpaseo/plugin/client";
import { TextInput, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { terms } from "../../shared/terms";
import { canvasRpc, type CanvasItem, type CanvasReceipt } from "../../shared/canvas-rpc";
import { COPY_FAILED, LIBRARY, TITLE_LIMIT, UNREAD, altered, count, editable, editorKey, facts, form, held, hold, operation, receiptCheck, request, runs, sampleKey, unfenced, settle, type LibraryAction } from "./library-entries";
import { Drawn, Live, Reading } from "./library-frame";
import { FIELD, Squares, Verb, body, fact, head, tall } from "./library-words";
import { ink, type } from "./ink";
import { SavedGlyph } from "./glyphs";
import type { Destination } from "./shell";

export type Surface = PluginScreenProps | PluginAgentPanelProps;
type Shelf = "collection" | "lessons";
const L = ink.leaf;
const NAME = { ...type.name, fontSize: 17, lineHeight: 23 };

export function useLibrary({ active, surface, agentId }: { active: boolean; surface: Surface; agentId?: string; openTrial(id: string): void }): Destination {
  const call = useRpc(canvasRpc),
    toast = useToast();
  const scope = JSON.stringify([surface.host.id, agentId ?? LIBRARY]);
  const [shelf, turn] = useState<Shelf>("collection");
  const [shelves, fill] = useState<Partial<Record<Shelf, CanvasItem[]>>>({});
  const [total, tally] = useState<number>();
  const [chosen, choose] = useState("");
  const [visited, visit] = useState<string[]>([]);
  // One draft per entry, so opening another entry or another point loses none.
  const [edits, setEdits] = useState<Record<string, CanvasItem>>({});
  const [confirm, setConfirm] = useState("");
  const [receipt, say] = useState("");
  const [saved, showSaved] = useState(false);
  const [busy, wait] = useState(false);
  const [scratch, setScratch] = useState({ on: false, code: "", generation: 0 });
  const lock = useRef(false),
    ticket = useRef(0),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const read = async (which: Shelf) => {
    const mine = ++ticket.current;
    let answer: CanvasReceipt | undefined;
    try {
      answer = await call({ agentId: agentId ?? LIBRARY, action: which === "lessons" ? "lessons" : "list", operationId: operation() });
    } catch {
      /* said below */
    }
    // A newer read has been asked for; this answer is no longer the shelf.
    if (!alive.current || mine !== ticket.current) return;
    const items = answer?.items;
    fill((s) => ({ ...s, [which]: items ?? [] }));
    if (which === "collection" && items) tally(items.length);
    say((now) => (items ? (now === UNREAD ? "" : now) : UNREAD));
  };
  useEffect(() => {
    // The closed star still names how many are saved.
    if (active || total === undefined) void read(active ? shelf : "collection");
  }, [active, shelf, agentId]);

  const items = shelves[shelf];
  const item = items?.find((i) => i.id === chosen) ?? (active ? items?.[0] : undefined);
  const draft = item && edits[item.id];
  const waiting = held(scope);
  const stopped = busy || !!waiting;
  useEffect(() => {
    if (item && form(item) !== "text") visit((v) => (v.includes(item.id) ? v : [...v.slice(-2), item.id]));
  }, [item?.id]);

  const act = async (action: LibraryAction | "status", entry?: CanvasItem) => {
    if (lock.current) return;
    const prior = held(scope);
    if (prior ? action !== "status" : action === "status" || !entry) return;
    const made = prior ? { request: receiptCheck(prior) } : request(agentId, action as LibraryAction, operation(), entry!);
    if ("refusal" in made) return say(made.refusal);
    const first = prior ?? made.request;
    lock.current = true;
    wait(true);
    say("");
    showSaved(false);
    hold(scope, first);
    let answer: CanvasReceipt | undefined;
    try {
      answer = await call(made.request);
    } catch {
      /* uncertain: the request is kept and its receipt can be checked */
    }
    const outcome = settle(first.action, answer);
    if (outcome.state !== "uncertain") hold(scope);
    lock.current = false;
    if (!alive.current) return;
    if (outcome.state === "done" && (first.action === "edit" || first.action === "remove")) {
      setEdits(({ [first.itemId!]: _, ...rest }) => rest);
      if (first.action === "remove") {
        fill((s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v?.filter((x) => x.id !== first.itemId)])));
        tally((n) => (n !== undefined && shelves.collection?.some((x) => x.id === first.itemId) ? n - 1 : n));
        setConfirm("");
      } else void read(shelf);
    }
    showSaved(outcome.state === "done" && first.action === "edit");
    say(outcome.receipt);
    wait(false);
  };
  const copy = () =>
    void copyText(scratch.code).then(
      () => toast.show("copied", { variant: "success" }),
      () => toast.error(COPY_FAILED),
    );
  const open = (id: string) => {
    choose(id);
    setConfirm("");
    setScratch((s) => ({ ...s, on: false }));
  };
  const write = (entry: CanvasItem) => { if(saved){showSaved(false);say("")} setEdits((e) => ({ ...e, [entry.id]: entry })); };

  const row = (i: CanvasItem) => {
    const on = i.id === item?.id;
    const edit = edits[i.id];
    const unsaved = !!edit && altered(edit, i);
    return (
      <View key={i.id}>
        {on && edit ? (
          <View>
            <TextInput
              value={edit.title}
              maxLength={TITLE_LIMIT}
              editable={!busy}
              onChangeText={(title: string) => write({ ...edit, title })}
              accessibilityLabel="entry title"
              style={{ ...NAME, color: L.accent, minHeight: 30, ...FIELD }}
            />
            <Text style={fact}>{facts(i)}</Text>
          </View>
        ) : (
          <Pressable accessibilityRole="button" accessibilityLabel={[i.title, facts(i), unsaved && "not saved"].filter(Boolean).join(", ")} accessibilityState={{ selected: on }} onPress={() => open(i.id)} style={{ flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", columnGap: 10, minHeight: 30 }}>
            {({ pressed, hovered, focused }: { pressed: boolean; hovered?: boolean; focused?: boolean }) => (
              <>
                <Text style={{ ...NAME, flexShrink: 1, fontWeight: focused ? "700" : "400", color: on || pressed ? L.accent : hovered ? "#ffffff" : L.text }}>{i.title}</Text>
                <Text style={fact}>{facts(i)}</Text>
                {unsaved && <Squares unsaved label="not saved" />}
              </>
            )}
          </Pressable>
        )}
        {on && edit && (
          <>
            <TextInput
              value={edit.sample}
              multiline
              editable={!busy}
              onChangeText={(sample: string) => write({ ...edit, sample })}
              accessibilityLabel="entry text"
              style={{ ...(form(i) !== "text" || i.kind === "whole" ? { ...type.fact, fontSize: 12, lineHeight: 18 } : body), color: L.text, height: tall(edit.sample), paddingVertical: 4, ...FIELD }}
            />
            <View style={{ flexDirection: "row", alignItems: "center", columnGap: 10 }}>
              {unsaved && <Squares unsaved label="not saved" />}
              <Verb label="save changes" tone={L.accent} disabled={stopped || !unsaved} onPress={() => act("edit", edit)} />
              <View style={{ width: 8 }} />
              <Verb label="cancel" disabled={busy} onPress={() => setEdits(({ [i.id]: _, ...rest }) => rest)} />
            </View>
          </>
        )}
        {on && !edit && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 18, marginBottom: 6 }}>
            {confirm === i.id ? (
              <>
                <Verb label="confirm removal" strong tone={L.accent} disabled={stopped} onPress={() => act("remove", i)} />
                <Verb label="cancel" disabled={busy} onPress={() => setConfirm("")} />
              </>
            ) : (
              <>
                {!!agentId && <Verb label="adapt here" disabled={stopped} onPress={() => act("adapt", i)} />}
                {editable(i) && <Verb label="edit" disabled={busy} onPress={() => write({ ...i })} />}
                <Verb label="remove" disabled={busy} onPress={() => setConfirm(i.id)} />
              </>
            )}
          </View>
        )}
      </View>
    );
  };
  const leaf = (
    <View>
      <View style={{ flexDirection: "row", columnGap: 18 }}>
        {(["collection", "lessons"] as const).map((s) => (
          <Verb key={s} label={s} strong={shelf === s} tone={shelf === s ? L.accent : L.quiet} disabled={busy} onPress={() => (turn(s), setConfirm(""))} />
        ))}
      </View>
      {items?.length ? items.map(row) : <Squares label={items ? "No entries to show" : "Reading"} />}
      {!!(busy || receipt) && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8 }}>
          {saved && <SavedGlyph color={L.works} />}
          <Text accessibilityLiveRegion="polite" selectable style={{ ...body, flexShrink: 1, color: busy || !receipt.includes("\n") ? L.works : L.open }}>
            {busy ? "Working…" : receipt}
          </Text>
        </View>
      )}
      {!!waiting && !busy && <Verb label="check receipt" tone={L.accent} onPress={() => act("status")} />}
      <Text style={head}>{terms.synthesis}</Text>
      <Verb label={scratch.on ? terms.library : "edit a sketch"} onPress={() => setScratch((s) => ({ ...s, on: !s.on }))} />
      {scratch.on && (
        <>
          <Text style={{ ...type.fact, color: L.quiet }}>Try HTML or UI components from the {terms.gallery}.</Text>
          <TextInput
            value={scratch.code}
            multiline
            autoCorrect={false}
            onChangeText={(code: string) => setScratch((s) => ({ ...s, code }))}
            placeholder="Sketch source"
            placeholderTextColor={L.quiet}
            accessibilityLabel="Sketch source for synthesis"
            style={{ ...type.fact, fontSize: 12, lineHeight: 18, color: L.text, height: tall(scratch.code, 44, 18, 148, 300), paddingVertical: 4, ...FIELD }}
          />
          {!!scratch.code && (
            <View style={{ flexDirection: "row", columnGap: 18 }}>
              <Verb label="copy" onPress={copy} />
              <Verb label="restart preview" onPress={() => setScratch((s) => ({ ...s, generation: s.generation + 1 }))} />
            </View>
          )}
        </>
      )}
    </View>
  );

  const sketching = scratch.on && !!scratch.code.trim();
  const live = (items ?? []).filter((i) => form(i) !== "text" && (visited.includes(i.id) || i.id === item?.id));
  // A `ui` sample being edited is drawn as it is typed; other drafts read.
  const drawn = item && form(item) === "ui";
  const reads = item && !drawn && (draft || form(item) === "text");
  return {
    fact: total === undefined ? "" : count(total),
    leaf,
    work: sketching
      ? {
          key: "library",
          title: "sketch editor",
          facts: "not saved · nothing is sent",
          body: runs(scratch.code) ? (
            <Live key={scratch.generation} title="sketch editor" source={scratch.code} scope={scope + "editor:" + scratch.generation} shown />
          ) : (
            <Drawn key={scratch.generation} label="sketch editor" source={scratch.code} stateKey={editorKey(scratch.generation)} />
          ),
        }
      : item && {
          key: "library",
          title: (draft?.title ?? item.title).toLowerCase(),
          facts: facts(item) + (draft ? (altered(draft, item) ? " · editing · not saved" : " · editing") : ""),
          body: (
            <View style={{ flex: 1, backgroundColor: "#0f151b" }}>
              {live.map((i) =>
                form(i) === "app" ? (
                  <Live key={i.id} title={i.title} source={unfenced(i.sample).code} scope={scope} shown={!reads && i.id === item.id} />
                ) : (
                  <Drawn key={i.id} label={i.title} source={unfenced(edits[i.id]?.sample ?? i.sample).code} stateKey={sampleKey(i.id)} shown={i.id === item.id} />
                ),
              )}
              {reads && <Reading label={item.title} text={draft?.sample ?? item.sample} prose={item.kind !== "whole"} />}
            </View>
          ),
        },
  };
}
