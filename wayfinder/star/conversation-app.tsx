// An `app` sketch in a conversation, and an HTML file previewed as one. In the
// reply it runs at its own height on the host's ground; "expand" gives it the
// window and the star's room: versions, a copy to edit, state, where it goes.
import React, { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Modal, Platform, SafeAreaView, ScrollView, StatusBar, Text, View, useWindowDimensions } from "react-native";
import type { PluginTheme } from "@getpaseo/plugin";
import type { PluginFilePanelProps } from "@getpaseo/plugin/client";
import { copyText } from "@getpaseo/plugin/client/react-native";
import { sketchKey, sketchTitle } from "../../shared/logic/preview";
import { previewLimits } from "../../shared/preview-limits";
import { Actions, Ink, Waiting } from "../../client/ink";
import { Notice } from "../../client/notice";
import { canOpenWorkspaceFile, downloadSketch, openWorkspaceFile } from "../../client/web";
import { GroundContext, Lifted, page, type Dom, type Ground } from "./canvas-slip";
import { Copy } from "./conversation-ui";
import { SAID, fileFailure, fileWord, oversize, pathWord } from "./conversation-state";
import type { Sketch } from "./found";
import { fonts, ink, type } from "./ink";
import { PictureScope, adoptPictures } from "./marks-pictures";
import { useStudio } from "./sketches-room";
import { Frame, frames } from "./sketches-stage";
import { NOTICE, pageError, type Edit } from "./sketches-studio";
import { Verb } from "./sketches-words";

/** The star's pale paper, where its strip of verbs is read. */
export const PAPER = "#e4e8f2";
type Shown = { html: string; theme: PluginTheme; scope: string; agentId?: string; originalPath?: string; hostId?: string };

/** Where the HTML came from, for a person who would rather open the file itself. */
function Original({ theme, html, originalPath }: Pick<Shown, "theme" | "html" | "originalPath">) {
  const [fallback, reveal] = useState(false);
  const [copied, confirm] = useState(false);
  return (
    <View>
      <Text style={{ color: theme.colors.foreground }}>{SAID.trust}</Text>
      <Actions>
        {originalPath && canOpenWorkspaceFile(originalPath) && (
          <Ink
            theme={theme}
            label="open original in workspace"
            onPress={() => {
              if (!openWorkspaceFile(originalPath)) reveal(true);
            }}
          />
        )}
        {originalPath?.startsWith("/") && (
          <Ink
            theme={theme}
            label={pathWord(copied)}
            onPress={async () => {
              try {
                await copyText(originalPath);
                confirm(true);
              } catch {
                reveal(true);
              }
            }}
          />
        )}
        <Ink
          theme={theme}
          label="download original HTML"
          onPress={() => {
            if (!downloadSketch(html, theme, true)) reveal(true);
          }}
        />
      </Actions>
      {fallback && (
        <Notice theme={theme} message={SAID.original}>
          <Text selectable style={{ color: theme.colors.foreground }}>
            {originalPath}
          </Text>
        </Notice>
      )}
    </View>
  );
}

/** The whole window, on the star's dark ground. Slips and the trace open over it. */
function Whole({ name, close, children }: { name: string; close(): void; children: ReactNode }) {
  const sheet = useRef<Dom>(null);
  const leave = useRef(close);
  leave.current = close;
  useEffect(() => {
    const doc = page();
    const host = globalThis as Dom;
    if (!doc) return;
    sheet.current?.querySelector?.('[role="button"]')?.focus?.({ preventScroll: true });
    const key = (e: Dom) => {
      // A slip or a drawing over the sketch takes its own Escape first.
      if (e.key !== "Escape" || doc.querySelector('[data-testid^="wayfinder-slip-"],[aria-label="drawing"]')) return;
      e.stopPropagation();
      leave.current();
    };
    host.addEventListener("keydown", key, true);
    return () => host.removeEventListener("keydown", key, true);
  }, []);
  if (!page())
    return (
      <Modal visible animationType="none" onRequestClose={close}>
        <SafeAreaView style={{ flex: 1, backgroundColor: ink.ground, paddingTop: Platform.OS === "android" ? StatusBar.currentHeight : undefined }}>{children}</SafeAreaView>
      </Modal>
    );
  return (
    <Lifted at={sheet} role="dialog" aria-modal aria-label={name} testID="wayfinder-sketch-window" style={{ position: "fixed", left: 0, top: 0, right: 0, bottom: 0, width: "100vw", height: "100dvh", zIndex: 25, backgroundColor: ink.ground } as object}>
      {children}
    </Lifted>
  );
}

