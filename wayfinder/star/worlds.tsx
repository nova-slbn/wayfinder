// Worlds: the projects in the workshop. The list reads as names with one
// fact each; a world opens in place, and a new one is set up in place.
import React, { useEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import type { PluginAgentPanelProps, PluginScreenProps } from "@getpaseo/plugin/client";
import { openExternalUrl, useRpc } from "@getpaseo/plugin/client";
import { TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { confirmProjectRpc, listRpc, onboardRpc, testTrialRpc, type ProjectSetup } from "../../workshop/shared/contracts.ts";
import { DESTINATIONS, destinationLabels } from "../../workshop/shared/destinations.ts";
import { worldsRpc } from "../worlds/rpc";
import { type } from "./ink";
import { Check, Group, Head, L, Says, Still, Verb, body, fact, field } from "./worlds-ink";
import { World } from "./worlds-world";
import * as w from "./worlds-state";

export type Surface = PluginScreenProps | PluginAgentPanelProps;
const TONE: Record<w.Tone, string> = { busy: L.head, stopped: L.open, yours: L.accent, fine: L.works };
// A world's revision, once its workspace has answered. Kept while the plugin is loaded.
const revisions = new Map<string, string>();

/** Mounted inside the workshop leaf under its "worlds" word. */
export function Worlds({ active, openTrial }: { surface: Surface; active: boolean; openTrial(id: string): void }): ReactNode {
  const list = useRpc(listRpc),
    onboard = useRpc(onboardRpc),
    testTrial = useRpc(testTrialRpc),
    confirmProject = useRpc(confirmProjectRpc),
    look = useRpc(worldsRpc),
    toast = useToast();
  const [projects, setProjects] = useState<ProjectSetup[]>();
  const [world, visit] = useState<string>();
  const [creating, create] = useState(false);
  const [form, edit] = useState<w.Setup>(w.blankSetup);
  const [advanced, setAdvanced] = useState(false);
  const [adding, setAdding] = useState(false);
  const [setupError, setSetupError] = useState("");
  const [details, setDetails] = useState(false);
  const [, redraw] = useState(0);
  const alive = useRef(true);
  const refresh = async () => {
    try {
      const next = await list({});
      if (alive.current) setProjects(next.projects);
    } catch {
      /* keep what is shown; the next read may answer */
    }
  };
  useEffect(() => {
    alive.current = true;
    let on = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      await refresh();
      if (on && active) timer = setTimeout(poll, 4000);
    };
    void poll();
    return () => {
      on = false;
      clearTimeout(timer);
    };
  }, [active]);
  useEffect(() => () => void (alive.current = false), []);
  // Each world's revision is read once, in turn, by the same listing its page opens with.
  const ids = (projects ?? []).map((p) => p.id).join(" ");
  useEffect(() => {
    if (!active || world) return;
    let wanted = true;
    void (async () => {
      for (const id of ids.split(" ").filter(Boolean)) {
        if (!wanted) return;
        if (revisions.has(id)) continue;
        try {
          const page = await look(w.firstPage(id));
          revisions.set(id, page.workspace?.revision ?? "");
        } catch {
          revisions.set(id, "");
        }
        if (wanted) redraw((n) => n + 1);
      }
    })();
    return () => {
      wanted = false;
    };
  }, [active, ids, world]);

  const add = async (project?: ProjectSetup) => {
    if (adding) return;
    if (!(project?.link ?? form.link).trim()) return;
    setAdding(true);
    setSetupError("");
    try {
      const outcome = await onboard(project ? w.again(project) : w.onboarding(form));
      toast.show(outcome.message, { variant: outcome.ok ? "success" : "error", durationMs: 6000 });
      if (!outcome.ok) setSetupError(outcome.message);
      if (outcome.ok && !project) {
        edit(w.blankSetup);
        setAdvanced(false);
      }
    } catch {
      setSetupError(w.SETUP_UNANSWERED);
    }
    setAdding(false);
    void refresh();
  };
  const test = async (id: string) => {
    try {
      const result = await testTrial({ id });
      if (!result.ok) toast.error(result.message);
    } catch {
      toast.error(w.TRIAL_UNANSWERED);
    } finally {
      void refresh();
    }
  };
  const confirm = (id: string) =>
    void confirmProject({ id }).then(
      (outcome) => {
        toast.show(outcome.message, { variant: outcome.ok ? "success" : "error" });
        void refresh();
      },
      (failure) => toast.error(String(failure)),
    );

  const setupForm = (
    <View>
      <Head word="repository link" first />
      <TextInput
        value={form.link}
        editable={!adding}
        onChangeText={(link: string) => (edit(w.relink(form, link)), setSetupError(""))}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="entire.com or github.com"
        placeholderTextColor={L.quiet}
        accessibilityLabel="Repository link for this world"
        style={field}
      />
      {w.isGitHub(form.link) && <Check label="copy repository to entire" on={form.copy} disabled={adding} onPress={() => edit({ ...form, copy: !form.copy })} />}
      {w.isGitHub(form.link) && form.copy && (
        <>
          <Text style={fact}>destination entire project</Text>
          <TextInput editable={!adding} value={form.entire} onChangeText={(entire: string) => edit({ ...form, entire })} autoCapitalize="none" autoCorrect={false} accessibilityLabel="Destination Entire project" placeholder="Project name" placeholderTextColor={L.quiet} style={field} />
        </>
      )}
      {!!w.linkNote(form) && <Text style={{ ...body, color: L.quiet }}>{w.linkNote(form)}</Text>}
      {w.isEntireTarget(form) && !w.isMiraeproof(form) && (
        <Check
          label="mirror to nova-slbn on github"
          on={w.mirrorEnabled(form)}
          disabled={adding}
          onPress={() => edit({ ...form, mirror: !w.mirrorEnabled(form) })}
        />
      )}
      <Head word="default open destinations" />
      <Check label="keep world setting (automatic for new worlds)" on={form.destinations === undefined} disabled={adding} onPress={() => edit(w.keepSetting(form))} />
      {DESTINATIONS.map((d) => (
        <Check key={d} label={destinationLabels[d].toLowerCase()} on={form.destinations?.includes(d) ?? false} disabled={adding} onPress={() => edit(w.toggleDestination(form, d))} />
      ))}
      <Head word="setup options" open={advanced} onPress={() => !adding && setAdvanced(!advanced)} />
      {advanced && (
        <>
          {w.inside(form) && (
            <>
              <Text style={fact}>standalone html trial</Text>
              <TextInput editable={!adding} value={form.preview} onChangeText={(preview: string) => edit({ ...form, preview })} autoCapitalize="none" autoCorrect={false} accessibilityLabel="Standalone HTML trial path" placeholder="Detect from repository" placeholderTextColor={L.quiet} style={field} />
            </>
          )}
          <Text style={fact}>test command (optional)</Text>
          <TextInput editable={!adding} value={form.check} onChangeText={(check: string) => edit({ ...form, check })} autoCapitalize="none" autoCorrect={false} placeholder="Detect from repository" placeholderTextColor={L.quiet} accessibilityLabel="Test command for this world, optional" style={field} />
        </>
      )}
      <Verb label={adding ? "starting…" : "set up world"} tone={L.accent} disabled={adding || !w.canSetUp(form)} onPress={() => void add()} />
      {!!setupError && <Says alert text={setupError} tone={L.open} />}
    </View>
  );

  const name = (p: ProjectSetup, big: boolean) => {
    const s = w.standing(p);
    const revision = revisions.get(p.id);
    return (
      <>
        <View style={{ flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", columnGap: 10 }}>
          <Text accessibilityRole={big ? "header" : undefined} style={{ ...type.name, fontSize: big ? 24 : 17, lineHeight: big ? 30 : 22, color: big ? L.accent : L.text }}>{p.id}</Text>
          {!!revision && <Text style={fact}>{revision.slice(0, 12)}</Text>}
        </View>
        <Text style={{ ...fact, color: TONE[s.tone] }}>{s.word}</Text>
      </>
    );
  };

  if (!projects) return <Still says="Reading the worlds" />;
  const one = projects.find((p) => p.id === world);
  if (one) {
    const steps = w.shownSteps(one, details);
    const setup = (
      <View>
        <Head word="setup" open={details} note={details ? "" : steps.length ? steps.length + " to read" : "details closed"} onPress={() => setDetails(!details)} />
        <Text selectable style={fact}>{one.link}</Text>
        {details && w.canTest(one) && (
          <>
            <Verb label={one.trialCheck?.state === "checking" ? "checking…" : "test trial setup"} disabled={one.trialCheck?.state === "checking"} onPress={() => void test(one.id)} />
            {one.trialCheck && <Says text={one.trialCheck.message} tone={one.trialCheck.state === "failed" ? L.open : undefined} />}
          </>
        )}
        {steps.map((step, i) => (
          <View key={i}>
            <Says text={w.stepLine(step)} tone={step.state === "failed" ? L.open : step.state === "yours" ? L.text : L.quiet} />
            <Group>
              {!!step.url && <Verb label={w.reviewWord(step)} onPress={() => void openExternalUrl(step.url!)} />}
              {!!w.stepRetry(one, step) && <Verb label={w.stepRetry(one, step)} disabled={adding} onPress={() => void add(one)} />}
            </Group>
          </View>
        ))}
        {w.canConfirm(one) && <Verb label="i've done my steps" tone={L.accent} onPress={() => confirm(one.id)} />}
        {!!setupError && <Says alert text={setupError} tone={L.open} />}
      </View>
    );
    return (
      <View>
        <Verb label="all worlds" onPress={() => (visit(undefined), setDetails(false), setSetupError(""))} />
        {name(one, true)}
        <World key={one.id} project={one.id} setup={setup} openTrial={openTrial} onRevision={(r) => revisions.get(one.id) !== r && (revisions.set(one.id, r), redraw((n) => n + 1))} />
      </View>
    );
  }
  return (
    <View>
      {!projects.length && <Still says="No worlds in the workshop yet" />}
      {projects.map((p) => (
        <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={p.id + ", " + w.standing(p).word} accessibilityState={{ expanded: false }} onPress={() => (visit(p.id), create(false), setSetupError(""))} style={{ minHeight: 44, justifyContent: "center", marginBottom: 2 }}>
          {name(p, false)}
        </Pressable>
      ))}
      <Verb label={creating ? "close setup" : "add a world"} tone={creating ? L.text : L.accent} onPress={() => create(!creating)} />
      {creating && setupForm}
    </View>
  );
}
