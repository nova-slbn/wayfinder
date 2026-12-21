// Marks and drawings on whatever is on the floor. A mark is written, reviewed,
// then saved in the journal; sending it to a trial's agent, or adding it to
// the conversation draft, are separate verbs with their own words.
import React, { useEffect, useRef, useState, type ReactNode } from "react";
import { Image, Text, View } from "react-native";
import { useComposers, useRpc, type PluginAgentPanelProps, type PluginScreenProps } from "@getpaseo/plugin/client";
import { TextInput } from "@getpaseo/plugin/client/ui";
import { formats } from "../evidence/attachments";
import { pickOriginals, markFile, markFilePicker, captureHost, playCapture, screenPicture, type RecordingType } from "../../client/web";
import type { Destination, Intent, Media } from "../evidence/contract";
import { evidenceRpc } from "../evidence/rpc";
import { INTENTS, LIMITS, WARNINGS, areaOf, context, fits, full, late, persist, picture, pinOf, recipient, record as request, remember, restore, room, saved as read, summary, written, type Area, type Draft, type Pin, type Saved, type Warning } from "./marks-draft";
import { Drawing, canDraw } from "./marks-drawing";
import { usePictures } from "./marks-pictures";
import { FIELD, L, Notice, Slip, Pending, Verb, body, claim, fact, head, row, useFloor, useStrip, type Dom } from "./canvas-slip";
import { type } from "./ink";

export type Surface = PluginScreenProps | PluginAgentPanelProps;
type Props = {
  surface: Surface;
  agentId?: string;
  /** What is marked. A trial named "id · commit · round n" can also be sent to its agent. */
  subject: string;
  /** When given, a recipient from another project is never offered. */
  project?: string;
  /** The trial in view, when the subject does not name it. */
  trial?: Pin;
  area?: Area;
  privateOnly?: boolean;
  /** A tab-storage key, where the host has tab storage to give. */
  draftKey?: string;
  memoryKey?: string;
  /**
   * Who the mark may be sent to, when the host already knows. Each is offered
   * beside "private"; the journal is then not asked for a recipient.
   */
  recipients?: readonly Destination[];
  /** Told whenever the mark starts or stops holding something written and not saved. */
  onDirty?(dirty: boolean): void;
};
// Drafts and the journal state they were begun against, for the life of the page.
const drafts = new Map<string, Draft>();
const bases = new Map<string, Promise<string>>();
const tab = () => {
  try {
    return (globalThis as Dom).sessionStorage;
  } catch {
    /* no tab storage here */
  }
};

/** "mark" and "draw" for the floor's action strip, plus the slip they unfold. `subject` names what is marked. */
export function MarkActions(props: Props): ReactNode {
  const memory = props.memoryKey ?? JSON.stringify([props.surface.host.id, props.agentId ?? "", props.subject]);
  return <Mark key={memory + "\n" + (props.draftKey ?? "")} {...props} memory={memory} />;
}

function ToDraft({ agentId, text }: { agentId: string; text: string }) {
  const [composer] = useComposers({ agentId });
  const [added, set] = useState(false);
  return composer ? (
    <Verb
      label={added ? "added to draft" : "add to conversation draft"}
      disabled={added}
      onPress={() => {
        composer.insertText(text);
        set(true);
        void composer.focus();
      }}
    />
  ) : null;
}