function Room({ html, scope, theme, agentId, hostId = "", memory, close }: Shown & { memory: Map<string, Edit>; close(): void }) {
  fonts();
  const sketch = useMemo<Sketch>(() => ({ id: "app:" + html, title: sketchTitle(html), kind: "app", source: html }), [html]);
  const ground = useMemo(() => ({ theme, host: { id: hostId } }), [theme, hostId]);
  const { side, source, sides, tools, strip, stage, zoom, setZoom } = useStudio({ sketch, room: scope, talk: agentId, host: ground, whole: true, leave: close, memory });
  const L = ink.leaf;
  const floor = useRef<View>(null);
  // The window is a room of its own: its strip is pale paper, its verbs are about the stage above it, and its marks draw on what the stage shows.
  const room = useMemo<Ground>(() => ({ work: () => floor.current }), []);
  return (
    <Whole name={sketch.title} close={close}>
     <PictureScope.Provider value={undefined}>
      <GroundContext.Provider value={room}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 18, paddingHorizontal: 16, minHeight: 44 }}>
        <Verb label="back" tone={L.accent} onPress={close} />
        <Text numberOfLines={1} style={{ ...type.name, flexShrink: 1, fontSize: 20, color: L.text }}>
          {side === "B" ? sketchTitle(source) : sketch.title}
        </Text>
        {sides}
        <Verb label={zoom ? "fit" : "zoom"} onPress={() => setZoom(!zoom)} />
      </View>
      <View ref={floor} style={{ flex: 1, minHeight: 180 }}>{stage(sketch, true)}</View>
      {/* The strip is a placed box, so a slip knows where to stand. */}
      <View style={{ height: 64 }}>
        <View style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: PAPER }}>{strip}</View>
      </View>
      <ScrollView style={{ flexGrow: 0, maxHeight: "42%" }} contentContainerStyle={{ paddingHorizontal: 16 }}>
        {tools}
      </ScrollView>
      </GroundContext.Provider>
     </PictureScope.Provider>
    </Whole>
  );
}

/**
 * One sketch in a reply. A sketch still arriving waits; one that stopped
 * before its closing fence is kept as source and never run.
 */
export function AppBlock({ complete, stopped, ...shown }: Shown & { complete: boolean; stopped?: boolean }) {
  const { html, theme, scope, originalPath } = shown;
  const [open, expand] = useState(false);
  const [reading, toggle] = useState(false);
  const [failed, flag] = useState(false);
  const [attempt, reload] = useState(0);
  const memory = useRef(new Map<string, Edit>()).current;
  const viewport = useWindowDimensions();
  const key = sketchKey(scope, html);
  useEffect(() => flag(false), [key]);
  // The frame below offers "draw" a picture of itself. In a reply that picture is the reply's own.
  const reply = useContext(PictureScope);
  useEffect(() => {
    if (reply && !open) adoptPictures(reply, sketchTitle(html));
  });
  if (!complete && !stopped) return <Waiting theme={theme} label="receiving sketch" />;
  return (
    <View style={{ gap: 4 }}>
      <Actions>
        {complete && frames() && <Ink theme={theme} primary label="expand" onPress={() => expand(true)} />}
        <Ink theme={theme} label="source" expanded={reading} onPress={() => toggle(!reading)} />
        {reading && <Copy theme={theme} source={html} />}
      </Actions>
      {reading && originalPath && <Original {...shown} />}
      {!complete ? (
        <Notice theme={theme} message={NOTICE.incomplete} />
      ) : !frames() ? (
        <Notice theme={theme} message={NOTICE.unavailable} />
      ) : open ? (
        <View style={{ height: 180 }} />
      ) : (
        <View>
          {failed && (
            <View>
              <Notice theme={theme} message={pageError(html)} />
              {originalPath && <Original {...shown} />}
              <Actions>
                <Ink
                  theme={theme}
                  label="retry preview"
                  onPress={() => {
                    flag(false);
                    reload(attempt + 1);
                  }}
                />
              </Actions>
            </View>
          )}
          <Frame auto picture html={html} title={sketchTitle(html)} viewKey={key} theme={theme} zoom={false} budget={Math.max(180, Math.floor(viewport.height * 0.73))} attempt={attempt} onView={() => {}} onFail={() => flag(true)} />
        </View>
      )}
      {reading && (
        <Text selectable style={{ color: theme.colors.foreground, fontFamily: "monospace", fontSize: 13 }}>
          {html}
        </Text>
      )}
      {open && <Room {...shown} memory={memory} close={() => expand(false)} />}
    </View>
  );
}

/** An HTML file, read only when asked for and held as the snapshot that was read. */
export function HtmlFile({ read, ...shown }: Omit<Shown, "html"> & { read(): Promise<string> }) {
  const { theme } = shown;
  const [html, load] = useState<string>();
  const [hidden, hide] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, flag] = useState<"" | "size" | "read">("");
  return (
    <View>
      <Actions>
        <Ink
          theme={theme}
          label={fileWord({ busy, failed, loaded: html !== undefined, hidden })}
          disabled={busy}
          onPress={async () => {
            if (html !== undefined) return hide(!hidden);
            setBusy(true);
            flag("");
            try {
              const source = await read();
              if (oversize(source)) throw Error("size");
              load(source);
            } catch (e) {
              flag(fileFailure(e));
            } finally {
              setBusy(false);
            }
          }}
        />
      </Actions>
      {!!failed && <Notice theme={theme} message={SAID[failed]} />}
      {!hidden && html !== undefined && <AppBlock complete html={html} {...shown} />}
    </View>
  );
}

/** The file panel for .html files. */
export function FilePanel({ file, theme, host, workspaceId }: PluginFilePanelProps) {
  const scope = JSON.stringify([host.id, workspaceId, file.path]);
  return (
    <ScrollView contentContainerStyle={{ padding: 16 }}>
      <HtmlFile
        key={scope}
        scope={scope}
        hostId={host.id}
        originalPath={file.path}
        theme={theme}
        read={async () => {
          if (file.size > previewLimits.html) throw Error("size");
          return file.readText();
        }}
      />
    </ScrollView>
  );
}
