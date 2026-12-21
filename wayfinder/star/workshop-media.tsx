// A report shown where it is asked for: unfolded in the leaf, or large on
// the floor. Pictures, text and recordings all come through line.media.
import React, { createElement, useEffect, useState } from "react";
import { Image, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { useRpc } from "@getpaseo/plugin/client";
import { markupRpc, mediaRpc } from "../../workshop/shared/contracts.ts";
import type { MarkupTarget } from "../../workshop/shared/markup.ts";
import { type } from "./ink";
import { blocks, clock, parts, type Report } from "./workshop-words";
import { L, Row, Verb, body, fact } from "./workshop-parts";
import { session, type Session } from "./workshop-markup";
import { MarkFloor, MarkWords } from "./workshop-marking";

type Item = { at: number | null; mime: string; base64: string; text?: string };
type Where = "leaf" | "floor";
const uri = (item: Item) => `data:${item.mime};base64,${item.base64}`;
const DARK = "#0f151b";
const LIGHT = "#e9edff";
const said = (failure: unknown) => String((failure as Error)?.message ?? failure);
const web = globalThis as unknown as {
  atob(text: string): string;
  Blob: new (parts: unknown[], options: { type: string }) => unknown;
  URL: { createObjectURL(blob: unknown): string; revokeObjectURL(url: string): void };
};

/** Ask once per address and part; an answer for an address no longer shown is dropped. */
function useMedia(url: string, part: "image" | "stills" | "video" | "text") {
  const media = useRpc(mediaRpc);
  const [state, set] = useState<{ items?: Item[]; problem?: string }>({});
  useEffect(() => {
    let live = true;
    set({});
    media({ url, part }).then(
      (shown: { items: Item[] }) => live && set({ items: shown.items }),
      (failure: unknown) => live && set({ problem: said(failure) }),
    );
    return () => {
      live = false;
    };
  }, [url, part]);
  return state;
}
const Quiet = ({ children, where }: { children: string; where: Where }) => (
  <Text selectable style={{ ...body, color: where === "floor" ? LIGHT : L.quiet, padding: where === "floor" ? 16 : 0 }}>
    {children}
  </Text>
);

/** A picture: whole in the leaf; on the floor fitted at 100% and scrolled when drawn larger. */
function Picture({ item, where, zoom, onPress }: { item: Item; where: Where; zoom: number; onPress?(): void }) {
  const [ratio, setRatio] = useState(4 / 3);
  const [box, measure] = useState({ w: 0, h: 0 });
  const source = uri(item);
  // The picture's own proportions, asked of the picture itself: the load event does not carry them everywhere.
  useEffect(() => {
    let live = true;
    Image.getSize(source, (w, h) => live && w && h && setRatio(w / h), () => undefined);
    return () => {
      live = false;
    };
  }, [source]);
  const picture = (width: number | "100%", height?: number) => (
    <Pressable accessibilityRole={onPress ? "button" : "image"} accessibilityLabel={onPress ? "play or pause" : undefined} onPress={onPress} disabled={!onPress} style={width === "100%" ? { width } : undefined}>
      <Image source={{ uri: source }} resizeMode="contain" style={width === "100%" ? { width, aspectRatio: ratio, maxHeight: 340 } : { width, height }} />
    </Pressable>
  );
  if (where === "leaf") return picture("100%");
  const width = Math.round(Math.min(box.w, box.h * ratio) * zoom);
  return (
    <View style={{ flex: 1, backgroundColor: DARK }} onLayout={(e) => measure({ w: Math.floor(e.nativeEvent.layout.width), h: Math.floor(e.nativeEvent.layout.height) })}>
      {box.w > 0 && (
        <ScrollView contentContainerStyle={{ minHeight: box.h }}>
          <ScrollView horizontal contentContainerStyle={{ minWidth: box.w, minHeight: box.h, alignItems: "center", justifyContent: "center" }}>
            {picture(width, Math.round(width / ratio))}
          </ScrollView>
        </ScrollView>
      )}
    </View>
  );
}
function LinkedPicture({ url, where, zoom }: { url: string; where: Where; zoom: number }) {
  const { items, problem } = useMedia(url, "image");
  if (problem) return <Quiet where={where}>{"Could not show the picture here: " + problem}</Quiet>;
  return items?.[0] ? <Picture item={items[0]} where={where} zoom={zoom} /> : <Quiet where={where}>Loading the picture…</Quiet>;
}

/** A text report (a log, a dry run), read in a fixed-width face, unwrapped. */
function Writing({ url, where, zoom }: { url: string; where: Where; zoom: number }) {
  const { items, problem } = useMedia(url, "text");
  if (problem) return <Quiet where={where}>{"Could not show the text here: " + problem}</Quiet>;
  if (!items) return <Quiet where={where}>Loading the text…</Quiet>;
  const floor = where === "floor";
  return (
    <ScrollView nestedScrollEnabled style={floor ? { flex: 1, backgroundColor: DARK } : { maxHeight: 340 }}>
      <ScrollView horizontal nestedScrollEnabled contentContainerStyle={{ padding: floor ? 14 : 0, paddingVertical: floor ? 14 : 4 }}>
        <View>
          {blocks(items[0]?.text ?? "").map((block, i) => (
            <Text key={i} selectable style={{ ...type.fact, fontSize: (floor ? 13 : 11.5) * zoom, lineHeight: Math.round((floor ? 19 : 17) * zoom), color: floor ? LIGHT : L.text }}>
              {block}
            </Text>
          ))}
        </View>
      </ScrollView>
    </ScrollView>
  );
}

/** A recording: the video itself where one can be drawn, else its frames played in turn, without sound. */
function Recording({ url, where, zoom }: { url: string; where: Where; zoom: number }) {
  const video = Platform.OS === "web";
  const { items, problem } = useMedia(url, video ? "video" : "stills");
  const [source, setSource] = useState("");
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  useEffect(() => {
    const item = video && items?.[0];
    if (!item) return;
    const binary = web.atob(item.base64);
    const bytes = new Uint8Array(binary.length);
    for (let at = 0; at < binary.length; at += 1) bytes[at] = binary.charCodeAt(at);
    const made = web.URL.createObjectURL(new web.Blob([bytes], { type: item.mime }));
    setSource(made);
    return () => web.URL.revokeObjectURL(made);
  }, [items]);
  const frames = video ? undefined : items;
  // The next frame when the current one's time is up.
  useEffect(() => {
    if (!frames || frames.length < 2 || !playing) return;
    const step = Math.max(100, ((frames[1].at ?? 0) - (frames[0].at ?? 0)) * 1000);
    const timer = setTimeout(() => setIndex((index + 1) % frames.length), step);
    return () => clearTimeout(timer);
  }, [frames, index, playing]);
  if (problem) return <Quiet where={where}>{"Could not show the recording here: " + problem}</Quiet>;
  if (video)
    return source ? (
      <View style={where === "floor" ? { flex: 1, backgroundColor: "#000000" } : { height: 190 }}>
        {createElement("video", { src: source, controls: true, autoPlay: false, playsInline: true, "aria-label": "Recording", style: { width: "100%", height: "100%", objectFit: "contain", backgroundColor: "black" } })}
      </View>
    ) : (
      <Quiet where={where}>Loading the recording…</Quiet>
    );
  if (!frames) return <Quiet where={where}>Loading the recording…</Quiet>;
  if (!frames.length) return <Quiet where={where}>The recording has no frames to show.</Quiet>;
  const frame = frames[Math.min(index, frames.length - 1)];
  return (
    <View style={where === "floor" ? { flex: 1, backgroundColor: DARK } : undefined}>
      <Picture item={frame} where={where} zoom={zoom} onPress={() => setPlaying(!playing)} />
      <View style={where === "floor" ? { position: "absolute", left: 12, bottom: 4 } : undefined}>
        <Row gap={14}>
          <Verb label={playing ? "pause" : "play"} onPress={() => setPlaying(!playing)} />
          <Verb label="−5 s" onPress={() => setIndex(Math.max(0, index - 10))} />
          <Verb label="+5 s" onPress={() => setIndex(Math.min(frames.length - 1, index + 10))} />
          <Text style={fact}>{`${clock(frame.at ?? 0)} / ${clock(frames[frames.length - 1].at ?? 0)} · no sound`}</Text>
        </Row>
      </View>
    </View>
  );
}

export function Shown({ report, where, zoom = 1 }: { report: Pick<Report, "url" | "media">; where: Where; zoom?: number }) {
  if (report.media === "image") return <LinkedPicture url={report.url} where={where} zoom={zoom} />;
  if (report.media === "text") return <Writing url={report.url} where={where} zoom={zoom} />;
  return <Recording url={report.url} where={where} zoom={zoom} />;
}

/** A saved trial mark, read back: the frame as it was kept, what was drawn on it, and what was written. */
export function SavedMark({ target, zoom }: { target: MarkupTarget; zoom: number }) {
  const rpc = useRpc(markupRpc);
  const [shown, show] = useState<Session>();
  useEffect(() => {
    const next = session(target, rpc);
    show(next);
    void next.load();
    return () => void next.end();
  }, [target.id, target.revision, target.round, target.capture, target.frame]);
  if (!shown) return <Quiet where="floor">Loading markup…</Quiet>;
  return (
    <View style={{ flex: 1, backgroundColor: DARK }}>
      <MarkFloor session={shown} readOnly zoom={zoom} />
      <MarkWords session={shown} />
    </View>
  );
}
