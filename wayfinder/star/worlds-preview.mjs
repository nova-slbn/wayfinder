// Build the worlds reading alone, in one dark column, on the mock host.
// node wayfinder/star/worlds-preview.mjs [out.html]   Nothing is sent or stored.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { build } from "esbuild";
const root = resolve(import.meta.dirname, "../..");
const out = resolve(process.argv[2] ?? "dist/star/worlds.html");
const { outputFiles, metafile } = await build({
  stdin: {
    contents: `
      import React from "react";
      import {createRoot} from "react-dom/client";
      import {ScrollView} from "react-native";
      import {Worlds} from "./wayfinder/star/worlds.tsx";
      import {fonts} from "./wayfinder/star/ink.ts";
      import {trial} from "./trial/host.jsx";
      const hex=(c,n)=>(c+n.toString(16)).padStart(64,"0");
      const stages=["ready","accepted","rejected","superseded"];
      const rows=Array.from({length:30},(_,i)=>({id:"trial-"+(i+1),title:i===0?"last note":i===1?"timing report":"sleeve pass "+(i+1),
        stage:stages[i%4],revision:hex("4c89f0",i+1).split("").reverse().join(""),round:1+i%3,branch:"trial/"+(i+1),agent:"fixture agent "+(i%3+1),
        updated:"2026-12-"+String(17-i%9).padStart(2,"0")+"T10:00:00Z",remote:i%2?"GitHub":"Entire",dependency:i===3?"trial-1":"",pin:hex("b",i),archivePin:hex("c",i),
        signals:i===4?"possibly stale":"",dependents:i===0?"trial-4":"",archived:i>=26,eligible:i%4!==0||i>=26,stale:i===4}));
      const state={map:false,routes:{first:"Auto",fallback:"Auto"},rules:{},version:1,attempt:0,mirrors:{sleight:true}};
      const finding=JSON.stringify([{station:"intake",evidence:"form.ts:12 reads the query, not the form.",method:"Reads the query string."},{station:"unknown-station",evidence:"No such station in this map.",method:"Remove it."}]);
      trial.projects=[
        {id:"sleight",link:"https://entire.com/fixture/sleight",running:false,confirmed:true,updatedAt:"2026-12-17T10:00:00Z",destinations:["workshop"],inside:true,
          steps:[{label:"Session hooks",state:"done",note:"Configured."},{label:"Branch protection",state:"already",note:"Already set on main."}]},
        {id:"lanes-between",link:"https://github.com/fixture/lanes-between",running:false,confirmed:false,updatedAt:"2026-12-16T10:00:00Z",checks:["npm test"],
          steps:[{label:"Setup files",state:"done",note:"Pushed to a branch."},{label:"Deploy key",state:"yours",note:"Add the key shown in the fixture to the repository."}]},
        {id:"gummi",link:"https://github.com/fixture/gummi",running:false,confirmed:false,updatedAt:"2026-12-15T10:00:00Z",copyToEntire:"gummi",
          steps:[{label:"Copy to Entire",state:"failed",note:"The copy stopped. The repository is unchanged.\\n\\nCheck the world in workshop before retrying setup.\\n\\nsetup-copy-stopped"}]},
      ];
      const slow=(v)=>new Promise(r=>setTimeout(()=>r(v),window.slow??30));
      trial.world={
        "wayfinder.worlds":({project,query,filter,offset,change})=>{
          if(trial.fail) throw Error("offline");
          const mine=project==="sleight"?rows:[];
          if(change) for(const r of mine) if(change.pins.includes(r.archivePin)) r.archived=change.archive;
          const hit=mine.filter(r=>(filter==="all"||(filter==="archived"?r.archived:!r.archived&&(filter==="current"||(filter==="possibly stale"?r.stale:filter==="decided"?r.stage!=="ready":filter==="active"?r.stage==="ready":false))))
            &&[r.title,r.branch,r.revision,r.agent].join(" ").includes(query));
          const at=Math.min(offset,Math.max(0,Math.floor((hit.length-1)/12)*12));
          return slow({total:hit.length,rows:hit.slice(at,at+12),offset:at,map:state.map,
            review:state.map?{basis:"f".repeat(64),scope:"Submission map",editable:true,stations:[{id:"intake",label:"Intake",method:"Reads the form."}]}:undefined,
            workspace:project==="gummi"?undefined:{pin:hex("a",project.length),revision:"4c89f0305d1a"+"0".repeat(28)}});
        },
        "wayfinder.routes":({save,previous})=>{
          if(trial.fail) throw Error("offline");
          if(save){ if(JSON.stringify(previous)!==JSON.stringify(state.routes)) return {settings:state.routes,conflict:true}; state.routes=save; }
          return {settings:state.routes,conflict:false};
        },
        "wayfinder.policy":({global,edit})=>{
          const key=(h,o)=>(global?"*":"p")+h+o;
          let conflict=false;
          if(edit){ if(edit.version!=="v"+state.version) conflict=true; else { state.rules[key(edit.host,edit.operation)]=edit.rule; state.version++; } }
          return slow({version:"v"+state.version,conflict,refs:global?["defaults for every world"]:["origin https://entire.com/fixture/sleight","main 4c89f0305d1a"],
            rules:["GitHub","Entire"].flatMap(host=>["read","sync","push","review","merge","delete","force"].map((operation,i)=>{
              const rule=state.rules[key(host,operation)]??"inherit";
              return {host,operation,rule,allowed:rule==="allow"||(rule==="inherit"&&i<4)};}))});
        },
        "wayfinder.focus":({task,action,attempt})=>{
          if(trial.fail) throw Error("offline");
          if(action==="inspect") return slow({state:"ready",provider:"fixture provider · model",agent:"would start in a new worktree",attempt:attempt??0,repeatable:false});
          return slow({state:"started",provider:"fixture provider · model",agent:"fixture agent 7",attempt:attempt??0,repeatable:true,
            finding:action==="refresh"?(task==="Review map"?finding:"Two trials are older than their base."):undefined});
        },
        "wayfinder.create_world_map":()=>{ if(trial.fail) return {created:false}; state.map=true; return {created:true}; },
        "wayfinder.correct_map":()=>({done:!trial.fail}),
        "wayfinder.trial_record":({pin})=>({lines:trial.fail?[]:["record · "+pin.slice(-4),"checks passed · review clean","submitted 2026-12-10 09:00"]}),
        "wayfinder.mirror":({project,enable})=>{
          if(trial.fail) throw Error("offline");
          if(project!=="sleight") return slow({eligible:false,enabled:false,state:"off",detail:"Not an Entire-backed repository"});
          if(enable!==undefined) state.mirrors[project]=enable;
          const enabled=!!state.mirrors[project];
          return slow({eligible:true,enabled,slug:project,entireProject:"nova",state:enabled?"ok":"off",detail:enabled?"soundmap:5987503588":"Not mirrored to github.com/nova-slbn",lastRun:"2026-12-24T19:00:00Z"});
        },
        "line.onboard":({link,destinations,inside,preview,check,copyToEntire})=>{
          if(trial.fail) throw Error("offline");
          const id=link.trim().split("/").pop().replace(/\\.git$/,"");
          if(!trial.projects.find(p=>p.id===id)) trial.projects=[...trial.projects,{id,link,destinations,inside,preview,checks:check?[check]:undefined,copyToEntire,running:true,confirmed:false,updatedAt:new Date().toISOString(),steps:[]}];
          return {ok:true,message:"Setup started for "+id};
        },
        "line.test_trial_setup":({id})=>{ trial.projects=trial.projects.map(p=>p.id===id?{...p,trialCheck:{id:"check-1",state:"passed",message:"The trial opened in workshop."}}:p); return {ok:true,message:"Checking"}; },
        "line.project_confirm":({id})=>{ trial.projects=trial.projects.map(p=>p.id===id?{...p,confirmed:true}:p); return {ok:true,message:"Confirmed "+id}; },
      };
      window.trial=trial; window.opened=[];
      fonts();
      const surface={host:{id:"host"},params:{},theme:{colors:{}}};
      createRoot(document.querySelector("main")).render(
        <ScrollView style={{width:Math.min(360,innerWidth),flexGrow:0,height:"100%"}} contentContainerStyle={{padding:innerWidth<600?14:18,paddingTop:22,paddingBottom:60}}>
          <Worlds surface={surface} active openTrial={(id)=>{window.opened.push(id);document.querySelector("output").textContent="open trial · "+id}}/>
        </ScrollView>);`,
    loader: "jsx",
    resolveDir: root,
  },
  bundle: true,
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
  /^(wayfinder\/paseo\/|wayfinder\/review\/(sheet|mark|drawing|notice)|wayfinder\/evidence\/panel|wayfinder\/worlds\/(page|routes|permissions)|client\/(folio|wing|index-entry|destinations|stock|canvas|sketch|library|settings)|workshop\/client\/(line|live\.tsx|markup|look))/.test(f));
if (old.length) throw new Error("the star still loads the earlier interface: " + old.join(", "));
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8"><title>wayfinder · worlds</title>
<body style="background:#10131b;margin:0;color:#e9edff;font:16px system-ui;color-scheme:dark"><main style="display:flex;height:100dvh;flex-direction:column"></main><output style="position:fixed;bottom:4px;left:8px;font-size:12px;opacity:.7"></output><script>${outputFiles[0].text.replaceAll(/<\/script/gi, "<\\/script")}</script>`);
console.log(out, "·", Object.keys(metafile.inputs).filter((f) => !f.includes("node_modules")).length, "source files, none from the earlier interface");
