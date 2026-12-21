import { SaveState } from "./glyphs";
// The settings sheet: four groups, each value readable where it is changed.
// A switch saves as it is turned; typed text waits, marked, for Enter or its save.
import React, { useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { useSettings } from "@getpaseo/plugin/client";
import type { PluginAgentPanelProps, PluginScreenProps } from "@getpaseo/plugin/client";
import { TextInput } from "@getpaseo/plugin/client/ui";
import { genuiSettings } from "../../shared/settings";
import { terms } from "../../shared/terms";
import { LOADING, SAVE_REFUSED, afterSave, foldersBlocked, foldersSave, held, keep, marked, repairBlocked, repairSave, shown, unsaved, type Unsaved } from "./settings-values";
import { FIELD, Verb, body, fact, head } from "./library-words";
import { ink, type } from "./ink";

export type Surface = PluginScreenProps | PluginAgentPanelProps;
const L = ink.leaf;
const hint = { ...type.act, fontSize: 12, lineHeight: 17, color: L.quiet, marginBottom: 4 };

/** on / off as two words; the one in force carries the accent and the weight. */
function Switch({ label, value, onChange }: { label: string; value: boolean; onChange(next: boolean): void }) {
  return (
    <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: value }} aria-checked={value} onPress={() => onChange(!value)} style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", columnGap: 16, minHeight: 30 }}>
      {({ pressed, hovered, focused }: { pressed: boolean; hovered?: boolean; focused?: boolean }) => (
        <>
          <Text style={{ ...body, flexShrink: 1, fontWeight: focused ? "700" : "400", color: pressed || hovered ? "#ffffff" : L.text }}>{label}</Text>
          <View style={{ flexDirection: "row", columnGap: 10 }}>
            {[true, false].map((side) => (
              <Text key={String(side)} style={{ ...type.fact, fontSize: 13, fontWeight: value === side ? "700" : "400", color: value === side ? L.accent : L.quiet }}>
                {side ? "on" : "off"}
              </Text>
            ))}
          </View>
        </>
      )}
    </Pressable>
  );
}
/** A name and its value on one line; the value is the field. */
function Field({ label, value, placeholder, changed, confirmed, problem, onChange, onEnter }: { label: string; value: string; placeholder: string; changed: boolean; confirmed:boolean; /** Why this value cannot be saved as typed. */ problem?: string; onChange(text: string): void; onEnter(): void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", columnGap: 12, minHeight: 32 }}>
      <Text style={{ ...body, width: 96 }}>{label}</Text>
      {/* The mark keeps its place beside the name, so values stay in one column. */}
      <View style={{ width: 23 }}>{(changed || confirmed) && <SaveState color={L.accent} done={!changed} label={label+" not saved"}/>}</View>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={L.quiet}
        autoCorrect={false}
        autoCapitalize="none"
        accessibilityLabel={label}
        aria-invalid={!!problem}
        returnKeyType="done"
        onSubmitEditing={onEnter}
        style={{ ...type.fact, fontSize: 13, color: changed ? L.accent : L.text, flex: 1, minWidth: 0, minHeight: 30, ...FIELD }}
      />
      {!!problem && <Text accessibilityLiveRegion="polite" style={{ ...fact, color: L.open }}>{problem}</Text>}
    </View>
  );
}

export function Settings({ surface }: { surface: Surface }): ReactNode {
  const settings = useSettings(genuiSettings);
  const host = surface.host.id;
  const [confirmed,confirm]=useState<Partial<Record<keyof Unsaved,boolean>>>({});
  const [typed, setTyped] = useState<Unsaved>(() => unsaved(host));
  if (settings.status === "loading") return <Text style={{ ...body, color: L.quiet }}>{LOADING}</Text>;
  if (settings.status !== "ready") return <Text selectable style={{ ...body, color: L.open }}>{settings.error}</Text>;
  const { values, revision, save } = settings;
  const type_ = (next: Partial<Unsaved>) => { confirm({}); setTyped(keep(host, { ...unsaved(host), ...next })); };
  const text = shown(values, typed),
    mark = marked(values, typed),
    stop = held(values, typed);
  const enter = (group: "repair" | "folders") => () => {
    if (!(group === "repair" ? repairBlocked(values, typed) : foldersBlocked(values, typed))) void send(group);
  };
  const send = async (group: "repair" | "folders") => {
    const sent = typed;
    const taken = await save(group === "repair" ? repairSave(values, sent) : foldersSave(values, sent), revision);
    // Only what was sent is cleared; anything typed since stays as typed.
    const now = unsaved(host);
    const same = group === "repair" ? now.provider === sent.provider && now.model === sent.model : now.folders === sent.folders;
    if (same && taken !== false) confirm(group==="repair"?{provider:mark.provider,model:mark.model}:{folders:mark.folders});
    if (same) setTyped(keep(host, afterSave(now, group, taken !== false)));
  };
  return (
    <View>
      {!!settings.saveError && (
        <Text accessibilityLiveRegion="polite" selectable style={{ ...body, color: L.open, marginBottom: 14 }}>
          {SAVE_REFUSED}
        </Text>
      )}
      <Text accessibilityRole="header" style={{ ...head, marginTop: 0 }}>agent instructions</Text>
      <Switch label={terms.instructions} value={values.autoInstructions} onChange={(autoInstructions) => void save({ ...values, autoInstructions }, revision)} />
      <Text style={hint}>Provides a short introduction, on-demand guidance and private interaction checks.</Text>

      <Text accessibilityRole="header" style={head}>repair sessions</Text>
      <Field label="Provider" value={text.provider} placeholder="codex" changed={mark.provider} confirmed={!!confirmed.provider} problem={stop.provider} onChange={(provider) => type_({ provider })} onEnter={enter("repair")} />
      <Text style={hint}>Provider identifier for new repair sessions</Text>
      <Field label="Model" value={text.model} placeholder="default" changed={mark.model} confirmed={!!confirmed.model} problem={stop.model} onChange={(model) => type_({ model })} onEnter={enter("repair")} />
      <Text style={hint}>Leave empty for the provider default</Text>
      <Verb label="save new sessions" tone={L.accent} disabled={repairBlocked(values, typed)} onPress={() => void send("repair")} />

      <Text accessibilityRole="header" style={head}>network and web lookups</Text>
      <Switch label="Web lookups" value={values.webLookups} onChange={(webLookups) => void save({ ...values, webLookups }, revision)} />
      <Text style={hint}>Lets ImageSearch (Wikimedia Commons), Map (Photon geocoding and OpenStreetMap tiles), and https Image links fetch through the Paseo daemon with private-IP protection and caching.</Text>

      <Text accessibilityRole="header" style={head}>files</Text>
      <Field label="Extra folders" value={text.folders} placeholder="~/dev/scratch" changed={mark.folders} confirmed={!!confirmed.folders} onChange={(folders) => type_({ folders })} onEnter={enter("folders")} />
      <Text style={hint}>Comma-separated folders, besides the workspace, thread storage and /tmp, that Load, Snippet and Image can read.</Text>
      <Verb glyph="saved" label="apply folder changes" tone={L.accent} disabled={foldersBlocked(values, typed)} onPress={() => void send("folders")} />
    </View>
  );
}
