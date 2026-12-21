import { DESTINATIONS, destinationLabels, type Destination } from "../shared/destinations.ts";
import { FilePasteArea, FeedbackFiles, encodeFeedback } from "./feedback-files.tsx";
import { intents, intentLabels, type Intent, type LaterNote, MAX_FEEDBACK_BYTES, MAX_FEEDBACK_FILES, type FeedbackFile } from "../shared/feedback.ts";
import { notice, splitNotice } from "../shared/notice.ts";
// The Line screen: one card per candidate, the owner's buttons, the decks' versions and a status check.
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { openExternalUrl, useRpc } from "@getpaseo/plugin/client";
import { ScrollView, TextInput as HostInput, useToast } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";
import * as ReactNative from "react-native";
import { Image, Pressable, Text, View } from "react-native";
import { look as palette, loadFonts, slbnTheme, type as typeFor } from "./look.ts";
import { laterRpc, historyRpc, type History, testTrialRpc, actRpc, compactWindowRpc, confirmProjectRpc, launchRpc, listRpc, markupRpc, mediaRpc, onboardRpc, outstandingRpc, statusRpc, settleFeedbackRpc, useVersionRpc, type Card, type ProjectSetup } from "../shared/contracts.ts";

import { MAX_MARKS, MAX_NOTE, MAX_TEXT, type MarkupDraft, type MarkupImage, type MarkupMark, type MarkupTarget, type VoiceTake, type Point } from "../shared/markup.ts";
import { PlayTake, ProofVoice } from "./proof-voice.tsx";
import { LiveProof } from "./live.tsx";
import { MarkupCanvas, PinHandle, type MarkupTool } from "./markup.tsx";

/** One of the owner's marks on a thing to try. */
type Mark = { item: number; verdict: "works" | "fails"; note?: string };

type Theme = PluginScreenProps["theme"];

/** The screen's type for this platform (look.ts); set when the screen renders. */
let T = typeFor("web");
const label = () => ({ ...T.title, textTransform: "lowercase" as const, letterSpacing: 0.6, fontWeight: "400" as const });
type Navigation = PluginScreenProps["navigation"];
type Platform = PluginScreenProps["layout"]["platform"];
type Shown = { at: number | null; mime: string; base64: string; text?: string };

const dataUri = (item: Shown) => `data:${item.mime};base64,${item.base64}`;

function clock(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** How far a proof can be drawn in or out; 1 fits it to the field. */
const ZOOMS = [0.5, 0.75, 1, 1.5, 2, 3, 4, 6];
/** The field's two heights: enough to read by, and most of a screen. */
const FIELD = { short: 340, tall: 680 };
/** Room kept free inside the field for its scroll bars. */
const EDGE = 16;

/**
 * The field a proof is shown in, under the thing it proves: a fixed height however large the proof is,
 * scrolled both ways inside, drawn in or out with its own buttons, and made taller on request.
 * `children` draws the proof for a zoom and the field's inner size.
 */
function Field(props: {
  theme: Theme; previewRatio?: number; zoomable?: boolean; scrolls?: boolean; scrollEnabled?: boolean; controls?: ReactNode;
  children(zoom: number, size: { width: number; height: number }): ReactNode;
}) {
  const c = props.theme.colors;
  const [at, setAt] = useState(ZOOMS.indexOf(1));
  const [tall, setTall] = useState(false);
  const [width, setWidth] = useState(0);
  const zoom = ZOOMS[at];
  const height = props.previewRatio ? Math.max(140, Math.min(360, Math.ceil(width / props.previewRatio) + EDGE)) : tall ? FIELD.tall : FIELD.short;
  const muted = { ...T.body, color: c.foregroundMuted, fontSize: 15 } as const;
  const body = width ? props.children(zoom, { width, height }) : null;
  return (
    <View style={{ gap: 6 }}>
      <View
        onLayout={(event) => setWidth(Math.floor(event.nativeEvent.layout.width))}
        style={{ height, borderRadius: 4, overflow: "hidden", backgroundColor: c.surface2 }}
      >
        {props.scrolls === false ? body : (
          <ScrollView scrollEnabled={props.scrollEnabled} nestedScrollEnabled style={{ height }} contentContainerStyle={{ minHeight: height }}>
            <ScrollView horizontal scrollEnabled={props.scrollEnabled} nestedScrollEnabled contentContainerStyle={{ minWidth: width - EDGE }}>
              {body}
            </ScrollView>
          </ScrollView>
        )}
      </View>
      {!props.previewRatio && <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        {props.zoomable === false ? null : <>
          <Button theme={props.theme} label="−" accessibilityLabel="Zoom out" disabled={at === 0} onPress={() => setAt(Math.max(0, at - 1))} />
          <Button theme={props.theme} label="+" accessibilityLabel="Zoom in" disabled={at === ZOOMS.length - 1} onPress={() => setAt(Math.min(ZOOMS.length - 1, at + 1))} />
          {zoom === 1 ? null : <Button theme={props.theme} label="Fit" onPress={() => setAt(ZOOMS.indexOf(1))} />}
          <Text style={muted}>{`${Math.round(zoom * 100)}%`}</Text>
        </>}
        <Button theme={props.theme} label={tall ? "Shorter" : "Taller"} onPress={() => setTall(!tall)} />
        {props.controls}
      </View>}
    </View>
  );
}

/** A picture in the field: whole at 100%, larger or smaller by the zoom, scrolled when it outgrows the field. */
function Picture(props: { item: Shown; theme: Theme; onPress?(): void; controls?: ReactNode }) {
  const [ratio, setRatio] = useState(4 / 3);
  const uri = dataUri(props.item);
  // The picture's own proportions, asked of the picture itself: the load event does not carry them everywhere.
  useEffect(() => {
    let live = true;
    Image.getSize(uri, (width, height) => { if (live && width && height) setRatio(width / height); }, () => undefined);
    return () => { live = false; };
  }, [uri]);
  return (
    <Field theme={props.theme} controls={props.controls}>
      {(zoom, size) => {
        // A little less than the field, so the whole picture shows at 100% beside the field's own scroll bar.
        const fit = Math.min(size.width - EDGE, (size.height - EDGE) * ratio);
        const width = Math.round(fit * zoom);
        const height = Math.round(width / ratio);
        return (
          <View style={{ minWidth: size.width - EDGE, minHeight: size.height - EDGE, alignItems: "center", justifyContent: "center" }}>
            <Pressable accessibilityRole={props.onPress ? "button" : "image"} onPress={props.onPress} disabled={!props.onPress}>
              <Image source={{ uri }} resizeMode="contain" style={{ width, height }} />
            </Pressable>
          </View>
        );
      }}
    </Field>
  );
}

/** Text is drawn a few hundred lines to a block, so a long log does not become one enormous element. */
const BLOCK = 200;

/** A text proof (a log, a dry run, a report), read in the field in a fixed-width face, unwrapped. */
function Writing(props: { url: string; theme: Theme; platform: Platform }) {
  const media = useRpc(mediaRpc);
  const [blocks, setBlocks] = useState<string[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    media({ url: props.url, part: "text" }).then(
      (shown) => {
        if (!live) return;
        const lines = (shown.items[0]?.text ?? "").replace(/\r\n?/g, "\n").split("\n");
        const made: string[] = [];
        for (let from = 0; from < lines.length; from += BLOCK) made.push(lines.slice(from, from + BLOCK).join("\n"));
        setBlocks(made);
      },
      (failure) => live && setProblem(String((failure as Error).message ?? failure)),
    );
    return () => { live = false; };
  }, [props.url]);
  const c = props.theme.colors;
  const muted = { ...T.body, color: c.foregroundMuted, fontSize: 15 } as const;
  if (problem) return <Text style={muted}>Could not show the text here: {problem}</Text>;
  if (!blocks) return <Text style={muted}>Loading the text…</Text>;
  const face = props.platform === "ios" ? "Menlo" : "monospace";
  return (
    <Field theme={props.theme}>
      {(zoom) => (
        <View style={{ padding: 10 }}>
          {blocks.map((block, index) => (
            <Text key={index} selectable style={{ fontFamily: face, fontSize: 13 * zoom, lineHeight: Math.round(19 * zoom), color: c.foreground }}>{block}</Text>
          ))}
        </View>
      )}
    </Field>
  );
}

/** React Native Web draws a real <video> through this; phones have no such element. */
const createElement = (ReactNative as unknown as { unstable_createElement?: (type: string, props: Record<string, unknown>) => ReactElement }).unstable_createElement;

/** A recording: the video itself where the app can draw one (desktop), else its frames played in turn (phone, no sound). */
function Recording(props: { url: string; theme: Theme; platform: Platform }) {
  const media = useRpc(mediaRpc);
  const muted = { ...T.body, color: props.theme.colors.foregroundMuted, fontSize: 15 } as const;
  const video = props.platform === "web" && !!createElement;
  const [frames, setFrames] = useState<Shown[] | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    let made: string | null = null;
    const fail = (failure: unknown) => live && setProblem(String((failure as Error).message ?? failure));
    if (video) {
      media({ url: props.url, part: "video" }).then((shown) => {
        const item = shown.items[0];
        const g = globalThis as unknown as { atob(text: string): string; Blob: new (parts: unknown[], options: { type: string }) => unknown; URL: { createObjectURL(blob: unknown): string } };
        const binary = g.atob(item.base64);
        const bytes = new Uint8Array(binary.length);
        for (let at = 0; at < binary.length; at += 1) bytes[at] = binary.charCodeAt(at);
        made = g.URL.createObjectURL(new g.Blob([bytes], { type: item.mime }));
        if (live) setSource(made);
      }, fail);
    } else {
      media({ url: props.url, part: "stills" }).then((shown) => live && setFrames(shown.items), fail);
    }
    return () => {
      live = false;
      if (made) (globalThis as unknown as { URL: { revokeObjectURL(url: string): void } }).URL.revokeObjectURL(made);
    };
  }, [props.url, video]);
  // The phone player: the next frame when the current one's time is up.
  useEffect(() => {
    if (!frames || frames.length < 2 || !playing) return;
    const step = Math.max(100, ((frames[1].at ?? 0) - (frames[0].at ?? 0)) * 1000);
    const timer = setTimeout(() => setIndex((index + 1) % frames.length), step);
    return () => clearTimeout(timer);
  }, [frames, index, playing]);
  if (problem) return <Text style={muted}>Could not show the recording here: {problem}</Text>;
  if (video) {
    return source && createElement
      ? <Field theme={props.theme} zoomable={false} scrolls={false}>
          {(_zoom, size) => createElement("video", { src: source, controls: true, autoPlay: false, playsInline: true, style: { width: "100%", height: size.height, objectFit: "contain", backgroundColor: "black" } })}
        </Field>
      : <Text style={muted}>Loading the recording…</Text>;
  }
  if (!frames) return <Text style={muted}>Loading the recording…</Text>;
  if (!frames.length) return <Text style={muted}>The recording has no frames to show.</Text>;
  const frame = frames[Math.min(index, frames.length - 1)];
  const end = frames[frames.length - 1].at ?? 0;
  return (
    <Picture item={frame} theme={props.theme} onPress={() => setPlaying(!playing)} controls={<>
      <Button theme={props.theme} label={playing ? "Pause" : "Play"} onPress={() => setPlaying(!playing)} />
      <Button theme={props.theme} label="−5 s" onPress={() => setIndex(Math.max(0, index - 10))} />
      <Button theme={props.theme} label="+5 s" onPress={() => setIndex(Math.min(frames.length - 1, index + 10))} />
      <Text style={muted}>{clock(frame.at ?? 0)} / {clock(end)} · no sound</Text>
    </>} />
  );
}

