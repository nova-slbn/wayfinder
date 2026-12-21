// The private trial page: wayfinder on a small scale. A pale floor holds the
// running proof under the trial's name; a dark leaf beside or below it holds
// what was asked and the other trials; a private mark unfolds from the strip.
import React, { createElement, useEffect, useMemo, useRef, useState, type Context, type ReactNode } from "react";
import { Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { HtmlFrame, type HtmlFrameHandle } from "@getpaseo/plugin/client/ui";
import { fitScript } from "../../client/web";
import { runtimePrefix } from "../../shared/runtime";
import { fonts, ink, type } from "./ink";
import { F, L, Notice, SHEET, Squares, Verb, body, fact, head, row, type Dom } from "./canvas-slip";
import { MarkActions, type Surface } from "./marks";
import { framePicture, offerPicture, pictureScript } from "./marks-pictures";
import { CLOSED, NOTICES, draftKey, facts, followed, layout, leave, opened, panes, shown, start, type Entry, type Opened, type Rect } from "./browser-trial";

// The floor's paper, as the star draws it.
const FLOOR = "#e4e8f2";
const web = globalThis as Dom;
const box = (r: Rect) => ({ position: "absolute" as const, left: r.x, top: r.y, width: r.w, height: r.h });
const tab = () => {
  try {
    return web.sessionStorage;
  } catch {
    /* no tab storage here */
  }
};

/** What the page's host adapter reads when a mark asks for the journal or is saved. */
export type Session = { basis: string; index: number; hash: string; onSent(): void };
type Props = {
  /** One operation of the private session. The link's secret stays with the caller. */
  call(payload: object): Promise<unknown>;
  Session: Context<Session | null>;
};

const Star = ({ size = 26 }: { size?: number }) => createElement("span", { className: "star", role: "img", "aria-label": "wayfinder", style: { width: size, height: size } });

/** The name of a work, to choose it. */
function Name({ label, chosen, onPress }: { label: string; chosen: boolean; onPress(): void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} aria-current={chosen ? "true" : undefined} onPress={onPress} style={{ minHeight: 34, justifyContent: "center" }}>
      {({ pressed, focused }: { pressed: boolean; focused?: boolean }) => (
        <Text style={{ ...type.name, fontSize: 17, lineHeight: 22, fontWeight: chosen || focused ? "700" : "400", color: pressed ? "#ffffff" : chosen ? L.accent : L.text }}>{label}</Text>
      )}
    </Pressable>
  );
}

/** The trial's web build, running in its own frame on the floor. While it runs it offers a picture of itself to draw on. */
function Proof({ html, title, hash, height, zoom }: { html: string; title: string; hash: string; height: number; zoom: boolean }) {
  const handle = useRef<HtmlFrameHandle>(null);
  const desk = useRef(framePicture((message) => handle.current?.postMessage(message), 7000, FLOOR)).current;
  const page = useMemo(() => fitScript + pictureScript + runtimePrefix(html) + html, [html]);
  const fit = () => handle.current?.postMessage({ wayfinderFit: { height, zoom } });
  useEffect(fit, [height, zoom]);
  useEffect(() => {
    const withdraw = offerPicture({ name: title, take: desk.take });
    return () => {
      withdraw();
      desk.drop();
    };
  }, [title, hash]);
  return <HtmlFrame ref={handle} html={page} fill onLoad={fit} onMessage={desk.hear} testID="wayfinder-trial" />;
}

