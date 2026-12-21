import { Glyph } from "./glyphs";
// One sketch and everything a person can do with it: the version beside it,
// a copy being edited, its pinned view state, where it goes next. The star's
// sketches point and a sketch opened from a conversation share this room.
import React, { useEffect, useRef, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import type { PluginTheme } from "@getpaseo/plugin";
import { useComposers, usePaseo } from "@getpaseo/plugin/client";
import { TextInput, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { continueWith, hasView, sketchKey, sketchTitle, snapshot, vary } from "../../shared/logic/preview";
import { canRenderWebIframe, downloadSketch } from "../../client/web";
import { CanvasActions, type Surface } from "./canvas";
import { MarkActions } from "./marks";
import { isFragment, versionsIn, type Sketch } from "./found";
import { ink, type } from "./ink";
import { Stage, frames, type UiStage } from "./sketches-stage";
import { NOTICE, cancelled, compareWord, compared, copiesView, editKey, editing, front, handoff, pinnedFact, recall, retain, selected, tabs, tried, turned, typed, unsent, type Edit, type Finding } from "./sketches-studio";
import { Notice, Verb } from "./sketches-words";

type Entries = Parameters<typeof versionsIn>[0];
type Versions = { id: string; status: Finding; list: string[]; menu: boolean };
/** What the room needs of the surface it stands on. */
export type Ground = { theme: PluginTheme; host: { id: string } };
const L = ink.leaf, F = ink.floor;
export const head = { ...type.act, fontSize: 12, fontWeight: "600" as const, color: L.head, marginTop: 16, marginBottom: 2 };
export const body = { ...type.act, fontSize: 14, lineHeight: 20, color: L.text };
export const fact = { ...type.fact, fontSize: 11, lineHeight: 16, color: L.quiet };
export const FIELD = { borderWidth: 0, outlineStyle: "none", backgroundColor: "transparent", paddingHorizontal: 0 } as object;
const pale = { plain: F.text, quiet: F.quiet, lit: F.accent };
const keys = globalThis as unknown as { addEventListener?(n: string, f: (e: { key: string; stopPropagation(): void }) => void, capture: boolean): void; removeEventListener?(n: string, f: (e: { key: string; stopPropagation(): void }) => void, capture: boolean): void };

const Unsent = () => <View accessible accessibilityLabel="not tried"><Glyph kind="changes" color={L.accent}/></View>;
/** Puts the exact source in front into the conversation's draft. Nothing is sent. */
function Continue({ agentId, html, after }: { agentId: string; html: string; after(): void }) {
  const [composer] = useComposers({ agentId });
  if (!composer) return null;
  return (
    <Verb
      {...pale}
      label="continue in draft"
      tone={F.accent}
      onPress={() => {
        composer.insertText(continueWith(html));
        after();
        void composer.focus();
      }}
    />
  );
}

/**
 * The room around `sketch`. `whole` says the sketch already has the window, so
 * "expand" is not offered and `leave` is what "continue in draft" does after.
 */
export function useStudio({ sketch, room, talk, host, project, ui, whole, leave, memory }: { sketch?: Sketch; room: string; talk?: string; host?: Ground; project?: string; ui?: UiStage; whole?: boolean; leave?(): void; memory?: Map<string, Edit> }) {
  const paseo = usePaseo(), toast = useToast();
  const [expanded, expand] = useState(false);
  const [reading, unfoldSource] = useState(false);
  const [instruments, unfold] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [versions, find2] = useState<Versions>({ id: "", status: "idle", list: [], menu: false });
  const [pin, setPin] = useState<{ key: string; state: NonNullable<ReturnType<typeof snapshot>> }>();
  const [failed, flag] = useState<Record<string, boolean>>({});
  const [attempts, again] = useState<Record<string, number>>({});
  const [, redraw] = useState(0);
  const [span, measure] = useState(0);
  const [page, turnPage] = useState(0);
  const seek = useRef(0);
  const own = useRef(new Map<string, Edit>()).current;
  const edits = memory ?? own;
  useEffect(() => {
    unfold(false);
    unfoldSource(false);
    expand(false);
    turnPage(0);
  }, [sketch?.id, room]);
  // While a sketch has the whole window, Escape gives the window back and nothing else.
  useEffect(() => {
    if (!expanded) return;
    const key = (e: { key: string; stopPropagation(): void }) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      expand(false);
    };
    keys.addEventListener?.("keydown", key, true);
    return () => keys.removeEventListener?.("keydown", key, true);
  }, [expanded]);

  const html = sketch?.source ?? "";
  const key = editKey(room, html);
  const edit = sketch ? recall(edits, key) : recall(edits, "");
  const keep = (next: Edit) => {
    retain(edits, key, next);
    redraw((n) => n + 1);
  };
  const app = !!sketch && sketch.kind === "app" && !isFragment(sketch);
  const side = front(edit);
  const source = selected(edit, html);
  const viewKey = sketchKey(room, source, side);
  const pinned = pin?.key === viewKey ? pin.state : undefined;
  const out = handoff(pinned, source);
  const seen = sketch && versions.id === sketch.id ? versions : { id: sketch?.id ?? "", status: "idle" as const, list: [], menu: false };
  const recent = async () => {
    if (!talk || !sketch) return;
    if (seen.list.length) return find2({ ...seen, menu: !seen.menu });
    const mine = ++seek.current, id = sketch.id;
    find2({ id, status: "loading", list: [], menu: false });
    try {
      const page = await paseo.agents.ref(talk).timeline.refetch({ direction: "tail", limit: 100 });
      if (mine !== seek.current) return;
      if (page.error) throw Error();
      const others = versionsIn(page.entries as Entries, html);
      find2({ id, status: "ready", list: others, menu: others.length > 0 });
    } catch {
      if (mine === seek.current) find2({ id, status: "failed", list: [], menu: false });
    }
  };
  const copy = (text: string) => void copyText(text).then(() => toast.show("copied", { variant: "success" }), () => toast.error(NOTICE.copy));
  const tryB = () => {
    if (copiesView(edit, html)) vary(room, html);
    keep(tried(edit));
  };
  const stage = (s: Sketch, visible: boolean) => (
    <Stage key={room + s.id} sketch={s} scope={room} edit={recall(edits, editKey(room, s.source))} shown={visible} zoom={zoom} theme={host!.theme} agentId={talk} ui={ui} failed={failed} attempts={attempts} onView={() => redraw((n) => n + 1)} onFail={(k) => { flag((f) => ({ ...f, [k]: true })); turnPage(0); }} />
  );
  const sides = edit.other !== undefined && app && edit.draft === null && tabs(html, edit.other).map((label, i) => {
    const name = i ? ("B" as const) : ("A" as const);
    return <Verb key={name} label={label} strong={side === name} tone={side === name ? L.accent : undefined} onPress={() => keep(turned(edit, name))} />;
  });
  const tools = sketch && (
    <>
      {/* A sketch that has the window names its sides beside its title. */}
      {sides && !whole && (
        <>
          <Text style={head}>compare</Text>
          {sides}
        </>
      )}
      {app && seen.status === "failed" && <Notice message={NOTICE.versions} />}
      {app && seen.status === "ready" && !seen.list.length && <Text style={{ ...body, color: L.quiet }}>no other sketches in the last 100 entries</Text>}
      {app && seen.menu && (
        <>
          <Text style={head}>versions</Text>
          {seen.list.map((v, i) => (
            <Verb
              key={i}
              label={i + 1 + " · " + sketchTitle(v)}
              strong={edit.other === v}
              tone={edit.other === v ? L.accent : undefined}
              onPress={() => {
                keep(compared(edit, v));
                find2({ ...seen, menu: false });
              }}
            />
          ))}
        </>
      )}
      {app && edit.draft !== null && (
        <>
          <Text style={head}>edit copy</Text>
          <TextInput autoFocus multiline accessibilityLabel="sketch source" autoCorrect={false} value={edit.draft} onChangeText={(text: string) => keep(typed(edit, text))} style={{ ...type.fact, fontSize: 13, lineHeight: 19, color: L.text, height: 220, textAlignVertical: "top", ...FIELD }} />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
            {unsent(edit, html) && <Unsent />}
            <Verb label="try as B" tone={L.accent} onPress={tryB} />
            <Verb label="cancel" onPress={() => keep(cancelled(edit))} />
          </View>
        </>
      )}
      {pinned && <Text selectable style={{ ...fact, marginTop: 8 }}>{pinnedFact(edit.other === undefined ? undefined : side, pinned.json)}</Text>}
      {reading && (
        <>
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: 18 }}>
            <Text style={head}>source</Text>
            <Verb label="copy" onPress={() => copy(out)} />
          </View>
          <Text selectable style={{ ...type.fact, fontSize: 12, lineHeight: 18, color: L.text }}>{out}</Text>
        </>
      )}
    </>
  );
  // A phone's strip holds one short row, so the verbs take turns under "more".
  const tight = app && edit.draft === null && !instruments && span > 0 && span < 560;
  const turn = tight ? page % 3 : -1;
  const group = (at: number, children: React.ReactNode) => <View style={{ display: turn < 0 || turn === at ? "flex" : "none", flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center", columnGap: 18 }}>{children}</View>;
  const strip = sketch && host && (
    <ScrollView onLayout={(e) => measure(Math.round(e.nativeEvent.layout.width))} style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center", columnGap: 18, paddingHorizontal: 12 }}>
      {app && edit.draft !== null ? (
        <>
          <Verb {...pale} label="try as B" tone={F.accent} onPress={tryB} />
          <Verb {...pale} label="cancel" onPress={() => keep(cancelled(edit))} />
        </>
      ) : app && instruments ? (
        <>
          {/* The star already has a "fold"; this strip closes under the word that opened it. */}
          <Verb {...pale} label="versions" expanded strong tone={F.accent} onPress={() => unfold(false)} />
          {edit.other === undefined && hasView(sketchKey(room, html)) && (
            <Verb
              {...pale}
              label="vary"
              onPress={() => {
                vary(room, html);
                keep(compared(edit, html));
                find2({ ...seen, menu: false });
              }}
            />
          )}
          {talk && <Verb {...pale} label={compareWord(seen.status, seen.menu)} disabled={seen.status === "loading"} onPress={() => void recent()} />}
          <Verb {...pale} label={zoom ? "fit" : "zoom"} onPress={() => setZoom(!zoom)} />
          <Verb
            {...pale}
            label="edit copy"
            onPress={() => {
              find2({ ...seen, menu: false });
              keep(editing(edit, html));
            }}
          />
        </>
      ) : (
        <>
          {group(0, (
            <>
              {app && failed[viewKey] && (
                <Verb
                  {...pale}
                  label="retry preview"
                  tone={F.accent}
                  onPress={() => {
                    flag((f) => ({ ...f, [viewKey]: false }));
                    again((a) => ({ ...a, [viewKey]: (a[viewKey] ?? 0) + 1 }));
                  }}
                />
              )}
              {app && !whole && frames() && <Verb {...pale} label="expand" tone={F.accent} onPress={() => expand(true)} />}
              <Verb {...pale} label="source" expanded={reading} strong={reading} onPress={() => unfoldSource(!reading)} />
              {app && <Verb {...pale} label="versions" expanded={false} onPress={() => unfold(true)} />}
            </>
          ))}
          {app && group(1, (
            <>
              {(pinned || hasView(viewKey)) && <Verb {...pale} label={pinned ? "remove state" : "include state"} strong={!!pinned} onPress={() => { const state = pinned ? undefined : snapshot(viewKey); setPin(state && { key: viewKey, state }); }} />}
              {canRenderWebIframe() && <Verb {...pale} label="export HTML" onPress={() => { if (!downloadSketch(out, host.theme)) toast.error(NOTICE.export); }} />}
              {talk && <Continue agentId={talk} html={out} after={() => (leave ? leave() : expand(false))} />}
            </>
          ))}
        </>
      )}
      {group(2, (
        <>
          <CanvasActions surface={host as Surface} agentId={talk} subject={{ title: sketch.title, source, kind: sketch.kind, scope: room }} />
          <MarkActions surface={host as Surface} agentId={talk} subject={app ? sketchTitle(source) + " · " + side : sketch.title} project={project} />
        </>
      ))}
      {tight && <Verb {...pale} label="more" name={"more, " + (turn + 1) + " of 3"} onPress={() => turnPage(page + 1)} />}
    </ScrollView>
  );
  return { app, edit, side, source, out, sides, tools, strip, stage, expanded, expand, zoom, setZoom, reading, failed: !!failed[viewKey] };
}