/** A short readable name from a file address: "reversetrainer-live-quiz-recording-60534f7.mp4" → "Reversetrainer live quiz recording". */
function shortName(url: string): string {
  const file = decodeURIComponent(url.split("?")[0].split("/").pop() ?? url);
  const words = file.replace(/\.[A-Za-z0-9]+$/, "").replace(/[-_.]+[0-9a-f]{7,40}$/i, "").replace(/[-_.]+/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : file;
}

/** One picture, recording or text: its name, which shows or hides it in a field underneath. */
function Evidence(props: { link: Card["links"][number]; theme: Theme; platform: Platform; markup?: MarkupTarget; name?: string; initialView?: boolean; caption?: string; detail?: string }) {
  const [mode, setMode] = useState<"closed" | "view" | "edit">(props.initialView ? "view" : "closed");
  const shown = mode !== "closed";
  const editing = mode === "edit";
  const c = props.theme.colors;
  const muted = { ...T.body, color: c.foregroundMuted, fontSize: 15 } as const;
  const { link } = props;
  const name = props.name ?? shortName(link.url);
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${shown ? "Hide" : "Show"} ${name}`}
        onPress={() => setMode(shown ? "closed" : "view")}
        style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 }}
      >
        <Text style={{ color: c.foregroundMuted, width: 14 }}>{shown ? "▾" : "▸"}</Text>
        <Text style={{ ...T.body, color: palette.ink, fontSize: 16, flex: 1 }}>{name}</Text>
        <Text style={muted}>{props.caption ?? (link.media === "video" ? "video" : link.media === "text" ? "text" : "picture")}</Text>
      </Pressable>
      {props.markup ? <Button theme={props.theme} label={editing ? "Close markup" : "Mark up image"}
        onPress={() => setMode(editing ? "view" : "edit")} /> : null}
      {shown ? (
        <View style={{ gap: 6 }}>
          {props.detail ? <Text style={muted}>{props.detail}</Text> : null}
          {name !== link.label ? <Text style={muted}>{link.label}</Text> : null}
          {link.media === "image" ? (editing && props.markup
            ? <InlineMarkup key={JSON.stringify(props.markup)} target={props.markup} theme={props.theme} />
            : <LinkedPicture url={link.url} theme={props.theme} />)
            : link.media === "text" ? <Writing url={link.url} theme={props.theme} platform={props.platform} />
            : <Recording url={link.url} theme={props.theme} platform={props.platform} />}
          <Pressable accessibilityRole="link" onPress={() => void openExternalUrl(link.url)}>
            <Text style={{ ...T.body, fontSize: 16, color: c.accent }}>Download the original</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const MARKUP_TOOLS: { value: MarkupTool; label: string }[] = [
  { value: "comment", label: "Pin comment" }, { value: "draw", label: "Draw" },
  { value: "text", label: "Text" }, { value: "fill", label: "Fill area" }, { value: "pan", label: "Pan" },
];
const MARKUP_COLORS = [
  { label: "Coral", value: "#ff5858" }, { label: "Gold", value: "#ffd579" },
  { label: "Blue", value: "#4e8ae0" }, { label: "Purple", value: "#674a9f" },
  { label: "White", value: "#ffffff" }, { label: "Black", value: "#171717" },
];
type Entry = { includeAudio?: boolean; subject?: string; take?: VoiceTake; kind: "text" | "comment"; at: Point; text: string; index?: number; color: string };

function IntentPicker({theme, value, select, disabled}: {
  theme: Theme; value: Intent; select(value: Intent): void; disabled: boolean;
}) {
  return <View style={{flexDirection:"row", flexWrap:"wrap", gap:6}}>
    {intents.map(key => <Button key={key} theme={theme} disabled={disabled}
      label={intentLabels[key]} kind={value === key ? "primary" : "plain"} selected={value === key} onPress={() => select(key)} />)}
  </View>;
}

function FeedbackHistory({card, theme, navigation}: {card: Card; theme: Theme; navigation: Navigation}) {
  const read = useRpc(historyRpc);
  const [items, setItems] = useState<History | null>(null);
  const [expanded, expand] = useState(false);
  const toast = useToast();
  useEffect(() => {
    let active = true;
    if (expanded) read({id: card.id}).then(rows => { if (active) setItems(rows); },
      () => { if (active) { expand(false); toast.error(["Things that did not answer", "I left the trial as it was.", "The feedback history did not arrive.", "Open Feedback history again.", "history-unavailable"].join("\n\n")); } });
    return () => { active = false; };
  }, [expanded, card.id, card.lastFeedbackAt, card.round, card.stage, read]);
  const body = {...T.body, color:theme.colors.foreground, fontSize:16} as const;
  return <View style={{gap:8}}>
    <Button theme={theme} label={expanded ? "Hide history" : "Feedback history"} onPress={() => expand(!expanded)} />
    {expanded && items?.map((item,i) => {
      const next = item.next;
      return <View key={i} style={{gap:4, paddingVertical:6}}>
        <Text style={body}>{intentLabels[item.intent ?? "change"]} · {item.commit.slice(0,7)} · round {item.round}</Text>
        <Text selectable style={body}>{[item.text, ...item.marks.map(m => `Item ${m.item} · ${m.verdict} ${m.note ?? ""}`),
          item.files ? `Attachments · ${item.files}` : ""].filter(Boolean).join("\n")}</Text>
        {navigation && item.agentId && <Button theme={theme} label="Open conversation" onPress={() => navigation.openAgent({agentId:item.agentId!})} />}
        {next && <Text selectable style={body}>Next submission · {next.commit.slice(0,7)} · round {next.round}{"\n"}{next.summary}</Text>}
        {next?.evidence && <Text style={{...body, color:theme.colors.foregroundMuted}}>
          Checks · {next.evidence.checks} · Review · {next.evidence.review}
          {next.evidence.unverified && `\nUnverified · ${next.evidence.unverified}`}
        </Text>}
      </View>;
    })}
  </View>;
}

function Later({theme, open}: {theme: Theme; open?: (id: string) => void}) {
  const read = useRpc(laterRpc);
  const [notes, setNotes] = useState<LaterNote[]>();
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const load = useCallback(async (dismiss?: string) => {
    setBusy(true);
    try { setNotes(await read({dismiss})); setConfirm(""); }
    catch { toast.error(["Things that did not answer", "I could not confirm the Later list.", "The host did not return the notes.", "Reopen Later to check the saved list.", "later-unavailable"].join("\n\n")); }
    finally { setBusy(false); }
  }, [read]);
  useEffect(() => { void load(); }, [load]);
  const body = {...T.body, color:theme.colors.foreground, fontSize:16} as const;
  return <>
    {notes?.length === 0 && <Text style={body}>No notes kept for later.</Text>}
    {notes?.map(n => <View key={n.key} style={{gap:6, paddingVertical:8}}>
      <Text style={{...body,color:theme.colors.foregroundMuted}}>{n.project} · {n.title} · {n.revision.slice(0,7)} · round {n.round}</Text>
      <Text selectable style={body}>{n.text}</Text>
      <View style={{flexDirection:"row", flexWrap:"wrap", gap:6}}>
        {open && <Button theme={theme} label="Open candidate" onPress={() => open(n.id)} />}
        <Button theme={theme} disabled={busy} label={confirm === n.key ? "Confirm remove" : "Remove note"}
          onPress={() => confirm === n.key ? void load(n.key) : setConfirm(n.key)} />
        {confirm === n.key && <Button theme={theme} disabled={busy} label="Cancel" onPress={() => setConfirm("")} />}
      </View>
    </View>)}
  </>;
}

function InlineMarkup({ target, theme, pin, draw = false, archived = false }: { archived?: boolean; draw?: boolean; target: MarkupTarget; theme: Theme; pin?: Point & { subject?: string } }) {
  const rpc = useRpc(markupRpc);
  const compact = ReactNative.useWindowDimensions().width < 680;
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [draft, setDraft] = useState<MarkupDraft>({ marks: [], note: "" });
  const [recordingBusy, setRecordingBusy] = useState(false);
  const [destination, setDestination] = useState<string>();
  const [image, setImage] = useState<MarkupImage | null>(null);
  const [tool, setTool] = useState<MarkupTool>(draw ? "draw" : "comment");
  const [color, setColor] = useState(MARKUP_COLORS[0].value);
  const [hex, setHex] = useState(MARKUP_COLORS[0].value);
  const [entry, setEntry] = useState<Entry | null>(pin ? { kind: "comment", at: { x: pin.x, y: pin.y }, subject: pin.subject, text: "", color: "#ffd579" } : null);
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const c = theme.colors;
  const body = { ...T.body, color: c.foreground, fontSize: 15 } as const;
  const input = { ...body, minHeight: 44 };
  const requestProblem = () => notice("markup-request-unanswered",
    "The editor kept its current marks.", "The host did not return a result.", "Check the Line card before sending again.");
  useEffect(() => {
    let live = true;
    void rpc({ action: "load", target }).then((result) => {
      if (!live) return;
      if (result.ok && result.image && result.draft) { setImage(result.image); setDraft(result.draft); setDestination(result.destination); }
      else setStatus(result.message);
    }, () => { if (live) setStatus(requestProblem()); });
    return () => { live = false; };
  }, []);
  const queued = useRef<MarkupDraft | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const writes = useRef(Promise.resolve());
  const mounted = useRef(true);
  const flush = () => {
    clearTimeout(timer.current);
    const next = queued.current;
    queued.current = null;
    if (next) writes.current = writes.current.then(async () => {
      try {
        const result = await rpc({ action: "save", target, draft: next });
        if (mounted.current && !queued.current) setStatus(result.ok ? "Saved" : result.message);
      } catch { if (mounted.current) setStatus(requestProblem()); }
    });
    return writes.current;
  };
  const saveSoon = (next: MarkupDraft) => {
    queued.current = next;
    clearTimeout(timer.current);
    setStatus("Saving…");
    timer.current = setTimeout(flush, 350);
  };
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; void flush(); };
  }, []);
  const edit = (next: MarkupDraft) => { setDraft(next); saveSoon(next); setSent(false); };
  const add = (mark: MarkupMark) => edit({ ...draft, marks: [...draft.marks, mark] });
  const withEntry = (current = entry, base = draft): MarkupDraft => {
    if (!current) return base;
    const { kind, at, text, color: ink, take } = current;
    const mark = { kind, at, text: text.trim(), color: ink, ...(kind === "comment" ? { subject: current.subject, take, includeAudio: !!take && current.includeAudio } : {}) } as MarkupMark;
    return { ...base, marks: current.index === undefined ? [...base.marks, mark]
      : base.marks.map((old, index) => index === current.index ? mark : old) };
  };
  const changeEntry = (next: Entry) => {
    setEntry(next);
    saveSoon(next.text.trim() || next.take ? withEntry(next) : draft);
    setSent(false);
  };
  const apply = () => {
    edit(withEntry());
    setEntry(null);
  };
  const deliver = async (action: "save" | "send") => {
    setPending(true);
    try {
      const next = entry && !entry.text.trim() && !entry.take ? draft : withEntry();
      if (entry) { setDraft(next); setEntry(null); }
      await flush();
      const result = await rpc({ action, target, intent:next.intent, draft: next });
      setStatus(result.message);
      if (result.ok && action === "send") setSent(true);
    } catch { setStatus(requestProblem()); }
    finally { setPending(false); }
  };
  const current = useRef({draft, entry});
  current.current = {draft, entry};
  const attach = async (files: File[]) => {
    const existing = draft.files ?? [];
    const used = existing.reduce((n, f) => n + atob(f.base64).length, 0);
    if (existing.length + files.length > MAX_FEEDBACK_FILES || used + files.reduce((n, f) => n + f.size, 0) > MAX_FEEDBACK_BYTES) {
      setStatus(notice("feedback-file-limit", "I kept your attachments.",
        "One message holds eight files totalling 8 MiB.", "Choose fewer or smaller files."));
      return;
    }
    setPending(true);
    try {
      const encoded = await Promise.all(files.map(encodeFeedback));
      if (!mounted.current) return;
      const {draft: latest, entry: active} = current.current;
      const next = {...latest, files: [...(latest.files ?? []), ...encoded]};
      edit(next);
      if (active && (active.text.trim() || active.take)) saveSoon(withEntry(active, next));
    } catch { setStatus(requestProblem()); }
    finally { if (mounted.current) setPending(false); }
  };
  if (!image) return status ? <Message text={status} theme={theme} /> : <Text style={body}>Loading markup…</Text>;
  const atLimit = draft.marks.length >= MAX_MARKS;
  const uri = `data:${image.mime};base64,${image.base64}`;
  const ratio = image.width / image.height;
  if (archived) return <View><MarkupCanvas uri={uri} width={300} height={300/ratio} tool="pan" color={color}
    marks={draft.marks} enabled={false} onMark={() => {}} onPlace={() => {}} />
    {draft.marks.map((m,i) => m.kind === "comment" ? <View key={i}><Text style={body}>{m.text}</Text>{m.take && <PlayTake take={m.take} color={c.foreground} />}</View> : null)}
    <Text style={body}>{draft.note}</Text></View>;
  const instructions = tool === "comment" ? "Place a pin or drag one to move it."
    : tool === "text" ? "Tap or click where the new text belongs."
    : tool === "draw" ? "Draw directly on the proof."
    : tool === "fill" ? "Drag over the area to fill with this color." : "Scroll the proof or change its zoom.";
  let commentNumber = 0;

  const editor = <View style={{ gap: 8 }}>
    {!entry && <>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {MARKUP_TOOLS.map((option) => <Button key={option.value} theme={theme} label={option.label}
        kind={tool === option.value ? "primary" : "plain"} disabled={pending || !!entry} onPress={() => setTool(option.value)} />)}
      <Button theme={theme} label="Undo" disabled={pending || !!entry || !draft.marks.length}
        onPress={() => edit({ ...draft, marks: draft.marks.slice(0, -1) })} />
    </View>
    {tool !== "comment" && tool !== "pan" ? <View style={{ flexDirection: "row", gap: 5, flexWrap: "wrap" }}>
      {MARKUP_COLORS.map((ink) => <Pressable key={ink.value} accessibilityRole="button" accessibilityLabel={ink.label}
        accessibilityState={{ selected: color === ink.value, disabled: pending || !!entry }}
        disabled={pending || !!entry} onPress={() => { setColor(ink.value); setHex(ink.value); }} style={{ minWidth: 44, minHeight: 44, alignItems: "center",
          justifyContent: "center" }}>
        <View pointerEvents="none" style={{ width: 19, height: 19, borderRadius: color === ink.value ? 1 : 10, backgroundColor: ink.value, borderWidth: 1, borderColor: c.foregroundMuted }} />
      </Pressable>)}
      <TextInput accessibilityLabel="Hex color" autoCapitalize="none" autoCorrect={false} maxLength={7} value={hex}
        editable={!pending && !entry} onChangeText={(value) => { setHex(value); if (/^#[0-9a-f]{6}$/i.test(value)) setColor(value); }}
        onBlur={() => setHex(color)} style={{ ...input, width: 96 }} />
    </View> : null}
    <Text style={body}>{atLimit && tool !== "pan" ? `Undo a mark before adding more. This proof holds ${MAX_MARKS} marks.` : instructions}</Text>
    {(tool === "comment" || tool === "text") && !entry ? <Button theme={theme} label="Place at center"
      disabled={pending || atLimit} onPress={() => setEntry({ kind: tool, text: "", color: tool === "comment" ? "#ffd579" : color, at: { x: .5, y: .5 } })} /> : null}
    </>}
    <View style={{ flexDirection: entry && !compact ? "row" : "column", gap: 8 }}>
    <View style={{ flex: entry && !compact ? 2 : undefined, minWidth: 0 }}>
    <Field theme={theme} previewRatio={entry ? ratio : undefined} scrollEnabled={tool === "pan"}>
      {(zoom, size) => {
        const width = Math.max(1, Math.round(Math.min(size.width - EDGE, (size.height - EDGE) * ratio) * zoom));
        const height = Math.max(1, Math.round(width / ratio));
        return <View style={{ minWidth: size.width - EDGE, minHeight: size.height - EDGE, alignItems: "center", justifyContent: "center" }}>
          <MarkupCanvas uri={uri} width={width} height={height} tool={tool} color={color} marks={tool === "comment" ? draft.marks.filter(mark => mark.kind !== "comment") : draft.marks}
            enabled={!pending && ((!entry && !atLimit) || entry?.kind === "text")} onMark={add} onPlace={(at) => {
              if (tool === "comment") setEntry({ kind: "comment", at, color: "#ffd579", text: "" });
              if (entry?.kind === "text") { changeEntry({ ...entry, at }); return; }
              if (tool === "text") setEntry({ kind: "text", at: { x: Math.min(at.x, 0.84), y: Math.min(at.y, 0.85) }, color, text: "" });
            }}>
            {draft.marks.map((mark, index) => mark.kind === "comment" && tool === "comment" ?
              <PinHandle key={index} at={entry?.index === index ? entry.at : mark.at} width={width} height={height}
                number={draft.marks.slice(0, index + 1).filter(m => m.kind === "comment").length}
                disabled={recordingBusy || pending} open={() => {
                  if (entry?.index === index) return;
                  if (entry?.text.trim()) edit(withEntry());
                  setEntry({ ...mark, index });
                }} move={at => {
                  if (entry?.index === index) changeEntry({ ...entry, at, subject: undefined });
                  else {
                    const next = entry?.text.trim() || entry?.take ? withEntry() : draft;
                    edit({ ...next, marks: next.marks.map((m, i) => i === index ? { ...mark, at, subject: undefined } : m) });
                    setEntry(null);
                  }
                }} /> : null)}
            {entry?.kind === "text" ? <TextInput accessibilityLabel="Text on the proof" autoFocus value={entry.text}
              onChangeText={(text) => changeEntry({ ...entry, text })} maxLength={MAX_TEXT}
              style={{ ...input, position: "absolute", left: entry.at.x * width, top: Math.min(height - 44, entry.at.y * height),
                width: Math.min(width - entry.at.x * width, 210) }} /> : null}
            {entry?.kind === "comment" && entry.index === undefined ? <PinHandle at={entry.at} width={width} height={height}
              number={draft.marks.filter(m => m.kind === "comment").length + 1} disabled={pending || recordingBusy}
              open={() => {}} move={at => changeEntry({ ...entry, at, subject: undefined })} /> : null}
          </MarkupCanvas>
        </View>;
      }}
    </Field></View>
    {entry ? <View style={{ flex: !compact ? 1 : undefined, gap: 5 }}>
      {entry.subject ? <Text selectable style={body}>{entry.subject}</Text> : null}
      {entry.kind === "comment" ? <TextInput accessibilityLabel="Pinned comment" placeholder="What should change here?"
        autoFocus multiline value={entry.text} onChangeText={(text) => changeEntry({ ...entry, text })} maxLength={MAX_TEXT} style={input} /> : null}
      {entry.kind === "comment" ? <ProofVoice target={target} onBusy={setRecordingBusy} destination={destination}
        color={c.foreground} take={entry.take} onWords={words => changeEntry({ ...entry, text: words })}
        onTake={async take => {
          const updated = { ...entry, take, includeAudio: take ? entry.includeAudio : false };
          const removeEmptyPin = !take && !entry.text.trim();
          const next = removeEmptyPin
            ? { ...draft, marks: draft.marks.filter((_, index) => index !== entry.index) }
            : withEntry(updated);
          setEntry({ ...updated, index: removeEmptyPin ? undefined : entry.index ?? draft.marks.length });
          edit(next);
          setPending(true);
          try {
            await flush();
          } finally { setPending(false); }
        }} /> : null}
      {entry.take ? <Button theme={theme} label={entry.includeAudio ? "Exclude audio from feedback" : "Include audio with feedback"}
        disabled={pending} onPress={() => changeEntry({ ...entry, includeAudio: !entry.includeAudio })} /> : null}
      <View style={{ flexDirection: "row", gap: 6 }}>
        <Button theme={theme} kind="primary" label="Done" disabled={pending || recordingBusy || (!entry.text.trim() && !entry.take)} onPress={apply} />
        <Button theme={theme} label="Cancel" disabled={pending || recordingBusy} onPress={() => { saveSoon(draft); setEntry(null); }} />
      </View>
    </View> : null}</View>
    {draft.marks.some(mark => mark.kind === "comment") ? <Button theme={theme} label={commentsOpen ? "Hide comments" :
      `Review ${draft.marks.filter(mark => mark.kind === "comment").length} comment${draft.marks.filter(mark => mark.kind === "comment").length === 1 ? "" : "s"}`}
      onPress={() => setCommentsOpen(!commentsOpen)} /> : null}
    {draft.marks.map((mark, index) => ((commentsOpen && mark.kind === "comment") || mark.kind === "text") ? (
      <View key={index} style={{ flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: entry?.index === index ? c.surface2 : undefined }}>
        <Text selectable style={{ ...body, flex: 1 }}>{mark.kind === "comment" ? `${++commentNumber}. ` : "On image · "}{mark.text}</Text>
        <Button theme={theme} label="Edit" accessibilityLabel={mark.kind === "comment" ? `Edit pinned comment ${commentNumber}` : "Edit text on the proof"}
          disabled={pending || recordingBusy} onPress={() => { if (entry?.text.trim()) edit(withEntry()); setEntry({ ...mark, index }); }} />
      </View>
    ) : null)}
    {!entry && <TextInput accessibilityLabel="Note for the agent" placeholder="Note for the agent (optional)" placeholderTextColor={c.foregroundMuted}
      editable={!pending} multiline value={draft.note} maxLength={MAX_NOTE} onChangeText={(note) => edit({ ...draft, note })} style={input} />}
    <IntentPicker theme={theme} value={draft.intent ?? "change"} disabled={pending || recordingBusy} select={intent => {
      const next = {...draft, intent};
      setDraft(next);
      saveSoon(entry?.text.trim() || entry?.take ? withEntry(entry, next) : next);
      setSent(false);
    }} />
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {status && status !== "Saved" && status !== "Saving…" && !sent ? <Button theme={theme} label="Retry save" onPress={() => void deliver("save")} /> : null}
      <Button theme={theme} label={pending ? "Working…" : draft.intent && draft.intent !== "change" ? "Send to chat" : "Send to agent"} kind="primary"
        disabled={pending || recordingBusy || (sent && !entry) || (!!entry && !entry.text.trim() && !entry.includeAudio && !draft.files?.length) || (!entry && !target.frame && !target.capture && !draft.note.trim() && !draft.marks.length && !draft.files?.length)} onPress={() => void deliver("send")} />
    </View>
    {draft.files?.map((file, i) => <Button key={i} theme={theme} label={`Remove ${file.name}`} disabled={pending}
      onPress={() => { const next = {...draft, files: draft.files?.filter((_, n) => n !== i)}; edit(next);
        if (entry?.text.trim() || entry?.take) saveSoon({...withEntry(), files: next.files}); }} />)}
    {status ? <Message text={status} theme={theme} /> : null}
  </View>;
  return ReactNative.Platform.OS === "web" ? <FilePasteArea color={c.foreground} busy={pending || recordingBusy}
    add={files => void attach(files)}>{editor}</FilePasteArea> : editor;
}

/** A picture link, loaded when the card shows it. */
function LinkedPicture(props: { url: string; theme: Theme }) {
  const media = useRpc(mediaRpc);
  const [item, setItem] = useState<Shown | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    media({ url: props.url, part: "image" }).then(
      (shown) => live && setItem(shown.items[0] ?? null),
      (failure) => live && setProblem(String((failure as Error).message ?? failure)),
    );
    return () => { live = false; };
  }, [props.url]);
  const muted = { ...T.body, color: props.theme.colors.foregroundMuted, fontSize: 15 } as const;
  if (problem) return <Text style={muted}>Could not show the picture here: {problem}</Text>;
  return item ? <Picture item={item} theme={props.theme} /> : <Text style={muted}>Loading the picture…</Text>;
}
type Listing = { cards: Card[]; decks: { command: string; current: string | null; versions: string[] }[]; projects: ProjectSetup[] };
type Status = { host: string; rows: { label: string; value: string; tone: "ok" | "warn" }[] };

const LABELS: Record<string, string> = {
  resolve: "Send conflict to agent", repair: "Repair submission", accept: "Accept change", file: "Retry filing", cleared: "I removed it", feedback: "Send feedback", reject: "Reject", rebuild: "Build again", retry: "Run again",
};

function toneColor(theme: Theme, tone: Card["tone"]): string {
  void theme;
  return palette.tone[tone];
}

function ago(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 1440)} d ago`;
}

function TextInput({ style, ...props }: React.ComponentProps<typeof HostInput>) {
  const [focused, setFocused] = useState(false);
  return <HostInput {...props}
    onFocus={event => { setFocused(true); props.onFocus?.(event); }}
    onBlur={event => { setFocused(false); props.onBlur?.(event); }}
    placeholderTextColor={focused ? palette.amber : props.placeholderTextColor}
    style={[style, ReactNative.Platform.OS === "web" && ({ outlineStyle: "none" } as unknown as ReactNative.TextStyle),
      focused && { color: palette.amber }]} />;
}

function Button(props: { label: string; onPress(): void; theme: Theme; kind?: "primary" | "danger" | "plain"; disabled?: boolean; accessibilityLabel?: string; selected?: boolean; tab?: boolean }) {
  const [focus, setFocus] = useState(false);
  const [hover, setHover] = useState(false);
  const primary = props.kind === "primary";
  const ink = props.kind === "danger" ? palette.rose : primary ? "#bcbbff" : palette.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      accessibilityState={{ disabled: !!props.disabled, selected: props.selected }}
      disabled={props.disabled}
      onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
      onHoverIn={() => setHover(true)} onHoverOut={() => setHover(false)}
      onPress={props.onPress}
      style={{ minWidth: 44, maxWidth: "100%", minHeight: 44, justifyContent: "center",
        paddingHorizontal: 4, opacity: props.disabled ? 0.55 : 1,
        ...(ReactNative.Platform.OS === "web" ? { outlineStyle: "none" } : {}) } as ReactNative.ViewStyle}
    >
      {({ pressed }) => <Text style={{ ...label(), fontSize: props.tab ? 17 : 15,
        color: pressed ? palette.work : focus ? palette.amber : hover ? palette.ink : ink,
        fontWeight: primary || focus ? "700" : "400", fontStyle: props.selected || focus ? "italic" : "normal" }}>
        {props.label}
      </Text>}
    </Pressable>
  );
}

