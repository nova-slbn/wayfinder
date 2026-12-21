// The reborn entry. One sidebar item, the same screen ids as before, and
// the whole interface in one folded object.
import React, { useEffect, useState } from "react";
import { ScrollView } from "react-native";
import type { PluginAgentPanelProps, PluginClientContext, PluginHostProps, PluginScreenProps, PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import svg from "../logo.svg";
import { terms } from "../../shared/terms";
import { pull, type Point } from "./geometry";
import { Star, type Destination } from "./shell";
import { useWorkshop } from "./workshop";
import { useSketches } from "./sketches";
import { useLibrary } from "./library";
import { useJournal } from "./journal";
import { useMaps } from "./maps";
import { Settings } from "./settings";
import { fonts, ink } from "./ink";

type Surface = PluginScreenProps | PluginAgentPanelProps;
const ENTRY: Record<string, Point[]> = { wayfinder: [], reviews: ["journal"], line: ["workshop"], gallery: ["library"] };

function Wayfinder({ surface, entry }: { surface: Surface; entry: keyof typeof ENTRY }) {
  const given = (surface.params as { candidate?: unknown } | undefined)?.candidate;
  const [candidate, address] = useState(typeof given === "string" ? given : undefined);
  const [open, setOpen] = useState<Point[]>(ENTRY[entry]);
  // A trial link opens the workshop on that trial, again on a repeated visit.
  useEffect(() => {
    if (typeof given === "string") address(given);
  }, [given]);
  useEffect(() => {
    if (candidate) setOpen((now) => (now.includes("workshop") ? now : pull(now, "workshop")));
  }, [candidate]);
  const openTrial = (id: string) => {
    address(id);
    setOpen((now) => (now.includes("workshop") ? now : pull(now, "workshop")));
  };
  // Only the agent panel receives a host-bound conversation. Screen params
  // can come from a deep link and are never authority to read a timeline.
  const agentId = "context" in surface && surface.context === "agent" ? surface.params.agentId : undefined;
  const scope = JSON.stringify([surface.host.id, agentId]);
  const shared = { surface, agentId, openTrial };
  const destinations = {
    sketches: useSketches({ active: open.includes("sketches"), surface, agentId, scope, openTrial }),
    workshop: useWorkshop({ active: open.includes("workshop"), surface, candidate }),
    library: useLibrary({ active: open.includes("library"), ...shared }),
    journal: useJournal({ active: open.includes("journal"), ...shared }),
    maps: useMaps({ active: open.includes("maps"), ...shared }),
  } satisfies Record<Point, Destination>;
  return <Star open={open} onOpen={setOpen} destinations={destinations} settings={<Settings surface={surface} />} />;
}

/** The star opened on one point, for a surface the conversation entry registers under its own id. */
export function StarOn({ surface, entry }: { surface: Surface | PluginWorkspacePanelProps; entry: keyof typeof ENTRY }) {
  return <Wayfinder key={surface.host.id} surface={surface as Surface} entry={entry} />;
}
/** The settings sheet alone, on the star's dark ground, for the host's settings screen. */
export function SettingsScreen(props: PluginHostProps) {
  fonts();
  return (
    <ScrollView style={{ flex: 1, backgroundColor: ink.ground }} contentContainerStyle={{ padding: 22, width: "100%", maxWidth: 620, alignSelf: "center" }}>
      <Settings surface={props as Surface} />
    </ScrollView>
  );
}

export function registerStar(client: PluginClientContext) {
  const icon = { svg };
  const key = (props: Surface) => JSON.stringify([props.host.id, "agentId" in props ? props.agentId : ""]);
  for (const [id, title] of [["wayfinder", "wayfinder"], ["line", terms.workshop], ["gallery", terms.library]] as const)
    client.addScreen({ id, title, Component: (props) => <Wayfinder key={key(props)} surface={props} entry={id} /> });
  client.addSidebarHeaderItem({
    id: "wayfinder",
    title: "wayfinder",
    Component: ({ currentScreen, openScreen }) => (
      <SidebarRow icon={icon} label="wayfinder" active={["wayfinder", "line", "gallery"].includes(currentScreen?.screenId ?? "")} onPress={() => openScreen({ screenId: "wayfinder" })} />
    ),
  });
  client.addAgentPanel?.({ id: "sketches", title: "wayfinder", icon, locations: ["workspace", "explorer"], Component: (props) => <Wayfinder key={key(props)} surface={props} entry="wayfinder" /> });
  return () => {};
}
export default registerStar;
