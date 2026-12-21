import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFileSync,truncateSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {chromium} from "playwright-core";

// Called only from the disposable daemon harness. The page can request
// one synthetic clip, never a path, agent identifier or arbitrary RPC.
export async function transport(client, path, pagePath, chrome) {
  execFileSync("ffmpeg",["-y","-loglevel","error","-f","lavfi","-i",
    "testsrc2=size=320x180:rate=12","-t","53","-c:v","libx264",path]);
  truncateSync(path,14*1024*1024);
  const source=readFileSync(path);
  const browser=await chromium.launch({executablePath:chrome});
  try {
    for (const mobile of [false,true]) {
      const p=await browser.newPage({isMobile:mobile,hasTouch:mobile,
        viewport:mobile?{width:390,height:800}:{width:1120,height:800}});
      let calls=0;
      await p.exposeFunction("testClip",async()=>{
        const result=await client.invokePluginRpc("wayfinder","wayfinder.load_video",{agentId:"isolated-media",path});
        assert.ok(source.equals(Buffer.from(result.dataUrl.split(",")[1],"base64")));
        calls++;
        return result;
      });
      await p.goto(pathToFileURL(pagePath).href+"#media");
      const press=async name=>{
        const b=p.getByRole("button",{name,exact:true}).first();
        await (mobile?b.tap():b.click());
      };
      for (const seek of [45,4]) {
        await press("preview video");
        await p.waitForFunction(()=>document.querySelector("video")?.readyState>=1);
        await press("1.5×");
        const v=p.locator("video");
        assert.equal(await v.evaluate(v=>v.playbackRate),1.5);
        await v.evaluate(async (v,t)=>{v.currentTime=t;await v.play()},seek);
        await p.waitForFunction(t=>document.querySelector("video").currentTime>t+0.3,seek);
        await v.evaluate(v=>v.requestFullscreen());
        await p.evaluate(()=>document.exitFullscreen());
        await press("close video");
      }
      assert.equal(calls,2);
      await p.close();
      console.log("H.264 daemon playback passed",mobile?"touch emulation":"desktop");
    }
  } finally {await browser.close()}
}