function Message({ text, theme, children }: { text: string; theme: Theme; children?: ReactNode }) {
  const { body, code } = splitNotice(text);
  const paragraphs = body.split("\n\n");
  const standard = !!code && paragraphs.length >= 2;
  return <View style={{ gap: 4 }}>
    {paragraphs.filter(Boolean).map((part, i) => <Text key={i} selectable
      style={{ ...T.body, color: standard && i === 1 ? palette.ink : theme.colors.foreground,
        fontWeight: standard && i === 1 ? "700" : "400", fontSize: 16, lineHeight: 21 }}>{part}</Text>)}
    {children}
    {code ? <Text selectable style={{ color: palette.label, fontSize: 12, fontFamily: "monospace" }}>{code}</Text> : null}
  </View>;
}

/** A passage as it was and as it is, the old lines struck through. */
function Passage(props: { passage: { file: string; before: string; after: string }; theme: Theme }) {
  const c = props.theme.colors;
  return <View style={{ gap: 4 }}>
    {props.passage.before ? <Text selectable style={{ ...T.body, fontSize: 16, color: c.foregroundMuted, textDecorationLine: "line-through" }}>{props.passage.before}</Text> : null}
    {props.passage.after ? <Text selectable style={{ ...T.body, fontSize: 16, color: c.foreground }}>{props.passage.after}</Text> : <Text style={{ color: c.foregroundMuted, fontSize: 13 }}>(removed)</Text>}
  </View>;
}

