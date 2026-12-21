import { parseDataFile } from "product/shared/core";
import React from "react";
export { TextInput, ScrollView } from "react-native";
import { HtmlFrame as PaseoFrame } from "frame";
import { sampleEvidence } from "../wayfinder/star/journal-fixture";
import mapTemplate from "../wayfinder/map/template.html";
export const HtmlFrame = !PaseoFrame
  ? undefined
  : React.forwardRef((props, ref) => {
      const off = window.disableReview && props.testID === "wayfinder-review";
      React.useEffect(() => {
        if (off)
          props.onError?.({ type: "load", message: "disabled in fixture" });
      }, [off]);
      return off ? null : <PaseoFrame {...props} ref={ref} />;
    });
export const Icon = ({ name }) => (
  <span aria-label={name}>
    {{
      Plus: "+",
      Minus: "−",
      Check: "✓",
      Trash2: "×",
      Code: "<>",
      Copy: "⧉",
      ChevronRight: "›",
      ChevronDown: "⌄",
    }[name] || name}
  </span>
);
export const Markdown = ({ children }) => <p>{children}</p>;
export function Modal({ open, onOpenChange, children }) {
  React.useEffect(() => {
    if (!open) return;
    const esc = (e) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open, onOpenChange]);
  return open ? (
    <aside role="dialog">
      <button onClick={() => onOpenChange(false)}>back</button>
      {children}
    </aside>
  ) : null;
}
Modal.Content = ({ children }) => children;
export const SettingsCard = Modal.Content,
  SettingsSection = ({ children, title }) => (
    <section>
      <strong>{title}</strong>
      {children}
    </section>
  );
export const SettingsAction = ({ actionLabel, onPress, disabled }) => (
  <button disabled={disabled} onClick={onPress}>
    {actionLabel}
  </button>
);
export const SettingsSwitch = ({ label, value, onValueChange }) => (
  <p>
    <label>
      <input
        type="checkbox"
        checked={value}
        onChange={() => onValueChange(!value)}
      />
      {label}
    </label>
  </p>
);
export const SettingsInput = ({ label, initialValue, placeholder, onChangeText }) => (
  <label>
    {label}
    <input defaultValue={initialValue} placeholder={placeholder} onChange={(e) => onChangeText(e.target.value)} />
  </label>
);
export const SidebarRow = SettingsAction,
  ExternalLink = Modal.Content;
export const copyText = (t) => navigator.clipboard.writeText(t),
  useRevealedText = (t) => t;
export const trial = {
  history: [],
  fail: false,
  values: {
    autoInstructions: true,
    webLookups: false,
    repairProvider: "codex",
    repairModel: "",
    extraFolders: "",
  },
};
trial.stream = (event) => trial.listeners?.forEach((hear) => hear({ agentId: "fixture", event }));
const notify = (t) => {
  document.querySelector("output").textContent = t;
};
export const openExternalUrl = async (url) => notify("link · " + url);
const toast = { show: notify, error: notify };
export const useToast = () => toast;
const agent = {
  workspaceId: "fixture",
  // trial.turn stands in for a reply being written; trial.stream(event) is the host saying so.
  get activeTurn() {
    return trial.turn ?? null;
  },
  timeline: {
    refetch: async () => ({
      entries: trial.history,
      error: trial.fail ? "offline" : null,
    }),
    subscribe: (handler) => {
      (trial.listeners ??= new Set()).add(handler);
      const off = () => void trial.listeners.delete(handler);
      off.ready = Promise.resolve();
      return off;
    },
  },
  send: async (text) => {
    const respond = trial.onReply;
    await new Promise((r) => setTimeout(r, 250));
    if (trial.fail) throw Error("offline");
    if (respond) respond(text);
    else notify("local reply · " + text);
  },
};
const paseo = { agents: { ref: () => agent } };
export const usePaseo = () => paseo;
export const useSettings = () => {
  const [, refresh] = React.useReducer((n) => n + 1, 0);
  return {
    // trial.settings {status,error,refuse} stands in for a host that is loading, failing or refusing a save.
    status: trial.settings?.status ?? "ready",
    error: trial.settings?.error,
    saveError: trial.settings?.saveError ?? null,
    revision: 1,
    values: trial.values,
    save: async (v) => {
      if (trial.settings?.refuse) {
        trial.settings.saveError = "revision";
        refresh();
        return false;
      }
      if (trial.settings) trial.settings.saveError = null;
      (trial.settingsSaves ??= []).push(v);
      trial.values = v;
      refresh();
    },
  };
};
export const useComposers = () => [
  {
    insertText: (t) => (document.querySelector("#draft").value += t),
    focus: () => document.querySelector("#draft").focus(),
  },
];
const files = EXAMPLES,
  fixtures = FIXTURES;
const example = async ({ path }) =>
  Object.hasOwn(fixtures, path) ? fixtures[path] : unavailable();
