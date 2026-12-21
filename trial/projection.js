// Use the real app's source conversion, JSON checks, phase handling and ID projection.
import { transformTimelineItem } from "@/plugins/timeline/model";
import { projectPluginTimelineItems } from "@/plugins/timeline/projection";
export function project(transformer, item, phase) {
  const plugins = [{ id: "genui", timelineTransformers: [transformer] }];
  const source = { ...item, kind: item.type, id: item.messageId, timestamp: 0 };
  const projected = projectPluginTimelineItems(
    [source],
    (p) => transformTimelineItem({ ...p, plugins }),
    phase,
  );
  if (projected[0] === source) return undefined;
  return projected.map((row) => ({
    type: "plugin",
    kind: row.itemKind,
    data: row.data,
    id: row.pluginItemId,
    version: row.version,
  }));
}