function TrialSection(props: {
  trial: NonNullable<Card["trial"]>; target: Omit<MarkupTarget, "item" | "side">; theme: Theme; platform: Platform; marks: Record<number, Mark>; canMark: boolean;
  inspectLive: boolean; onMark(mark: Mark): void; onClear(item: number): void;
}) {
  const { trial, theme } = props;
  const c = theme.colors;
  const body = { ...T.body, color: c.foreground, fontSize: 16, lineHeight: 23 } as const;
  const muted = { ...T.body, color: c.foregroundMuted, fontSize: 15 } as const;
  const firstLive = trial.items.findIndex(item => item.proof?.live) + 1;
  const shown = (link: NonNullable<NonNullable<Card["trial"]>["items"][number]["proof"]>, label: string, item: number, side: MarkupTarget["side"], scene: string) => {
    if (link.live && !props.inspectLive) return null;
    return link.live ? <LiveProof key={JSON.stringify([props.target, item, side, link.url])} target={{ ...props.target, item, side }} theme={theme} canEdit={props.canMark} scene={scene} primary={item === firstLive && side === "proof"}
        renderMarkup={(target, pin, draw) => <InlineMarkup draw={draw} key={target.frame} target={target} pin={pin} theme={theme} />} />
    : link.media
    ? <Evidence initialView={link.media === "image" && (item === 1 || side === "before")} link={{ label, url: link.url, open: false, media: link.media }} theme={theme} platform={props.platform} markup={link.markup ? { ...props.target, item, side } : undefined} />
    : <Button theme={theme} kind="plain" label={`Open: ${label}`} onPress={() => void openExternalUrl(link.url)} />;
  };
  return <View style={{ gap: 10 }}>
    {!trial.items.length ? <Text style={muted}>{trial.intro}</Text> : null}
    {trial.joined.length ? <Text style={muted}>{`Accepted together with ${trial.joined.map((other) => `${other.title} (${other.id}, ${other.stage})`).join("; ")}.`}</Text> : null}
    {trial.items.map((item, index) => ({ item, number: index + 1 })).sort((a, b) => Number(!!b.item.proof?.live) - Number(!!a.item.proof?.live)).map(({ item, number }) => {
      const mark = props.marks[number];
      return <View key={number} style={{ gap: 4, paddingVertical: 4 }}>
        <Text accessibilityRole="header" style={{ ...T.title, color: mark ? (mark.verdict === "works" ? palette.work : palette.rose) : palette.ink, fontSize: 21 }}>{item.title}</Text>
        {item.passage ? <Passage passage={item.passage} theme={theme} /> : <Text style={body}>{item.expect.split(/(`[^`\n]+`)/g).map((part, i) =>
          part.startsWith("`") && part.endsWith("`") && part.length > 2
            ? <Text key={i} style={{ fontWeight: "700", color: palette.ink }}>{part.slice(1, -1)}</Text> : part)}</Text>}
        {item.before ? shown(item.before, `before ${number}`, number, "before", item.title) : null}
        {item.proof ? shown(item.proof, item.before ? `after ${number}` : `proof ${number}`, number, "proof", item.title) : null}
        {props.canMark ? <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          {(["works", "fails"] as const).map((verdict) => (
            <Button key={verdict} selected={mark?.verdict === verdict} theme={theme} kind={mark?.verdict === verdict ? "primary" : "plain"}
              label={verdict === "works" ? trial.works : trial.fails}
              onPress={() => mark?.verdict === verdict ? props.onClear(number) : props.onMark({ item: number, verdict, ...(mark?.note ? { note: mark.note } : {}) })} />
          ))}
        </View> : null}
        {props.canMark && mark ? <TextInput value={mark.note ?? ""} multiline
          onChangeText={(note) => props.onMark({ ...mark, note })}
          placeholder={item.passage ? "Your rewrite or comment (optional)" : "What you saw (optional)"} placeholderTextColor={c.foregroundMuted}
          accessibilityLabel={`Note on item ${number}`}
          style={{ ...T.body, fontSize: 16, color: palette.ink, paddingVertical: 10, minHeight: 44 }} /> : null}
      </View>;
    })}
  </View>;
}

// Kept only for the life of this screen. Never persist files or setup credentials.
type TrialExpectation = { round: number; lastFeedback: string };
type Draft = { intent: Intent; lastFeedback: string; captures: string[]; text: string; files: File[]; revision: string; round: number; marks: Record<number, Mark>; feedbackOpen: boolean; sending: boolean };
type Drafts = Map<string, Draft>;
function CandidateCard(props: { refresh(): Promise<void>; drafts: Drafts; setDrafts: React.Dispatch<React.SetStateAction<Drafts>>; card: Card; theme: Theme; platform: Platform; navigation: Navigation; focused?: boolean; busy: boolean; openCandidate?(id: string): void; onAct(action: string, text?: string, revision?: string, marks?: Mark[], attachments?: FeedbackFile[], expected?: TrialExpectation, intent?: Intent): Promise<boolean> }) {
  const { card, theme } = props;
  const c = theme.colors;
  const empty: Draft = { intent: "change", lastFeedback: card.lastFeedbackAt ?? "", captures: [], text: "", files: [], revision: card.revision, round: card.round, marks: {}, feedbackOpen: false, sending: false };
  const priorDraft = props.drafts.get(card.id);
  const stale = (draft: Draft) =>
    draft.revision !== card.revision || draft.round !== card.round || draft.lastFeedback !== empty.lastFeedback;
  const hasContent = (draft: Draft) => !!(draft.text || draft.files.length || draft.captures.length || Object.keys(draft.marks).length);
  const previousDraft = priorDraft && hasContent(priorDraft) && stale(priorDraft) ? priorDraft : undefined;
  const draft = priorDraft && !stale(priorDraft) ? priorDraft : empty;
  const { text, files, feedbackOpen, revision: feedbackRevision } = draft;
  const sending = !!priorDraft?.sending;
  const draftRevision = text || files.length ? feedbackRevision : card.revision;
  const marks = draft.revision === card.revision && draft.round === card.round ? draft.marks : {};
  const patch = (changes: Partial<Draft>) => props.setDrafts(current => {
    const next = new Map(current);
    const prior = current.get(card.id);
    const base = prior && (!stale(prior) || hasContent(prior)) ? prior : empty;
    next.set(card.id, { ...base, ...changes });
    return next;
  });
  const setMarks = (update: (old: Record<number, Mark>) => Record<number, Mark>) => {
    if (!previousDraft) patch({ revision: card.revision, round: card.round, marks: update(marks) });
  };
  const [framesOpen, setFramesOpen] = useState(false);
  const [selectedFrame, setSelectedFrame] = useState("");
  const [recording, setRecording] = useState(false);
  const addFiles = (added: File[]) => {
    if (!added.length) return;
    const next = [...files, ...added];
    if (next.length > MAX_FEEDBACK_FILES || next.reduce((sum, file) => sum + file.size, 0) > MAX_FEEDBACK_BYTES) {
      toast.show(notice("feedback-file-limit", "I kept the current draft.",
        "One feedback message holds up to eight files totalling 8 MiB.", "Choose fewer or smaller files."), { variant: "warning" });
      return;
    }
    patch({ revision: draftRevision, files: next, marks });
  };
  const [open, setOpen] = useState(card.tone === "ready" || card.tone === "warn");
  useEffect(() => { if (props.focused) setOpen(true); }, [props.focused]);
  const sendSaved = useRpc(markupRpc);
  const settle = useRpc(settleFeedbackRpc);
  const [settlingFeedback, setSettlingFeedback] = useState(false);
  async function confirmFeedbackOutcome(outcome: "delivered" | "unsent") {
    if (settlingFeedback || !card.pendingFeedback) return;
    setSettlingFeedback(true);
    try {
      const result = await settle({ id: card.id, token: card.pendingFeedback.token, outcome });
      toast.show(result.message, { variant: result.ok ? "success" : "error" });
      await props.refresh();
    } catch {
      toast.show(["Things that did not answer", "I could not confirm the receipt update.",
        "Check the receipt on this card before choosing the outcome again.", "feedback-recovery-unconfirmed"].join("\n\n"), { variant: "warning" });
    } finally {
      setSettlingFeedback(false);
    }
  }
  const sameRound = draft.revision === card.revision && draft.round === card.round;
  const included = sameRound ? draft.captures : [];
  const toggleCapture = (key: string) => props.setDrafts(current => {
    const prior = current.get(card.id) ?? empty;
    if (prior.sending || stale(prior)) return current;
    const selected = prior.captures;
    const captures = selected.includes(key) ? selected.filter(k => k !== key) : [...selected, key];
    return new Map(current).set(card.id, { ...prior, revision: card.revision, round: card.round, captures });
  });
  const launch = useRpc(launchRpc);
  const compactWindow = useRpc(compactWindowRpc);
  const [preparing, setPreparing] = useState(false);
  const [setupMessage, setSetupMessage] = useState("");
  const [requiredInputs, setRequiredInputs] = useState<{ name: string; label: string; secret?: boolean }[]>([]);
  const [setupValues, setSetupValues] = useState<Record<string, string>>({});
  const start = async (compact = false) => {
    if (preparing) return;
    setPreparing(true);
    setSetupMessage("Preparing build…");
    try {
      if (compact) {
        const result = await compactWindow({ id: card.id, revision: card.revision, round: card.round });
        setSetupMessage(result.message);
        return;
      }
      const result = await launch({ id: card.id, revision: card.revision, round: card.round, values: setupValues });
      setRequiredInputs(result.requiredInputs ?? []);
      setSetupMessage(result.message);
      if (result.ok) setSetupValues({});
    } catch (error) { setSetupMessage(String((error as Error).message ?? error)); }
    finally { setPreparing(false); }
  };
  const [confirm, setConfirm] = useState<string | null>(null);
  const [details, setDetails] = useState(false);
  useEffect(() => {
    setConfirm(null);
    setDetails(false);
    setRequiredInputs([]);
    setSetupValues({});
    setSetupMessage("");
  }, [card.revision, card.stage, card.round]);
  const toast = useToast();
  const muted = { ...T.body, color: c.foregroundMuted, fontSize: 15 } as const;
  const body = { ...T.body, color: c.foreground, fontSize: 16, lineHeight: 23 } as const;
  const canFeedback = card.actions.includes("feedback");
  const dependency = card.dependency;
  const acceptingBlocked = dependency?.state === "pending" || dependency?.state === "diverged";
  const press = async (action: string) => {
    if (action === "feedback") {
      if (sending || recording || previousDraft) return;
      patch({ sending: true });
      let delivered = false;
      try {
        const attachments = await Promise.all(files.map(encodeFeedback));
        if (included.length) {
          const result = await sendSaved({action:"sendSavedBatch",
            target:{ id:card.id, revision:card.revision, round:card.round },
            captures:included, intent:draft.intent, lastFeedback:draft.lastFeedback, text, files:attachments, verdicts:Object.values(marks)});
          delivered = result.ok;
          if (delivered) await props.refresh();
          toast.show(result.message, {variant:result.ok ? "success" : "warning"});
        } else {
          delivered = await props.onAct("feedback", text, draftRevision, Object.values(marks), attachments, { round: draft.round, lastFeedback: draft.lastFeedback }, draft.intent);
        }
      } catch {
        toast.show([
          "Things that did not answer", "I kept your feedback draft.",
          "I could not confirm delivery of the selected material.",
          "Check the agent conversation before retrying.", "feedback-file-read"
        ].join("\n\n"), { variant: "warning" });
      } finally {
        if (delivered) props.setDrafts(current => {
          const next = new Map(current);
          next.delete(card.id);
          return next;
        });
        else patch({ sending: false });
      }
    } else if ((action === "accept" || action === "reject") && confirm !== action) {
      setConfirm(action);
    } else {
      setConfirm(null);
      props.onAct(action, undefined, card.revision, undefined, undefined, { round: card.round, lastFeedback: empty.lastFeedback });
    }
  };
  const project = card.project.toLowerCase();
  const titleHasProject = card.title.toLowerCase().split(/[^\p{L}\p{N}-]+/u).includes(project)
    || card.title.toLowerCase().startsWith(project + " ");
  const note = card.note;
  const check = card.checkEvidence;
  const checkTitle = `Assembly checks ${check?.ok ? "passed" : "failed"} · ${card.commit}`;
  const host = card.launchable && !card.installPending && !card.setupOnly;
  const both = !!card.compactUrl && host;
  const feedbackInput = <TextInput value={text} editable={!sending} multiline
    onChangeText={value => { patch({ revision: draftRevision, text: value, marks }); }}
    placeholder={draft.intent === "change" ? "What should change?" : "What did you notice?"} placeholderTextColor={c.foregroundMuted}
    accessibilityLabel={`Feedback for revision ${draftRevision.slice(0, 7)}`}
    style={{ ...T.body, fontSize: 16, color: palette.ink, paddingVertical: 10, minHeight: 62 }} />;
  return (
    <View style={{ paddingVertical: 8, gap: 6 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${card.title}, ${card.stageLabel}`} accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)}>
        <Text style={{ ...T.title, color: palette.ink, fontSize: 24, lineHeight: 30 }}>{card.title}</Text>
        <Text style={muted}>
          {[titleHasProject ? undefined : card.project, card.buildName, ago(card.updatedAt)].filter(Boolean).join(" · ")}
        </Text>
        <Text style={{ ...label(), color: toneColor(theme, card.tone), fontSize: 14, marginTop: 4 }}>{card.stageLabel}</Text>
      </Pressable>
      {!!card.gaps?.length && <Text selectable style={{...body, color:c.statusWarning}}>
        {["Open questions", ...card.gaps].join("\n")}
      </Text>}
      {note && note.toLowerCase() !== card.stageLabel.toLowerCase() ? <Message text={note} theme={theme}>
        {open && card.githubReview ? <Button theme={theme} label="Open pull request on GitHub" onPress={() => void openExternalUrl(card.githubReview!)} /> : null}
      </Message> : null}
      {open ? (
        <View style={{ gap: 8 }}>
          {card.compactUrl || host ? <View style={{ gap: 4 }}>
            {both ? <Text style={body}>Open</Text> : null}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {card.compactUrl ? <Button theme={theme} label={both ? "In assembly" : "Open in assembly"}
                disabled={preparing || props.busy} onPress={() => props.platform === "web" ? void start(true) : void openExternalUrl(card.compactUrl!)} /> : null}
              {host ? <Button theme={theme} label={setupMessage.endsWith("native-marks-required") ? "Retry Open on host" : both ? "On host" : "Open on host"}
                disabled={preparing || props.busy} onPress={() => void start()} /> : null}
            </View>
          </View> : null}
          {card.unavailableDestinations?.map(d => <Text key={d} style={body}>{destinationLabels[d]} · {d === "android" ? "Device launch unavailable. An APK download is separate." : d === "assembly" ? "No live preview available for this round." : "No native launch available for this round."}</Text>)}
          {card.canCapture || card.nativeFrames?.length ? <Button theme={theme} label={framesOpen ? "Close trial marks" : "Trial marks"} onPress={() => setFramesOpen(!framesOpen)} /> : null}
          {framesOpen && !card.nativeFrames?.length ? <Text style={body}>Choose Mark screen in the running trial. Saved frames appear here.</Text> : null}
          {framesOpen && card.nativeFrames?.map(f => {
            const key = [f.revision, f.round, f.key].join("/");
            const archived = f.revision !== card.revision || f.round !== card.round || !canFeedback;
            return <View key={key}><Button theme={theme} label={`${f.key.slice(9,11) + ":" + f.key.slice(11,13) + ":" + f.key.slice(13,15)} UTC · ${f.revision.slice(0,7)} · round ${f.round}${archived ? " · archived" : ""}`}
              onPress={() => setSelectedFrame(selectedFrame === key ? "" : key)} />
              {selectedFrame === key ? <InlineMarkup archived={archived} theme={theme} target={{id:card.id, revision:f.revision, round:f.round, capture:f.key, item:0, side:"proof"}} /> : null}</View>;
          })}
          {card.trial ? <TrialSection inspectLive={!card.compactUrl || (details && props.platform === "web")} trial={card.trial} target={{ id: card.id, revision: card.revision, round: card.round }} theme={theme} platform={props.platform} marks={marks} canMark={canFeedback && !sending && draftRevision === card.revision}
            onMark={(mark) => setMarks(current => {
              const next = { ...current };
              if (mark) next[mark.item] = mark;
              return next;
            })}
            onClear={(item) => setMarks(current => { const next = { ...current }; delete next[item]; return next; })} /> : null}
          {card.tryIt ? <Text style={body}>{card.tryIt}</Text> : null}
          {check ? <Evidence key={check.url} name={checkTitle} caption={check.commandsChanged ? "Commands changed" : "Run log"}
              detail="Assembly captured the commands, output and exit statuses. The submitted revision supplies the code and tests those commands exercise."
              link={{ label: checkTitle, url: check.url, open: false, media: "text" }} theme={theme} platform={props.platform} /> : null}
          <Button theme={theme} label={details ? "Hide evidence" : "Evidence"} onPress={() => setDetails(!details)} />
          {details || card.tone === "warn" ? <>
            <Text selectable style={muted}>{[card.branch, card.commit, `round ${card.round}`].join(" · ")}</Text>
            {card.sameRevision || card.previousRevision ? <Text style={muted}>{card.sameRevision ? "Same revision as last round" : "Replaces " + card.previousRevision?.slice(0, 7)}</Text> : null}
            <Text style={body}>{card.summary}</Text>
            {card.review ? <Text style={body}>{card.review}</Text> : null}
            {card.findings.map((finding, index) => <Text key={index} style={body}>{finding}</Text>)}
            {card.detail ? <Text selectable style={muted}>{card.detail}</Text> : null}
            {card.build ? <Text style={muted}>{card.build}</Text> : null}
          </> : null}
          {card.lastFeedback && <FeedbackHistory card={card} theme={theme} navigation={props.navigation} />}
          {card.lastFeedback && props.navigation && !feedbackOpen && <Button theme={theme} label="Open agent session"
            onPress={() => props.navigation?.openAgent({agentId:card.agentId})} />}
          {details && card.lastFeedback ? (
            <Text style={muted}>
              {`Your feedback in round ${card.lastFeedback.round}: ${[card.lastFeedback.text,
                ...card.lastFeedback.marks.map((mark) => `item ${mark.item}, ${(mark.verdict === "works" ? (card.trial?.works ?? "works") : (card.trial?.fails ?? "fails")).toLowerCase()}${mark.note ? ` (${mark.note})` : ""}`)].filter(Boolean).join(" · ")}`}
            </Text>
          ) : null}
          {(details || card.tone === "warn") && card.links.filter((link) => link.media).map((link) => (
            <Evidence key={`shown-${link.url}`} link={link} theme={theme} platform={props.platform} />
          ))}
          {card.links.length || (card.launchable && (card.installPending || card.setupOnly)) ? (
            <View style={{ gap: 8 }}>
              {card.launchable && (card.installPending || card.setupOnly) ? <Button theme={theme} kind="primary"
                label={card.installPending ? "Install accepted version" : "Set up on host"}
                disabled={preparing || props.busy} onPress={() => void start()} /> : null}
              {card.links.filter((link) => !link.media && !card.trial?.items.some(item => item.proof?.live && item.proof.url === link.url)).map((link) => (
                <Button
                  key={link.url}
                  theme={theme}
                  kind="plain"
                  label={link.open ? `Open: ${link.label}` : /\.apk(?:$|[?#])/i.test(link.url) ? "Download APK" : `Download: ${link.label}`}
                  onPress={() => void openExternalUrl(link.url)}
                />
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
      {open ? <>
        {setupMessage || requiredInputs.length ? <Message text={setupMessage} theme={theme}>
          {requiredInputs.map((input) => (
            <View key={input.name} style={{ gap: 4 }}>
              <Text style={body}>{input.label}</Text>
              <TextInput value={setupValues[input.name] ?? ""} accessibilityLabel={input.label} secureTextEntry={input.secret} autoCapitalize="none" autoCorrect={false}
                editable={!preparing} onChangeText={(value) => setSetupValues(current => ({ ...current, [input.name]: value }))}
                style={{ ...T.body, fontSize: 16, color: palette.ink, minHeight: 44 }} />
            </View>
          ))}
          {requiredInputs.length ? <Button theme={theme} label={preparing ? "Preparing…" : "Continue setup"} disabled={preparing} onPress={() => void start()} /> : null}
        </Message> : null}
        {card.pendingFeedback && <Message theme={theme} text={[
          "Things that did not answer", `Delivery of the round ${card.pendingFeedback.round} feedback is unconfirmed.`,
          `Receipt ${card.pendingFeedback.token}`,
          "Open the agent conversation and record the outcome once you can verify it.",
          "feedback-delivery-unconfirmed",
        ].join("\n\n")}>
          {props.navigation && <Button theme={theme} label="Open agent session"
            onPress={() => props.navigation?.openAgent({ agentId: card.pendingFeedback!.agentId })} />}
          <Button theme={theme} label="Found in conversation" disabled={settlingFeedback} onPress={() => void confirmFeedbackOutcome("delivered")} />
          <Button theme={theme} label="Confirmed unsent" disabled={settlingFeedback} onPress={() => void confirmFeedbackOutcome("unsent")} />
        </Message>}
        {canFeedback && previousDraft && !previousDraft.sending ? <View style={{ gap: 4 }}>
          <Text style={muted}>Unsent feedback · round {previousDraft.round} · {previousDraft.captures.length} saved marks · {previousDraft.files.length} files</Text>
          {previousDraft.text ? <Text selectable style={body}>{previousDraft.text}</Text> : null}
          <Text style={muted}>This draft belongs to an earlier version of the trial.</Text>
          <Button theme={theme} label="Use the current trial" onPress={() => patch({ ...empty, intent: previousDraft.intent, text: previousDraft.text, files: previousDraft.files, feedbackOpen: true })} />
        </View> : null}
        {canFeedback && draftRevision !== card.revision ? <Text style={muted}>Feedback for {feedbackRevision.slice(0, 7)}</Text> : null}
        {canFeedback && !previousDraft && <Button theme={theme} label={feedbackOpen ? "Hide feedback" : text || files.length || included.length ? "Resume feedback" : Object.keys(marks).length ? `Review ${Object.keys(marks).length} marked of ${card.trial?.items.length}` : "General feedback"}
          disabled={sending || recording} onPress={() => patch({ feedbackOpen: !feedbackOpen })} />}
        {canFeedback && feedbackOpen ? (
          <View style={{ gap: 6 }}>
            <IntentPicker theme={theme} value={draft.intent} disabled={sending || recording} select={intent => patch({intent})} />
            {ReactNative.Platform.OS === "web" ? <FeedbackFiles add={addFiles} files={files}
              remove={index => patch({ files: files.filter((_, i) => i !== index) })} busy={sending} onRecording={setRecording} color={c.foreground}>
              {feedbackInput}
            </FeedbackFiles> : feedbackInput}
            {card.nativeFrames?.filter(f => f.revision === card.revision && f.round === card.round).map(f =>
              <Button key={f.key} selected={included.includes(f.key)} theme={theme} disabled={sending || recording || draftRevision !== f.revision ||
                  (!sameRound && !!(files.length || text)) || (!included.includes(f.key) && included.length >= MAX_MARKS)}
                label={`${included.includes(f.key) ? "Remove" : "Include"} saved mark · ${f.key.slice(9,11)}:${f.key.slice(11,13)}:${f.key.slice(13,15)} UTC`}
                onPress={() => toggleCapture(f.key)} />)}
            {!!text.trim() && <Button theme={theme} label="Keep text for later"
              disabled={props.busy || sending || recording || !!previousDraft || text.length > 4000}
              onPress={async () => {
                patch({sending:true});
                const kept = await props.onAct("keep", text, draftRevision, [], [], {round:draft.round, lastFeedback:draft.lastFeedback});
                patch({sending:false, ...(kept ? {text:""} : {})});
              }} />}
            <Button theme={theme} label={draft.intent !== "change" ? `Send to chat${included.length ? " · " + included.length + " saved" : ""}` : included.length ? `Send feedback with ${included.length} saved mark${included.length === 1 ? "" : "s"}` : "Send feedback"} kind="primary" onPress={() => void press("feedback")}
              disabled={props.busy || sending || recording || !!card.pendingFeedback || (!included.length && !text.trim() && !files.length && !Object.keys(marks).length)} />
            {props.navigation && <Pressable accessibilityRole="link" onPress={() => props.navigation?.openAgent({ agentId: card.agentId })}>
              <Text style={{ ...muted, textDecorationLine: "underline", paddingVertical: 6 }}>Open agent session</Text>
            </Pressable>}
          </View>
        ) : null}
        {card.actions.length ? (
          <View style={{ gap: 8 }}>
            {card.actions.filter(action => action !== "accept" && action !== "feedback").map((action) => (
              <Button
                key={action}
                theme={theme}
                disabled={props.busy}
                kind={action === "repair" || action === "resolve" ? "primary" : action === "reject" ? "danger" : "plain"}
                label={confirm === action ? `Confirm ${(LABELS[action] ?? action).toLowerCase()}` : (LABELS[action] ?? action)}
                onPress={() => press(action)}
              />
            ))}
            {confirm && confirm !== "accept" ? <Button theme={theme} label="Cancel" onPress={() => setConfirm(null)} /> : null}
          </View>
        ) : null}
        {card.acceptRefusal && <Message text={card.acceptRefusal} theme={theme} />}
        {dependency && <View style={{ gap: 6 }}>
          <Text style={muted}>{
            dependency.state === "pending" ? `Waiting for parent revision ${dependency.revision.slice(0, 7)}` :
            dependency.state === "diverged" ? `The parent changed after revision ${dependency.revision.slice(0, 7)}` :
            `Parent revision ${dependency.revision.slice(0, 7)} awaits a base check`
          }</Text>
          {props.openCandidate && <Button theme={theme} label="Open parent trial" onPress={() => props.openCandidate?.(dependency.id)} />}
        </View>}
        {card.actions.includes("accept") && <View style={{ ...(props.platform === "web" ? { position: "sticky", bottom: 0, zIndex: 3 } : {}),
          alignItems: "flex-end", flexDirection: "row", justifyContent: "flex-end", gap: 6, paddingVertical: 6, flexWrap: "wrap",
          backgroundColor: c.surface1 } as ReactNative.ViewStyle}>
          {confirm === "accept" && <Button theme={theme} label="Cancel" onPress={() => setConfirm(null)} />}
          <Button theme={theme} kind="primary" disabled={props.busy || sending || acceptingBlocked}
            label={confirm === "accept" ? "Confirm accept change" : "Accept change"}
            onPress={() => void press("accept")} />
        </View>}
      </> : null}
    </View>
  );
}

export function LineScreen({ theme: paseoTheme, layout, navigation, params, openScreen }: PluginScreenProps) {
  const theme = useMemo(() => slbnTheme(paseoTheme), [paseoTheme]);
  T = typeFor(layout.platform);
  useEffect(() => loadFonts(layout.platform), [layout.platform]);
  const c = theme.colors;
  const list = useRpc(listRpc);
  const act = useRpc(actRpc);
  const useVersion = useRpc(useVersionRpc);
  const readStatus = useRpc(statusRpc);
  const lookOutstanding = useRpc(outstandingRpc);
  const [outstanding, setOutstanding] = useState<{ project: string; what: string; where: string }[] | null>(null);
  const [looking, setLooking] = useState(false);
  const look = async () => {
    setLooking(true);
    try {
      setOutstanding((await lookOutstanding({})).items);
      void refresh();
    } catch (failure) {
      toast.error(String((failure as Error).message ?? failure));
    }
    setLooking(false);
  };
  const testTrial = useRpc(testTrialRpc);
  const onboard = useRpc(onboardRpc);
  const confirmProject = useRpc(confirmProjectRpc);
  const [link, setLink] = useState("");
  const [destinations, setDestinations] = useState<Destination[] | undefined>();
  const inside = destinations?.includes("assembly") ?? false;
  const [preview, setPreview] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const [testCommand, setTestCommand] = useState("");
  const [copy, setCopy] = useState(false);
  const [destination, setDestination] = useState("");
  const [setupError, setSetupError] = useState("");
  const isGitHub = /^(?:https?:\/\/github\.com\/|git@github\.com:)/i.test(link.trim());
  const [adding, setAdding] = useState(false);
  const toast = useToast();
  const [listing, setListing] = useState<Listing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Set<string>>(() => new Set());
  const [status, setStatus] = useState<Status | null>(null);
  const [checking, setChecking] = useState(false);
  const [expandedProject, setExpandedProject] = useState<string | null>(null);
  const [section, setSection] = useState<"Trials" | "Later" | "Saved builds" | "Projects">("Trials");
  const [drafts, setDrafts] = useState<Drafts>(() => new Map());
  useEffect(() => {
    if (!listing) return;
    setDrafts(current => {
      const keep = new Map(current);
      for (const [id, draft] of current) {
        const card = listing.cards.find(item => item.id === id);
        if (!draft.sending && (!card || card.attention === "decided")) keep.delete(id);
      }
      return keep.size === current.size ? current : keep;
    });
  }, [listing]);
  const [showDone, setShowDone] = useState(false);
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const next = await list(params.candidate ? { candidate: params.candidate } : {});
      if (alive.current) {
        setListing(next);
        setError(null);
      }
    } catch (failure) {
      if (alive.current) setError(String((failure as Error).message ?? failure));
    }
  }, [list, params.candidate]);

  useEffect(() => {
    alive.current = true;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => { await refresh(); if (active) timer = setTimeout(poll, 4000); };
    void poll();
    return () => {
      alive.current = false;
      active = false;
      clearTimeout(timer);
    };
  }, [refresh]);

  const onAct = async (id: string, revision: string, action: string, text?: string, marks?: Mark[], attachments?: FeedbackFile[], expected?: TrialExpectation, intent?: Intent) => {
    setBusy(current => new Set(current).add(id));
    try {
      const outcome = await act({ id, revision, expected, action, intent, text, ...(marks?.length ? { marks } : {}), ...(attachments?.length ? { attachments } : {}) });
      toast.show(outcome.message, { variant: outcome.ok ? "success" : "error", durationMs: 6000 });
      return outcome.ok;
    } catch (failure) {
      toast.error(String((failure as Error).message ?? failure));
      return false;
    } finally {
      setBusy(current => { const next = new Set(current); next.delete(id); return next; });
      void refresh();
    }
  };

  const add = async (project?: ProjectSetup) => {
    if (adding) return;
    const repository = project?.link ?? link;
    if (!repository.trim()) return;
    setAdding(true);
    setSetupError("");
    try {
      const outcome = await onboard({ link: repository, destinations: project ? project.destinations : destinations, inside: project ? project.inside : inside, preview: project ? project.preview : inside && preview.trim() || undefined, check: project ? project.checks?.[0] : testCommand.trim() || undefined, copyToEntire: project ? project.copyToEntire : isGitHub && copy ? destination.trim() : undefined });
      toast.show(outcome.message, { variant: outcome.ok ? "success" : "error", durationMs: 6000 });
      if (!outcome.ok) setSetupError(outcome.message);
      if (outcome.ok && !project) {
        setCopy(false); setDestination("");
        setLink("");
        setTestCommand("");
        setPreview(""); setDestinations(undefined); setAdvanced(false);
      }
    } catch (failure) {
      setSetupError(notice("setup-request-unanswered", "I could not confirm whether setup started.", "The host did not return a setup result.", "Check the project record before retrying setup."));
    }
    setAdding(false);
    void refresh();
  };

  const check = async () => {
    setChecking(true);
    try {
      setStatus(await readStatus({}));
    } catch (failure) {
      toast.error(String((failure as Error).message ?? failure));
    }
    setChecking(false);
  };

  const styles = useMemo(
    () => ({
      heading: { ...label(), color: palette.dim, fontSize: 13, letterSpacing: 1.6, marginTop: 12 },
      muted: { ...T.body, color: c.foregroundMuted, fontSize: 15 },
      body: { ...T.body, color: c.foreground, fontSize: 16 },
    }),
    [c],
  );
  const cards = listing?.cards ?? [];
  const openCandidate = (id: string) => openScreen?.({ screenId: "line", params: { candidate: id } });
  const focused = cards.find(card => card.id === params.candidate);
  const remaining = cards.filter(card => card.id !== focused?.id);
  const waiting = remaining.filter((card) => card.attention === "waiting");
  const moving = remaining.filter((card) => card.attention === "running");
  const done = remaining.filter((card) => card.attention === "decided");

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.surface0 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ width: "100%", maxWidth: 800, alignSelf: "center", padding: layout.compact ? 12 : 24, gap: 12 }}>
      {!listing && !error ? <Text style={styles.muted}>Loading candidates…</Text> : null}
      {error ? <Text style={{ ...T.body, fontSize: 16, color: c.statusDanger }}>The line cannot be read: {error}</Text> : null}
      {params.candidate && listing && !focused ? <Text style={styles.muted}>This entry is no longer on the line.</Text> : null}
      {focused ? <CandidateCard openCandidate={openCandidate} refresh={refresh} drafts={drafts} setDrafts={setDrafts} key={focused.id} card={focused} focused theme={theme} platform={layout.platform} navigation={navigation} busy={busy.has(focused.id)} onAct={(action, text, revision, marks, attachments, expected, intent) => onAct(focused.id, revision ?? focused.revision, action, text, marks, attachments, expected, intent)} /> : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {(["Trials", "Later", "Saved builds", "Projects"] as const).map(item => (
          <Button key={item} theme={theme} tab selected={section === item} label={item} kind={section === item ? "primary" : "plain"} onPress={() => setSection(item)} />
        ))}
      </View>
      {section === "Trials" ? <>
      {waiting.length ? <Text style={styles.heading}>Needs attention</Text> : null}
      {listing && !cards.length && !listing.projects.length ?
        <Button theme={theme} kind="primary" label="Add a project" onPress={() => setSection("Projects")} />
        : listing && !waiting.length && !focused ? <Text style={styles.muted}>No candidates need a decision.</Text> : null}
      {waiting.map((card) => (
        <CandidateCard openCandidate={openCandidate} refresh={refresh} drafts={drafts} setDrafts={setDrafts} key={card.id} card={card} theme={theme} platform={layout.platform} navigation={navigation} busy={busy.has(card.id)} onAct={(action, text, revision, marks, attachments, expected, intent) => onAct(card.id, revision ?? card.revision, action, text, marks, attachments, expected, intent)} />
      ))}
      <View style={{ flexDirection: "row" }}>
        <Button theme={theme} label={looking ? "Looking…" : "Find unsubmitted work"} disabled={looking} onPress={() => void look()} />
      </View>
      {outstanding && !outstanding.length ? (
        <Text style={styles.muted}>Nothing outstanding: every branch beyond its base has a candidate, and no worktree has uncommitted work.</Text>
      ) : null}
      {(outstanding ?? []).map((item, index) => (
        <Text key={index} style={{ ...T.body, fontSize: 16, color: c.statusWarning }}>
          {item.project} · {item.where}: {item.what}
        </Text>
      ))}
      {moving.length ? <Text style={styles.heading}>In progress</Text> : null}
      {moving.map((card) => (
        <CandidateCard openCandidate={openCandidate} refresh={refresh} drafts={drafts} setDrafts={setDrafts} key={card.id} card={card} theme={theme} platform={layout.platform} navigation={navigation} busy={busy.has(card.id)} onAct={(action, text, revision, marks, attachments, expected, intent) => onAct(card.id, revision ?? card.revision, action, text, marks, attachments, expected, intent)} />
      ))}
      {done.length ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Decided candidates" accessibilityState={{ expanded: showDone }} onPress={() => setShowDone(!showDone)}>
          <Text style={styles.heading}>Decided ({done.length}) {showDone ? "▾" : "▸"}</Text>
        </Pressable>
      ) : null}
      {showDone
        ? done.map((card) => <CandidateCard openCandidate={openCandidate} refresh={refresh} drafts={drafts} setDrafts={setDrafts} key={card.id} card={card} theme={theme} platform={layout.platform} navigation={navigation} busy={busy.has(card.id)} onAct={(action, text, revision, marks, attachments, expected, intent) => onAct(card.id, revision ?? card.revision, action, text, marks, attachments, expected, intent)} />)
        : null}

      </> : null}
      {section === "Later" && <Later theme={theme} open={openCandidate} />}
      {section === "Saved builds" ? <>
      {listing && !listing.decks.length ? <Text style={styles.muted}>Desktop versions appear here when filed.</Text> : null}
      {(listing?.decks ?? []).map((deck) => (
        <View key={deck.command} style={{ gap: 6 }}>
          <Text style={styles.body}>
            {deck.command}: {deck.current ?? "nothing filed yet"}
          </Text>
          <View style={{ gap: 8 }}>
            {deck.versions.filter((version) => version !== deck.current).map((version) => (
              <Button
                key={version}
                theme={theme}
                label={`Use ${version}`}
                onPress={() =>
                  void useVersion({ command: deck.command, version }).then(
                    (outcome) => {
                      toast.show(outcome.message, { variant: outcome.ok ? "success" : "error" });
                      void refresh();
                    },
                    (failure) => toast.error(String(failure)),
                  )
                }
              />
            ))}
          </View>
        </View>
      ))}

      </> : null}
      {section === "Projects" ? <>
      <Text style={styles.heading}>Add a project</Text>
      <Text style={styles.body}>Repository link</Text>
      <TextInput
        value={link}
        editable={!adding} onChangeText={value => { setLink(value); setCopy(false); setDestination(""); setSetupError(""); }}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="entire.com or github.com"
        placeholderTextColor={c.foregroundMuted}
        accessibilityLabel="Repository link to put on the line"
        style={{ ...T.body, fontSize: 16, color: palette.ink, paddingVertical: 10, minHeight: 44 }}
      />
      <View style={{ gap: 8 }}>
      {isGitHub ? <View style={{ gap: 6 }}>
        <Pressable disabled={adding} accessibilityRole="checkbox" accessibilityState={{ checked: copy }} onPress={() => setCopy(!copy)} style={{ minHeight: 44, justifyContent: "center" }}>
          <Text style={styles.body}>{copy ? "☑" : "☐"} Copy repository to Entire</Text>
        </Pressable>
        {copy ? <Text style={styles.body}>Destination Entire project</Text> : null}
        {copy ? <TextInput editable={!adding} value={destination} onChangeText={setDestination} autoCapitalize="none" autoCorrect={false} accessibilityLabel="Destination Entire project" placeholder="Project name" placeholderTextColor={c.foregroundMuted} style={{ ...T.body, fontSize: 16, color: c.foreground, paddingVertical: 10, minHeight: 44 }} /> : null}
        <Text style={styles.muted}>{copy ? "Creates or uses a private Entire repository and configures its branch protection and hooks." : "Keep GitHub as origin. New setup files go on a branch for pull request review."}</Text>
      </View> : link.trim() ? <Text style={styles.muted}>Entire setup configures session hooks, pushes setup files and sets branch protection.</Text> : null}
      <Text style={styles.heading}>Default Open destinations</Text>
      <Pressable disabled={adding} accessibilityRole="checkbox" accessibilityState={{checked: destinations === undefined}} onPress={() => setDestinations(destinations === undefined ? [] : undefined)} style={{minHeight: 44, justifyContent: "center"}}>
        <Text style={styles.body}>{destinations === undefined ? "☑" : "☐"} Keep project setting (automatic for new projects)</Text>
      </Pressable>
      {DESTINATIONS.map(d => <Pressable disabled={adding} key={d} accessibilityRole="checkbox" accessibilityState={{checked: destinations?.includes(d) ?? false}}
        onPress={() => setDestinations(list => list?.includes(d) ? list.filter(value => value !== d) : [...(list ?? []), d])} style={{minHeight: 44, justifyContent: "center"}}>
        <Text style={styles.body}>{destinations?.includes(d) ? "☑" : "☐"} {destinationLabels[d]}</Text>
      </Pressable>)}
      <Pressable disabled={adding} accessibilityRole="button" accessibilityState={{ expanded: advanced }} onPress={() => setAdvanced(!advanced)} style={{ minHeight: 44, justifyContent: "center" }}>
        <Text style={styles.body}>{advanced ? "Hide setup options" : "Setup options"}</Text>
      </Pressable>
      {advanced ? <View style={{ gap: 6 }}>
      {inside ? <><Text style={styles.body}>Standalone HTML trial</Text>
        <TextInput editable={!adding} value={preview} onChangeText={setPreview} autoCapitalize="none" autoCorrect={false} accessibilityLabel="Standalone HTML trial path"
          placeholder="Detect from repository" placeholderTextColor={c.foregroundMuted} style={{ ...T.body, color: c.foreground, paddingVertical: 10, minHeight: 44 }} /></> : null}
      <Text style={styles.body}>Test command (optional)</Text>
      <TextInput editable={!adding}
        value={testCommand}
        onChangeText={setTestCommand}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="Detect from repository"
        placeholderTextColor={c.foregroundMuted}
        accessibilityLabel="Test command for the project, optional"
        style={{ ...T.body, fontSize: 16, color: palette.ink, paddingVertical: 10, minHeight: 44 }}
      />
      </View> : null}
      </View>
      <View style={{ flexDirection: "row" }}>
        <Button theme={theme} kind="primary" label={adding ? "Starting…" : "Set up project"} disabled={adding || !link.trim() || (isGitHub && copy && !destination.trim())} onPress={() => void add()} />
      </View>
      {setupError ? <Text accessibilityRole="alert" style={{ ...T.body, fontSize: 16, color: c.statusDanger }}>{setupError}</Text> : null}
      {(listing?.projects ?? []).map((project) => {
        const failed = project.steps.some((step) => step.state === "failed");
        const expanded = expandedProject === project.id;
        const pendingReview = project.steps.find(step => step.url);
        const yours = project.confirmed ? 0 : project.steps.filter((step) => step.state === "yours").length;
        return (
          <View key={project.id} style={{ paddingVertical: 8, gap: 4 }}>
            <Text style={{ ...T.title, color: palette.ink, fontSize: 19 }}>{project.id}</Text>
            <Text style={{ ...label(), color: project.running ? palette.work : failed ? c.statusDanger : yours ? palette.human : c.statusSuccess, fontSize: 14 }}>
              {project.running ? "Setting up…" : failed ? "Setup stopped" : project.trialCheck?.state === "failed" ? "Trial needs setup" : project.trialCheck?.state === "checking" ? "Checking trial…" : pendingReview ? "Waiting for setup review" : yours ? `Set up; ${yours} step${yours === 1 ? "" : "s"} left for you` : "On the line"}
            </Text>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded }} accessibilityLabel={`Setup details for ${project.id}`} onPress={() => setExpandedProject(expanded ? null : project.id)} style={{ justifyContent: "center", minHeight: 44 }}>
              <Text style={{ ...T.body, fontSize: 16, color: "#bcbbff" }}>{expanded ? "Hide setup details" : "Show setup details"}</Text>
            </Pressable>
            {expanded && !project.running ? <View style={{ gap: 4 }}>
              <Button theme={theme} kind="plain" label={project.trialCheck?.state === "checking" ? "Checking…" : "Test trial setup"}
                disabled={project.trialCheck?.state === "checking"} onPress={async () => {
                  try {
                    const result = await testTrial({ id: project.id });
                    if (!result.ok) toast.error(result.message);
                  } catch {
                    toast.error(notice("trial-setup-unanswered",
                      "I could not confirm the trial check.", "The host did not return a result.", "Check the project record before retrying."));
                  } finally { void refresh(); }
                }} />
              {project.trialCheck ? <Message theme={theme} text={project.trialCheck.message} /> : null}
            </View> : null}
            {project.steps.filter(step => expanded || step.state === "failed" || step.state === "yours").map((step, index) => (
              <Message key={index} theme={theme} text={splitNotice(step.note).code ? step.note : `${step.label} · ${step.state}: ${step.note}`}>
                {step.url ? <Button theme={theme} label={step.label === "Review setup on GitHub" ? "Review setup on GitHub" : "Review setup on Entire"} onPress={() => void openExternalUrl(step.url!)} /> : null}
                {(step.state === "failed" || step.url) && !project.running ? <Button theme={theme} label={step.state === "failed" ? "Retry setup" : "Check setup again"} disabled={adding} onPress={() => void add(project)} /> : null}
              </Message>
            ))}
            {!failed && !pendingReview && !project.running && yours ? (
              <View style={{ flexDirection: "row", marginTop: 6 }}>
                <Button
                  theme={theme}
                  label="I've done my steps"
                  onPress={() =>
                    void confirmProject({ id: project.id }).then(
                      (outcome) => {
                        toast.show(outcome.message, { variant: outcome.ok ? "success" : "error" });
                        void refresh();
                      },
                      (failure) => toast.error(String(failure)),
                    )
                  }
                />
              </View>
            ) : null}
          </View>
        );
      })}

      </> : null}
      <Text style={styles.heading}>Host status</Text>
      <View style={{ flexDirection: "row" }}>
        <Button theme={theme} label={checking ? "Checking…" : "Check now"} disabled={checking} onPress={() => void check()} />
      </View>
      {status ? (
        <View style={{ gap: 4 }}>
          <Text style={styles.muted}>Answered by {status.host}</Text>
          {status.rows.map((row) => (
            <Text key={row.label} style={{ ...T.body, fontSize: 16, color: row.tone === "ok" ? c.foreground : c.statusWarning }}>
              {row.label}: {row.value}
            </Text>
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}
