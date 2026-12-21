// Build the canvas and mark strip against the mock host: a real star, set
// away from the window's corner, with a synthetic work on its floor.
// node wayfinder/star/canvas-preview.mjs [out.html]   Nothing is sent or stored.
// ?agent=1 gives the strip a conversation; ?trial=1 names a trial as the subject.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { build } from "esbuild";
const root = resolve(import.meta.dirname, "../..");
const out = resolve(process.argv[2] ?? "dist/star/canvas.html");
const { outputFiles, metafile } = await build({
  stdin: {
    contents: `
      import React from "react";
      import {createRoot} from "react-dom/client";
      import {View,Text} from "react-native";
      import {CanvasActions} from "./wayfinder/star/canvas.tsx";
      import {MarkActions} from "./wayfinder/star/marks.tsx";
      import {offerPicture} from "./wayfinder/star/marks-pictures.ts";
      import {Star} from "./wayfinder/star/shell.tsx";
      import {fonts,ink,type} from "./wayfinder/star/ink.ts";
      import {request} from "./wayfinder/evidence/contract.ts";
      import {trial} from "./trial/host.jsx";
      const asked=new URLSearchParams(location.search);
      const agentId=asked.get("agent")?"fixture":undefined;
      const revision="4c89f0305d1a"+"0".repeat(28);
      const destination={id:"sample-case",project:"sleight",agentId:"fixture",revision,round:2,run:0,lastFeedback:""};
      window.trial=trial;
      window.evidenceCalls=[];
      // A synthetic journal. Every request is checked against the real contract.
      trial.evidence=async(input)=>{
        request.parse(input);
        window.evidenceCalls.push(input);
        const basis="b".repeat(64);
        const map={kind:"map",id:"daily",title:"daily",basis,freshness:"",revision:"",page:"",labels:{},entries:[]};
        if(input.op==="read")return {...map,destination:input.trial===destination.id?destination:undefined};
        if(input.op!=="record")return {kind:"unavailable"};
        if(trial.evidenceLost)throw Error("offline");
        if(trial.evidenceChanged)return {kind:"changed"};
        const uid=crypto.randomUUID();
        return {...map,recorded:uid,delivery:input.send?(trial.delivery??"sent"):undefined,entries:[{uid,...input.entry,
          files:(input.media??[]).map((m,i)=>"take-"+(i+1)+"."+m.type.split("/")[1]),build:"",station:input.station,basis,at:"",label:"",revision:""}]};
      };
      // A view that can hand over a picture of itself, as a sketch on the floor would.
      if(asked.get("pictures")!=="0")offerPicture({name:"board",take:async()=>{
        const c=document.createElement("canvas");c.width=640;c.height=360;const g=c.getContext("2d");
        g.fillStyle="#0f151b";g.fillRect(0,0,640,360);g.fillStyle="#e9edff";g.font="28px serif";g.fillText("Board",40,70);
        g.fillStyle="#9fd0b4";g.fillRect(40,120,180,60);g.fillRect(260,200,180,60);
        return c.toDataURL("image/png")}});
      const subject={title:"Board",source:"<title>Board</title><button>Move</button>",kind:"app",scope:JSON.stringify(["host",agentId])};
      function Page(){
        fonts();
        const [open,setOpen]=React.useState(["sketches"]);
        const surface={host:{id:"host"},params:{}};
        const work={key:"board",title:"board",facts:"app · synthetic",
          body:<View testID="work" style={{flex:1,backgroundColor:"#0f151b",padding:24}}>
            <Text style={{...type.name,fontSize:26,color:"#e9edff"}}>Board</Text>
            <View style={{width:"30%",height:"18%",marginTop:"8%",backgroundColor:"#9fd0b4"}}/>
            <View style={{width:"30%",height:"18%",marginTop:"4%",marginLeft:"38%",backgroundColor:"#9fd0b4"}}/>
          </View>,
          actions:<View testID="strip" style={{flex:1,flexDirection:"row",alignItems:"center",justifyContent:"space-between",paddingHorizontal:4}}>
            <CanvasActions surface={surface} agentId={agentId} subject={subject}/>
            <MarkActions surface={surface} agentId={agentId} project={asked.get("trial")?"sleight":undefined}
              subject={asked.get("trial")?"sample-case · "+revision+" · round 2":"Board"}/>
          </View>};
        const leaf=<Text style={{...type.act,fontSize:14,color:ink.leaf.quiet}}>A synthetic sketch, to try the canvas and the mark on.</Text>;
        const none={fact:""};
        // The star does not begin at the window's corner, as it does not in the host.
        const inset=innerWidth<700?{left:0,top:18}:{left:44,top:26};
        return <View style={{position:"absolute",right:0,bottom:0,...inset}}>
          <Star open={open} onOpen={setOpen} destinations={{sketches:{fact:"1 on the floor",work,leaf},workshop:none,library:none,journal:none,maps:none}}/>
        </View>}
      createRoot(document.querySelector("main")).render(<Page/>);`,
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
if (old.length) throw new Error("the strip still loads the earlier interface: " + old.join(", "));
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8"><title>wayfinder · canvas and marks</title>
<body style="background:#10131b;margin:0;color:#e9edff;font:16px system-ui;color-scheme:dark"><main style="display:flex;height:100dvh;flex-direction:column"></main><textarea id="draft" aria-label="conversation draft" style="position:fixed;top:4px;right:8px;width:220px;height:40px;background:transparent;color:#93a0b8;border:0;font-size:11px"></textarea><output style="position:fixed;bottom:4px;left:8px;font-size:12px;opacity:.7"></output><script>${outputFiles[0].text.replaceAll(/<\/script/gi, "<\\/script")}</script>`);
console.log(out, "·", Object.keys(metafile.inputs).filter((f) => !f.includes("node_modules")).length, "source files, none from the earlier interface");
