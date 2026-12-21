// Only invoked by the private, loopback-only daemon fixture. The enclosing
// PID namespace reaps both the detached CLI server and Qt even on failure.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { chromium } from "playwright-core";

export async function checkDesk({home, paseo, listen, pkg}) {
  const [runtime, out, launcher = join(pkg,"bin/wayfinder")] = process.argv.slice(5);
  assert.equal(process.pid, 1);
  const run = async (args, env = {}) => (await promisify(execFile)(launcher, args, {
    env: {...process.env, ...env}, timeout: 25000
  })).stdout;
  const json = (path, data) => writeFileSync(path, JSON.stringify(data));
  json(join(paseo,"paseo.pid"), {listen, serverId:"fixture"});
  mkdirSync(join(home,".local/share/wayfinder"), {recursive:true});
  symlinkSync(runtime, join(home,".local/share/wayfinder/desktop"));
  mkdirSync(join(home,".config/wayfinder"), {recursive:true});
  json(join(home,".config/wayfinder/review.json"), {file:join(home,"review.json")});
  json(join(home,"review.json"), {snapshot:{fixture:"a"},sent:{},last:{date:"2026-01-01",skills:1,cases:0,waiting:0}});
  mkdirSync(out, {recursive:true});
  for (const command of ["capabilities","list"]) {
    const result = JSON.parse(await run(["--json",command]));
    assert.equal(result.ok,true);
    if (command === "capabilities") assert.ok(result.data.sketch.jsx);
    else assert.equal(result.data.candidates.length,0);
    console.log(command, "passed");
  }
  const help = await run(["help"]);
  for (const word of ["worlds","workshop","map","stations","journal","gallery","synthesis","sketches","trial","memos","versions","reports","memories","departure"])
    assert.ok(new RegExp("\\b" + word + "\\b", "i").test(help), word);
  assert.match(help, /wayfinder projects +the worlds/);
  assert.ok(Array.isArray(JSON.parse(await run(["--json","projects"])).data.projects));
  for (const reviews of [false,true]) {
    const port = reviews ? 26501 : 26500;
    const result = await run(reviews ? ["desk","--reviews"] : ["desk"], {
      QT_QPA_PLATFORM:"offscreen", QTWEBENGINE_REMOTE_DEBUGGING:String(port),
      QTWEBENGINE_CHROMIUM_FLAGS:"--disable-gpu --disable-dev-shm-usage",
      QTWEBENGINE_DISABLE_SANDBOX:"1"
    });
    assert.match(result,/Opened wayfinder/);
    const browser = await chromium.connectOverCDP("http://127.0.0.1:"+port, {noDefaults:true});
    try {
      const page = browser.contexts()[0].pages()[0];
      page.setDefaultTimeout(12000);
      const id = name => page.getByTestId(name);
      const phase = value => page.locator('canvas[data-phase="'+value+'"]').waitFor();
      const shot = name => page.screenshot({path:join(out,name+".png")});
      assert.equal(await page.evaluate(()=>window.wayfinderDesktop),true);
      if (reviews) {
        await phase(1);
        await page.getByText(/2026-01-01 · 1 skills/).waitFor();
        await shot("reviews");
        await page.getByRole("button",{name:"journal entries"}).click();
        await page.getByRole("button",{name:"skill reviews"}).waitFor();
      } else {
        await phase(0);
        assert.equal(await page.locator("textPath").count(),10);
        for (const point of ["sketches","workshop","library","journal","maps"]) {
          const tag = id("star-point-" + point);
          assert.equal(await tag.locator("textPath").first().textContent(),point);
          assert.ok((await tag.getAttribute("aria-label")).startsWith(point + ","));
        }
        await shot("desk");
        await id("spiral-core").press("Enter");
        await phase(1);
        await id("star-leaf-workshop").waitFor();
        for (const name of ["trials","memos","versions","worlds","add a world"])
          await page.getByRole("button",{name,exact:true}).waitFor();
        await id("star-settings").click();
        await id("star-settings-sheet").waitFor();
        await page.keyboard.press("Escape");
        await id("star-settings-sheet").waitFor({state:"detached"});
        await shot("workshop");
        // Standalone Qt supplies its own theme. The mock Paseo host can hide
        // a missing one, leaving every sketch blank in the actual desk.
        await page.keyboard.press("Escape");
        await phase(0);
        await id("star-point-sketches").click();
        await page.locator('iframe[data-testid="wayfinder-star-sketch"]').first().waitFor();
        const verb = name => page.getByRole("button",{name,exact:true});
        for (let i=0; i<3 && !(await verb("draw").isVisible()); i++) {
          const more = page.getByRole("button",{name:/^more, /});
          if (!await more.isVisible()) break;
          await more.click();
        }
        await verb("draw").click();
        const dialog = page.getByRole("dialog",{name:"drawing"});
        await dialog.locator("canvas[data-ready=true]").waitFor();
        await dialog.getByRole("button",{name:"cancel drawing"}).click();
        await verb("attach files").waitFor();
        await verb("close mark").click();
      }
      await page.keyboard.press("Escape");
      await phase(0);
      await id("spiral-core").waitFor();
      console.log(reviews ? "reviews" : "desk", "Qt return passed");
    } finally {
      const page = browser.contexts()[0]?.pages()[0];
      if (page) {
        const url = new URL(page.url());
        await fetch(new URL("/session",url), {method:"POST",headers:{
          Origin:url.origin, Authorization:"Bearer "+url.hash.slice(1), "Content-Type":"application/json"
        },body:JSON.stringify({op:"end"})});
      }
      await browser.close();
    }
  }
}
