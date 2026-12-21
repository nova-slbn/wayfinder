import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { strict as assert } from "node:assert";
import { isDeepStrictEqual } from "node:util";

const [server, profile, id, mode, report, prior] = process.argv.slice(2);
const { listen, serverId } = JSON.parse(readFileSync(join(profile,"paseo.pid"),"utf8"));
assert.equal(serverId,process.env.WF_SERVER);
const { readLocalCredential } = await import(join(server,"dist/server/server/local-credential.js"));
const { DaemonClient } = await import(join(server,"../client/dist/daemon-client.js"));
const client = new DaemonClient({
  url: "ws://"+listen+"/ws", clientId: "wayfinder-transition-"+randomUUID(), clientType:"cli",
  localCredential: () => readLocalCredential(profile) ?? undefined, reconnect:{enabled:false},
  connectTimeoutMs: 5000
});
try {
  await client.connect();
  const rpc = (method,input) => client.invokePluginRpc(id,method,input);
  const listing=await rpc("line.list",{});
  assert.ok(Array.isArray(listing.cards));
  const pending=listing.cards.find(card=>card.stage==="working") ?? listing.cards.find(card=>card.stage==="ready");
  const keys=["id","stage","revision","commit","round","lastFeedbackAt","agentId","dependency","buildName","compactUrl","links","trial","nativeFrames"];
  const snapshot=JSON.parse(JSON.stringify({cards:listing.cards.map(card=>Object.fromEntries(keys.map(k=>[k,card[k]]))),decks:listing.decks,projects:listing.projects}));
  if (mode==="after") {
    const previous=JSON.parse(readFileSync(prior,"utf8"));
    assert.ok(isDeepStrictEqual(snapshot.cards,previous.cards),"Trial identity or proof links changed");
    assert.ok(isDeepStrictEqual(snapshot.decks,previous.decks),"Filed desktop versions changed");
  }
  let checks={cards:snapshot.cards.length,worlds:snapshot.projects.length,trial:pending?.id,versions:snapshot.decks.length};
  if(true){
    const journal=await rpc("wayfinder.evidence",{op:"read",id:"daily"});
    assert.equal(journal.title,"journal");
    assert.equal(journal.revision,JSON.parse(readFileSync(join(process.argv[8],"provenance.json"))).packageIdentity);
    checks.loaded=journal.revision;
    snapshot.entries=journal.entries;
    if(mode==="after")assert.deepEqual(snapshot.entries,JSON.parse(readFileSync(prior)).entries);
    if(mode==="after"){
      const receipt=await rpc("wayfinder.canvas",{action:"list",agentId:"library",operationId:randomUUID()});
      assert.equal(receipt.status,"done");
      assert.ok(Array.isArray(receipt.items));
    }
    const host=process.env.WF_DOWNLOAD_HOST;
    if (pending?.compactUrl) {
      const url=new URL(pending.compactUrl);
      assert.equal(url.hostname,host);
      assert.equal(url.port,"6769");
      const res=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(5000)}).catch(()=>{throw Error("Existing trial was unreachable");});
      assert.equal(res.status,200);
      const page=await res.text();
      assert.ok(page.includes("<html"));
      checks.proof=true;
    } else {
      const proof=pending?.links.find(link=>link.url.startsWith("http://"+host+":6769/"));
      if(proof){
        const res=await fetch(proof.url,{headers:{Range:"bytes=0-1023"},redirect:"error",signal:AbortSignal.timeout(5000)}).catch(()=>{throw Error("Existing trial artifact was unreachable");});
        assert.ok(res.ok,"Existing trial artifact response "+res.status);
        await res.body?.cancel();
        checks.proof=true;
      }
    }
  }
  writeFileSync(report,JSON.stringify({ ...snapshot,checks },null,2),{mode:0o600});
  console.log(JSON.stringify(checks));
} finally {await client.close()}
