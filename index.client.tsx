import { combined, terms } from "./shared/terms";
import type { PluginClientContext } from "@getpaseo/plugin/client";
import React from "react";
import { buildFullInstructions } from "./shared/instructions";
import { genuiBlockDataSchema, genuiTextDataSchema } from "./shared/rpc";
import {
  GENUI_BLOCK_KIND,
  GENUI_TEXT_KIND,
  splitTimelineMessage,
} from "./shared/segment";
import { registerQueuePills } from "./client/queue-pill";
import { SettingsScreen, StarOn } from "./wayfinder/star/client";
import { Reply, TimelineBlockItem, TimelineTextItem } from "./wayfinder/star/conversation";
import { FilePanel } from "./wayfinder/star/conversation-app";

export default function contribute(client: PluginClientContext) {
  const playAudio = audioFor(client);

  const removeQueuePills = registerQueuePills(client);
  client.addTimelineTransformer({
    id: "genui-assistant",
    query: { itemType: "assistant_message" },
    transform({ item, phase }) {
      if (combined && phase === "complete" && item.text.trim())
        return {
          items: [
            {
              type: "plugin" as const,
              kind: GENUI_TEXT_KIND,
              version: 1,
              data: {
                text: item.text,
                phase,
                reply: true,
                ...(item.messageId ? { messageId: item.messageId } : {}),
              },
            },
          ],
        };
      return splitTimelineMessage(item.text, phase, item.messageId);
    },
  });

  client.addTimelineRenderer({
    kind: GENUI_BLOCK_KIND,
    version: 1,
    schema: genuiBlockDataSchema,
    Component: (props) => (
      <TimelineBlockItem {...props} playAudio={playAudio} />
    ),
  });

  client.addTimelineRenderer({
    kind: GENUI_TEXT_KIND,
    version: 1,
    schema: genuiTextDataSchema,
    Component: (props) =>
      props.item.data.reply ? (
        <Reply {...props} playAudio={playAudio} />
      ) : (
        <TimelineTextItem {...props} />
      ),
  });

  client.addFilePanel({
    id: "sketch",
    title: "preview HTML",
    icon: "Code",
    files: { extensions: ["html", "htm"] },
    Component: FilePanel,
  });

  if (!combined)
    client.addScreen({
      id: "gallery",
      title: terms.library,
      Component: (props) => <StarOn surface={props} entry="gallery" />,
    });

  client.addWorkspacePanel({
    id: "gallery",
    title: terms.library,
    icon: "LayoutGrid",
    context: "workspace",
    locations: ["workspace", "explorer"],
    Component: (props) => <StarOn surface={props} entry="gallery" />,
  });

  client.addSettingsScreen({
    id: "preferences",
    title: terms.settings,
    icon: "LayoutGrid",
    Component: SettingsScreen,
  });

  client.addSlashCommand({
    name: "wayfinder",
    description: terms.enable,
    argumentHint: "[prompt]",
    context: "agent",
    async onSubmit({ args, paseo, agent }) {
      const prompt = args.trim()
        ? `${buildFullInstructions(true)}\n\n${args.trim()}`
        : `${buildFullInstructions(true)}\n\nAcknowledge briefly.`;
      await paseo.agents.ref(agent.id).send(prompt);
    },
  });

  client.addSlashCommand({
    name: "wayfinder-library",
    description: `Open the ${terms.library}`,
    argumentHint: "",
    context: "workspace",
    onSubmit({ openScreen }) {
      openScreen({ screenId: "gallery" });
    },
  });

  client.addCommandCenterItem({
    id: "open-gallery",
    title: terms.openLibrary,
    icon: "LayoutGrid",
    keywords: ["wayfinder", "library", terms.gallery, "charts", "diagrams", "ui"],
    context: "global",
    onSelect({ openScreen }) {
      openScreen({ screenId: "gallery" });
    },
  });

  client.addCommandCenterItem({
    id: "open-workspace-gallery",
    title: terms.libraryPanel,
    icon: "LayoutGrid",
    keywords: ["wayfinder", "panel", "library", "playground", terms.synthesis],
    context: "workspace",
    onSelect({ openPanel }) {
      openPanel("gallery");
    },
  });

  client.addCommandCenterItem({
    id: "open-settings",
    title: terms.openSettings,
    icon: "Settings",
    keywords: ["wayfinder", "settings", "web lookups"],
    context: "global",
    onSelect({ openSettings }) {
      openSettings("preferences");
    },
  });

  return () => {
    removeQueuePills();
  };
}

export function audioFor(client: PluginClientContext) {
  return async (dataUrl: string) => {
    const comma = dataUrl.indexOf(",");
    if (comma === -1) return;
    const header = dataUrl.slice(0, comma);
    const mimeMatch = /^data:([^;]+);base64$/i.exec(header);
    const mimeType = mimeMatch?.[1] ?? "audio/wav";
    const base64 = dataUrl.slice(comma + 1);
    await client.playAudio({ base64, mimeType });
  };
}
