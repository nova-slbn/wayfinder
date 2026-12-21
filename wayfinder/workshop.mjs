// Wording, policy guards and host bindings for the pinned assembly archive. The star draws
// the workshop itself, so nothing here touches the archive's own screens. Never rewrite records,
// agent messages, IDs, RPCs or the standalone assembly checkout. Fail on drift.
import { readFile } from "node:fs/promises";
import { join, relative } from "node:path";

const policyModule = JSON.stringify(join(import.meta.dirname,"worlds/policy.ts"));
const labels = {
  "server/core/run.ts": [
    ['import { spawn } from "node:child_process";', `import { spawn } from "node:child_process";
     import {guard,blocked} from ${policyModule};
     import {loadConfig} from "./config.ts";
     let policyData;`],
    ['const keep = options.keep ?? 20000;', `if(guard(policyData ??= loadConfig().data,command,args,options.cwd))return {code:126,out:blocked,timedOut:false};
    const keep = options.keep ?? 20000;`]
  ],
  "server/core/onboard.ts": [
    ['const existing = this.read(target.id);',`if(denied(this.config.data,target.id,copyToEntire?undefined:githubRepository(link)?"GitHub":"Entire",["read","sync","push","review"]))return blocked;
     const existing = this.read(target.id);`],
    ['export class Onboard {',`import {denied,blocked} from ${policyModule}; export class Onboard {`]
  ],
  "client/live-document.ts": [
    ['import snapshotLibrary from',`import {runtimePrefix} from ${JSON.stringify(join(import.meta.dirname,"../shared/runtime.ts"))};
    import snapshotLibrary from`],
    ['prelude + html.replace', 'prelude + runtimePrefix(html) + html.replace']
  ],
  "shared/destinations.ts": [['"In assembly"', '"In workshop"']],
  "shared/notice.ts": [["its Line card", "its workshop card"]],
  "server/core/line.ts": [
    ["private busy = new Map<string, Promise<unknown>>();",`private busy = new Map<string, Promise<unknown>>();
    async worldLease(id:string,run:number){
      const release=this.store.lock(id)
      if(!release)return null
      try{
        const lease=await claimLock(this.pipelineLock(id,run))
        if(!lease){release();return null}
        return async()=>{try{await lease.close()}finally{release()}}
      }catch(e){release();throw e}
    }
    worldBusy(id:string){return this.busy.has(id)||this.running.has(id)||this.removing.has(id)}`],
    ['import { landedGitHubChange, mergeGitHubChange }',`import {guard,blocked} from ${policyModule};
    import { landedGitHubChange, mergeGitHubChange }`],
    ['state = await gitState(top, project.base);',`if(guard(this.config.data,"git",["-C",top,"fetch"])||guard(this.config.data,"git",["-C",top,"push"]))return {ok:false,message:blocked};
     state = await gitState(top, project.base);`],
    ['private async accept(candidate: Candidate): Promise<Outcome> {',`private async accept(candidate: Candidate): Promise<Outcome> {
      if(guard(this.config.data,"git",["-C",candidate.checkout,"push","origin","HEAD:refs/heads/"+candidate.base])||
        guard(this.config.data,"git",["-C",candidate.checkout,"fetch"])||
        guard(this.config.data,"git",["-C",candidate.checkout,"merge"]))return {ok:false,message:blocked};`],
    // Recheck the reviewed recipient and proof under the same decision lock.
    [
      "if (expected && (!candidate || candidate.commit",
      `if (expected && (!candidate ||
      (expected.valid && (!expected.valid() || candidate.stage !== "ready" ||
        candidate.agentId !== expected.agentId || candidate.run !== expected.run ||
        candidate.project !== expected.project)) || candidate.commit`,
    ],
    ["Later holds one text note", "Each memo holds one text note"],
    ["Kept in Later.", "Saved to memos."],
    ["the Line card", "the workshop card", 2],
  ],
  "server/core/downloads.ts": [
    ["The Line card shows", "The workshop card shows"],
    ["Look at the Line screen in Paseo.", "Open workshop in Paseo."],
  ],
  "server/paseo.ts": [
    ["import { enqueue, takeJobs }",`import { workshopRecords } from ${JSON.stringify(join(import.meta.dirname,"worlds/store.ts"))};
    import { enqueue, takeJobs }`],
    ["const records = store.list().sort(", "const records = (await workshopRecords(config.data,store,paseo,active,input.candidate)).sort("],
    [
      "options?.exposeStore?.(store);",
      "options?.exposeStore?.(store, paseo => lineFor(paseo), command => deck.current(command));",
    ],
    [
      "The line is not running yet; open the Line screen in Paseo once and try again.",
      "I could not send feedback. The delivery worker has not started.\\n\\nOpen workshop in Paseo and try again.\\n\\nwayfinder-worker-inactive",
    ],
  ],
  "cli/commands.ts": [
    [
      "function newLine(withDownloads: boolean)",
      `export function browserLine(profile,records){
      config=profile; store=records;
      return newLine(false);
    }
    function newLine(withDownloads: boolean)`,
    ],
    ["the owner's delivery line (same candidates as the Line screen in Paseo)", "the workshop (same trials as in Paseo)"],
    ["in this worktree to the line", "in this worktree to the workshop"],
    ["run the line, or only the build", "retry the full submission, or only the build"],
    ["committed project trial in the assembly viewer", "committed trial for this world in the workshop viewer"],
    ["put a repository on the line", "add a world to the workshop"],
    ["the repositories set up so far", "the worlds set up so far"],
  ],
};

export function workshop(root) {
  const seen = new Set();
  return {
    plugin: {
      name: "wayfinder-workshop",
      setup(builder) {
        builder.onLoad({ filter: /\.tsx?$/ }, async ({ path }) => {
          const file = relative(root, path).replaceAll("\\", "/");
          if (!Object.hasOwn(labels, file)) return;
          let contents = await readFile(path, "utf8");
          for (const [before, after, count = 1] of labels[file]) {
            const parts = contents.split(before);
            if (parts.length !== count + 1)
              throw Error(
                "Check workshop wording in " + file + " for " + before,
              );
            contents = parts.join(after);
          }
          seen.add(file);
          return { contents, loader: file.endsWith(".tsx") ? "tsx" : "ts" };
        });
      },
    },
    verify() {
      for (const file of Object.keys(labels))
        if (!seen.has(file)) throw Error("Unused workshop labels in " + file);
    },
  };
}
