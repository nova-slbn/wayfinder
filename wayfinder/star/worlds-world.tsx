// One world, opened in place: its tasks, map, destinations, permissions
// and trial history in a single reading column.
import React, { useEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { useRpc } from "@getpaseo/plugin/client";
import { QueryField } from "./query";
import { SaveState } from "./glyphs";
import { choices, correctionRpc, createMapRpc, filters, focusRpc, hosts, mirrorRpc, policyRpc, recordRpc, routesRpc, worldsRpc, type Focus, type MirrorState, type Page, type Policy, type Preference, type Query, type Receipt } from "../worlds/rpc";
import { type } from "./ink";
import { Group, Head, L, Says, Still, Verb, body, fact, field } from "./worlds-ink";
import { projectHead, trialGap } from "./workshop-parts";
import { trialName } from "./workshop-words";
import * as w from "./worlds-state";

type Review = NonNullable<Page["review"]>;

function Findings({ project, review, text, reload }: { project: string; review: Review; text: string; reload(): void }) {
  const call = useRpc(correctionRpc);
  const [busy, wait] = useState(false);
  const [flagged, save] = useState<string[]>([]);
  const [failed, fail] = useState(false);
  const read = w.findingsIn(text);
  if ("raw" in read) return <Text selectable style={body}>{read.raw}</Text>;
  if (!read.list.length) return <Text style={body}>No discrepancies reported</Text>;
  const send = async (finding: w.Finding, apply: boolean) => {
    wait(true);
    try {
      const result = await call(w.correcting(project, review, finding, apply));
      fail(!result.done);
      if (result.done) {
        if (apply) reload();
        else save((prev) => [...prev, w.findingKey(finding)]);
      }
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  };
  return (
    <View>
      {read.list.map((finding, i) => {
        const step = w.stationOf(review, finding) ? w.findingStep(review, flagged, finding) : undefined;
        return (
          <View key={i} style={{ marginTop: i ? 8 : 0 }}>
            <Text selectable style={body}>{w.findingText(review, finding)}</Text>
            {step === "flag" && <Verb label="flag in journal" disabled={busy} onPress={() => void send(finding, false)} />}
            {step === "apply" && <Verb label="apply explanation" tone={L.accent} disabled={busy} onPress={() => void send(finding, true)} />}
            {step === "flagged" && <Text style={{ ...fact, color: L.works }}>flagged</Text>}
          </View>
        );
      })}
      {failed && <Says text={w.mapUnchanged(project)} tone={L.open} />}
    </View>
  );
}

/** Pick a task, read what a session would do, then start or refresh it. */
function Session({ project, pin, review, reload, about }: { project: string; pin: string; review?: Page["review"]; reload?(): void; about?: string }) {
  const call = useRpc(focusRpc);
  const [task, select] = useState<w.Task>();
  const [result, set] = useState<Receipt>();
  const [busy, wait] = useState(false);
  const ticket = useRef(0);
  useEffect(() => () => void ticket.current++, []);
  const check = async (chosen: w.Task, action: Focus["action"], attempt?: number) => {
    const mine = ++ticket.current;
    wait(true);
    select(chosen);
    set(undefined);
    let next: Receipt;
    try {
      next = await call(w.focusing(project, pin, chosen, action, attempt));
    } catch {
      next = w.lost(action);
    }
    if (mine !== ticket.current) return;
    set(next);
    wait(false);
  };
  const next = result && task ? w.following(result, task) : undefined;
  return (
    <View>
      <Group>
        {w.tasksFor(review).map((t) => (
          <Verb key={t} label={t.toLowerCase()} says={about ? t.toLowerCase() + ", " + about : undefined} strong={task === t} disabled={busy} onPress={() => void check(t, "inspect")} />
        ))}
      </Group>
      {busy && <Still says="Asking the session" />}
      {result && task && next && (
        <>
          <Head word="investigation" note={[task.toLowerCase(), result.state, result.attempt ? "attempt " + result.attempt : ""].filter(Boolean).join(" · ")} />
          <Says text={w.receiptText(result, task, project)} tone={result.state === "unavailable" || result.state === "unknown" ? L.open : undefined} />
          {task === "Review map" && review && !!result.finding && (
            <>
              <Head word="findings" />
              <Findings project={project} review={review} text={result.finding} reload={reload!} />
            </>
          )}
          <Group>
            <Verb label={next.word} tone={L.accent} onPress={() => void check(task, next.action, next.attempt)} />
            {result.repeatable && <Verb label="new investigation" onPress={() => void check(task, "inspect", w.another(result))} />}
          </Group>
        </>
      )}
    </View>
  );
}

function RecordView({ project, pin }: { project: string; pin: string }) {
  const call = useRpc(recordRpc);
  const [lines, set] = useState<string[]>();
  useEffect(() => {
    let live = true;
    call({ project, pin }).then(
      (r) => live && set(r.lines),
      () => live && set([]),
    );
    return () => {
      live = false;
    };
  }, [project, pin]);
  if (!lines) return <Still says="Reading the record" />;
  if (!lines.length) return <Says text={w.recordUnread(project)} tone={L.open} />;
  return (
    <View style={{ gap: 4, marginBottom: 4 }}>
      {lines.map((line, i) => (
        <Text key={i} selectable style={{ ...fact, color: L.text }}>{line}</Text>
      ))}
    </View>
  );
}

function Destinations({ project }: { project: string }) {
  const call = useRpc(routesRpc);
  const [value, set] = useState<Preference>();
  const [error, fail] = useState(false);
  const [busy, wait] = useState(true);
  const [open, show] = useState(false);
  const [draft, change] = useState<Preference>();
  const [saved,confirm] = useState(false);
  const known = useRef<Preference | undefined>(undefined);
  const live = useRef(true);
  const load = async (save?: Preference) => {
    wait(true);
    try {
      const result = await call(w.routing(project, known.current, save));
      if (!live.current) return;
      known.current = result.settings;
      set(result.settings);
      fail(result.conflict);
      confirm(!!save && !result.conflict && result.settings.first===save.first && result.settings.fallback===save.fallback);
    } catch {
      if (live.current) fail(true);
    } finally {
      if (live.current) wait(false);
    }
  };
  useEffect(() => {
    live.current = true;
    void load();
    return () => {
      live.current = false;
    };
  }, [project]);
  const shown = draft ?? value;
  return (
    <View>
      <Head word="destinations" open={open} note={value ? [value.first, value.fallback].map(w.routeLabel).join(" · ") : error ? "unconfirmed" : ""} onPress={() => (show(!open), change(undefined))} />
      {open && (
        <>
          {shown &&
            (["first", "fallback"] as const).map((key) => (
              <View key={key}>
                <Text style={fact}>{w.ROUTE_WORDS[key]}</Text>
                <Group>
                  {choices.map((c) => (
                    <Verb key={c} label={w.routeLabel(c)} says={w.ROUTE_WORDS[key] + " " + w.routeLabel(c)} disabled={busy} strong={shown[key] === c} onPress={() => {confirm(false);change({ ...shown, [key]: c })}} />
                  ))}
                </Group>
              </View>
            ))}
          {(saved || draft) && <SaveState done={saved && !draft} color={L.accent}/>}
          {error && <Says text={w.routesUnread(project)} tone={L.open} />}
          {error ? (
            <Verb label="reload" disabled={busy} onPress={() => (change(undefined), void load())} />
          ) : (
            draft && (
              <Group>
                <Verb label="save destinations" tone={L.accent} disabled={busy} onPress={() => (void load(draft), change(undefined))} />
                <Verb label="cancel" onPress={() => change(undefined)} />
              </Group>
            )
          )}
        </>
      )}
    </View>
  );
}

function Permissions({ project }: { project: string }) {
  const call = useRpc(policyRpc);
  const [global, scope] = useState(false);
  const [open, show] = useState(false);
  const [busy, wait] = useState(false);
  const [policy, set] = useState<Policy>();
  const [error, fail] = useState(false);
  const [host, choose] = useState<(typeof hosts)[number]>("GitHub");
  const [edit, select] = useState<w.Edit>();
  const ticket = useRef(0);
  useEffect(() => () => void ticket.current++, []);
  const read = async (change?: w.Edit, all = global) => {
    const mine = ++ticket.current;
    wait(true);
    try {
      const p = await call(w.policing(project, all, change));
      if (mine !== ticket.current) return;
      set(p);
      fail(p.conflict);
    } catch {
      if (mine !== ticket.current) return;
      fail(true);
      set(undefined);
    }
    select(undefined);
    wait(false);
  };
  return (
    <View>
      <Head word="permissions" open={open} note={open ? "repository" : ""} onPress={() => (show(!open), !open && void read())} />
      {open && (
        <>
          <Group>
            {[false, true].map((all) => (
              <Verb key={String(all)} label={all ? "all worlds · defaults" : project} strong={all === global} disabled={busy} onPress={() => (scope(all), select(undefined), set(undefined), void read(undefined, all))} />
            ))}
            <Verb label="refresh" disabled={busy} onPress={() => void read()} />
          </Group>
          {error && <Says text={w.policyUnread(project)} tone={L.open} />}
          {!policy && busy && <Still says="Reading the rules" />}
          {policy && (
            <>
              {policy.refs.map((line, i) => (
                <Text key={i} selectable style={{ ...fact, color: L.text }}>{line}</Text>
              ))}
              <Text style={{ ...body, color: L.quiet, marginTop: 2 }}>{w.POLICY_NOTE}</Text>
              <Group>
                {hosts.map((site) => (
                  <Verb key={site} label={site} strong={host === site} disabled={busy} onPress={() => (choose(site), select(undefined))} />
                ))}
              </Group>
              {policy.rules
                .filter((r) => r.host === host)
                .map((r) => (
                  <View key={r.operation} style={{ marginTop: 4 }}>
                    <Text style={{ ...fact, color: r.allowed ? L.works : L.open }}>{w.rowFactOf(r)}</Text>
                    <Group>
                      {w.RULES.map((rule) => (
                        <Verb key={rule} label={w.ruleWord(global, rule)} says={w.OPERATION_WORDS[r.operation] + " " + w.ruleWord(global, rule)} disabled={busy || error} strong={w.shownRule(edit, r) === rule} onPress={() => select(w.chooseRule(policy, host, r, rule))} />
                      ))}
                    </Group>
                    {edit?.operation === r.operation && (
                      <Group>
                        <Verb label={w.saveWord(global, edit)} tone={L.accent} disabled={busy} onPress={() => void read(edit)} />
                        <Verb label="cancel" onPress={() => select(undefined)} />
                      </Group>
                    )}
                  </View>
                ))}
            </>
          )}
        </>
      )}
    </View>
  );
}

function Mirror({ project }: { project: string }) {
  const call = useRpc(mirrorRpc);
  const [open, show] = useState(false);
  const [busy, wait] = useState(true);
  const [value, set] = useState<MirrorState>();
  const [error, fail] = useState(false);
  const ticket = useRef(0);
  const load = async (input: { project: string; enable?: boolean; sync?: boolean }) => {
    const mine = ++ticket.current;
    wait(true);
    fail(false);
    try {
      const next = await call(input);
      if (mine !== ticket.current) return;
      set(next);
    } catch {
      if (mine !== ticket.current) return;
      fail(true);
    } finally {
      if (mine === ticket.current) wait(false);
    }
  };
  useEffect(() => {
    void load({ project });
    return () => {
      ticket.current++;
    };
  }, [project]);
  return (
    <View>
      <Head word="github mirror" open={open} note={error ? "unconfirmed" : w.mirrorNote(value)} onPress={() => show(!open)} />
      {open && (
        <>
          {error && (
            <>
              <Says text={w.mirrorUnread(project)} tone={L.open} />
              <Verb label="reload" disabled={busy} onPress={() => void load({ project })} />
            </>
          )}
          {!value && !error && busy && <Still says="Reading mirror status" />}
          {value && (
            <>
              {value.eligible && value.slug && (
                <Text selectable style={{ ...fact, color: L.text }}>github.com/nova-slbn/{value.slug} (private backup)</Text>
              )}
              <Text style={{ ...fact, color: value.state === "ok" ? L.works : value.state === "error" ? L.open : L.quiet }}>
                {value.enabled ? `${value.state} · ${value.detail}` : value.detail}
              </Text>
              {!!value.lastRun && <Text style={fact}>last run · {value.lastRun}</Text>}
              {value.eligible && (
                <Group>
                  {value.enabled ? (
                    <>
                      <Verb label={busy ? "syncing…" : "sync now"} tone={L.accent} disabled={busy} onPress={() => void load({ project, sync: true })} />
                      <Verb label="disable mirror" disabled={busy} onPress={() => void load({ project, enable: false })} />
                    </>
                  ) : (
                    <Verb label={busy ? "enabling…" : "enable mirror"} tone={L.accent} disabled={busy} onPress={() => void load({ project, enable: true })} />
                  )}
                </Group>
              )}
            </>
          )}
        </>
      )}
    </View>
  );
}

export function World({ project, setup, openTrial, onRevision }: { project: string; setup: ReactNode; openTrial(id: string): void; onRevision(revision: string): void }) {
  const call = useRpc(worldsRpc);
  const createMap = useRpc(createMapRpc);
  const [mapError, problem] = useState(false);
  const [search, write] = useState("");
  const [q, set] = useState<Query>(() => w.firstPage(project));
  const [page, show] = useState<Page>();
  const [detail, expand] = useState<string>();
  const [session, focus] = useState<string>();
  const [pins, pick] = useState<string[]>([]);
  const [failed, fail] = useState(false);
  const [busy, wait] = useState(true);
  const seq = useRef(0);
  const load = async (input: Query) => {
    const id = ++seq.current;
    wait(true);
    fail(false);
    try {
      const next = await call(input);
      if (id !== seq.current) return;
      show(next);
      pick([]);
      set(w.settled(input, next));
      if (next.workspace) onRevision(next.workspace.revision);
    } catch {
      if (id === seq.current) fail(true);
    } finally {
      if (id === seq.current) wait(false);
    }
  };
  useEffect(() => {
    void load(q);
    return () => {
      seq.current++;
    };
  }, []);
  const run = () => void load(w.searching(q, search));
  const make = async () => {
    wait(true);
    try {
      problem(!(await createMap({ project })).created);
    } catch {
      problem(true);
    }
    await load(q);
  };
  return (
    <View>
      {setup}
      {page?.workspace && (
        <>
          <Head word="tasks" note={"world session · " + page.workspace.revision.slice(0, 12)} open={session === "project"} onPress={() => focus(session === "project" ? undefined : "project")} />
          {session === "project" && <Session key={page.workspace.pin} project={project} pin={page.workspace.pin} review={page.review} reload={() => void load(q)} />}
        </>
      )}
      {page && (
        <>
          <Head word="map" note={page.map ? "under the maps point" : "none yet"} />
          {page.map ? (
            <Text selectable style={body}>{w.mapFact(page)}</Text>
          ) : (
            <>
              {mapError && <Says text={w.mapUnmade(project)} tone={L.open} />}
              <Verb label="create submission map" disabled={busy} onPress={() => void make()} />
            </>
          )}
        </>
      )}
      <Destinations project={project} />
      <Permissions project={project} />
      <Mirror project={project} />
      <Head word="trial history" note={page ? w.range(page, q) : ""} />
      <QueryField value={search} change={write} label="Find trials" placeholder="Title, branch, revision or agent" run={run} busy={busy} maxLength={200} style={field}/>
      <Group>
        {filters.map((filter) => (
          <Verb key={filter} label={filter} strong={q.filter === filter} disabled={busy} onPress={() => void load(w.searching(q, search, filter))} />
        ))}
      </Group>
      {failed && (
        <>
          <Says alert text={w.historyUnread(project)} tone={L.open} />
          <Verb label="reload" onPress={() => void load(q)} />
        </>
      )}
      {!page && busy && <Still says="Reading the trial history" />}
      {page && (
        <>
          {!page.rows.length && <Still says="No trials match this listing" />}
          {page.rows.map((r, index) => {
            const name = r.title || r.id;
            const chosen = pins.includes(r.archivePin);
            return (
              <View key={r.pin} style={{ marginTop: index ? trialGap : 8 }}>
                <Text style={projectHead}>{trialName({ project, round: r.round })}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={name} onPress={() => openTrial(r.id)} style={{ minHeight: 30, justifyContent: "center" }}>
                  {({ pressed, hovered, focused }: { pressed: boolean; hovered?: boolean; focused?: boolean }) => (
                    <Text style={{ ...type.name, fontSize: 20, lineHeight: 24, fontWeight: focused ? "700" : "400", color: chosen || pressed ? L.accent : hovered ? "#ffffff" : L.text }}>{name}</Text>
                  )}
                </Pressable>
                <Text selectable style={{ ...fact, color: r.stale ? L.open : L.text }}>{w.rowFact(r)}</Text>
                <Text selectable style={fact}>{w.rowTrail(r)}</Text>
                <Group>
                  <Verb label="session" says={"session, " + name} strong={session === r.pin} onPress={() => focus(session === r.pin ? undefined : r.pin)} />
                  <Verb label="record" says={"record, " + name} strong={detail === r.pin} onPress={() => expand(detail === r.pin ? undefined : r.pin)} />
                  {w.selectable(r, q) && <Verb role="checkbox" label={chosen ? "selected" : "select"} says={"select, " + name} strong={chosen} disabled={busy} onPress={() => pick((old) => w.toggle(old, r.archivePin))} />}
                </Group>
                {detail === r.pin && <RecordView project={project} pin={r.pin} />}
                {session === r.pin && <Session project={project} pin={r.pin} about={name} />}
              </View>
            );
          })}
          <Group>
            {pins.length > 0 && <Verb label={w.moveWord(q, pins)} tone={L.accent} disabled={busy || failed} onPress={() => void load(w.moving(q, pins))} />}
            {pins.length > 0 && <Verb label="clear selection" disabled={busy} onPress={() => pick([])} />}
            {w.hasPrevious(page) && <Verb label="previous" disabled={busy} onPress={() => void load(w.turn(q, page, -1))} />}
            {w.hasNext(page) && <Verb label="next" disabled={busy} onPress={() => void load(w.turn(q, page, 1))} />}
          </Group>
        </>
      )}
    </View>
  );
}
