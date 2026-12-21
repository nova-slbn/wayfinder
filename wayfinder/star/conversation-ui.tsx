// A `ui` block, alive: its values, the reply being queued across the chat, and
// the send. The component library draws every part; this file holds the state
// around it. It reads on the host's own ground, so its words take host colours.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Text, View } from "react-native";
import type { PluginTheme } from "@getpaseo/plugin";
import { openExternalUrl } from "@getpaseo/plugin/client";
import { copyText, useToast } from "@getpaseo/plugin/client/react-native";
import { collectLoads, compileStreaming, evaluate, initialState, type LoadedData, type Program } from "../../shared/core";
import type { Action, Diagnostic, Value } from "../../shared/core/types";
import { DISMISSED_ANSWER, confirmAnswer } from "../../shared/logic/answer";
import { composeReply } from "../../shared/logic/reply";
import { combined } from "../../shared/terms";
import { Actions, Ink, Waiting } from "../../client/ink";
import { useAudioLoader, useImageLoader, useLoadedData, useTextLoader, type FileScope } from "../../client/loaders";
import { Notice } from "../../client/notice";
import { RenderNodes } from "../../client/render";
import { deliver, queueOf, sendFailure, setQueued as setQueuedFor, useReplyQueue } from "../../client/reply-queue";
import { UiRuntimeContext, type UiRuntime } from "../../client/runtime";
import { readStorage, writeStorage } from "../../client/web";
import { answerKey, current, queueEntry, queueId, reads, rehearsal, showing, sourceWord, storedValues, toldElsewhere } from "./conversation-state";
import { NOTICE } from "./sketches-studio";

export function Copy({ theme, source }: { theme: PluginTheme; source: string }) {
  const toast = useToast();
  return <Ink theme={theme} label="copy" onPress={() => void copyText(source).then(() => toast.show("copied", { variant: "success" }), () => toast.error(NOTICE.copy))} />;
}

type Around = Pick<UiRuntime, "openFile" | "playAudio"> & { theme: PluginTheme; compact: boolean; platform: "ios" | "android" | "web" };
type Live = Around &
  Pick<UiRuntime, "loadImage" | "readText" | "loadAudio"> & {
    pending?: boolean;
    program: Program;
    compileDiagnostics: readonly Diagnostic[];
    source: string;
    stateKey: string;
    data?: ReadonlyMap<string, LoadedData>;
    send(text: string): Promise<void>;
    agentId: string | null;
    blockKey: string | null;
    /** Where the source is already offered beside the block, the footer is left out. */
    footer?: boolean;
  };

function LiveUi({ pending, program, compileDiagnostics, source, stateKey, data, send, openFile, loadImage, readText, loadAudio, playAudio, agentId, blockKey, theme, compact, platform, footer = true }: Live) {
  const toast = useToast();
  const initial = useMemo(() => initialState(program, data), [program, data]);
  const brief = rehearsal(stateKey);
  const [changed, setChanged] = useState<Record<string, Value>>(() => (brief ? {} : storedValues(readStorage(stateKey))));
  const state = useMemo(() => current(initial, changed), [initial, changed]);
  useEffect(() => {
    if (brief || Object.keys(changed).length === 0) return;
    writeStorage(stateKey, JSON.stringify(changed));
  }, [stateKey, changed]);

  const [answer, setAnswer] = useState<string | null>(() => (brief ? null : readStorage(answerKey(stateKey)) || null));
  const storeAnswer = useCallback(
    (next: string | null) => {
      setAnswer(next);
      if (!brief) writeStorage(answerKey(stateKey), next ?? "");
    },
    [stateKey, brief],
  );
  const setValue = useCallback(
    (name: string, value: Value) => {
      if (Object.hasOwn(initial, name)) setChanged((was) => ({ ...was, [name]: value }));
    },
    [initial],
  );

  // A block outside any conversation shares one local queue.
  const queueAgent = agentId ?? "local";
  const queue = useReplyQueue(queueAgent);
  const prefix = blockKey ?? stateKey;
  const setQueued = useCallback((id: string, text: string | null) => setQueuedFor(queueAgent, queueId(prefix, id), text), [queueAgent, prefix]);

  const [busy, lock] = useState(false);
  const [failed, fail] = useState(false);
  const runAction = useCallback(
    async (action: Action) => {
      switch (action.type) {
        case "set":
          return setValue(action.name, action.value);
        case "queue": {
          const id = queueEntry(action.text);
          const waiting = queueOf(queueAgent).some((item) => item.id === queueId(prefix, id));
          return setQueued(id, waiting ? null : action.text);
        }
        case "send":
          lock(true);
          fail(false);
          try {
            // The answer is recorded only for what was actually delivered.
            await confirmAnswer(
              action.text,
              () => deliver(queueAgent, (parts) => send(composeReply(parts, action.text))),
              (text) => {
                if (agentId) storeAnswer(text);
              },
            );
          } catch {
            fail(true);
            throw Error(sendFailure);
          } finally {
            lock(false);
          }
          return;
        case "openUrl":
          return void (await openExternalUrl(action.url));
        case "copy":
          await copyText(action.text);
          return void toast.show("Copied", { variant: "success" });
      }
    },
    [agentId, storeAnswer, queueAgent, prefix, send, setQueued, setValue, toast],
  );
  const runtime = useMemo<UiRuntime>(
    () => ({
      setValue,
      openFile,
      loadImage,
      readText,
      loadAudio,
      playAudio,
      files: data,
      answer,
      dismiss: () => storeAnswer(DISMISSED_ANSWER),
      queue,
      setQueued,
      queued: (id) => queue.find((item) => item.id === queueId(prefix, id))?.text ?? null,
      superseded: false,
      agentId,
      blockKey,
      theme,
      compact,
      platform,
      async run(actions) {
        try {
          if (pending || busy) return;
          for (const action of actions) await runAction(action);
        } catch (cause) {
          if (!(cause instanceof Error && cause.message === sendFailure)) toast.error(cause instanceof Error ? cause.message : String(cause));
        }
      },
    }),
    [setValue, openFile, loadImage, readText, loadAudio, playAudio, data, answer, storeAnswer, queue, prefix, setQueued, agentId, blockKey, theme, compact, platform, busy, pending, runAction, toast],
  );
  const { roots, diagnostics } = useMemo(() => evaluate(program, state, data), [program, state, data]);
  const problems = useMemo(() => [...compileDiagnostics, ...diagnostics.filter((d) => !(combined && toldElsewhere(d.message, data)))], [compileDiagnostics, diagnostics, data]);
  const files = useMemo(() => collectLoads(program), [program]);
  return (
    <UiRuntimeContext.Provider value={runtime}>
      <View style={{ gap: 6, marginVertical: 4 }}>
        <View pointerEvents={pending ? "none" : "auto"} accessibilityElementsHidden={pending} importantForAccessibility={pending ? "no-hide-descendants" : "auto"} style={{ gap: 14 }}>
          <RenderNodes nodes={roots} isolate />
        </View>
        {busy && (
          <Text accessibilityLiveRegion="polite" style={{ color: theme.colors.foregroundMuted }}>
            sending…
          </Text>
        )}
        {failed && <Notice theme={theme} message={sendFailure} />}
        {pending ? <Waiting theme={theme} label="receiving answer" /> : <Source source={source} diagnostics={problems} fileCount={files.length} theme={theme} verbs={footer} />}
      </View>
    </UiRuntimeContext.Provider>
  );
}

