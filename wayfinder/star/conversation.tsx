// What wayfinder draws inside a conversation: a ui block, a sketch, a reply
// made of several of them, and plain text. The chat around them is the host's,
// so their words take the host's colours. "wayfinder" under a finished reply
// unfolds the canvas and the mark as plain words on the host's own page; a
// slip they open is a dark sheet of its own, hung from its verb.
import React, { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { View } from "react-native";
import type { PluginTheme } from "@getpaseo/plugin";
import { usePaseo, type PluginTimelineItemProps } from "@getpaseo/plugin/client";
import { useRevealedText } from "@getpaseo/plugin/client/react-native";
import { Markdown } from "@getpaseo/plugin/client/ui";
import type { GenUiBlockData, GenUiTextData } from "../../shared/rpc";
import { segmentMessage } from "../../shared/segment";
import { combined } from "../../shared/terms";
import { Actions, Ink } from "../../client/ink";
import type { UiRuntime } from "../../client/runtime";
import { openWorkspaceFile } from "../../client/web";
import { CanvasActions, type Surface } from "./canvas";
import { GroundContext, Verb, type Ground } from "./canvas-slip";
import { AppBlock, PAPER } from "./conversation-app";
import { blockName, choosable, firstSection, messageOf, replyName, sectionWord, sections, sketchScope, stateKey, turnSection, type Section } from "./conversation-state";
import { UiBlock } from "./conversation-ui";
import { fonts } from "./ink";
import { MarkActions } from "./marks";
import type { Area } from "./marks-draft";
import { PictureScope } from "./marks-pictures";
import { usePlace } from "./shell";

type Host = { theme: PluginTheme; host: { id: string } };

/**
 * Under a finished reply: the canvas for a note, lines and photos on the
 * chosen part, and the mark for the journal. On the host's page these are
 * words in the host's ink, with no band and no room kept under them; inside a
 * star they stand on a strip of the star's pale paper. `work` finds what a
 * part of the reply is drawn in, so a trace can be laid exactly over it.
 */
function Under({ ground, agentId, parts, mark, work }: { ground: Host; agentId: string; parts: readonly Section[]; mark?: { subject: string; memoryKey: string; area: Area }; work(at: number): unknown }) {
  fonts();
  const star = usePlace();
  const [open, unfold] = useState(false);
  const [at, pick] = useState(() => (parts.length > 1 ? firstSection(parts) : 0));
  const [listing, list] = useState(false);
  const chosen = Math.min(at, parts.length - 1);
  const part = parts[chosen];
  const several = choosable(parts);
  const c = ground.theme.colors;
  const find = useRef(work);
  find.current = work;
  const where = useMemo<Ground>(
    () => ({ host: star ? undefined : { text: c.foregroundMuted, quiet: c.foregroundMuted, accent: c.accent, lit: c.foreground }, work: () => find.current(chosen) }),
    [!star, c.foregroundMuted, c.accent, c.foreground, chosen],
  );
  const inset = where.host ? 5 : 12;
  return (
    <View>
      <Actions>
        <Ink theme={ground.theme} label="wayfinder" expanded={open} onPress={() => unfold(!open)} />
      </Actions>
      {open && (
        <GroundContext.Provider value={where}>
          <View testID="wayfinder-reply-strip" style={where.host ? undefined : { backgroundColor: PAPER }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 18, minHeight: 44, paddingHorizontal: inset }}>
              <CanvasActions surface={ground as Surface} agentId={agentId} subject={{ title: part.title, source: part.source, kind: part.kind, scope: mark?.memoryKey ?? part.title }} />
              {mark && <MarkActions surface={ground as Surface} agentId={agentId} subject={mark.subject} memoryKey={mark.memoryKey} area={mark.area} />}
              {several && <Verb floor label="previous" onPress={() => pick(turnSection(chosen, parts.length, -1))} />}
              {several && <Verb floor label="next" onPress={() => pick(turnSection(chosen, parts.length, 1))} />}
              {several && (
                <View style={{ flexShrink: 1, minWidth: 0 }}>
                  <Verb floor label={sectionWord(chosen, parts)} expanded={listing} strong={listing} onPress={() => list(!listing)} />
                </View>
              )}
            </View>
            {several && listing && (
              <View style={{ paddingHorizontal: inset }}>
                {parts.map((p, i) => (
                  <Verb
                    key={i}
                    floor
                    label={i === parts.length - 1 ? p.label : i + 1 + " · " + p.label}
                    strong={i === chosen}
                    onPress={() => {
                      pick(i);
                      list(false);
                    }}
                  />
                ))}
              </View>
            )}
          </View>
        </GroundContext.Provider>
      )}
    </View>
  );
}

