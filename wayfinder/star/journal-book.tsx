import { SaveState } from "./glyphs";
// The journal and the maps read and write the same private record. This is
// what they share: the page kept between visits, the calls, and the plain
// parts both leaves are set from.
import React, { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useComposers, useRpc } from "@getpaseo/plugin/client";
import { TextInput } from "@getpaseo/plugin/client/ui";
import type { Request } from "../evidence/contract";
import { evidenceRpc } from "../evidence/rpc";
import { journalKinds } from "../evidence/terms";
import {
  KINDS, LIMITS, accept, anchor, blank, blocked, canPreview, continueFrom, continued, daily, discard, entryFacts, mayInsert, memories, messages, newestFirst,
  previewOf, recipient, recordRequest, shouldReread, write, type Memory, type Note, type Page, type Selection,
} from "./journal-page";
import { ink, type } from "./ink";
import { room, useKeyFocus } from "./workshop-parts";
import { Squares, Verb as KitVerb, type VerbProps } from "./kit";

export const memory: Memory = new Map();
const pages = new Map<string, Page>();
const KEPT = 12;
const LISTED = 8;
const SHOWN = 40;

export type Tone = { text: string; quiet: string; accent: string; head: string; press: string; warn: string };
export const LEAF: Tone = { ...ink.leaf, press: "#ffffff", warn: ink.leaf.open };
export const FLOOR: Tone = { ...ink.floor, press: ink.floor.accent, warn: ink.floor.accent };
// The caret and the text are the field; no box is drawn around either.
const FIELD = { borderWidth: 0, outlineStyle: "none", backgroundColor: "transparent", paddingHorizontal: 0 } as object;
export const head = (P: Tone) => ({ ...type.act, fontSize: 13, letterSpacing: .48, fontWeight: "600" as const, color: P.head, marginTop: 16, marginBottom: 2 });
export const body = (P: Tone) => ({ ...type.act, fontSize: 15, lineHeight: 21, color: P.text });
export const fact = (P: Tone) => ({ ...type.fact, fontSize: 12, color: P.quiet });

export type Book = {
  page: Page;
  busy: boolean;
  /** Busy, or the trial the map was bound to has changed. */
  disabled: boolean;
  anchor?: Selection;
  recipient?: string;
  open(op: Request): Promise<void>;
  change(next: (page: Page) => Page): void;
  /** Keep something without drawing again. */
  keep(next: (page: Page) => Page): void;
  save(): void;
  /** Read the map again; true only if `preview` may still enter the conversation. */
  check(preview: string): Promise<boolean>;
};

export function useBook({ scope, active, directory, agentId }: { scope: string; active: boolean; directory: boolean; agentId?: string }): Book {
  const call = useRpc(evidenceRpc);
  const [, redraw] = useState(0);
  const [busy, wait] = useState(false);
  const inFlight = useRef(false);
  const alive = useRef(true);
  const ticket = useRef(0);
  const now = () => pages.get(scope) ?? blank();
  const keep = (next: (page: Page) => Page) => {
    const page = next(now());
    pages.delete(scope);
    pages.set(scope, page);
    // A page with a pinned draft is never the one let go.
    if (pages.size > KEPT) for (const [key, old] of pages) if (!old.pinned && key !== scope) { pages.delete(key); break; }
  };
  const change = (next: (page: Page) => Page) => {
    keep(next);
    if (alive.current) redraw((n) => n + 1);
  };
  const open = async (op: Request) => {
    // One request at a time; a second press waits for the person, not a queue.
    if (inFlight.current) return;
    inFlight.current = true;
    if (alive.current) wait(true);
    change((p) => ({ ...p, error: undefined }));
    try {
      const response = await call(op);
      change((p) => accept(p, response, op, memory));
    } catch {
      change((p) => ({ ...p, error: "unavailable" }));
    } finally {
      inFlight.current = false;
      if (alive.current) wait(false);
    }
  };
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    const page = now();
    // Closed, the point still needs its one fact; open, it follows the old return rule.
    if (active ? !shouldReread(page, true, directory) : !!(page.sheet || page.index)) return;
    void open(directory ? { op: "list" } : { op: "read", id: "daily" });
  }, [active]);
  const index = now().index;
  useEffect(() => {
    // The list names maps only. Reading a few tells their revision and freshness.
    if (!directory || !active || !index) return;
    const mine = ++ticket.current;
    void (async () => {
      for (const map of index.maps.slice(0, LISTED)) {
        if (mine !== ticket.current) return;
        try {
          const r = await call({ op: "read", id: map.id });
          if (r.kind === "map" && mine === ticket.current) change((p) => ({ ...p, known: { ...p.known, [map.id]: { revision: r.revision, freshness: r.freshness } } }));
        } catch {
          /* the map still opens by name */
        }
      }
    })();
    return () => {
      ticket.current++;
    };
  }, [directory, active, index]);
  const page = now();
  return {
    page,
    busy,
    disabled: busy || blocked(page.sheet),
    anchor: anchor(page),
    recipient: recipient(page.sheet, agentId),
    open,
    change,
    keep,
    save: () => {
      const request = recordRequest(now());
      if (request) void open(request);
    },
    check: async (preview) => {
      const sheet = now().sheet;
      if (!sheet) return false;
      const again = await call({ op: "read", id: sheet.id }).catch(() => undefined);
      const trouble = mayInsert(sheet, again);
      if (trouble) change((p) => ({ ...p, preview: "", error: trouble }));
      // A preview closed or replaced while the map was read is not the one asked for.
      return !trouble && now().preview === preview && now().sheet?.basis === sheet.basis;
    },
  };
}

