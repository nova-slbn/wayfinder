import {checkTool} from "./server/check-tool";
import { mkdir } from "node:fs/promises";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { checkSpec, renderReplyMarkdown } from "./shared/fallback";
import { buildFullInstructions, GENUI_MARKER } from "./shared/instructions";
import {
  appendDemoRpc,
  checkUiRpc,
  galleryAudioRpc,
  galleryDataRpc,
  galleryGetRpc,
  galleryImageRpc,
  galleryListRpc,
  loadVideoRpc,
  loadAudioRpc,
  loadDataRpc,
  loadImageRpc,
  projectChangesRpc,
  projectCommitsRpc,
  projectEnvironmentRpc,
  projectEnvironmentsRpc,
  projectPatchesRpc,
  projectPullRequestRpc,
  projectThreadsRpc,
  renderMarkdownRpc,
  sketchFontRpc,
  uiExamplesRpc,
  webGeocodeRpc,
  webImageRpc,
  webSearchRpc,
  webTileRpc,
} from "./shared/rpc";
import { parsePullRequestTarget } from "./shared/core/project";

import { genuiSettings, parseFolders } from "./shared/settings";
import {
  agentStorageDir,
  loadAgentVideo,
  loadAgentAudio,
  loadAgentFile,
  loadAgentImage,
  loadGalleryAudio,
  loadGalleryFile,
  loadGalleryImage,
  setExtraLoadFolders,
  sketchFontDataUrl,
} from "./server/data-source";
import {
  createProjectReader,
  readProjectChanges,
  readProjectCommits,
  readProjectEnvironment,
  readProjectEnvironments,
  readProjectPatches,
  readProjectPullRequest,
  readProjectThreads,
} from "./server/project";
import { guideTool } from "./server/guide-tool";
import { renderUiTool } from "./server/render-tool";
import { createWebLookups } from "./server/web/lookups";

