import { makerSvg } from "./maker.mts";
// Build the star against the mock host with the synthetic sleight trial.
// node wayfinder/star/preview.mjs [out.html]   Nothing is sent or stored.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { build } from "esbuild";
const root = resolve(import.meta.dirname, "../..");
const out = resolve(process.argv[2] ?? "dist/star/preview.html");
// WF_PACKAGE=<built package> previews the packaged client instead of the checkout.
const packaged = process.env.WF_PACKAGE && resolve(process.env.WF_PACKAGE);
const { outputFiles, metafile } = await build({
  stdin: {
    contents: `
      import React from "react";
      import {createRoot} from "react-dom/client";
      import registerStar from ${JSON.stringify(packaged ? resolve(packaged, "index.client.ts") : "./wayfinder/star/client.tsx")};
      import {trial} from "./trial/host.jsx";
      const item=(title,expect,live)=>({title,expect,proof:live?{url:"https://example.invalid/fixture",media:null,live:true}:null,before:null,passage:null});
      trial.liveHtml=${JSON.stringify(readFileSync(resolve(root, "trial/proof.html"), "utf8"))};
      trial.projects=[{id:"sleight",link:"offline sample",running:false,steps:[],confirmed:true}];
      trial.cards=[{
        id:"sample-case",project:"sleight",title:"last note",summary:"The last note moves independently in B.",
        trial:{form:"",label:"",intro:"",works:"Works",fails:"Needs work",joined:[],items:[
          item("last note","Move B, then listen to A. Its last note should still fall on the beat.",true),
          item("timing report","Check the last row after changing B.",false),
          item("reduced motion","Turn motion off and move B again. Nothing should animate.",true)]},
        branch:"sample",commit:"4c89f0305d1a"+"0".repeat(28),revision:"4c89f0305d1a"+"0".repeat(28),round:2,
        stage:"ready",stageLabel:"Ready",tone:"ready",attention:"waiting",note:"",review:null,detail:null,build:null,launcher:null,url:null,
        feedbackUrl:null,launchable:false,installPending:false,tryIt:null,
        updatedAt:new Date().toISOString(),findings:[],links:[],agentId:"fixture",lastFeedbackAt:"2026-12-17T10:00:00Z",
        lastFeedback:{round:1,text:"Keep A on the beat while I change B.",marks:[]},actions:["feedback","accept"],
      }];
      const colors={surface0:"#12151a",surface1:"#21242a",foreground:"#eee",foregroundMuted:"#abb",border:"#334",accent:"#8fd",accentForeground:"#222"};
      const screens={}, commands={}, slash={}, panels={};
      registerStar(new Proxy({addScreen:s=>screens[s.id]=s,addCommandCenterItem:c=>commands[c.id]=c,addSlashCommand:c=>slash[c.name]=c,addWorkspacePanel:s=>panels[s.id]=s,addAgentPanel:s=>screens[s.id]=s,addSettingsScreen:()=>{}},{get:(t,k)=>t[k]??(()=>{})}));
      const root=createRoot(document.querySelector("main"));
      window.trial=trial;
      window.registration={screens,commands,slash,panels,packaged:${!!packaged}};
      window.openScreen=({screenId,params={}})=>{const {Component}=screens[screenId];
        const agent=screenId==="sketches";
        root.render(<Component key={screenId} theme={{colors}} host={{id:"host"}} {...(agent?{context:"agent",agentId:"fixture"}:{})} params={agent?{agentId:"fixture"}:params} openScreen={window.openScreen} layout={{platform:"web",compact:innerWidth<600}}/>)};
      const asked=new URLSearchParams(location.search);
      // ?agent=1 opens the conversation panel, which may read its own timeline.
      trial.history=[{item:{type:"assistant_message",text:${JSON.stringify(["Here it is.","```ui",'Text("History example")',"```","```app","<title>Board</title><button onclick=\"this.textContent='Moved'\">Move</button>","```"].join("\n"))}}}];
      window.openScreen({screenId:asked.get("agent")?"sketches":asked.get("screen")||"wayfinder"});`,
    loader: "jsx",
    resolveDir: root,
  },
  bundle: true,
  // A package may live outside this checkout; its bare imports still come from here.
  nodePaths: [resolve(root, "node_modules")],
  write: false,
  metafile: true,
  minify: true,
  absWorkingDir: root,
  tsconfigRaw: { compilerOptions: { jsx: "react-jsx" } },
  loader: { ".html": "text", ".svg": "text" },
  alias: { product: root, "react-native": "react-native-web", "react-i18next": resolve(root, "trial/lang.js") },
  define: {
    EXAMPLES: "{}",
    FIXTURES: "{}",
    "process.env.NODE_ENV": '"production"',
    WAYFINDER_FONTS: JSON.stringify(readFileSync(resolve(root, "wayfinder/review/fonts.css"), "utf8")),
  },
  plugins: [{
    name: "mock-host",
    setup(b) {
      b.onResolve({ filter: /^@getpaseo\/plugin\/client/ }, () => ({ path: resolve(root, "trial/host.jsx") }));
      b.onResolve({ filter: /^frame$/ }, () => ({ path: "frame", namespace: "stub" }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export const HtmlFrame = undefined;" }));
    },
  }],
});
// The replacement must stand without the earlier interface.
const old = Object.keys(metafile.inputs).filter((f) =>
  /^(wayfinder\/paseo\/(client|navigation|samples)|wayfinder\/review\/(sheet|mark|drawing|notice)|wayfinder\/evidence\/panel|wayfinder\/worlds\/(page|routes|permissions)|client\/(folio|wing|index-entry|destinations|stock|canvas|sketch|library|settings)|workshop\/client\/(line|live\.tsx|markup|look))/.test(f));
if (old.length) throw new Error("the star still loads the earlier interface: " + old.join(", "));
mkdirSync(dirname(out), { recursive: true });
writeFileSync(resolve(dirname(out), "spiral.svg"), makerSvg());
writeFileSync(out, `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8"><title>wayfinder · star</title>
<body style="background:#10131b;margin:0;color:#e9edff;font:16px system-ui;color-scheme:dark"><main style="display:flex;height:100dvh;flex-direction:column"></main><output style="position:fixed;bottom:4px;left:8px;font-size:12px;opacity:.7"></output><script>${outputFiles[0].text.replaceAll(/<\/script/gi, "<\\/script")}</script>`);
console.log(out, "·", packaged ? "packaged client, none of the earlier screens" : Object.keys(metafile.inputs).filter((f) => !f.includes("node_modules")).length + " source files, none from the earlier interface");
