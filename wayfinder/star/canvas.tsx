import { QueryField } from "./query";
import { Squares } from "./kit";
// The canvas: what a person can do with the sketch or reply in front of them.
// One verb in the strip unfolds a slip; the note, lines and photos outlive it.
import React, { useEffect, useRef, useState, type ReactNode } from "react";
import { Image, Pressable, Text, View } from "react-native";
import { useRpc, type PluginAgentPanelProps, type PluginScreenProps } from "@getpaseo/plugin/client";
import { TextInput, copyText } from "@getpaseo/plugin/client/ui";
import { canvasRpc, type CanvasReceipt } from "../../shared/canvas-rpc";
import { LIMITS, MESSAGES, addPath, blank, compose, draftKey, idle, keep, operationId, photoFits, photoRoom, refusal, repairWords, resumable, revision, store, undo, written, type Action, type Ask, type Draft } from "./canvas-draft";
import { begin, settle } from "./canvas-receipt";
import { FIELD, L, Notice, Slip, Pending, Verb, body, claim, fact, head, page, row, useFloor, useStrip, type Dom } from "./canvas-slip";
import { Trace } from "./canvas-trace";
import { Name } from "./workshop-parts";
import { type } from "./ink";

export type Surface = PluginScreenProps | PluginAgentPanelProps;
export type Subject = { title: string; source: string; kind: "app" | "ui"; scope: string };
type Page = "" | "product" | "collect" | "own";

/** A row of verbs for the floor's action strip, plus whatever it unfolds. */
export function CanvasActions({ agentId, subject }: { surface: Surface; agentId?: string; subject: Subject }): ReactNode {
  // Without a conversation the canvas still collects, under the library's name.
  const who = agentId ?? "library";
  const key = draftKey(who, subject.title, subject.source);
  return <Canvas key={key} at={key} who={who} chat={!!agentId} subject={subject} />;
}

