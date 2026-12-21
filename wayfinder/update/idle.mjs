import {readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
const store = process.argv[2];
const active = new Set(["submitted","checking","reviewing","building","accepting"]);
const candidates=readdirSync(join(store,"candidates")).filter(n=>n.endsWith(".json")).map(n=>JSON.parse(readFileSync(join(store,"candidates",n),"utf8")));
const blockers=candidates.filter(c=>active.has(c.stage)||c.pendingFeedback);
const jobs=readdirSync(join(store,"queue")).filter(n=>n.endsWith(".json"));
if(blockers.length || jobs.length){
  for(const c of blockers)console.log(c.id,c.stage,c.pendingFeedback?"outstanding receipt":"");
  console.log(jobs.length,"queued");
  process.exitCode=20;
}