type Sound = { playAudio: UiRuntime["playAudio"] };

/** One fenced block: a `ui` program, or an `app` sketch. Inside a reply it leaves the strip to the reply. */
export function TimelineBlockItem({ embedded, agentId, item, timestamp, host, theme, layout, playAudio }: PluginTimelineItemProps<GenUiBlockData> & Sound & { embedded?: boolean }) {
  const paseo = usePaseo();
  const { language, code, complete, stopped, fenceIndex, messageId } = item.data;
  const message = messageOf(messageId, timestamp);
  const key = stateKey(agentId, message, fenceIndex);
  const send = useCallback(
    async (text: string) => {
      await paseo.agents.ref(agentId).send(text, { activeTurnBehavior: "steer" });
    },
    [paseo, agentId],
  );
  const work =
    language === "app" ? (
      <AppBlock key={key} scope={sketchScope(host.id, agentId, message, fenceIndex)} hostId={host.id} stopped={stopped} html={code} complete={complete} theme={theme} agentId={agentId} />
    ) : (
      <UiBlock key={key} stopped={stopped} code={code} complete={complete} stateKey={key} scope={{ agentId }} send={send} openFile={layout.platform === "web" ? openWorkspaceFile : null} playAudio={playAudio} theme={theme} compact={layout.compact} platform={layout.platform} />
    );
  const drawn = useRef<View>(null);
  if (embedded || !combined || !(complete || stopped)) return work;
  const kind = language === "app" ? "app" : "ui";
  const memory = JSON.stringify([host.id, key]);
  return (
    // What this block's sketch can picture of itself is offered to this block's mark alone.
    <PictureScope.Provider value={memory}>
      <View>
        <View ref={drawn} testID="wayfinder-reply-work">{work}</View>
        <Under
          key={host.id + key + code.length}
          ground={{ theme, host }}
          agentId={agentId}
          parts={[{ label: "", title: blockName(message, fenceIndex), source: code, kind }]}
          mark={{ subject: key, memoryKey: memory, area: kind === "app" ? "sketches" : "conversation" }}
          work={() => drawn.current}
        />
      </View>
    </PictureScope.Provider>
  );
}

/** Plain text. The host's own renderer and testID give it the host's links, selection and copy. */
export function TimelineTextItem({ agentId, timestamp, host, item, theme }: PluginTimelineItemProps<GenUiTextData>) {
  const revealed = useRevealedText(item.data.text, item.data.phase ?? "complete");
  const drawn = useRef<View>(null);
  const body = (
    <View ref={drawn} testID="assistant-message">
      <Markdown>{revealed}</Markdown>
    </View>
  );
  if (!combined || item.data.phase === "streaming") return body;
  const name = replyName(timestamp.getTime());
  return (
    <View>
      {body}
      <Under key={host.id + agentId + timestamp.getTime() + item.data.text} ground={{ theme, host }} agentId={agentId} parts={[{ label: "", title: name, source: item.data.text, kind: "ui" }]} work={() => drawn.current} />
    </View>
  );
}

/**
 * A complete reply is one thing with several parts. Every part stays mounted
 * while the reader chooses which one a note is about, sketches included.
 */
export function Reply(props: PluginTimelineItemProps<GenUiTextData> & Sound) {
  const { agentId, host, item, timestamp, theme } = props;
  const { text, messageId } = item.data;
  const parts = useMemo(() => segmentMessage(text, "complete"), [text]);
  const name = replyName(messageOf(messageId, timestamp));
  const about = useMemo(() => sections(parts, name, text), [parts, name, text]);
  const memory = JSON.stringify([host.id, agentId, name]);
  const whole = useRef<View>(null);
  const each = useRef<(View | null)[]>([]);
  const drawn: ReactNode[] = parts.map((part, i) => (
    <View key={i} ref={(view) => { each.current[i] = view; }} testID={part.kind === "text" ? "assistant-message" : undefined}>
      {part.kind === "text" ? <Markdown>{part.text}</Markdown> : <TimelineBlockItem {...props} embedded item={{ ...item, data: { ...part, messageId, stopped: !part.complete } }} />}
    </View>
  ));
  return (
    // What this reply's sketches can picture of themselves is offered to this reply's mark alone.
    <PictureScope.Provider value={memory}>
      <View>
        <View ref={whole} testID="wayfinder-reply-work">{drawn}</View>
        {/* The last choice is the whole reply; every other one is the part of that number. */}
        <Under key={memory} ground={{ theme, host }} agentId={agentId} parts={about} mark={{ subject: name, memoryKey: memory, area: "conversation" }} work={(at) => each.current[at] ?? whole.current} />
      </View>
    </PictureScope.Provider>
  );
}