export const Verb = ({ P = LEAF, ...p }: VerbProps & { P?: Tone }) => <KitVerb {...p} plain held inks={{ text: P.text, quiet: P.quiet, accent: P.accent, lit: P.press }} />;
export const Row = ({ children, center }: { children: React.ReactNode; center?: boolean }) => (
  <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 18, justifyContent: center ? "center" : "flex-start" }}>{children}</View>
);
export const Still = ({ label, P = LEAF }: { label: string; P?: Tone }) => <Squares says={label} colour={P.quiet} />;
export const Notice = ({ book }: { book: Book }) =>
  book.page.error ? (
    <Text selectable accessibilityRole="alert" style={{ ...body(LEAF), color: LEAF.warn, marginBottom: 10 }}>
      {messages[book.page.error]}
    </Text>
  ) : null;

/** The kind of entry and its two fields. Saving is offered separately by `Deeds`. */
export function Form({ book, P }: { book: Book; P: Tone }) {
  const { page } = book;
  // The entry grows with its words, so only the page around it scrolls.
  const [, redraw] = useState(0);
  const grow = (height: number) => {
    if (height === book.page.tall) return;
    book.keep((p) => ({ ...p, tall: height }));
    redraw((n) => n + 1);
  };
  if (!book.anchor || !page.sheet) return null;
  const field = { ...type.name, fontSize: 17, lineHeight: 23, color: P.text, paddingVertical: 4, ...FIELD };
  const following = continued(page.sheet, page.follows);
  return (
    <View>
      <Row>
        {KINDS.map((k) => (
          <Verb key={k} P={P} label={journalKinds[k]} strong={page.kind === k} tone={page.kind === k ? P.accent : P.text} disabled={book.busy} onPress={() => book.change((p) => ({ ...p, kind: k }))} />
        ))}
      </Row>
      <TextInput
        accessibilityLabel="Private entry"
        multiline
        maxLength={LIMITS.note}
        editable={!book.busy}
        placeholder="What happened?"
        placeholderTextColor={P.quiet}
        value={page.note}
        onChangeText={(v: string) => book.change((p) => write(p, "note", v))}
        onContentSizeChange={(e: { nativeEvent: { contentSize: { height: number } } }) => grow(Math.max(72, Math.ceil(e.nativeEvent.contentSize.height)))}
        style={{ ...field, minHeight: 72, height: page.note ? page.tall : 72 }}
      />
      <TextInput
        accessibilityLabel="Evidence and setting"
        maxLength={LIMITS.context}
        editable={!book.busy}
        placeholder="Evidence or environment"
        placeholderTextColor={P.quiet}
        value={page.context}
        onChangeText={(v: string) => book.change((p) => write(p, "context", v))}
        style={{ ...field, fontSize: 15, minHeight: 30 }}
      />
      {!!page.follows && <Text style={{ ...body(P), color: P.quiet }}>{"Continuing " + (following ?? "")}</Text>}
    </View>
  );
}

