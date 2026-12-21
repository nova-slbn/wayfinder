// A self-contained example opened on the desktop by assembly's existing artifact launcher.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { loadConfig } from "../../server/core/config.ts";
import { transcriptionDestination } from "../../server/core/transcribe.ts";
import { compactTranscription } from "../../server/core/compact-transcription.ts";
import { escapeHtml } from "../../server/core/markup.ts";
import { compactHtml } from "../../server/core/compact.ts";
import { compactBrowser, compactCommand } from "../../server/core/compact-window.ts";

const output = join(process.cwd(), "dist", "compact-window");
const sampleFile = join(output, "index.html");
const scopeFile = join(output, "mode");

const counter = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{background:#edf1ed;color:#23372e;font:18px system-ui;padding:1rem}button{font:inherit;font-weight:600;color:#295441;background:none;border:0;padding:0;min-height:44px;cursor:pointer}</style>
<h2>Practice log sample</h2><p aria-live="polite">0 sets recorded</p><button>Record a set</button>
<script>let count=0;document.querySelector("button").onclick=()=>{count++;document.querySelector("p").dataset.count=count;document.querySelector("p").textContent=count+(count===1?" set":" sets")+" recorded"}</script></html>`;

function build() {
  mkdirSync(output, { recursive: true });
  writeFileSync(join(output, "practice.html"), counter);
  const trial = {
    project: "assembly sample", title: "Workout counter", revision: process.env.ASSEMBLY_COMMIT ?? "sample",
    round: 1, works: "Works", fails: "Fails", lastFeedback: "",
    items: [{ title: "Record a set", expect: "The counter increases each time you record a set.",
      proofPath: "data:text/html;base64," + Buffer.from(counter).toString("base64") }],
  };
  const page = compactHtml(trial, { text: "", marks: [] }, "Sample feedback stays here. Use the Line card for feedback you want the agent to receive.");
  // Only sample drafts use local browser storage. Live drafts still use the revision-bound server.
  const sample = `<script>
const sampleForm=document.querySelector("form");
sampleForm.querySelector('[value=send]').textContent='Finish sample';
const savedDB=new Promise((resolve,reject)=>{
  const request=indexedDB.open("assembly-compact-sample",1);
  request.onupgradeneeded=()=>request.result.createObjectStore("drafts");
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
});
const key=location.pathname+"@"+document.querySelector('header small').textContent;
async function draftAction(mode,withStore) {
  const db=await savedDB;
  return new Promise((resolve,reject)=>{
    const tx=db.transaction("drafts",mode),request=withStore(tx.objectStore("drafts"));
    tx.oncomplete=()=>resolve(request.result);tx.onabort=()=>reject(tx.error);
  });
}
const sampleError="The browser could not save this draft. Your feedback stays in this window.\\n\\nKeep this window open to finish the sample.\\n\\ncompact-sample-storage";
const sampleStatus=sampleForm.querySelector('[role=status]');
window.compactDraftReady=draftAction('readonly',s=>s.get(key)).then(draft=>{
  if(draft)for(const [name,value] of Object.entries(draft))sampleForm.elements[name].value=value;
}).catch(()=>{sampleStatus.textContent=sampleError});
sampleForm.onsubmit=async e=>{
  e.preventDefault();
  try {
    if(e.submitter.value==='save') {
      await draftAction('readwrite',s=>s.put(Object.fromEntries(new FormData(sampleForm)),key));
      sampleStatus.textContent='Sample draft saved. Reopen this trial from the Line card to resume.';
    } else {
      const data=JSON.parse(sampleForm.elements.media.value);
      await draftAction('readwrite',s=>s.delete(key));
      sampleStatus.textContent='Browser-only receipt · '+[sampleForm.elements.text.value,sampleForm.elements.mark1.value,sampleForm.elements.note1.value,...data.pins.map(p=>'Pin '+p.id+' · '+p.note),...data.files.map(f=>f.target+' · '+f.name)].filter(Boolean).join(' · ');
      e.submitter.disabled=true;
    }
  } catch {sampleStatus.textContent=sampleError;}
};
</script>`;
  writeFileSync(sampleFile, page.replace("</html>", sample+"</html>"));
  writeFileSync(join(output,"trial.txt"),"Open the host build from this card. Select Record audio in the compact window and allow the browser to use the microphone.\n");
}

switch(process.argv[2]) {
  case "prepare": {
    compactBrowser();
    const mode = process.env.ASSEMBLY_MODE;
    if (mode !== "trial" && mode !== "accepted") throw new Error("Missing assembly mode");
    writeFileSync(scopeFile, mode);
    break;
  }
  case "open": {
    const mode = readFileSync(scopeFile, "utf8");
    if (mode !== "trial" && mode !== "accepted") throw new Error("Invalid assembly mode");
    const config=loadConfig();
    // A stable loopback origin keeps the sample's IndexedDB drafts across launches.
    const addressFile=join(output,mode+"-address.json");
    const saved=existsSync(addressFile)?JSON.parse(readFileSync(addressFile,"utf8")):null;
    const path="/sample/"+(saved?.token ?? randomBytes(24).toString("hex"));
    const server=createServer(async(req,res)=>{
      const origin="http://127.0.0.1:"+server.address().port;
      res.setHeader("Referrer-Policy","no-referrer");
      res.setHeader("Cache-Control","no-store");
      if(req.url!==path || req.headers.host!==new URL(origin).host)return res.writeHead(404).end();
      try {
        if(req.method==="GET"){
          const destination=escapeHtml(transcriptionDestination(config) ?? "");
          const page=readFileSync(sampleFile,"utf8").replace('data-destination=""',()=>`data-destination="${destination}"`);
          return res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"}).end(page);
        }
        if(req.method!=="POST" || req.headers.origin!==origin)return res.writeHead(403).end();
        await compactTranscription(config,req,res);
      } catch { if(!res.headersSent)res.writeHead(500);res.end(); }
    });
    await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(saved?.port ?? 0,"127.0.0.1",resolve)});
    const port=server.address().port;
    if(!saved)writeFileSync(addressFile,JSON.stringify({port,token:path.slice(8)}),{mode:0o600});
    const [command,...args] = compactCommand(new URL(path,"http://127.0.0.1:"+port),join(output, mode+"-browser"));
    const child=spawn(command,args,{stdio:"inherit"});
    child.on("error",error=>{console.error(error.message);server.close();process.exitCode=1});
    child.on("exit",code=>{server.close();process.exitCode=code??1});
    break;
  }
  default: build();
}