/** The source behind a block, and whatever the compiler said about it. */
function Source({ source, diagnostics, fileCount, theme, verbs = true }: { source: string; diagnostics: readonly Diagnostic[]; fileCount: number; theme: PluginTheme; verbs?: boolean }) {
  const [open, toggle] = useState(false);
  const mono = { fontFamily: "monospace", color: theme.colors.foreground };
  return (
    <View>
      {verbs && (
        <Actions>
          <Ink theme={theme} expanded={open} label={sourceWord(open, fileCount)} onPress={() => toggle(!open)} />
          {open && <Copy theme={theme} source={source} />}
        </Actions>
      )}
      {!!diagnostics.length && (
        <Notice theme={theme} message={NOTICE.spec}>
          {diagnostics.map((d, i) => (
            <Text selectable key={i} style={mono}>
              {d.line}:{d.column} {d.message}
            </Text>
          ))}
        </Notice>
      )}
      {open && verbs && (
        <Text selectable style={{ ...mono, fontSize: 13 }}>
          {source}
        </Text>
      )}
    </View>
  );
}

/**
 * One `ui` block. While it arrives the last part that compiled is shown and
 * cannot be pressed; a block that stopped is kept as source and never run.
 */
export function UiBlock({ code, complete, stopped = false, stateKey, scope, send, footer, rehearse, ...around }: Around & { code: string; complete: boolean; stopped?: boolean; stateKey: string; scope: FileScope; send(text: string): Promise<void>; footer?: boolean; /** Files are read from `scope`, but nothing is queued, answered or kept for it. */ rehearse?: boolean }) {
  const { theme } = around;
  const result = useMemo(() => compileStreaming(code), [code]);
  const lastGood = useRef(result.program === null ? null : result);
  if (result.program !== null) lastGood.current = result;
  const shown = lastGood.current;
  const block = { complete, stopped, closed: result.complete };
  const data = useLoadedData(scope, reads(block) ? (shown?.program ?? null) : null);
  const loadImage = useImageLoader(scope);
  const readText = useTextLoader(scope);
  const loadAudio = useAudioLoader(scope);
  const state = showing({ ...block, drawn: !!shown?.program });
  if (state === "waiting") return <Waiting theme={theme} label="receiving answer" />;
  if (state === "kept" || !shown?.program)
    return (
      <View>
        {stopped && <Notice theme={theme} message={NOTICE.specIncomplete} />}
        <Source source={code} diagnostics={stopped ? [] : result.diagnostics} fileCount={0} theme={theme} verbs={footer} />
      </View>
    );
  const agentId = rehearse || scope === "gallery" ? null : scope.agentId;
  return (
    <LiveUi
      key={stateKey}
      pending={!complete}
      program={shown.program}
      compileDiagnostics={result.complete ? result.diagnostics : []}
      source={code}
      stateKey={stateKey}
      data={data}
      send={send}
      loadImage={loadImage}
      readText={readText}
      loadAudio={loadAudio}
      agentId={agentId}
      blockKey={agentId === null ? null : stateKey}
      footer={footer}
      {...around}
    />
  );
}