const calls = (window.canvasCalls = []),
  saved = [];
const rpc = {
  "wayfinder.canvas": async (request) => {
    calls.push(request);
    const { operationId, action, mark } = request;
    // trial.librarySeed fills the store once; trial.canvasAnswer {actions,status,code,lost} overrides an answer.
    if (trial.librarySeed) saved.push(...trial.librarySeed.splice(0));
    if (trial.canvasAnswer?.actions.includes(action)) {
      if (trial.canvasAnswer.lost) throw Error("offline");
      return { operationId, status: trial.canvasAnswer.status, code: trial.canvasAnswer.code };
    }
    if (action === "destinations") return {operationId,status:"done",destinations:[
      {id:"first-session",title:"wayfinder"}, {id:"other-session",title:"Feedback lab"},
    ]};
    if (action === "product") return {operationId,status:trial.fail?"failed":"done",targetAgentId:request.destination};
    if (action === "keep" || action === "technique")
      saved.push({
        id: operationId,
        title: request.title ?? action,
        kind: action === "keep" ? "whole" : "technique",
        sample: action === "keep" ? mark.selection : mark.text,
        revision: mark.revision,
        source: mark.source,
      });
    if (action === "edit")
      Object.assign(
        saved.find((x) => x.id === request.itemId),
        { title: request.title, sample: mark.text },
      );
    if (action === "remove")
      saved.splice(
        saved.findIndex((x) => x.id === request.itemId),
        1,
      );
    return {
      operationId,
      status: "done",
      photos: !window.noPhotos,
      repair: true,
      targetAgentId: "fixture",
      verification: "checking",
      items: saved.filter((x) => (x.kind === "lesson") === (action === "lessons")),
    };
  },
  "line.list": async (input) => ((trial.listed = input), {
    cards: trial.cards ?? [],
    decks: trial.decks ?? [],
    projects: trial.projects??[],
  }),
  "line.act": async (input) => {
    (trial.acted ??= []).push(input);
    return trial.fail ? { ok: false, message: "offline fixture" } : { ok: true, message: input.action === "feedback" ? "Feedback sent" : "Done" };
  },
  "line.later": async ({ dismiss } = {}) => (trial.later = (trial.later ?? []).filter((n) => n.key !== dismiss)),
  "line.feedback_history": async (input) => trial.sent?.(input) ?? [],
  "line.status": async () => trial.status ?? { host: "fixture", rows: [] },
  "line.outstanding": async () => ({ items: trial.outstanding ?? [] }),
  "line.settle_feedback": async (input) => ((trial.settled = input), { ok: true, message: "Receipt recorded" }),
  "line.use_version": async (input) => ((trial.used = input), { ok: true, message: "Using " + input.version }),
  "line.compact_window": async (input) => ((trial.windowed = input), { ok: true, message: "" }),
  "line.media": async ({ part } = {}) => trial.media?.[part] ?? ({
    items: [
      {
        at: null,
        mime: "image/png",
        base64:
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      },
    ],
  }),
  "line.launch": async (input) => {
    trial.launched = input;
    return trial.launchReply?.(input) ?? { ok: true, message: "" };
  },
  "line.live": async ({ action, png, before, changes }) => {
    if (action === "open")
      return {
        ok: true,
        html: trial.liveHtml ?? "<button>Live example</button>",
      };
    // trial.captureRefused stands in for a host that will not keep the frame.
    if (action === "capture" && trial.captureRefused) return { ok: false, message: trial.captureRefused };
    if (action === "capture" && png?.length > 32) {
      trial.png = png;
      // What the proof looked like before it was adjusted, and what was changed, for a check to read.
      trial.shot = { before, changes };
      return { ok: true, frame: "one" };
    }
    return unavailable();
  },
  "line.markup": async ({ action, draft, target, ...rest }) => {
    if (action === "sendSavedBatch") return ((trial.batch = { action, target, ...rest }), { ok: true, message: "Feedback sent" });
    if (action === "save") {
      trial.saved = { draft, target };
      return { ok: true };
    }
    // A sent mark and a transcription are kept for a check to read; a saved draft is read back on its own frame.
    if (action === "send") return ((trial.markSent = { draft, target, ...rest }), { ok: true, message: "Feedback sent" });
    if (action === "transcribe") return ((trial.transcribed = { target, ...rest }), { ok: true, message: "", transcript: trial.transcript ?? "spoken words" });
    const kept = trial.saved && (target.frame ?? target.capture) === (trial.saved.target.frame ?? trial.saved.target.capture);
    return {
      ok: true,
      destination: trial.transcriber,
      draft: trial.markDrafts?.[target.capture] ?? (kept ? trial.saved.draft : { marks: [], note: "" }),
      image: {
        mime: "image/png",
        base64:
          trial.png ??
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        width: trial.frameSize?.width ?? 320,
        height: trial.frameSize?.height ?? 150,
      },
    };
  },
  // Without a supplied journal the star reads a synthetic one.
  "wayfinder.evidence": (input) => (trial.evidence ?? (trial.sampleEvidence ??= sampleEvidence(mapTemplate)))(input),
  "wayfinder.routes":async(input)=>world("wayfinder.routes",input)??({settings:{first:"Auto",fallback:"Auto"},conflict:false}),
  // Worlds: a preview may answer any of these from trial.world; every request is kept in trial.asked.
  "wayfinder.policy":async(input)=>world("wayfinder.policy",input)??({version:"fixture",conflict:false,refs:[],
    rules:["GitHub","Entire"].flatMap(host=>["read","sync","push","review","merge","delete","force"].map((operation,i)=>({host,operation,rule:"inherit",allowed:i<4})))}),
  "wayfinder.focus":async(input)=>world("wayfinder.focus",input)??({state:"unavailable"}),
  "wayfinder.create_world_map":async(input)=>world("wayfinder.create_world_map",input)??({created:false}),
  "wayfinder.correct_map":async(input)=>world("wayfinder.correct_map",input)??({done:false}),
  "wayfinder.trial_record":async(input)=>world("wayfinder.trial_record",input)??({lines:[]}),
  "line.onboard":async(input)=>world("line.onboard",input)??({ok:false,message:"offline fixture"}),
  "line.test_trial_setup":async(input)=>world("line.test_trial_setup",input)??({ok:false,message:"offline fixture"}),
  "line.project_confirm":async(input)=>world("line.project_confirm",input)??({ok:false,message:"offline fixture"}),
  "wayfinder.worlds":async (input)=>{
    const answer=world("wayfinder.worlds",input); if(answer) return answer;
    const {project,query,filter}=input;
    const card=trial.cards.find(c=>c.project===project);
    const rows=card && (filter==="current"||filter==="all") && card.title.includes(query)?
      [{id:card.id,title:"Review "+card.title,stage:card.stage,revision:card.revision,round:card.round,
        branch:card.branch,agent:card.agentId,updated:card.updatedAt,remote:"",dependency:"",pin:"b".repeat(64),
        archivePin:"c".repeat(64),signals:"",dependents:"",archived:false,eligible:false,stale:false}]:[];
    return {total:rows.length,rows,offset:0,map:false};
  },
  "wayfinder.lookup": async ({ id }) =>
    id
      ? {
          kind: "card",
          record: {
            id,
            project: "sample",
            title: "Sample",
            agentId: "fixture",
            round: (trial.round = (trial.round ?? 0) + 1),
            commit: "a".repeat(40),
            stage: "ready",
          },
          fingerprint: String(trial.round),
        }
      : { kind: "list", ids: ["sample-case"] },
  "genui.gallery_image": example,
  "genui.gallery_audio": example,
  "genui.gallery_data": async ({ path, raw }) => {
    const r = await example({ path });
    return raw || !r.ok ? r : parseDataFile(path, r.value);
  },
  "genui.gallery_list": async () => ({ names: Object.keys(files) }),
  "genui.gallery_get": async ({ name }) => ({ source: files[name] }),
  "wayfinder.load_video": async ({path}) =>
    path==="sample.mp4" && window.testClip ? window.testClip() :
    path==="oversize.mp4" ? {ok:false,error:"26214401 bytes is over the 26214400-byte limit"} :
    path==="unsupported.mp4" ? {ok:true,dataUrl:"data:video/mp4;base64,YmFk"} :
    TRIAL_VIDEO[path] && !trial.fail ? {ok:true,dataUrl:TRIAL_VIDEO[path]} : unavailable(),
  "genui.load_data": async ({ path }) =>
    path==="oversize.html" ? {ok:false,error:"4194305 bytes is over the 4194304-byte limit"} :
    path==="nested.html" ? {ok:true,value:`<!doctype html><button onclick="film.contentDocument.body.textContent='Worklist'">Explore</button>
      <button onclick="film.contentDocument.body.textContent='Restarted'">Replay</button>
      <iframe id="film" srcdoc="<p>Start</p>" onload="this.contentDocument.body.textContent='Playing'"></iframe>`} :
    path === "large.html" && !trial.fail ? {ok:true,value:'<button onclick="this.textContent=42">Try me</button><!--'+"x".repeat(1900000)+"-->"} :
    path === "sleeves.html" && !trial.fail
      ? { ok: true, value: trial.sketch }
      : { ok: false, error: "unavailable in fixture" },
};
function world(name, input) {
  (trial.asked ??= []).push([name, input]);
  return trial.world?.[name]?.(input);
}
const unavailable = async () => ({
  ok: false,
  error: "offline fixture",
  message: "offline fixture",
  off: true,
});
export const useRpc = (c) =>
  c.name === "wayfinder.canvas"
    ? async (input) => c.output.parse(await rpc[c.name](c.input.parse(input)))
    : rpc[c.name] || unavailable;