export function TrialPage({ call, Session }: Props) {
  const size = useWindowDimensions();
  const at = layout(size.width, size.height);
  const [entries, list] = useState<Entry[]>([]);
  const [index, select] = useState(() => Number(web.history?.state?.index) || 0);
  const [page, show] = useState<Opened>();
  const [error, fail] = useState(false);
  const [closed, end] = useState(false);
  const [follow, setFollow] = useState("");
  const [zoom, setZoom] = useState(false);
  const [word, read] = useState<string>();
  // A discarded mark is not brought back by the same trial later in the session.
  const [fresh, renew] = useState(0);
  const entry = entries[index];
  const key = page && entry ? draftKey(web.location.hash, page.hash, entry.subject) : undefined;
  // The mark says for itself whether it holds anything unsaved.
  const marked = useRef(false);
  const dirty = () => marked.current;
  const mayLeave = () => leave(dirty(), (question) => web.confirm(question), tab(), key);
  const guard = useRef(dirty);
  guard.current = dirty;

  useEffect(() => {
    fonts();
    const warn = (e: Dom) => {
      if (!guard.current()) return;
      e.preventDefault();
      e.returnValue = true;
    };
    web.addEventListener("beforeunload", warn);
    call({ op: "list" })
      .then((items) => {
        const found = items as Entry[];
        select((now) => start(now, found.length));
        list(found);
      })
      .catch(() => fail(true));
    return () => web.removeEventListener("beforeunload", warn);
  }, []);
  useEffect(() => {
    if (!entries.length) return;
    // An answer for a trial no longer in view is dropped.
    let stale = false;
    call({ op: "view", index })
      .then((reply) => {
        if (stale) return;
        const trial = opened(reply, index);
        if (trial) show(trial);
        else fail(true);
      })
      .catch(() => {
        if (!stale) fail(true);
      });
    return () => {
      stale = true;
    };
  }, [entries, index]);

  function choose(next: number) {
    if (next === index || !mayLeave()) return;
    renew((n) => n + 1);
    read(undefined);
    fail(false);
    show(undefined);
    setFollow("");
    web.history.replaceState({ index: next }, "");
    select(next);
  }
  async function finish() {
    if (!mayLeave()) return;
    try {
      await call({ op: "end" });
      end(true);
    } catch {
      fail(true);
    }
  }
  /** The trial moved to a new round: show it, unless a mark here is still unsaved. */
  async function move(next: number) {
    if (dirty()) return;
    const items = (await call({ op: "list" })) as Entry[];
    web.history.replaceState({ index: next }, "");
    show(undefined);
    if (next !== index) setFollow("");
    list(items);
    select(next);
  }
  async function check() {
    try {
      const answer = followed(await call({ op: "follow", index }));
      if ("next" in answer) await move(answer.next);
      else setFollow(answer.stage);
    } catch {
      setFollow("changed");
    }
  }

  if (closed)
    return (
      <View style={{ minHeight: size.height, backgroundColor: ink.ground, alignItems: "center", justifyContent: "center", gap: 14 }}>
        <Star size={44} />
        <Text accessibilityRole="header" style={{ ...type.name, fontSize: 22, color: L.text }}>{CLOSED}</Text>
      </View>
    );

  const narrow = size.width < 700;
  const reading = entry ? panes(entry) : [];
  const several = entries.length > 1;
  // On a phone the list of trials folds into the same row of words as the panes.
  const words = [...reading.map((p) => p.word), ...(several && !at.paired ? ["trials"] : [])];
  const now = shown(words, word);
  const pane = reading.find((p) => p.word === now);
  const trials = several && (at.paired || now === "trials") && (
    <View role="group" aria-label="Trial">
      {entries.map((e, i) => (
        <Name key={i} label={e.title} chosen={i === index} onPress={() => choose(i)} />
      ))}
    </View>
  );
  const leaf: ReactNode = (
    <>
      {error && <Notice message={NOTICES.view} />}
      {follow === "changed" && <Notice message={NOTICES.follow} />}
      {several && at.paired && <Text style={{ ...head, marginTop: 0 }}>trials</Text>}
      {at.paired && trials}
      {words.length > 1 ? (
        <View style={{ ...row, marginTop: at.paired && several ? 12 : 0 }}>
          {words.map((w) => (
            <Verb key={w} label={w} strong={w === now} onPress={() => read(w)} />
          ))}
        </View>
      ) : (
        !!now && <Text style={{ ...head, marginTop: at.paired && several ? 14 : 0 }}>{now}</Text>
      )}
      {!at.paired && trials}
      {pane && (
        <View style={{ paddingTop: 4 }}>
          <Text selectable style={pane.exact ? { ...fact, fontSize: 12, lineHeight: 19, color: L.text } : { ...type.name, fontSize: 17, lineHeight: 24, color: L.text }}>{pane.text}</Text>
          {!!pane.also && <Text selectable style={{ ...body, color: L.quiet, paddingTop: 8 }}>{pane.also}</Text>}
        </View>
      )}
      {!words.length && !error && <Squares label={entry ? "nothing is written about this trial" : "no trial is listed yet"} />}
    </>
  );

  return (
    <View style={{ minHeight: at.height, backgroundColor: ink.ground }}>
      <View style={[box({ x: at.sheet.x, y: 0, w: at.sheet.w, h: at.sheet.y }), { flexDirection: "row", alignItems: "center", columnGap: 18, paddingHorizontal: at.paired ? 0 : 14 }]}>
        <Star />
        <View style={{ flex: 1 }} />
        {!!follow && follow !== "changed" && (
          <>
            <Text accessibilityLiveRegion="polite" numberOfLines={1} style={{ ...fact, color: L.open, flexShrink: 1 }}>{follow}</Text>
            <Verb label="check revision" tone={L.accent} onPress={() => void check()} />
          </>
        )}
        <Verb label="end session" onPress={() => void finish()} />
      </View>
      <View style={[box(at.sheet), { backgroundColor: FLOOR }]} />
      <View style={[box(at.cap), { alignItems: "center", justifyContent: "flex-end", paddingHorizontal: 14 }]}>
        <Text accessibilityRole="header" numberOfLines={1} style={{ ...type.name, fontSize: narrow ? 18 : 22, color: F.text }}>{entry?.title ?? ""}</Text>
        <Text selectable numberOfLines={1} style={{ ...type.fact, fontSize: 11, color: F.quiet, marginBottom: 6 }}>{entry ? facts(entry.subject) : ""}</Text>
      </View>
      <View style={box(at.proof)}>
        {page && entry ? (
          <Proof key={page.index + "\n" + page.hash} html={page.html} title={entry.title} hash={page.hash} height={at.proof.h} zoom={zoom} />
        ) : (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
            <Squares tone={F.quiet} label={error ? "no trial is open" : "the trial is opening"} />
          </View>
        )}
      </View>
      {/* The strip is a placed box of its own: a mark measures it to know where to unfold. */}
      <View style={[box(at.strip), { flexDirection: "row", alignItems: "center", columnGap: 16, paddingHorizontal: 14 }]}>
        {page && entry && (
          <>
            <Verb floor label={zoom ? "fit" : "actual size"} onPress={() => setZoom(!zoom)} />
            <View style={{ flex: 1 }} />
            <Session.Provider value={{ basis: page.basis, index: page.index, hash: page.hash, onSent: () => setFollow("working") }}>
              <MarkActions
                surface={undefined as unknown as Surface}
                subject={entry.subject}
                area="trials"
                privateOnly={!page.targets.length}
                recipients={page.targets}
                draftKey={key}
                memoryKey={[page.hash, entry.subject, fresh].join("\n")}
                onDirty={(dirty) => { marked.current = dirty; }}
              />
            </Session.Provider>
          </>
        )}
      </View>
      <View role="complementary" aria-label="About this trial" style={[box(at.leaf), { backgroundColor: SHEET }]}>
        <ScrollView contentContainerStyle={{ padding: narrow ? 14 : 18, paddingTop: narrow ? 10 : 16 }}>{leaf}</ScrollView>
      </View>
    </View>
  );
}
