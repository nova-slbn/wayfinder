import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { TrialPlayback } from "./client/proof-voice.tsx";
import { LineScreen } from "./client/line.tsx";

function LineItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon="PackageCheck"
      active={currentScreen?.screenId === "line"}
      onPress={() => openScreen({ screenId: "line" })}
    />
  );
}

export default function contribute(client: PluginClientContext) {
  client.addScreen({ id: "line", title: "Line", Component: props => <TrialPlayback.Provider value={source => client.playAudio(source)}><LineScreen {...props}/></TrialPlayback.Provider> });
  client.addSidebarHeaderItem({ id: "line", title: "Line", Component: LineItem });
  return () => {};
}