function Canvas({ at: key, who, chat, subject }: { at: string; who: string; chat: boolean; subject: Subject }) {
  const call = useRpc(canvasRpc);
  const [d, set] = useState<Draft>(() => store.drafts.get(key) ?? blank());
  const [open, toggle] = useState(false);
  const [where, turn] = useState<Page>("");
  const [mode, tool] = useState("");
  const [more, unfold] = useState(false);
  const [persistent, pin] = useState(false);
  const [title, name] = useState("");
  const [said, say] = useState("");
  const [busy, wait] = useState(false);
  const [listening, listen] = useState(false);
  const [caps, allow] = useState<CanvasReceipt>();
  const [choices, populate] = useState<CanvasReceipt["destinations"]>();
  const [query, search] = useState("");
  const [limit, showMore] = useState(12);
  const [destination, select] = useState(store.recipients.get(who) ?? "");
  const [note, writeNote] = useState(store.productNotes.get(key) ?? "");
  const current = useRef(d),
    lock = useRef(false),
    speech = useRef<Dom>(null),
    trigger = useRef<Dom>(null),
    root = useRef<Dom>(null);
  const place = useStrip(root, open);
  const strip = useFloor();
  const held = store.pending.has(key);
  const selected = choices?.find((c) => c.id === destination);
  const matches = choices?.filter((c) => (c.title + " " + c.id).toLowerCase().includes(query.toLowerCase())) ?? [];

  function edit(delta: Partial<Draft>) {
    const next = { ...current.current, ...delta };
    current.current = next;
    keep(store, key, next);
    set(next);
  }
  function stop() {
    const rec = speech.current;
    speech.current = null;
    rec?.abort();
    listen(false);
  }
  const fold = useRef(() => {});
  /** Fold the slip. The draft stays; focus returns to the verb unless another slip took its place. */
  fold.current = () => {
    stop();
    tool("");
    pin(false);
    unfold(false);
    toggle(false);
  };
  const close = () => {
    fold.current();
    trigger.current?.focus?.({ preventScroll: true });
  };
  useEffect(() => (open ? claim(() => fold.current()) : undefined), [open]);
  useEffect(() => () => speech.current?.abort(), []);
  useEffect(() => {
    if (!open) return;
    let wanted = true;
    call({ agentId: who, action: "capabilities", operationId: operationId() }).then((r) => wanted && allow(r), () => {});
    return () => {
      wanted = false;
    };
  }, [open, who]);
  useEffect(() => {
    if (!open || where !== "product") return;
    let wanted = true;
    populate(undefined);
    call({ agentId: who, action: "destinations", operationId: operationId() }).then((r) => wanted && populate(r.destinations ?? []), () => wanted && populate([]));
    return () => {
      wanted = false;
    };
  }, [open, where, who]);

  const ask = (action: Action): Ask => ({ agentId: who, action, label: subject.title, selection: subject.source, draft: current.current, title, photos: caps?.photos, note, destination: selected?.id });
  async function act(action: Action) {
    if (lock.current || listening) return;
    const a = ask(action);
    const no = refusal(a);
    if (no) return say(no);
    if (idle(a)) return;
    const mine = begin(store, key, action, (id) => compose(a, id));
    if (!mine) return;
    lock.current = true;
    wait(true);
    say("");
    const receipt = await call(mine.request).catch(() => undefined);
    const out = settle(store, key, mine.held, receipt, persistent);
    lock.current = false;
    wait(false);
    if (out.state === "settled") return;
    if (out.state !== "done") return say(out.message);
    if (out.draftCleared) set((current.current = blank()));
    if (out.noteCleared) writeNote("");
    if (out.action === "keep" || out.action === "technique") name("");
    say(out.words);
    if (!persistent) tool("");
    turn("");
  }
  async function checkRepair() {
    const id = store.repairs.get(key);
    if (!id || lock.current) return;
    lock.current = true;
    wait(true);
    try {
      say(repairWords(await call({ agentId: who, operationId: id, action: "status" })));
    } catch {
      say(MESSAGES.repairStatus);
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  const host = globalThis as Dom;
  const Recognition = page() ? (host.SpeechRecognition ?? host.webkitSpeechRecognition) : undefined;
  function speak() {
    try {
      const rec = new Recognition();
      speech.current = rec;
      listen(true);
      rec.onresult = (e: Dom) => speech.current === rec && edit({ text: (current.current.text + " " + e.results[0][0].transcript).trim() });
      rec.onerror = () => speech.current === rec && say(MESSAGES.voice);
      rec.onend = () => speech.current === rec && stop();
      rec.start();
    } catch {
      stop();
      say(MESSAGES.mic);
    }
  }
  function photo() {
    const origin = current.current;
    const input = page().createElement("input");
    input.type = "file";
    input.accept = "image/jpeg,image/png";
    input.onchange = () => {
      const file = input.files[0];
      if (!file) return;
      const fail = () => say(MESSAGES.photo);
      if (!photoFits(file)) return fail();
      const reader = new host.FileReader();
      reader.onerror = fail;
      reader.onload = () => {
        // A photo chosen for an earlier draft is not added to a later one.
        if (origin !== current.current || lock.current) return fail();
        if (photoRoom(current.current)) edit({ photos: [...current.current.photos, reader.result] });
      };
      reader.readAsDataURL(file);
    };
    input.click();
  }
  const change = (to: Page) => {
    say("");
    turn(to);
    if (to) tool("");
  };
  const command = (label: string, action: Action, caption?: string) => (
    <Verb key={label} label={label} caption={caption} tone={L.accent} disabled={busy || listening || held || idle(ask(action))} onPress={() => void act(action)} />
  );
  // The trace lies exactly over the work, wherever the work is and whatever its shape.
  const over = place.work;
  // Beside a wide floor, and on a host's page, the slip steps back to its tools while a line is drawn, so the work stays in view.
  const tracing = !!mode && (!place.narrow || place.loose);
  const input = { ...type.name, fontSize: 17, lineHeight: 23, color: L.text, paddingVertical: 4, ...FIELD };
  return (
    <View ref={root} style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 30 }}>
      <Verb floor at={trigger} label={resumable(d) ? "resume canvas" : "canvas"} strong={open} expanded={open} onPress={() => (open ? close() : toggle(true))} />
      {written(d) && <Pending tone={strip.accent} label="canvas draft not sent" />}
      {held && !open && <Text style={{ ...fact, color: strip.quiet }}>receipt unknown</Text>}
      {open && !!mode && !busy && (
        <Trace
          key={mode}
          mode={mode}
          paths={d.paths}
          lifted={!!over}
          style={over ? { position: "fixed", left: over.x, top: over.y, width: over.w, height: over.h } : { position: "absolute", bottom: "100%", left: 0, right: 0, aspectRatio: place.star ? place.star.work.w / Math.max(1, place.star.work.h) : 16 / 9 }}
          add={(path) => {
            const next = addPath(current.current, path, mode);
            if ("draft" in next) edit(next.draft);
            else say(next.message);
          }}
        />
      )}
      <Slip
        open={open}
        name="canvas"
        title={subject.title}
        facts={subject.kind + " · " + revision(subject.source)}
        place={place}
        above={mode}
        onClose={close}
        verbs={where ? <Verb label="back" onPress={() => change("")} /> : <Verb label={persistent ? "leave canvas" : "canvas mode"} strong={persistent} disabled={busy} onPress={() => pin(!persistent)} />}
      >
        {where === "product" ? (
          <View>
            <Text style={head}>wayfinder feedback</Text>
            <Text selectable style={{ ...body, color: L.quiet }}>
              {selected ? "Only this note goes to " + selected.title + " · " + selected.id : choices === undefined ? "Reading sessions…" : "Choose a session for this note"}
            </Text>
            <TextInput multiline maxLength={LIMITS.text} editable={!busy && !held} accessibilityLabel="wayfinder feedback" value={note} onChangeText={(v: string) => { writeNote(v); store.productNotes.set(key, v); }} style={{ ...input, minHeight: 70 }} />
            <View style={row}>
              {!!note.trim() && <Pending tone={L.accent} label="note not sent" />}
              {command("send note", "product")}
              <Verb label="copy note" disabled={busy || !note.trim()} onPress={() => void copyText(note).then(() => say("Note copied"), () => say(MESSAGES.noteCopy))} />
            </View>
            {choices && !choices.length && <Notice message={MESSAGES.noSession} />}
            {!!choices?.length && (
              <>
                <Text style={head}>sessions</Text>
                <QueryField label="find session" value={query} change={search} placeholder="Find a session" style={{ ...body, minHeight: 30, ...FIELD }}/>
                {!matches.length && <Squares says="No matching sessions"/>}
                {matches.slice(0, limit).map((c) => (
                  <Pressable key={c.id} accessibilityRole="button" accessibilityLabel={c.title + " · " + c.id.slice(0, 8)} accessibilityState={{ selected: destination === c.id, disabled: busy || held }} disabled={busy || held} onPress={() => { store.recipients.set(who, c.id); select(c.id); say(""); search(""); }} style={{ flexDirection: "row", alignItems: "baseline", gap: 10, minHeight: 30 }}>
                    {({ pressed, focused }: { pressed: boolean; focused?: boolean }) => (
                      <>
                        <Name lines={1} focused={focused} color={destination === c.id || pressed ? L.accent : L.text}>{c.title}</Name>
                        <Text style={fact}>{c.id.slice(0, 8) + (destination === c.id ? " · chosen" : "")}</Text>
                      </>
                    )}
                  </Pressable>
                ))}
                {matches.length > limit && <Verb label="more sessions" onPress={() => showMore(limit + 12)} />}
              </>
            )}
          </View>
        ) : (
          <View>
            {!tracing && <TextInput multiline editable={!busy} accessibilityLabel="canvas note" placeholder="Your note" placeholderTextColor={L.quiet} value={d.text} onChangeText={(text: string) => edit({ text })} style={{ ...input, minHeight: 52 }} />}
            {chat && !tracing && (
              <View style={row}>
                {command("send to chat", "send")}
                <Text style={fact}>artifact · this chat</Text>
              </View>
            )}
            {where === "collect" ? (
              <View>
                <Text style={head}>collect</Text>
                <TextInput accessibilityLabel="library title" placeholder="Title" placeholderTextColor={L.quiet} value={title} maxLength={LIMITS.title} onChangeText={name} style={{ ...body, minHeight: 30, ...FIELD }} />
                <View style={row}>
                  {!!subject.source && command("whole interaction", "keep", "save interaction")}
                  {command("quality in my note", "technique", "save quality")}
                </View>
              </View>
            ) : where === "own" ? (
              <View>
                <Text style={head}>wayfinder itself</Text>
                <View style={row}>
                  {command("remember feedback", "feedback", "remember")}
                  {caps?.repair ? command("start repair session", "repair", "new repair session") : <Text style={{ ...body, color: L.quiet }}>Repair session unavailable</Text>}
                </View>
              </View>
            ) : (
              <>
                <Text style={head}>on the work</Text>
                <View style={row}>
                  {["draw", "region", "movement"].map((m) => (
                    <Verb key={m} label={m} strong={mode === m} disabled={busy} onPress={() => tool(mode === m ? "" : m)} />
                  ))}
                  {d.paths.length > 0 && <Verb glyph="undo" label="undo" disabled={busy} onPress={() => edit(undo(current.current))} />}
                  {d.paths.length > 0 && <Text style={fact}>{d.paths.length + (d.paths.length === 1 ? " line" : " lines")}</Text>}
                  {!!mode && <Text style={{ ...fact, color: L.accent }}>{mode + " on"}</Text>}
                </View>
                {(!!mode || !!d.time) && <TextInput editable={!busy} accessibilityLabel="moment" placeholder="Time or range" placeholderTextColor={L.quiet} value={d.time} onChangeText={(time: string) => edit({ time })} style={{ ...type.fact, fontSize: 13, color: L.text, minHeight: 30, ...FIELD }} />}
                {tracing && <Text style={{ ...body, color: L.quiet }}>{"Draw on the work. Press " + mode + " again for your note."}</Text>}
                {(more || persistent) && !tracing && (
                  <>
                    <Text style={head}>more</Text>
                    <View style={row}>
                      {Recognition ? <Verb label={listening ? "cancel dictation" : "dictate"} strong={listening} disabled={busy} onPress={listening ? stop : speak} /> : <Text style={{ ...body, color: L.quiet }}>No dictation</Text>}
                      {caps?.photos && page() ? <Verb label="photo" disabled={busy || !photoRoom(d)} onPress={photo} /> : <Text style={{ ...body, color: L.quiet }}>No photo input</Text>}
                      <Verb label="collect" disabled={busy} onPress={() => change("collect")} />
                    </View>
                    <View style={row}>
                      {chat && command("researched redo", "redo", "research a new version")}
                      <Verb label="wayfinder itself" caption="wayfinder" disabled={busy} onPress={() => change("own")} />
                      {chat && <Verb label="wayfinder feedback" disabled={busy || listening} onPress={() => change("product")} />}
                    </View>
                  </>
                )}
                {!persistent && !tracing && <Verb label={more ? "fewer tools" : "more tools"} expanded={more} onPress={() => unfold(!more)} />}
                {!!d.photos.length && (
                  <View style={{ ...row, columnGap: 8 }}>
                    {d.photos.map((uri, i) => (
                      <Pressable key={i} disabled={busy} accessibilityRole="button" accessibilityLabel="remove photo" onPress={() => edit({ photos: current.current.photos.filter((_, j) => j !== i) })}>
                        <Image source={{ uri }} style={{ width: 64, height: 64 }} />
                      </Pressable>
                    ))}
                    <Text style={fact}>{d.photos.length + " of " + LIMITS.photos + " · press one to remove"}</Text>
                  </View>
                )}
              </>
            )}
          </View>
        )}
        {busy ? (
          <Text accessibilityLiveRegion="polite" style={{ ...fact, color: L.open, paddingTop: 8 }}>Working…</Text>
        ) : said.includes("\n") ? (
          <Notice message={said} />
        ) : (
          !!said && <Text accessibilityLiveRegion="polite" selectable style={{ ...fact, color: L.works, paddingTop: 8 }}>{said}</Text>
        )}
        <View style={row}>
          {store.repairs.has(key) && <Verb label="check repair" disabled={busy} onPress={() => void checkRepair()} />}
          {held && !busy && <Verb label="check receipt" tone={L.open} onPress={() => void act("status")} />}
        </View>
      </Slip>
    </View>
  );
}
