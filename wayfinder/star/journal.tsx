// The journal point. The leaf is the reading: earlier entries, newest
// first. The floor is the page being written, and it waits there, pinned,
// while the person moves around the star.
import React, { useEffect, useRef } from "react";
import { ScrollView, Text, View } from "react-native";
import type { PluginAgentPanelProps, PluginScreenProps } from "@getpaseo/plugin/client";
import { journalArea, journalKinds } from "../evidence/terms";
import { canPreview, chooseArea, journalFact, previewOf, sheetFacts } from "./journal-page";
import { Deeds, Entries, FLOOR, Form, Insert, LEAF, Notice, Row, Still, Verb, body, fact, head, useBook, type Book } from "./journal-book";
import { type } from "./ink";
import { useReviews } from "./skill-reviews";
import type { Destination } from "./shell";

export type Surface = PluginScreenProps | PluginAgentPanelProps;

/** The page on the floor. It returns to where it was scrolled when it is shown again. */
function Writing({ book, active }: { book: Book; active: boolean }) {
  const { page } = book;
  const scroller = useRef<ScrollView>(null);
  // The place to return to, until the page is tall enough again to reach it.
  const wanted = useRef(0);
  const restore = () => {
    if (wanted.current) scroller.current?.scrollTo({ y: wanted.current, animated: false });
  };
  useEffect(() => {
    wanted.current = active && !page.preview ? book.page.scroll : 0;
    restore();
    const settled = setTimeout(() => (wanted.current = 0), 600);
    return () => clearTimeout(settled);
  }, [active, !!page.preview]);
  const P = FLOOR;
  const areas = Object.keys(page.sheet?.labels ?? {});
  return (
    <ScrollView
      ref={scroller}
      scrollEventThrottle={48}
      onContentSizeChange={restore}
      onScroll={(e) => {
        const y = e.nativeEvent.contentOffset.y;
        if (wanted.current) {
          if (Math.abs(y - wanted.current) < 2) wanted.current = 0;
          return;
        }
        // A hidden page reports nothing worth keeping.
        if (active && !page.preview) book.keep((p) => ({ ...p, scroll: y }));
      }}
      style={[{ flex: 1 }, { overflowAnchor: "none" } as object]}
      contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 12 }}
    >
      {page.preview ? (
        <>
          <Text style={{ ...head(P), marginTop: 6 }}>{"for conversation · " + (book.recipient ?? "")}</Text>
          <Text selectable style={body(P)}>{page.preview}</Text>
        </>
      ) : (
        <>
          <Text style={{ ...head(P), marginTop: 6 }}>area</Text>
          <Row>
            {areas.map((key) => (
              <Verb key={key} P={P} label={journalArea(key)} strong={book.anchor?.key === key} tone={book.anchor?.key === key ? P.accent : P.text} disabled={book.busy || !!page.pinned} onPress={() => book.change((p) => chooseArea(p, key))} />
            ))}
          </Row>
          {book.anchor ? (
            <>
              <Text style={head(P)}>kind</Text>
              <Form book={book} P={P} />
            </>
          ) : (
            <Text style={{ ...body(P), color: P.quiet }}>choose an area to write in</Text>
          )}
        </>
      )}
    </ScrollView>
  );
}

function Actions({ book, agentId }: { book: Book; agentId?: string }) {
  const { page } = book;
  const P = FLOOR;
  const sheet = page.sheet;
  const saved = sheet && !page.pinned ? sheet.entries.find((e) => e.uid === page.saved) : undefined;
  return (
    <View style={{ flex: 1, justifyContent: "center" }}>
      <Row center>
        {page.preview ? (
          <>
            {!!book.recipient && <Insert book={book} P={P} />}
            <Verb P={P} label="close preview" onPress={() => book.change((p) => ({ ...p, preview: "" }))} />
          </>
        ) : (
          <>
            <Deeds book={book} P={P} />
            {saved && <Text style={fact(P)}>saved privately</Text>}
            {saved && sheet && canPreview(sheet, saved, agentId) && <Verb P={P} label="preview for conversation" disabled={book.disabled} onPress={() => book.change((p) => ({ ...p, preview: previewOf(sheet, saved) }))} />}
          </>
        )}
      </Row>
    </View>
  );
}

export function useJournal({ active, surface, agentId }: { active: boolean; surface: Surface; agentId?: string; openTrial(id: string): void }): Destination {
  const [review, showReview] = React.useState((surface.params as { reviews?: boolean } | undefined)?.reviews === true);
  const reviews = useReviews(active && review, () => showReview(false));
  const book = useBook({ scope: JSON.stringify([surface.host.id, agentId ?? "", "journal"]), active, directory: false, agentId });
  const { page } = book;
  const sheet = page.sheet;
  const leaf = (
    <View>
      <Verb label="skill reviews" tone={LEAF.accent} onPress={() => showReview(true)} />
      <Notice book={book} />
      {sheet ? (
        <>
          <Text selectable style={fact(LEAF)}>{sheetFacts(sheet).join(" · ")}</Text>
          <Row>
            <Verb label="new entry" strong={page.writing} tone={page.writing ? LEAF.accent : LEAF.text} disabled={!!page.pinned} onPress={() => book.change((p) => ({ ...p, writing: !p.writing }))} />
            <Verb label="refresh" disabled={book.busy} onPress={() => void book.open({ op: "read", id: "daily" })} />
          </Row>
          <Entries book={book} agentId={agentId} />
        </>
      ) : book.busy ? (
        <Still label="Reading the journal" />
      ) : (
        <Verb label="open journal" onPress={() => void book.open({ op: "read", id: "daily" })} />
      )}
    </View>
  );
  if (review) return reviews;
  // The page takes the floor once one is begun, and keeps its claim while a draft is pinned.
  const shown = !!sheet && (!!page.pinned || (active && (page.writing || !!page.preview)));
  return {
    fact: journalFact(page),
    leaf,
    work: shown
      ? {
          key: "journal",
          title: page.preview ? "entry for conversation" : book.anchor ? journalArea(book.anchor.key) : "new entry",
          facts: page.preview
            ? "a preview · nothing is sent"
            : [book.anchor && journalKinds[page.kind], page.pinned ? "draft pinned" : "private", page.follows && "continuing"].filter(Boolean).join(" · "),
          body: <Writing book={book} active={active} />,
          actions: <Actions book={book} agentId={agentId} />,
        }
      : undefined,
  };
}