import { canvasRpc } from "./shared/canvas-rpc";
import { canvas } from "./server/practice";
export default function contribute(server: PluginServerContext, onSettings?: (settings: { read(): Promise<unknown> }) => void) {
  const settings = server.registerSettings(genuiSettings);
  onSettings?.(settings);
  let webLookupsEnabled = true;

  void settings.read().then((state) => {
    if (state.status !== "ready") return;
    webLookupsEnabled = state.values.webLookups;
    setExtraLoadFolders(parseFolders(state.values.extraFolders));
  });
  const unsubscribeSettings = settings.subscribe((state) => {
    if (state.status !== "ready") return;
    webLookupsEnabled = state.values.webLookups;
    setExtraLoadFolders(parseFolders(state.values.extraFolders));
  });

  const web = createWebLookups(
    async () => {
      const current = await settings.read();
      return current.status === "ready" ? current.values.webLookups : true;
    },
    () => webLookupsEnabled,
  );

  const findImage = async (query: string) => {
    const found = await web.search(query);
    return found.ok ? found.image : null;
  };

  server.addHook("agent.create.before", async ({ request }) => {
    const current = await settings.read();
    if (current.status === "ready" && !current.values.autoInstructions) return;
    const webOn = current.status === "ready" ? current.values.webLookups : true;
    const extraFolders = current.status === "ready" ? parseFolders(current.values.extraFolders) : [];
    const existing = request.config.systemPrompt ?? "";
    if (existing.includes(GENUI_MARKER)) return;
    return {
      ...request,
      config: {
        ...request.config,
        systemPrompt: [existing, buildFullInstructions(webOn, extraFolders)].filter(Boolean).join("\n\n"),
      },
    };
  });

  server.handle(canvasRpc, async (req,{paseo})=>{
    const state=await settings.read();
    const provider=state.status==="ready"
      ? [state.values.repairProvider,state.values.repairModel].filter(Boolean).join("/")
      : "codex";
    return canvas(req,paseo,undefined,undefined,provider);
  });
  server.addHook("agent.open.before", async ({ request }) => {
    const current = await settings.read();
    const renderTool = current.status !== "ready" || current.values.autoInstructions;
    const storageDir = agentStorageDir(request.agentId);
    await mkdir(storageDir, { recursive: true }).catch(() => undefined);
    return {
      ...request,
      appendSystemPrompt: renderTool && request.reason !== "create" && !request.appendSystemPrompt?.some(part=>part.includes(GENUI_MARKER))
        ? [...(request.appendSystemPrompt ?? []), "Supersede previous Inline UI presentation defaults. "+buildFullInstructions(current.status!=="ready" || current.values.webLookups)]
        : request.appendSystemPrompt,
      tools: renderTool
        ? [
            ...request.tools,
            renderUiTool, checkTool,
            guideTool(
              current.status === "ready" ? current.values.webLookups : true,
              current.status === "ready" ? parseFolders(current.values.extraFolders) : [],
            ),
          ]
        : request.tools,
      env: {
        ...request.env,
        BB_THREAD_STORAGE: storageDir,
        PASEO_THREAD_STORAGE: storageDir,
      },
    };
  });

  server.handle(loadDataRpc, ({ agentId, path, raw }, { paseo }) =>
    loadAgentFile(paseo, agentId, path, { raw }),
  );
  server.handle(loadImageRpc, ({ agentId, path }, { paseo }) =>
    loadAgentImage(paseo, agentId, path),
  );
  server.handle(loadVideoRpc, ({agentId,path},{paseo}) => loadAgentVideo(paseo,agentId,path));
  server.handle(loadAudioRpc, ({ agentId, path }, { paseo }) =>
    loadAgentAudio(paseo, agentId, path),
  );

  server.handle(renderMarkdownRpc, async ({ agentId, text }, { paseo }) => {
    const markdown = await renderReplyMarkdown(
      text,
      (req) => loadAgentFile(paseo, agentId, req.path, req),
      findImage,
      createProjectReader(paseo, agentId),
    );
    return { markdown };
  });

  server.handle(checkUiRpc, ({ agentId, spec }, { paseo }) =>
    checkSpec(
      spec,
      (req) => loadAgentFile(paseo, agentId, req.path, req),
      findImage,
      createProjectReader(paseo, agentId),
    ),
  );

  // Retired upstream genui RPCs retained as inert stubs for legacy Paseo contract tests.
  server.handle(uiExamplesRpc, () => Promise.resolve({ ok: false, text: "wayfinder-examples-retired" }));
  server.handle(galleryListRpc, async () => ({ names: [] }));
  server.handle(galleryGetRpc, async () => ({ source: "" }));
  server.handle(galleryDataRpc, ({ path, raw }) => loadGalleryFile(path, { raw }));
  server.handle(galleryImageRpc, ({ path }) => loadGalleryImage(path));
  server.handle(galleryAudioRpc, ({ path }) => loadGalleryAudio(path));
  server.handle(sketchFontRpc, async () => ({ dataUrl: await sketchFontDataUrl() }));

  server.handle(webImageRpc, ({ url }) => web.image(url));
  server.handle(webSearchRpc, ({ query }) => web.search(query));
  server.handle(webGeocodeRpc, ({ name, near }) => web.geocode(name, near));
  server.handle(webTileRpc, ({ z, x, y }) => web.tile(z, x, y));

  server.handle(projectChangesRpc, ({ agentId, target, paths }, { paseo }) =>
    readProjectChanges(paseo, agentId, target, paths),
  );
  server.handle(projectPatchesRpc, ({ agentId, target, paths }, { paseo }) =>
    readProjectPatches(paseo, agentId, target, paths),
  );
  server.handle(projectCommitsRpc, ({ agentId }, { paseo }) =>
    readProjectCommits(paseo, agentId),
  );
  server.handle(projectPullRequestRpc, ({ agentId, target }, { paseo }) => {
    const parsed = parsePullRequestTarget(target);
    if (!parsed.ok) return { ok: false as const, reason: "invalid" as const, message: parsed.error };
    return readProjectPullRequest(paseo, agentId, parsed.value);
  });
  server.handle(projectThreadsRpc, ({ agentId, ids }, { paseo }) =>
    readProjectThreads(paseo, agentId, ids),
  );
  server.handle(projectEnvironmentsRpc, ({ agentId }, { paseo }) =>
    readProjectEnvironments(paseo, agentId, false),
  );
  server.handle(projectEnvironmentRpc, ({ agentId, environmentId }, { paseo }) =>
    readProjectEnvironment(paseo, agentId, environmentId),
  );

  server.handle(appendDemoRpc, async () => ({ appended: false, name: "" }));
  return () => {
    unsubscribeSettings();
  };
}
