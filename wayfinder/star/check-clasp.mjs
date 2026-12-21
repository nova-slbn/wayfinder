// Verify the actual self-contained comparison in Chromium, with networking off.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const pageUrl = pathToFileURL(resolve(process.argv[2])).href;
const shots = resolve(process.argv[3]);
mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const errors = [];
const start = async (width, height, reducedMotion) => {
  const page = await browser.newPage({ viewport: { width, height }, offline: true, reducedMotion });
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(pageUrl);
  await page.getByTestId("spiral-core").waitFor();
  await page.evaluate(() => document.fonts.ready);
  return page;
};
const phase = page => page.locator("canvas[data-phase]").evaluate(canvas => Number(canvas.dataset.phase));
const waitPhase = (page, expected) => page.waitForFunction(value =>
  Number(document.querySelector("canvas[data-phase]").dataset.phase) === value, expected);

try {
  for (const width of [320,390,930,1360]) {
    const p=await start(width,width<500?844:900,"reduce");
    p.setDefaultTimeout(3500);
    const id=name=>p.getByTestId("star-"+name);
    const drag=async(name,x,y)=>{
      const r=await id(name).boundingBox();
      await p.mouse.move(r.x+r.width/2,r.y+r.height/2);
      await p.mouse.down();
      await p.mouse.move(r.x+r.width/2+x,r.y+r.height/2+y,{steps:5});
      await p.mouse.up();
    };
    const labels=await p.locator("textPath").evaluateAll(nodes=>nodes.map(n=>{
      const a=n.closest('[role=button]').getBoundingClientRect(),r=n.getBoundingClientRect();
      return [n.textContent,Math.round(Math.min(r.left-a.left,a.right-r.right,r.top-a.top,a.bottom-r.bottom))];
    }));
    assert.equal(labels.length,10);
    assert.ok(labels.every(([text,margin])=>text && margin>=0));
    await p.getByTestId("spiral-core").click();
    await waitPhase(p,1);
    if(width>=930){
      await drag("all",-55,0);
      assert.equal(await p.locator('[data-testid^=star-point-][aria-expanded=true]').count(),5);
      await p.screenshot({path:resolve(shots,"all-"+width+".png")});
      await id("all").press("Enter");
      assert.equal(await p.locator('[data-testid^=star-point-][aria-expanded=true]').count(),1);
    }
    await drag("settings",0,width<930?50:-50);
    assert.equal(await id("settings-sheet").count(),0);
    await drag("settings",0,width<930?-50:50);
    await id("settings-sheet").waitFor();
    const model=p.getByLabel("Model",{exact:true});
    await model.fill("example");
    const pending=p.locator("[data-glyph=pending]");
    await pending.waitFor();
    await model.fill("");
    assert.equal(await pending.count(),0);
    await model.fill("example");
    await p.evaluate(()=>{window.trial.settings={refuse:true}});
    await p.getByRole("button",{name:"save new sessions"}).click();
    await pending.waitFor();
    await p.evaluate(()=>{window.trial.settings.refuse=false});
    await p.getByRole("button",{name:"save new sessions"}).click();
    await p.locator(".wayfinder-save[data-glyph=saved]").waitFor();
    await p.screenshot({path:resolve(shots,"settings-"+width+".png")});
    await id("settings").press("Enter");
    await drag("fold",0,width<930?-44:44);
    await waitPhase(p,0);
    await p.close();
  }
  const q=await start(1280,850,"reduce");
  q.setDefaultTimeout(3700);
  const verb=name=>q.getByRole("button",{name,exact:true}).first();
  const shot=name=>q.screenshot({path:resolve(shots,name+".png")});
  await q.getByTestId("star-point-maps").click();
  await q.getByRole("button",{name:/^sleight · changing the output/}).click();
  await verb("Look for players").click();
  await verb("show explanation").click();
  await verb("hide explanation").waitFor();
  await shot("maps");
  await verb("hide explanation").click();
  await verb("show explanation").waitFor();
  await q.getByTestId("star-fold").click();
  await q.getByTestId("star-point-journal").click();
  await verb("new entry").click();
  await verb("conversation").click();
  await q.getByLabel("Private entry").fill("Look again tomorrow.");
  await q.locator("[data-glyph=pending]").waitFor();
  await verb("save privately").click();
  await q.locator(".wayfinder-save[data-glyph=saved]").waitFor();
  await shot("journal");
  await q.getByTestId("star-fold").click();
  await q.getByTestId("star-point-sketches").click();
  await verb("versions").click();
  await verb("edit copy").click();
  await q.getByLabel("sketch source").fill("<h1>new</h1>");
  await q.locator("[data-glyph=changes]").waitFor();
  await shot("sketches");
  await verb("try as B").click();
  assert.equal(await q.locator("[data-glyph=changes]").count(),0);
  await q.getByTestId("star-fold").click();
  await q.getByTestId("star-point-workshop").click();
  await verb("worlds").click();
  await q.getByRole("button",{name:/^sleight, /}).click();
  const find=q.getByLabel("Find trials");
  await find.fill("missing");
  await q.waitForTimeout(180);
  assert.ok(await q.locator(".query-beam").first().evaluate(n=>n.clientWidth>50));
  await shot("query");
  await verb("search").click();
  await q.getByLabel("No trials match this listing").waitFor();
  await find.fill("last");
  await find.press("Enter");
  await q.getByLabel("No trials match this listing").waitFor({state:"detached"});
  await q.close();
  const page = await start(1280, 850, "reduce");
  await page.evaluate(() => {
    window.trial.librarySeed = [{
      id: "b".repeat(64), kind: "technique", title: "Soft landing",
      sample: "Ease the final frame.", revision: "9be21c04aa10ffee", source: "s2",
    }];
  });
  await page.getByTestId("star-point-library").click();
  await page.getByRole("button", { name: "edit", exact: true }).click();
  await page.getByLabel("entry text").fill("Ease the last two frames.");
  await page.getByLabel("not saved").first().waitFor();
  await page.evaluate(() => { window.trial.canvasAnswer = { actions: ["edit"], status: "failed" }; });
  await page.getByRole("button", { name: "save changes", exact: true }).click();
  await page.waitForFunction(() => window.canvasCalls.some(call => call.action === "edit"));
  assert.equal(await page.locator("[data-glyph=saved]").count(), 0);
  assert.equal(await page.getByLabel("entry text").inputValue(), "Ease the last two frames.");
  await page.evaluate(() => { delete window.trial.canvasAnswer; });
  await page.getByRole("button", { name: "save changes", exact: true }).click();
  await page.getByText("Saved changes", { exact: true }).waitFor();
  assert.equal(await page.locator("[data-glyph=saved]").count(), 1);
  assert.equal(await page.getByLabel("entry text").count(), 0);
  console.log("glyphs · failed save retains the draft; confirmed save shows the check");
  await page.keyboard.press("Escape");
  await waitPhase(page, 0);
  await page.getByTestId("star-point-workshop").click();
  await page.getByRole("button", { name: "mark on the proof", exact: true }).click();
  const proof = page.getByLabel("Mark up the trial proof");
  await proof.waitFor();
  await page.getByRole("button", { name: "draw tool", exact: true }).click();
  const box = await proof.boundingBox();
  await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.65, box.y + box.height * 0.5, { steps: 8 });
  await page.mouse.up();
  await page.waitForFunction(() => window.trial.saved?.draft.marks.length === 1);
  const undo = page.getByRole("button", { name: "undo last mark", exact: true });
  assert.equal(await undo.locator("svg path").count(), 1);
  await undo.focus();
  await undo.press("Enter");
  await page.waitForFunction(() => window.trial.saved?.draft.marks.length === 0);
  assert.deepEqual(errors, []);
  console.log("glyphs · keyboard undo removes the most recent proof mark");
} finally {
  await browser.close();
}
