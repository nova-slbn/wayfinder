import { scripts } from "../runtime/build.mjs";
const runtime=await scripts();
import { build } from "esbuild";
import { dailyRoute } from "./evidence/daily.mjs";
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import {homedir} from "node:os";
import { dirname, join, relative, resolve } from "node:path";

const [destination = "dist/wayfinder"] = process.argv.slice(2);
const project = resolve(import.meta.dirname, "..");
const output = resolve(destination);
const git = (cwd, args) => execFileSync("git", ["-C", cwd, ...args]);
const workshopRevision = git(project, ["rev-parse", "HEAD:workshop"]).toString().trim();
const conversationRevision = git(project, ["rev-parse", "HEAD"]).toString().trim();
const cleanConversation = !git(project, ["status", "--porcelain", "--untracked-files=normal"]).length;
const packageIdentity = `${conversationRevision}:${workshopRevision}`;
await mkdir(dirname(output), { recursive: true });
const stage = await mkdtemp(join(dirname(output), ".wayfinder-"));
try {
  await build({entryPoints:["runtime/check.mjs"],platform:"node",format:"esm",bundle:true,minify:true,define:runtime,outfile:join(stage,"runtime/check.mjs")});
  await cp(join(project,"node_modules/playwright-core"),join(stage,"runtime/playwright-core"),{recursive:true});
  for (const name of ["react","react-dom","scheduler","sucrase","parse5","acorn"]) {
    await cp(join(project,"node_modules",name,"LICENSE"),join(stage,"runtime",name+"-LICENSE"));
  }
  const delivery = join(stage, "delivery");
  await mkdir(delivery);
  const archive = join(stage, "delivery.tar");
  git(project, ["archive", "--output=" + archive, "HEAD:workshop", "paseo-plugin.json", "package.json",
    "index.client.tsx", "server", "client", "shared", "cli", "bin", "deck", "tools"]);
  execFileSync("tar", ["-xf", archive, "-C", delivery]);
  await rm(archive);
  // Owner-specific paths belong to the private installation, never the source snapshot.
  for(const file of ["catalog.json","commands.json"]){
    const path=join(delivery,"deck/tools",file);
    const entries=JSON.parse(await readFile(path,"utf8"));
    for(const entry of Object.values(entries)){
      if(entry.project?.startsWith("~/"))entry.project=join(homedir(),entry.project.slice(2));
    }
    await writeFile(path,JSON.stringify(entries,null,2)+"\n");
  }
  for (const name of ["assets", "LICENSE", "NOTICE"]) await cp(join(project, name), join(stage, name), { recursive: true });
  for (const ext of ["svg", "png"]) {
    await cp(join(project, "wayfinder", "logo." + ext), join(stage, "assets", "icon." + ext));
  }
  await mkdir(join(stage, "examples"));
  await cp(join(project,"wayfinder/evidence/sleight.json"),join(stage,"examples/sleight.json"));
  await writeFile(join(stage, "examples", "sleeve-movement.html"),
    (await readFile(join(project, "wayfinder", "sleeves.html"), "utf8")) +
    (await readFile(join(project, "wayfinder", "movement.html"), "utf8")));
  await mkdir(join(stage, "bin"));
  const importsFrom = "./" + relative(project,delivery).split("\\").join("/");
  const cliGuardSetup = `
    import { setCommandGuard } from ${JSON.stringify(importsFrom+"/server/core/run.ts")};
    import { setOnboardGuard } from ${JSON.stringify(importsFrom+"/server/core/onboard.ts")};
    import { loadConfig as loadWorkshopConfig } from ${JSON.stringify(importsFrom+"/server/core/config.ts")};
    import { guard as policyGuard, blocked as policyBlocked, denied as policyDenied } from "./wayfinder/worlds/policy";
    let policyData;
    setCommandGuard((command, cmdArgs, cwd) => policyGuard(policyData ??= loadWorkshopConfig().data, command, cmdArgs, cwd) ? policyBlocked : null);
    setOnboardGuard((id, kind, scopes) => policyDenied(loadWorkshopConfig().data, id, kind, scopes) ? policyBlocked : null);
  `;
  const content = await readFile(join(delivery, "bin", "wayfinder"), "utf8");
  await writeFile(join(stage, "bin", "wayfinder"), content
    .replace('$here/cli/wayfinder.ts', '$here/delivery/runtime/cli/wayfinder.mjs'), { mode: 0o755 });
  // The archived route stays reproducible without access to the source checkouts.
  const route = JSON.parse(await readFile(join(project,"wayfinder/map/archive.json"),"utf8"));
  const sample = { ...route, id:"wayfinder", title:"wayfinder · delivery", scope:"Historical delivery rehearsal",
    revision:route.stations.start.sources[0].revision };
  const atlasImports = `
    import { handleMark } from "./wayfinder/evidence/delivery";
    import { Atlas } from "./wayfinder/evidence/store";
    import { loadConfig as profile } from ${JSON.stringify(importsFrom+"/server/core/config.ts")};
    const buildId=${JSON.stringify(packageIdentity)};
    const example=${JSON.stringify([await dailyRoute(project,conversationRevision),sample])};
  `;
  await build({
    stdin: { contents: atlasImports + cliGuardSetup + `
      import { Store } from ${JSON.stringify(importsFrom+"/server/core/store.ts")};
      import { launch, browserLine } from ${JSON.stringify(importsFrom+"/cli/commands.ts")};
      import { capabilities as sketch } from "./shared/runtime";
      import { capabilities } from ${JSON.stringify(importsFrom+"/cli/contract.ts")};
      import { Downloads } from ${JSON.stringify(importsFrom+"/server/core/downloads.ts")};
      import { permits } from ${JSON.stringify(importsFrom+"/shared/destinations.ts")};
      import {openTrial,usage,deskUsage} from "./wayfinder/browser/serve.mjs";
      import {resolve} from "node:path";
      import { main, help } from "./wayfinder/evidence/cli";
      import { defaultMirrorPaths, listMirrors, mirrorStatus, runMirrorSync, setMirror } from "./wayfinder/worlds/mirror";
      const mirrorUsage = "  wayfinder mirror [list|enable ID|disable ID|sync [ID]]   manage private github.com/nova-slbn mirrors for Entire repos";
      const args=process.argv.slice(2);
      const json=args[0]==="--json" || args.at(-1)==="--json";
      if(json) args.splice(args[0]==="--json"?0:-1,1);
      if(["open","trial","desk"].includes(args[0])){
        const root=resolve(import.meta.dirname,"../../..");
        const config=profile(undefined,resolve(root,"delivery"));
        const {data}=config;
        let downloads;
        const published=url=>(downloads??=new Downloads(data,config.downloads.host,config.downloads.port,config)).fileOf(url);
        const store=new Store(data);
        await openTrial({command:args[0],line:()=>browserLine(config,store),data,store,root,published,permits,atlas:new Atlas(data,store,example,buildId)},args.slice(1),json);
      } else if(args[0]==="map"){
        const {data}=profile();
        await main(new Atlas(data,new Store(data),example,buildId),args.slice(1),json);
      } else if(args[0]==="mirror"){
        const root=resolve(import.meta.dirname,"../../..");
        const config=profile(undefined,resolve(root,"delivery"));
        const paths=defaultMirrorPaths(undefined,resolve(root,"delivery/tools/mirror.sh"));
        const store=new Store(config.data);
        const sub=args[1]??"list";
        const target=args[2];
        const findCheckout=id=>{
          const roots=[...new Set(store.list().filter(t=>t.project===id).map(t=>t.checkout))];
          return roots.length===1?roots[0]:resolve(config.onboard.clones,id);
        };
        if(["help","--help","-h"].includes(sub)){
          if(json) console.log(JSON.stringify({ok:true,command:"mirror",data:{usage:mirrorUsage}}));
          else console.log(mirrorUsage);
        } else if(sub==="list"){
          const mirrors=listMirrors(paths);
          if(json) console.log(JSON.stringify({ok:true,command:"mirror",data:{mirrors}}));
          else if(!mirrors.length) console.log("No repositories are opted into GitHub mirroring.");
          else for(const m of mirrors) console.log(m.slug.padEnd(26)+"  ["+m.state.padEnd(7)+"]  "+m.entireProject.padEnd(10)+"  "+m.detail);
        } else if(sub==="enable"||sub==="disable"){
          if(!target){ console.error("mirror "+sub+" needs a repository id"); process.exitCode=1; }
          else {
            const st=await setMirror(target,findCheckout(target),sub==="enable",{syncNow:sub==="enable",bootstrap:true,paths});
            if(json) console.log(JSON.stringify({ok:sub==="enable"?st.enabled:!st.enabled,command:"mirror",data:st}));
            else console.log(target+": "+(st.enabled?"mirrored ("+st.state+": "+st.detail+")":st.detail));
            if((sub==="enable"&&!st.enabled)||st.state==="error") process.exitCode=1;
          }
        } else if(sub==="sync"){
          const res=await runMirrorSync(target,true,paths);
          if(json) console.log(JSON.stringify({ok:res.ok,command:"mirror",data:res}));
          else if(res.output) console.log(res.output);
          if(!res.ok) process.exitCode=1;
        } else {
          const st=mirrorStatus(sub,findCheckout(sub),paths);
          if(json) console.log(JSON.stringify({ok:true,command:"mirror",data:st}));
          else console.log(sub+": "+(st.enabled?st.state+" · "+st.detail:st.detail));
        }
      } else {
        capabilities.commands.author.push("map","open","desk","trial","mirror");capabilities.trial=deskUsage;
        capabilities.sketch=sketch; capabilities.open=usage;
        capabilities.map=help; capabilities.mirror=mirrorUsage;
        if(!json && (!args.length||["help","--help","-h"].includes(args[0])))console.log(deskUsage+"\\n"+usage+"\\n"+help+"\\n"+mirrorUsage);
        launch("wayfinder");
      }`,Target:`, resolveDir:project, loader:"ts" },
    bundle:true,format:"esm",platform:"node",target:"node22",loader:{".html":"text"},
    outfile:join(delivery,"runtime/cli/wayfinder.mjs")
  });
  const fonts = await readFile(join(project, "wayfinder/review/fonts.css"), "utf8");
  const {offlinePolicy}=await import(join(delivery,"shared/offline-policy.ts"));
  const browser=join(stage,"browser"),adapter=join(project,"wayfinder/browser/host.jsx");
  await mkdir(browser);
  const logo = await readFile(join(stage, "assets/icon.svg"), "base64");
  const page = await readFile(join(project, "wayfinder/browser/index.html"), "utf8");
  await writeFile(join(browser, "index.html"), page
    .replaceAll("../logo.svg", "data:image/svg+xml;base64," + logo)
    .replace("/* fonts */", () => fonts));
  // The star names workshop contracts by their checkout path. A release reads
  // the same files from the pinned archive, with its wording applied.
  const pinned = { name: "pinned-workshop", setup(b) {
    b.onResolve({ filter: /^(\.\.\/)+workshop\// }, args =>
      args.importer.startsWith(join(project, "wayfinder", "star")) || args.importer.startsWith(join(project, "wayfinder", "browser"))
        ? { path: join(delivery, args.path.replace(/^(\.\.\/)+workshop\//, "")) } : undefined);
  } };
  await cp(join(project,"wayfinder/browser/window.py"),join(browser,"window.py"));
  for(const entry of ["app","desk"]) {
  const host=entry==="app"?adapter:join(project,"wayfinder/browser/desktop-host.jsx");
  const app = await readFile(join(project, "wayfinder/browser/"+entry+".jsx"), "utf8");
  const browserPrefix = `import { setRuntimePrefix } from "../../workshop/client/live-document.ts";\nimport { runtimePrefix } from "../../shared/runtime";\nsetRuntimePrefix(runtimePrefix);\n`;
  await build({stdin:{contents:browserPrefix+app,resolveDir:join(project,"wayfinder/browser"),loader:"jsx"},loader:{".svg":"text",".html":"text"},jsx:"automatic",nodePaths:[join(project,"node_modules")],absWorkingDir:project,bundle:true,minify:true,platform:"browser",plugins:[pinned],
    outfile:join(browser,entry+".js"),define:{...runtime,WAYFINDER_FONTS:JSON.stringify(fonts),EXAMPLES:"{}",FIXTURES:"{}",OFFLINE_POLICY:JSON.stringify(offlinePolicy),"process.env.NODE_ENV":'"production"'},
    alias:{"react-native":"react-native-web","@getpaseo/plugin/client/react-native":host,"@getpaseo/plugin/client/ui":host,"@getpaseo/plugin/client":host,"@getpaseo/plugin":host}});
  }
  for (const side of ["client", "server"]) {
    const conversation = side === "client" ? "index.client.tsx" : "index.server.ts";
    const extension = side === "client" ? "tsx" : "ts";
    const core = "./" + relative(project, delivery).split("\\").join("/");
    const imports = side === "client" ? `
      import { registerStar } from "./wayfinder/star/client.tsx";
      import { setRuntimePrefix } from ${JSON.stringify(core + "/client/live-document.ts")};
      import { runtimePrefix } from "./shared/runtime";
      setRuntimePrefix(runtimePrefix);
      export default function contribute(context) {
        const closeConversation = conversation(context);
        const closeStar = registerStar(context);
        return () => { closeStar(); closeConversation(); };
      }` : `
      import { contributeServer } from ${JSON.stringify(core + "/server/paseo.ts")};
      import { setCommandGuard } from ${JSON.stringify(core + "/server/core/run.ts")};
      import { setOnboardGuard } from ${JSON.stringify(core + "/server/core/onboard.ts")};
      import { identifyPackage, packagePath } from "./server/data-source.ts";
      ${atlasImports}
      import { reviewRpc } from "./wayfinder/star/review-contract";
      import { reviews } from "./wayfinder/browser/reviews.mjs";
      import { evidenceRpc } from "./wayfinder/evidence/rpc";
      import {resolve} from "node:path";
      import { policy, guard as policyGuard, blocked as policyBlocked, denied as policyDenied } from "./wayfinder/worlds/policy";
      import { focus,projectTarget,fingerprint } from "./wayfinder/worlds/focus";
      import { defaultMirrorPaths, mirrorStatus, runMirrorSync, setMirror } from "./wayfinder/worlds/mirror";
      import { worldsRpc,focusRpc,routesRpc,policyRpc,createMapRpc,recordRpc,correctionRpc,mirrorRpc } from "./wayfinder/worlds/rpc";
      import { guardedHistory,routes,record,workshopRecords } from "./wayfinder/worlds/store";
      import { registerLookup } from "./wayfinder/paseo/lookup.ts";
      export default function contribute(context) {
        identifyPackage(${JSON.stringify(packageIdentity)});
        let worldSettings;
        let policyData;
        setCommandGuard((command, cmdArgs, cwd) => policyGuard(policyData ??= profile(undefined, packagePath("delivery")).data, command, cmdArgs, cwd) ? policyBlocked : null);
        setOnboardGuard((id, kind, scopes) => policyDenied(profile(undefined, packagePath("delivery")).data, id, kind, scopes) ? policyBlocked : null);
        const closeDelivery = contributeServer(context, {
          packagedRepo: packagePath("delivery"),
          filterRecords: workshopRecords,
          exposeStore: (store,lineFor,currentVersion) => {
            context.handle(reviewRpc, async input=>reviews({data:profile(undefined,packagePath("delivery")).data},input));
            context.handle(recordRpc, async input=>record(store.list(),input,currentVersion));
            registerLookup(context, store);
            const atlas=new Atlas(profile(undefined,packagePath("delivery")).data,store,example,buildId);
            const worldRoot=project=>{
              const config=profile(undefined,packagePath("delivery"));
              const roots=[...new Set(store.list().filter(t=>t.project===project).map(t=>t.checkout))];
              return roots.length>1?undefined:roots[0]??resolve(config.onboard.clones,project);
            };
            const worldContext=async project=>{
              const root=worldRoot(project)
              const stored=await atlas.load(project).catch(()=>undefined);
              const map=stored&&stored.map.id!=="daily"&&(!stored.map.target||store.get(stored.map.target.id)?.project===project)
              const workspace=await projectTarget(project,root,map?{revision:stored.map.revision,basis:stored.basis}:undefined)
              return {map:!!map,workspace,review:map?{basis:stored.basis,scope:stored.map.scope,editable:!!stored.root,stations:Object.entries(stored.map.stations).map(([id,s])=>({id,label:s.label,method:s.method}))}:undefined}
            };
            context.handle(correctionRpc,async ({project,basis,finding,apply})=>{
              const {review}=await worldContext(project)
              if(!review||review.basis!==basis)return {done:false}
              return {done:await atlas.correct(project,basis,finding,apply)}
            })
            context.handle(createMapRpc,async ({project})=>{
              const root=worldRoot(project)
              if(!root)return {created:false}
              return atlas.createWorld(project,root).then(()=>({created:true}),()=>({created:false}))
            });
            context.handle(policyRpc, async input=>{
              return policy(profile(undefined,packagePath("delivery")).data,input,worldRoot(input.project));
            });
            context.handle(mirrorRpc, async input=>{
              const paths=defaultMirrorPaths(undefined,packagePath("delivery/tools/mirror.sh"));
              const root=worldRoot(input.project);
              if(input.enable!==undefined) return setMirror(input.project,root,input.enable,{syncNow:true,bootstrap:true,paths});
              if(input.sync){
                const current=mirrorStatus(input.project,root,paths);
                if(current.enabled&&current.slug) await runMirrorSync(current.slug,true,paths);
              }
              return mirrorStatus(input.project,root,paths);
            });
            context.handle(routesRpc, async input=>routes(profile(undefined,packagePath("delivery")).data,input));
            context.handle(focusRpc, (input,ctx)=>focus(profile(undefined,packagePath("delivery")).data,async()=>{
              const {workspace}=await worldContext(input.project);
              return workspace?[workspace,...store.list()]:store.list()
            },ctx.paseo,input,async()=>{
              const state=await worldSettings.read();
              if(state.status!=="ready") throw Error("settings");
              return [state.values.repairProvider,state.values.repairModel].filter(Boolean).join("/");
            }));
            context.handle(worldsRpc, async (input,ctx) => {
              const {map,workspace,review}=await worldContext(input.project)
              const page=await guardedHistory(profile(undefined,packagePath("delivery")).data,store,input,map,ctx.paseo,lineFor(ctx.paseo))
              return {...page,review,workspace:workspace?{pin:fingerprint(workspace),revision:workspace.commit}:undefined}
            });
            context.handle(evidenceRpc, (input,ctx) => handleMark(store,atlas,input,()=>lineFor(ctx.paseo)).catch(()=>({kind:"unavailable"})));
          },
        });
        const closeConversation = conversation(context, settings=>{worldSettings=settings});
        return async () => { closeConversation(); await closeDelivery(); };
      }`;
    await build({
      plugins: [pinned],
      define: { ...(side==="client"?{...runtime,WAYFINDER_FONTS:JSON.stringify(fonts)}:{}), WAYFINDER_PACKAGE: "true", WAYFINDER_STAR:JSON.stringify("data:image/svg+xml;base64,"+logo) },
      stdin: { contents: `import conversation from "./${conversation}";\n${imports}`,
        sourcefile: `wayfinder.${extension}`, resolveDir: project, loader: extension },
      bundle: true,
      packages: "external",
      format: "esm",
      // Workshop files in a release staging folder cannot inherit the checkout tsconfig.
      jsx: "automatic",
      tsconfigRaw: {compilerOptions:{jsx:"react-jsx"}},
      platform: side === "client" ? "browser" : "node",
      loader: { ".html": "text", ".svg": "text" },
      outfile: join(stage, `index.${side}.ts`),
    });
  }
  const clientSource=await readFile(join(stage,"index.client.ts"),"utf8");
  // The host compiles the client itself and supplies only these modules. Anything else
  // (react-dom, for one) would stop the plugin from loading in the daemon.
  const supplied=new Set(["@getpaseo/plugin","@getpaseo/plugin/client","@getpaseo/plugin/client/react-native","@getpaseo/plugin/client/ui","react","react/jsx-runtime","react-native","zod"]);
  const foreign=[...new Set([...clientSource.matchAll(/^import[^"\n]*from "([^./][^"]*)";?$/gm)].map(m=>m[1]))].filter(name=>!supplied.has(name));
  if(foreign.length)throw Error("client-imports-unsupplied:"+foreign.join(","));
  if(!clientSource.includes('from "react/jsx-runtime"') || /\/\* @__PURE__ \*\/ React\.createElement\(/.test(clientSource))throw Error("workshop-jsx-runtime");
  for (const [file, data] of Object.entries({
    "paseo-plugin.json": {
      id: "wayfinder", name: "wayfinder",
      icon: "assets/icon.png",
      description: "Explore sketches and maps, keep a journal and review trials in the workshop.",
      requirements: { paseo: ">=0.20.2" },
    },
    "package.json": {
      name: "wayfinder", version: JSON.parse(await readFile(join(project,"package.json"),"utf8")).version, private: true, type: "module",
      bin: { wayfinder: "bin/wayfinder" },
      engines: { node: ">=22.18.0" },
    },
    "provenance.json": { packageIdentity, sourceTree:git(project,["rev-parse","HEAD^{tree}"]).toString().trim(), conversation: { revision: conversationRevision, clean: cleanConversation }, workshop: { revision: workshopRevision } },
  })) await writeFile(join(stage, file), JSON.stringify(data, null, 2) + "\n");
  for (const file of ["README.md", "OVERVIEW.md", "TRANSITION.md", "DISTRIBUTION.md","IMPLEMENTATION.md","MAPS.md"]) await cp(join(project, "wayfinder", "operator", file), join(stage, file));
  await rename(stage, output);
} finally {
  await rm(stage, { recursive: true, force: true });
}
