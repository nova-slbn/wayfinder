import React, { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { useRpc } from "@getpaseo/plugin/client";
import { TextInput } from "@getpaseo/plugin/client/ui";
import { reviewRpc, type Reading, type Comparison } from "./review-contract";
import { LEAF as L, FLOOR as F, Row, Verb, body, head, fact } from "./journal-book";
import { FIELD } from "./workshop-parts";
import type { Destination } from "./shell";
const blank = { corrections: "", retries: "", minutes: "", passed: undefined as boolean | undefined };
type Sample = typeof blank;
const complete = (v: Sample) =>
  v.passed !== undefined && [v.corrections, v.retries, v.minutes].every((n) => /^\d+$/.test(n) && Number(n) <= 100000);
const sample = (v: Sample) => ({ corrections: +v.corrections, retries: +v.retries, minutes: +v.minutes, passed: v.passed === true });
function Run({ title, state, change }: { title: string; state: Sample; change(next: Sample): void }) {
  return (
    <View style={{ flex: 1, minWidth: 120 }}>
      <Text style={head(F)}>{title}</Text>
      {(["corrections", "retries", "minutes"] as const).map((k) => (
        <View key={k}>
          <Text style={body(F)}>{k}</Text>
          <TextInput
            accessibilityLabel={title + " " + k}
            style={[FIELD, body(F), { fontWeight: "700", minHeight: 32 }]}
            keyboardType="numeric"
            placeholder="…"
            value={state[k]}
            onChangeText={(v) => change({ ...state, [k]: v })}
          />
        </View>
      ))}
      <Text style={head(F)}>all requirements met</Text>
      <Row>
        {[true, false].map((p) => (
          <Verb key={String(p)} P={F} label={p ? "yes" : "no"} strong={state.passed === p} onPress={() => change({ ...state, passed: p })} />
        ))}
      </Row>
    </View>
  );
}
export function useReviews(active: boolean, back: () => void): Destination {
  const rpc = useRpc(reviewRpc);
  const [data, set] = useState<Reading>(),
    [busy, reading] = useState(false),
    [notice, tell] = useState("");
  const [index, pick] = useState(-1),
    [mode, view] = useState<"case" | "guide" | "results" | "pair">("case");
  const [task, describe] = useState(""),
    [before, baseline] = useState(blank),
    [after, changed] = useState(blank),
    [name, select] = useState("");
  const report = data?.report;
  const load = async (pair?: Comparison) => {
    if (busy) return;
    reading(true);
    tell("");
    try {
      const result = await rpc(pair ? { op: "compare", ...pair } : { op: "reviews" });
      if (pair) {
        set((old) => (old ? { ...old, pairs: result.pairs } : result));
        describe("");
        baseline(blank);
        changed(blank);
        view("results");
      } else {
        set(result);
        pick(-1);
      }
    } catch {
      tell("A record out of reach\nI could not confirm the last review action.\nRefresh before recording another pair.\nWF-REVIEW-READ");
    } finally {
      reading(false);
    }
  };
  useEffect(() => {
    if (active) void load();
  }, [active]);
  const row = index < 0 ? report?.latest : report?.cases[index];
  const bundle = report?.names[name];
  const known = !!report && Object.hasOwn(report.names, name);
  const choose = (next: number) => {
    pick(next);
    view("case");
  };
  const leaf = (
    <View>
      <Row>
        <Verb label="journal entries" onPress={back} />
        <Verb label="refresh" disabled={busy} onPress={() => void load()} />
      </Row>
      <Text style={head(L)}>daily skill & tool review</Text>
      <Text style={body(L)}>Hermes · 8:15 am Eastern</Text>
      {report && (
        <>
          <Text style={fact(L)}>
            {report.date} · {report.skills} skills · {report.waiting} waiting
          </Text>
          <Text style={body(L)}>{report.proposed.length} proposals recorded</Text>
          {report.latest && <Verb label="latest proposal" strong={index === -1 && mode === "case"} onPress={() => choose(-1)} />}
        </>
      )}
      {busy && <Text style={fact(L)}>reading…</Text>}
      {!!notice && (
        <Text selectable style={body(L)}>
          {notice}
        </Text>
      )}
      {data?.offline && (
        <Text style={body(L)}>
          A scan out of reach{"\n"}
          {report ? "I kept the last readable report." : "I have no saved report."}
          {"\n"}Check the connection and refresh.{"\n"}WF-REVIEW-OFFLINE
        </Text>
      )}
      {report && data?.today !== report.date && <Text style={body(L)}>Today’s results are unknown.</Text>}
      <Verb label="how to read this" strong={mode === "guide"} onPress={() => view("guide")} />
      <Verb label={"matched outcomes · " + (data?.pairs.length ?? 0)} strong={mode === "results"} onPress={() => view("results")} />
      {report && (
        <>
          <Text style={head(L)}>
            matched cases · {report.cases.length} of {report.count}
          </Text>
          {report.cases.map((r, i) => (
            <View key={r.name + r.id}>
              <Verb label={r.name + " · " + r.id} strong={index === i && mode === "case"} onPress={() => choose(i)} />
              <Text style={fact(L)}>
                {r.date} · {r.kind} · {r.result}
              </Text>
            </View>
          ))}
        </>
      )}
    </View>
  );
  const text = (label: string, value: string) => (
    <>
      <Text style={head(F)}>{label}</Text>
      <Text selectable style={body(F)}>
        {value}
      </Text>
    </>
  );
  const ok = known && task.trim() && complete(before) && complete(after) && !busy && !data?.offline;
  const title =
    mode === "pair"
      ? "matched comparison"
      : mode === "results"
        ? "matched outcomes"
        : mode === "guide"
          ? "reading the evidence"
          : row?.name || "skill reviews";
  const guide = (
    <>
      {text(
        "Evidence",
        "A gap means a check is missing. An injected fault tests the diagnostic. It doesn’t establish a defect in the app. A pass covers only the case described.",
      )}
      {text(
        "Quiet days",
        "The review proposes at most one change per day and two in seven days. Silence can reflect that limit. Each case here matches the scanned version.",
      )}
      {text(
        "What would justify a change?",
        "Protect required behavior first. Compare owner corrections, retries, then elapsed time. Repeat a promising result on a different task. A plan alone cannot demonstrate time saved.",
      )}
      {report && text("Proposal dates", report.proposed.join(" · ") || "None recorded yet.")}
    </>
  );
  const content =
    mode === "pair" ? (
      <>
        <Text style={body(F)}>
          Repeat the same task with the same model, permissions and inputs. Include recovery time. Keep unknowns blank.
        </Text>
        <Text style={head(F)}>skill or owner of the tool</Text>
        <TextInput accessibilityLabel="Skill name" style={[FIELD, body(F)]} value={name} onChangeText={select} autoCapitalize="none" />
        <Text style={fact(F)}>{known ? bundle?.slice(0, 12) : "Use an exact published name."}</Text>
        <Text style={head(F)}>task and baseline version</Text>
        <TextInput
          accessibilityLabel="Task and baseline"
          style={[FIELD, body(F)]}
          value={task}
          maxLength={180}
          placeholder="A short description without private data"
          onChangeText={describe}
        />
        <View style={{ flexDirection: "row", gap: 14, flexWrap: "wrap" }}>
          <Run title="baseline" state={before} change={baseline} />
          <Run title="current" state={after} change={changed} />
        </View>
      </>
    ) : mode === "results" ? (
      <>
        {!data?.pairs.length &&
          text("No measured pairs yet", "The daily scan tracks proposals. A matched execution test is needed to measure a change in effort.")}
        {data?.pairs.map(({ name, date, bundle, task, before: a, after: b }, i) => (
          <View key={i}>
            {text(name + " · " + date + " · " + bundle.slice(0, 10), task)}
            <Text style={body(F)}>
              {a.corrections} → {b.corrections} corrections · {a.retries} → {b.retries} retries · {a.minutes} → {b.minutes} min
            </Text>
            <Text style={body(F)}>
              Requirements met · {a.passed ? "yes" : "no"} → {b.passed ? "yes" : "no"}
            </Text>
            <Text style={head(F)}>
              {!b.passed
                ? "Stop · required behavior missing"
                : !a.passed
                  ? "Check the recovered behavior"
                  : a.corrections > b.corrections
                    ? "Fewer corrections · repeat on another task"
                    : a.corrections < b.corrections
                      ? "More corrections · inspect the misses"
                      : "Same corrections · compare retries and time"}
            </Text>
          </View>
        ))}
      </>
    ) : mode === "case" && row ? (
      <>
        {text(row.current === false ? "Earlier version · compare again" : (row.result ?? "observation"), row.evidence)}
        {text("Proposal", row.proposal)}
        {text("What to check", row.check)}
      </>
    ) : (
      guide
    );
  return {
    fact: "reviews",
    leaf,
    work: {
      key: "review-" + mode + index,
      title,
      facts: mode === "case" && row ? [row.date, row.kind, row.bundle.slice(0, 10)].join(" · ") : "private · on this computer",
      body: (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 14 }}>
          {content}
        </ScrollView>
      ),
      actions: (
        <Row>
          {mode === "pair" ? (
            <>
              <Verb
                P={F}
                label="save locally"
                disabled={!ok}
                onPress={() => void load({ name, bundle: bundle!, task, before: sample(before), after: sample(after) })}
              />
              <Verb P={F} label="back" onPress={() => view("results")} />
            </>
          ) : report && !data?.offline ? (
            <Verb
              P={F}
              label="record comparison"
              onPress={() => {
                if (!name) select(row?.name ?? "");
                view("pair");
              }}
            />
          ) : null}
        </Row>
      ),
    },
  };
}