function Mark({ agentId, subject, project, privateOnly, draftKey, memory, recipients, onDirty, ...given }: Props & { memory: string }) {
  const call = useRpc(evidenceRpc);
  const pin = given.trial ?? pinOf(subject);
  const area = given.area ?? areaOf(pin, agentId);
  const [draft] = useState(() => drafts.get(memory) ?? restore(tab(), draftKey));
  const [asked, setTargets] = useState<Destination[]>([]);
  const [picked, choose] = useState<Destination>();
  const targets = privateOnly ? [] : (recipients ?? asked);
  // A recipient that is no longer offered is no longer chosen.
  const target = picked && targets.find((t) => t.id === picked.id && t.revision === picked.revision && t.round === picked.round && t.agentId === picked.agentId);
  const [intent, setIntent] = useState<Intent>("change");
  const [sent, delivered] = useState("");
  const [open, toggle] = useState(false);
  const [review, preview] = useState(false);
  const [saved, confirm] = useState("");
  const [text, write] = useState(draft?.text ?? "");
  const [include, details] = useState(draft?.include ?? true);
  const [files, attach] = useState<Media[]>(draft?.files ?? []);
  const [draw, sketch] = useState("");
  const [error, fail] = useState<Warning>();
  const [record, setRecord] = useState<RecordingType | "waiting">();
  const [busy, wait] = useState(false);
  const pictures = usePictures();
  const screen = screenPicture();
  const pick = markFilePicker();
  async function originals(pasted?:File[]) {
    if (!pick || locked || draw) return;
    if (full(files)) return fail("limit");
    const id=++active.current;
    setRecord("waiting");
    try {
      const batch=await pickOriginals(LIMITS.files-files.length,room(files),pasted);
      if(id!==active.current) return;
      if(!batch) return fail("limit");
      if(batch.length) { fail(undefined); attach([...files,...batch]); }
    } catch {
      if(id===active.current) fail("file");
    } finally {
      if(id===active.current) setRecord(undefined);
    }
  }
  // File clipboard events belong only to the active, editable slip. Never
  // read the clipboard in the background or intercept an ordinary text paste.
  useEffect(() => {
    if (!pick || !open || review || draw || busy || record || saved || typeof document==="undefined") return;
    const paste=(event:ClipboardEvent)=>{
      const target=event.target as HTMLElement | null;
      if (event.defaultPrevented || !target?.closest?.('[data-testid="wayfinder-slip-mark"]')) return;
      const data=event.clipboardData;
      if (!data) return;
      const batch=Array.from(data.files);
      if(!batch.length) for(const item of Array.from(data.items)) {
        if(item.kind==="file") { const f=item.getAsFile(); if(f) batch.push(f); }
      }
      if(!batch.length) return;
      event.preventDefault();
      event.stopPropagation();
      void originals(batch);
    };
    document.addEventListener("paste",paste,true);
    return ()=>document.removeEventListener("paste",paste,true);
  },[open,review,draw,busy,record,saved,files]);
  async function chooseFile() {
    if (!pick || locked || draw) return;
    if (full(files)) return fail("limit");
    const id = ++active.current;
    setRecord("waiting");
    try {
      const file = await pick("image/png,image/jpeg,image/webp,image/bmp,image/avif,image/gif,video/webm,video/mp4");
      if (!file || id !== active.current) return;
      const media = await markFile(file, room(files));
      if (id !== active.current) return;
      if (!media) return fail("limit");
      if (typeof media === "string") {
        if (!picture(media)) return fail("file");
        fail(undefined);
        sketch(media);
      } else append(media);
    } catch {
      if (id === active.current) fail("file");
    } finally {
      if (id === active.current) setRecord(undefined);
    }
  }
  const host = captureHost();
  const stop = useRef<(() => void) | undefined>(undefined),
    active = useRef(0),
    saving = useRef(false),
    epoch = useRef(0),
    basis = useRef(bases.get(memory)),
    root = useRef<Dom>(null),
    markVerb = useRef<Dom>(null),
    drawVerb = useRef<Dom>(null),
    opener = useRef(markVerb);
  const place = useStrip(root, open);
  const strip = useFloor();
  const locked = busy || !!record;
  const now: Draft = { text, files, include };
  const words = summary(now);
  const dirty = !saved && written(now);
  const tell = useRef(onDirty);
  tell.current = onDirty;
  useEffect(() => {
    tell.current?.(dirty);
    // A mark that is gone holds nothing.
    return () => tell.current?.(false);
  }, [dirty]);

  useEffect(
    () => () => {
      active.current++;
      stop.current?.();
    },
    [],
  );
  useEffect(() => {
    epoch.current++;
    remember(drafts, memory, saved ? undefined : now);
    if (drafts.has(memory) && basis.current) bases.set(memory, basis.current);
    for (const key of bases.keys()) if (!drafts.has(key)) bases.delete(key);
    if (draftKey && !persist(tab(), draftKey, saved ? undefined : now)) fail("storage");
  }, [text, files, include, saved]);

  async function ask() {
    const data = await call({ op: "read", id: "daily", trial: pin?.id });
    if (data.kind !== "map") throw Error();
    const t = privateOnly || recipients ? undefined : recipient(data, pin, agentId, project);
    if (t) setTargets([t]);
    return data.basis;
  }
  function startMark() {
    if (!basis.current) {
      // The mark is saved against the journal as it stood when the mark began.
      const pending = ask();
      basis.current = pending;
      void pending.catch(() => {
        if (basis.current === pending) basis.current = undefined;
      });
    } else if (pin && !recipients && !targets.length) void ask().catch(() => {});
    toggle(true);
  }
  function append(file: Media) {
    if (!fits(files, file)) return fail("limit");
    fail(undefined);
    attach([...files, file]);
    sketch("");
  }
  async function capture(kind: RecordingType) {
    if (!host || locked) return;
    if (full(files)) return fail("limit");
    const id = ++active.current;
    const cancelled = () => id !== active.current;
    const end = () => {
      stop.current = undefined;
      setRecord(undefined);
    };
    const failed = (reason?: "limit") => {
      if (cancelled()) return;
      active.current++;
      end();
      fail(reason ?? (kind === "screen" && pick ? "screen" : "capture"));
    };
    fail(undefined);
    setRecord("waiting");
    try {
      const finish = await host.begin(kind, room(files), (kindOf, base64) => { end(); append({ type: kindOf as Media["type"], base64 }); }, failed, cancelled);
      if (!cancelled() && finish) {
        stop.current = finish;
        setRecord(kind);
      }
    } catch {
      failed();
    }
  }
  function pictureFailed() {
    sketch("");
    fail("picture");
  }
  async function annotate(take?: () => Promise<string>) {
    if (locked || draw) return;
    if (full(files)) {
      startMark();
      return fail("limit");
    }
    fail(undefined);
    const id = ++active.current;
    const cancelled = () => active.current !== id;
    setRecord("waiting");
    let png: unknown;
    try {
      png = take ? await take() : await screen?.(cancelled);
    } catch {
      png = undefined;
    }
    if (cancelled()) return;
    startMark();
    if (picture(png)) sketch(png);
    else if (!take && pick) fail("screen");
    else pictureFailed();
    setRecord(undefined);
  }
  async function save() {
    if (saving.current || locked || !words) return;
    saving.current = true;
    wait(true);
    fail(undefined);
    const asked = epoch.current;
    let out: Saved;
    try {
      const expected = await (basis.current ?? ask());
      out = read(await call(record_(expected)), area, target);
    } catch {
      out = read(undefined, area, target);
    }
    wait(false);
    saving.current = false;
    // An answer for an earlier draft says nothing about this one.
    if (late(asked, epoch.current)) return;
    if (out.kind === "changed") return fail("changed");
    if (out.kind === "failed") return fail(out.warning);
    if (out.sent) delivered(out.sent);
    if (out.warning) fail(out.warning);
    confirm(out.text);
  }
  const record_ = (expected: string) => request(now, { basis: expected, area, subject, agentId }, target ? { target, intent } : undefined);
  function reset() {
    choose(undefined);
    delivered("");
    setIntent("change");
    setTargets([]);
    write("");
    attach([]);
    details(true);
    sketch("");
    preview(false);
    confirm("");
    fail(undefined);
    toggle(false);
    basis.current = undefined;
    bases.delete(memory);
  }
  /** Focus returns to the verb that opened the slip, or to "mark" when that verb is no longer shown. */
  const back = () => (opener.current.current ?? markVerb.current)?.focus?.({ preventScroll: true });
  const endCapture = () => {
    if (record === "waiting") {
      active.current++;
      setRecord(undefined);
    } else stop.current?.();
  };
  const fold = useRef(() => {});
  fold.current = () => {
    if (record) endCapture();
    toggle(false);
  };
  /** Close keeps the draft and returns to the verb that opened the slip. */
  const close = () => {
    fold.current();
    back();
  };
  useEffect(() => (open ? claim(() => fold.current()) : undefined), [open]);
  const direct = pictures.length === 1 ? pictures[0].take : undefined;
  const drawable = canDraw();
  const input = { ...type.name, fontSize: 17, lineHeight: 23, color: L.text, paddingVertical: 4, ...FIELD };
  return (
    <View ref={root} style={{ flexDirection: "row", alignItems: "center", gap: 16, minHeight: 30 }}>
      <Verb
        floor
        at={markVerb}
        label={open ? "close mark" : saved ? "saved mark" : written(now) ? "resume mark" : privateOnly ? "private mark" : "mark"}
        strong={open}
        expanded={open}
        disabled={locked || !!draw}
        onPress={() => {
          opener.current = markVerb;
          if (!open) return startMark();
          if (!written(now) && !saved) return reset();
          close();
        }}
      />
      {dirty && <Pending tone={strip.accent} label="mark not saved" />}
      {!open && !saved && !review && drawable && (direct || screen) && (
        <Verb floor at={drawVerb} label={pictures.length > 1 ? "draw on screen" : "draw"} disabled={locked} onPress={() => { opener.current = drawVerb; void annotate(direct); }} />
      )}
      {!open && record === "waiting" && <Verb floor label="cancel capture" onPress={endCapture} />}
      {!!draw && <Drawing png={draw} close={() => sketch("")} failed={pictureFailed} keep={(base64) => append({ type: "image/png", base64 })} />}
      <Slip open={open} name="mark" title={saved ? (sent ? "sent to " + sent : "saved in journal") : review ? "review mark" : "mark"} facts={(area === "delivery" ? "workshop" : area) + (saved ? "" : target ? " · to agent " + target.agentId : " · private")} place={place} held={!!draw} onClose={close}>
        {saved ? (
          <View key="saved">
            <Text selectable style={{ ...body, paddingTop: 6 }}>{saved}</Text>
            {error && <Notice message={WARNINGS[error]} />}
            <View style={row}>
              {!target && !privateOnly && !!agentId && <ToDraft agentId={agentId} text={saved} />}
              <Verb label="done" tone={L.accent} onPress={() => { reset(); back(); }} />
            </View>
          </View>
        ) : (
          <View key={review ? "review" : "edit"}>
            {!!targets.length && !review && (
              <>
                <Text style={head}>goes to</Text>
                <View style={row}>
                  <Verb label="private" strong={!target} onPress={() => choose(undefined)} />
                  {targets.map((t) => (
                    <Verb key={t.id} label={"to " + t.project + " · " + t.id} strong={target?.id === t.id} onPress={() => choose(t)} />
                  ))}
                </View>
                {target && (
                  <View style={row}>
                    {INTENTS.map((i) => (
                      <Verb key={i} label={i} strong={intent === i} onPress={() => setIntent(i)} />
                    ))}
                  </View>
                )}
              </>
            )}
            {target && <Text selectable style={{ ...fact, color: L.open, paddingTop: 4 }}>{[intent, target.project, target.id, target.revision, "round " + target.round, "agent " + target.agentId].join(" · ")}</Text>}
            {include && <Text selectable style={{ ...fact, paddingTop: 4 }}>{context(subject, agentId)}</Text>}
            {review ? (
              <Text selectable style={{ ...input, paddingVertical: 8 }}>{words}</Text>
            ) : (
              <TextInput multiline accessibilityLabel="Wayfinder mark" value={text} onChangeText={write} maxLength={LIMITS.text} placeholder="What happened? Paste a picture or file." placeholderTextColor={L.quiet} style={{ ...input, minHeight: 70 }} />
            )}
            {files.map((file, i) => (
              <View key={i}>
                {["image/png","image/jpeg","image/webp","image/gif","image/bmp","image/avif"].includes(file.type) ? <Image accessibilityLabel="Drawing" source={{ uri: "data:" + file.type + ";base64," + file.base64 }} style={{ height: 100, width: "100%", resizeMode: "contain" }} /> : /^(audio|video)\//.test(file.type) ? playCapture(file.type, file.base64) : <Text selectable style={fact}>{formats[file.type].toUpperCase()} · {Math.ceil(file.base64.length * .75 / 1024)} KiB</Text>}
                {!review && <Verb label={"remove " + (file.type.startsWith("application/") ? formats[file.type] : file.type.split("/")[0])} disabled={locked} onPress={() => attach(files.filter((_, k) => k !== i))} />}
              </View>
            ))}
            {error && <Notice message={WARNINGS[error]} />}
            {busy && <Text accessibilityLiveRegion="polite" style={{ ...fact, color: L.open }}>Working…</Text>}
            <View style={row}>
              {record ? (
                <Verb label={record === "waiting" ? "cancel capture" : "stop recording"} tone={L.open} onPress={endCapture} />
              ) : review ? (
                <>
                  <Verb label={include ? "omit session details" : "include session details"} disabled={busy} onPress={() => details(!include)} />
                  <Verb label="edit" disabled={busy} onPress={() => preview(false)} />
                  <Verb label={target ? "save and send" : "save in journal"} tone={L.accent} disabled={busy} onPress={() => void save()} />
                </>
              ) : (
                <>
                  {drawable && pictures.map(({ name, take }, i) => <Verb key={i} label={direct ? "draw" : "draw · " + name} onPress={() => void annotate(take)} />)}
                  {drawable && screen && <Verb label={pictures.length ? "draw on screen" : "draw"} onPress={() => void annotate()} />}
                  {!draw && pick && <Verb label="attach files" onPress={() => void originals()} />}
                  {!draw && pick && <Verb label="use a file" onPress={() => void chooseFile()} />}
                  {!draw && host?.voice && <Verb label="speak" onPress={() => void capture("voice")} />}
                  {!draw && host?.screen && <Verb label="record screen" onPress={() => void capture("screen")} />}
                  <Verb label="review mark" tone={L.accent} disabled={!words || !!draw} onPress={() => preview(true)} />
                  <Verb label="discard mark" onPress={() => { reset(); back(); }} />
                </>
              )}
            </View>
          </View>
        )}
      </Slip>
    </View>
  );
}