/** Save privately, or discard. Neither sends anything. */
export function Deeds({ book, P }: { book: Book; P: Tone }) {
  const { page } = book;
  if (!book.anchor) return null;
  return (
    <>
      {page.pinned || page.saved && page.sheet?.entries.some(e=>e.uid===page.saved) ?
        <SaveState done={!page.pinned} color={P.accent}/> : null}
      <Verb P={P} label="save privately" tone={P.accent} disabled={book.disabled || !page.note.trim()} onPress={book.save} />
      {page.pinned && <Verb P={P} label="discard draft" disabled={book.busy} onPress={() => book.change(discard)} />}
    </>
  );
}

/** Only a named, running conversation has a draft to add to. */
export function Insert({ book, P }: { book: Book; P: Tone }) {
  const [composer] = useComposers({ agentId: book.recipient ?? "" });
  const going = useRef(false);
  if (!composer || book.disabled) return null;
  const preview = book.page.preview;
  return (
    <Verb
      P={P}
      label="add to conversation draft"
      tone={P.accent}
      onPress={async () => {
        if (going.current) return;
        going.current = true;
        try {
          if (await book.check(preview)) {
            composer.insertText(preview);
            void composer.focus();
          }
        } finally {
          going.current = false;
        }
      }}
    />
  );
}

/** Earlier entries, newest first, and what may follow each. */
export function Entries({ book, agentId }: { book: Book; agentId?: string }) {
  const { page } = book;
  const sheet = page.sheet;
  const [all, showAll] = useState(false);
  if (!sheet) return null;
  const earlier = memories(sheet);
  const listed = page.history ? newestFirst(page.history === "memories" ? earlier : sheet.entries) : [];
  const toggle = (which: "entries" | "memories") => book.change((p) => ({ ...p, history: p.history === which ? false : which, preview: "" }));
  const P = LEAF;
  const held = book.disabled || !!page.pinned;
  const follow = (e: Note, kind?: Note["kind"]) => book.change((p) => continueFrom(p, e, kind));
  return (
    <View>
      <View style={{ marginTop: 12 }}>
        <Row>
          <Verb label={"entries · " + sheet.entries.length} strong={page.history === "entries"} tone={page.history === "entries" ? P.accent : P.text} disabled={book.busy} onPress={() => toggle("entries")} />
          {earlier.length > 0 && <Verb label={"memories · " + earlier.length} strong={page.history === "memories"} tone={page.history === "memories" ? P.accent : P.text} disabled={book.busy} onPress={() => toggle("memories")} />}
        </Row>
      </View>
      {!!page.history && !listed.length && <Still label="No entries yet" />}
      {(all ? listed : listed.slice(0, SHOWN)).map((e, i) => (
        <View key={e.uid} style={{ marginTop: i ? 14 : 4 }}>
          <Text selectable style={fact(P)}>{entryFacts(sheet, e).join(" · ")}</Text>
          <Text selectable style={{ ...type.name, fontSize: 17, lineHeight: 23, color: P.text }}>{e.text}</Text>
          {e.files?.map((file) => (
            <Text key={file} selectable style={fact(P)}>{file}</Text>
          ))}
          {!!e.context && <Text selectable style={{ ...body(P), color: P.quiet }}>{e.context}</Text>}
          {!!e.follows && <Text style={{ ...body(P), color: P.quiet }}>{"Continuing " + (continued(sheet, e.follows) ?? "")}</Text>}
          {Object.hasOwn(sheet.labels, e.station) && i === 0 && daily(sheet) && page.history === "entries" && (
            <Row>
              <Text style={{ ...body(P), color: P.head }}>What happened next?</Text>
              <Verb label="change" disabled={held} onPress={() => follow(e, "changed")} />
              <Verb label="retest" disabled={held} onPress={() => follow(e, "retested")} />
            </Row>
          )}
          <Row>
            {Object.hasOwn(sheet.labels, e.station) && <Verb label="continue" disabled={held} onPress={() => follow(e)} />}
            {canPreview(sheet, e, agentId) && <Verb label="preview for conversation" disabled={held} onPress={() => book.change((p) => ({ ...p, preview: previewOf(sheet, e) }))} />}
          </Row>
        </View>
      ))}
      {!all && listed.length > SHOWN && <Verb label={"earlier entries · " + (listed.length - SHOWN)} onPress={() => showAll(true)} />}
    </View>
  );
}
