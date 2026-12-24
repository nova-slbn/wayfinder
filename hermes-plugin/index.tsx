import {
  PANES_AREA,
  ROUTES_AREA,
  SIDEBAR_NAV_AREA,
  TRANSCRIPT_DIRECTIVE_AREA,
  type HermesPlugin,
  type TranscriptDirectiveProps,
} from "@hermes/plugin-sdk";
import { createWayfinderApi } from "./api";
import { WayfinderCanvasPane } from "./canvas-pane";
import { WayfinderDirectiveCard } from "./directive";
import { WayfinderWorkbenchPage } from "./workbench-page";

const ROUTE_PATH = "/wayfinder-v2";

const plugin: HermesPlugin = {
  id: "wayfinder-v2",
  name: "Wayfinder v2",
  description: "Offline interactive sketches, visual pins, Workshop trials, and check telemetry.",
  register(ctx) {
    const api = createWayfinderApi(ctx);
    const dispose = ctx.registerMany([
      {
        id: "directive",
        area: TRANSCRIPT_DIRECTIVE_AREA,
        data: {
          name: "wayfinder",
          render: (props: TranscriptDirectiveProps) => (
            <WayfinderDirectiveCard api={api} props={props} />
          ),
        },
      },
      {
        id: "canvas-pane",
        area: PANES_AREA,
        title: "Wayfinder",
        data: {
          placement: "right",
          collapsible: true,
          minWidth: "18rem",
          width: "28rem",
        },
        render: () => <WayfinderCanvasPane api={api} />,
      },
      {
        id: "route",
        area: ROUTES_AREA,
        data: { path: ROUTE_PATH },
        render: () => <WayfinderWorkbenchPage api={api} />,
      },
      {
        id: "nav",
        area: SIDEBAR_NAV_AREA,
        data: { path: ROUTE_PATH, label: "Wayfinder v2", codicon: "compass" },
      },
    ]);

    ctx.onDispose(() => {
      dispose();
    });
  },
};

export default plugin;
