// A composer pill per chat whose reply queue has items: open it to review the
// queued parts, then send them or clear them.
import type { PluginClientContext } from "@getpaseo/plugin/client";
import type { PluginButtonContentProps, PluginButtonRegistration } from "@getpaseo/plugin/client";
import { Actions, Ink } from "./ink";
import { Notice } from "./notice";
import React from "react";
import { ScrollView, Text, View } from "react-native";
import { composeReply } from "../shared/logic/reply";
import {
  deliver,
  sendFailure,
  clearQueue,
  knownQueueAgents,
  queueOf,
  setQueued,
  subscribeQueues,
  useReplyQueue,
} from "./reply-queue";

export function registerQueuePills(client: PluginClientContext): () => void {
  const pills = new Map<string, PluginButtonRegistration>();
  const pending = new Set<string>();

  const label = (count: number) => `${count} queued`;

  const sync = () => {
    for (const agentId of knownQueueAgents()) {
      if (agentId === "local") continue;
      const count = queueOf(agentId).length;
      const pill = pills.get(agentId);
      if (count === 0) {
        pill?.remove();
        pills.delete(agentId);
      } else if (pill) {
        pill.update({ label: label(count) });
      } else if (!pending.has(agentId)) {
        pending.add(agentId);
        void register(agentId).finally(() => pending.delete(agentId));
      }
    }
  };

  const register = async (agentId: string) => {
    const agent = client.paseo.agents.ref(agentId);
    if (agent.workspaceId === null) await agent.refresh();
    const workspaceId = agent.workspaceId;
    const count = queueOf(agentId).length;
    if (workspaceId === null || count === 0 || pills.has(agentId)) return;
    pills.set(
      agentId,
      client.addComposerPill({
        id: `reply-queue-${agentId}`,
        workspaceId,
        agentId,
        button: {
          title: "Queued reply",
          label: label(count),
          icon: "MessageSquare",
          behavior: {
            kind: "popover",
            Content: (props) => (
              <QueuePopover
                {...props}
                send={(text) => client.paseo.agents.ref(agentId).send(text, { activeTurnBehavior: "steer" })}
              />
            ),
          },
        },
      }),
    );
  };

  const unsubscribe = subscribeQueues(sync);
  sync();
  return () => {
    unsubscribe();
    for (const pill of pills.values()) pill.remove();
    pills.clear();
  };
}

function QueuePopover({
  theme,
  close,
  send,
  ...context
}: PluginButtonContentProps & { send(text: string): Promise<void> }) {
  const agentId = context.context === "agent" ? context.agentId : null;
  const queue = useReplyQueue(agentId);
  const [busy, lock] = React.useState(false);
  const [failed, flag] = React.useState(false);
  if (agentId === null) return null;
  return (
    <View style={{ gap: 8, padding: 12, maxWidth: 420, maxHeight: 400 }}>
      <ScrollView>
        {queue.map((item) => (
          <View key={item.id} style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <Text selectable style={{ color: theme.colors.foreground, fontSize: 15, lineHeight: 21, flex: 1 }}>{item.text}</Text>
            <Ink
              theme={theme}
              label="remove"
              name={"remove " + item.text}
              disabled={busy}
              onPress={() => setQueued(agentId, item.id, null)}
            />
          </View>
        ))}
      </ScrollView>
      {failed && <Notice theme={theme} message={sendFailure} />}
      <Actions>
        <Ink
          theme={theme}
          primary
          label={busy ? "sending…" : "send now"}
          disabled={busy}
          onPress={async () => {
            if (!queueOf(agentId).length) return;
            lock(true);
            flag(false);
            try {
              await deliver(agentId, (parts) => send(composeReply(parts, null)));
              close();
            } catch {
              flag(true);
            } finally {
              lock(false);
            }
          }}
        />
        <Ink
          theme={theme}
          label="clear"
          disabled={busy}
          onPress={() => {
            clearQueue(agentId);
            close();
          }}
        />
      </Actions>
    </View>
  );
}
