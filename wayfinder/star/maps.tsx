// The maps point. The leaf lists the maps and reads the open one station
// by station; the floor is the map itself, running in its own frame.
import React, { createElement, useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import type { PluginAgentPanelProps, PluginScreenProps } from "@getpaseo/plugin/client";
import { HtmlFrame as HostFrame } from "@getpaseo/plugin/client/ui";
import { blocked, heard, mapsFact, sheetFacts, type Selection, type Sheet } from "./journal-page";
import { Deeds, Entries, FLOOR, Form, Insert, LEAF, Notice, Row, Still, Verb, body, fact, head, memory, useBook, type Book } from "./journal-book";
import { ROLE, mapDocument, routeOf, show } from "./maps-route";
import { MarkActions } from "./marks";
import { framePicture, offerPicture } from "./marks-pictures";
import { Name } from "./workshop-parts";
import { type } from "./ink";
import type { Destination } from "./shell";

export type Surface = PluginScreenProps | PluginAgentPanelProps;
// Older hosts and the offline preview have no frame of their own.
import { Framed, canFrame, type FramedHandle } from "./kit";
type Post = (message: unknown) => void;
const L = LEAF;

/** The map document. It reports the station in hand, and can be shown one. */
function Route({ sheet, book, wire }: { sheet: Sheet; book: Book; wire: React.MutableRefObject<Post | undefined> }) {
  // Where it starts is settled when it is drawn; after that it moves itself.
  const [resume] = useState(book.page.selection ?? book.page.resume);
  const page = useMemo(() => mapDocument(sheet.page, resume), [sheet.basis]);
  const frame = useRef<FramedHandle>(null);
  // While the map is on the floor it can be drawn on: it sends a picture of itself when a mark asks.
  const [camera] = useState(() => framePicture((message) => wire.current?.(message)));
  const hear = (message: unknown) => {
    camera.hear(message);
    book.change((p) => heard(p, message, memory));
  };
  useEffect(() => {
    wire.current = (message) => frame.current?.post(message);
    const withdraw = canFrame() ? offerPicture({ name: "map", take: camera.take }) : undefined;
    return () => {
      wire.current = undefined;
      withdraw?.();
    };
  }, []);
  return (
    <View style={{ flex: 1, backgroundColor: "#000000" }}>
      <Framed ref={frame} html={page} title={sheet.title} testID="wayfinder-route" ground="#000000" onMessage={hear} otherwise={<Text selectable style={{ ...type.fact, fontSize: 12, lineHeight: 18, color: "#f0f1f8", padding: 16 }}>{"wayfinder map show " + sheet.id}</Text>} />
    </View>
  );
}

export function useMaps({ active, surface, agentId, openTrial }: { active: boolean; surface: Surface; agentId?: string; openTrial(id: string): void }): Destination {
  const book = useBook({ scope: JSON.stringify([surface.host.id, agentId ?? "", "maps"]), active, directory: true, agentId });
  const wire = useRef<Post | undefined>(undefined);
  const { page } = book;
  const sheet = page.sheet;
  const route = useMemo(() => (sheet ? routeOf(sheet.page) : undefined), [sheet?.basis]);
  const at = page.selection;
  const go = (point: Selection) => {
    book.change((p) => heard(p, { type: "wayfinder.selection", ...point }, memory));
    wire.current?.(show(point));
  };
  const held = book.busy || !!page.pinned;

  const list = (
    <>
      <Text style={{ ...head(L), marginTop: 0 }}>maps</Text>
      {!page.index ? (
        book.busy ? <Still label="Reading maps" /> : null
      ) : !page.index.maps.length ? (
        <Still label="No maps yet" />
      ) : (
        page.index.maps.map((m) => {
          const known = page.known[m.id];
          return (
            <Pressable key={m.id} accessibilityRole="button" disabled={book.busy} onPress={() => void book.open({ op: "read", id: m.id })} style={{ minHeight: 30, marginTop: 6 }}>
              {({ pressed, hovered, focused }: { pressed: boolean; hovered?: boolean; focused?: boolean }) => (
                <>
                  <Name focused={focused} color={pressed ? L.accent : hovered ? "#ffffff" : L.text}>{m.title}</Name>
                  <Text style={fact(L)}>{[known?.revision.slice(0, 12), known?.freshness, m.candidate && "trial " + m.candidate].filter(Boolean).join(" · ")}</Text>
                </>
              )}
            </Pressable>
          );
        })
      )}
      <Verb label="refresh maps" disabled={held} onPress={() => void book.open({ op: "list" })} />
    </>
  );

  const stations = sheet && (route ? route.order : Object.keys(sheet.labels)).filter((key) => Object.hasOwn(sheet.labels, key));
  const pinnedAt = page.pinned ?? at;
  const reading = sheet && (
    <>
      <Text selectable style={{ ...type.name, fontSize: 24, lineHeight: 30, color: L.text }}>{sheet.title}</Text>
      <Text selectable style={fact(L)}>{sheetFacts(sheet).join(" · ")}</Text>
      {!!route?.scope && <Text selectable style={{ ...body(L), color: L.quiet, marginTop: 4 }}>{route.scope}</Text>}
      <Row>
        <Verb label="all maps" disabled={held} onPress={() => void book.open({ op: "list" })} />
        <Verb label="refresh" disabled={book.busy} onPress={() => void book.open({ op: "read", id: sheet.id })} />
      </Row>
      <Text style={head(L)}>stations</Text>
      {stations!.map((key) => {
        const station = route?.stations[key];
        const on = at?.key === key;
        const label = sheet.labels[key];
        if (!on)
          return (
            <Pressable key={key} accessibilityRole="button" accessibilityLabel={label} onPress={() => go({ key, mode: "method" })} style={{ flexDirection: "row", alignItems: "baseline", gap: 10, minHeight: 30 }}>
              {({ pressed, hovered, focused }: { pressed: boolean; hovered?: boolean; focused?: boolean }) => (
                <>
                  <Name focused={focused} color={pressed ? L.accent : hovered ? "#ffffff" : L.text}>{label}</Name>
                  <Text style={fact(L)}>{ROLE[station?.role ?? ""] ?? ""}</Text>
                </>
              )}
            </Pressable>
          );
        const revealed = !station?.question || at.mode === "revealed";
        return (
          <View key={key} style={{ marginVertical: 6 }}>
            <View style={{ flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", columnGap: 10 }}>
              <Text accessibilityRole="header" style={{ ...type.name, fontSize: 22, lineHeight: 28, fontWeight: "700", color: L.accent }}>{label}</Text>
              <Text style={fact(L)}>{[ROLE[station?.role ?? ""], at.mode === "source" ? "source" : revealed ? "explanation" : "question"].filter(Boolean).join(" · ")}</Text>
            </View>
            {!!station?.question && <Text selectable style={body(L)}>{station.question}</Text>}
            {revealed && !!station?.method && <Text selectable style={{ ...body(L), marginTop: station.question ? 6 : 0 }}>{station.method}</Text>}
            {!!station?.gap && <Text selectable style={{ ...body(L), color: L.warn, marginTop: 6 }}>{station.gap}</Text>}
            {station?.sources.map((s, i) => (
              <View key={i} style={{ marginTop: 6 }}>
                <Text selectable style={fact(L)}>{[s.test && "test", s.path, s.symbol, s.span].filter(Boolean).join(" · ")}</Text>
                {at.mode === "source" && <Text selectable style={fact(L)}>{[s.repository, s.revision?.slice(0, 12), s.permalink].filter(Boolean).join(" · ")}</Text>}
              </View>
            ))}
            <Row>
              {!!station?.question && <Verb glyph="help" expanded={revealed} label={revealed?"hide explanation":"show explanation"} tone={L.accent} onPress={() => go({ key, mode: revealed?"method":"revealed" })} />}
              <Verb label="source" strong={at.mode === "source"} tone={at.mode === "source" ? L.accent : L.text} onPress={() => go({ key, mode: at.mode === "source" ? "method" : "source" })} />
              <Verb label="flag in journal" strong={page.writing} tone={page.writing ? L.accent : L.text} disabled={blocked(sheet) || !!page.pinned} onPress={() => book.change((p) => ({ ...p, writing: !p.writing }))} />
              {!!sheet.candidate && <Verb label="inspect trial" disabled={held} onPress={() => openTrial(sheet.candidate!)} />}
            </Row>
          </View>
        );
      })}
      {!at && !!sheet.candidate && <Verb label="inspect trial" disabled={held} onPress={() => openTrial(sheet.candidate!)} />}
      {pinnedAt && (page.writing || !!page.pinned) && (
        <>
          <Text style={head(L)}>{[sheet.labels[pinnedAt.key], pinnedAt.mode, page.pinned && "pinned"].filter(Boolean).join(" · ")}</Text>
          <Form book={book} P={L} />
          <Row>
            <Deeds book={book} P={L} />
          </Row>
        </>
      )}
      <Entries book={book} agentId={agentId} />
      {!!book.recipient && !!page.preview && (
        <>
          <Text style={head(L)}>{"for conversation · " + book.recipient}</Text>
          <Text selectable style={body(L)}>{page.preview}</Text>
          <Row>
            <Insert book={book} P={L} />
            <Verb label="close preview" onPress={() => book.change((p) => ({ ...p, preview: "" }))} />
          </Row>
        </>
      )}
    </>
  );

  return {
    fact: mapsFact(page),
    leaf: (
      <View>
        <Notice book={book} />
        {reading || list}
      </View>
    ),
    work:
      sheet && active
        ? {
            key: "maps:" + sheet.id,
            title: sheet.title,
            facts: [sheet.revision.slice(0, 12), sheet.freshness].join(" · "),
            body: <Route key={sheet.basis} sheet={sheet} book={book} wire={wire} />,
            actions: (
              <View style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", columnGap: 16, paddingHorizontal: 4 }}>
                <Text numberOfLines={1} style={{ ...fact(FLOOR), flexShrink: 1 }}>{at ? [sheet.labels[at.key], at.mode].join(" · ") : "choose a station on the map"}</Text>
                <MarkActions surface={surface} agentId={agentId} area="maps" subject={[sheet.title, at && sheet.labels[at.key]].filter(Boolean).join(" · ")} />
              </View>
            ),
          }
        : undefined,
  };
}
