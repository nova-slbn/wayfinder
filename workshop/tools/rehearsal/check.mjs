// Exercise the bundled Line screen inside the shipping sandbox, with no owner data.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {liveDocument} from "../../client/live-document.ts";
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || "playwright-core");
const browser=await chromium.launch({executablePath:process.env.CHROMIUM});
const sandbox=mkdtempSync(join(tmpdir(),"assembly-browser-"));
const wrapper=join(sandbox,"line.html");
try {
  writeFileSync(wrapper,liveDocument(readFileSync("dist/compact-window/line.html","utf8")));
  for (const width of [360, 599, 600, 1000]) {
    const touch=width<600;
    const page=await browser.newPage({viewport:{width,height:850},hasTouch:touch,reducedMotion:touch?"reduce":"no-preference"});
    page.setDefaultTimeout(5000);
    page.on("pageerror",error=>console.error(error));
    await page.goto(pathToFileURL(wrapper).href);
    const app=page.frameLocator('iframe[title="Running trial app"]');
    const field=name=>app.getByLabel(name,{exact:true}).first();
    const press=async name=>touch?field(name).tap():field(name).press("Enter");
    await press("Add a project");
    const link=field("Repository link to put on the line");
    await link.fill("https://github.com/example/notes");
    await app.getByRole("checkbox").first().click();
    await field("Destination Entire project").fill("original");
    await link.fill("https://github.com/example/other");
    assert.equal(await field("Destination Entire project").count(),0);
    await press("Set up project");
    await press("Trials");
    await press("Fails");
    await field("Note on item 1").fill("Missing date");
    await press("Review 1 marked of 2");
    const note=field("Feedback for revision acb0401");
    await note.fill("Preserve timezone");
    // Saved marks: two from this round can be chosen together; the one from round 1 is never offered.
    const sendLabel=n=>n?`Send feedback with ${n} saved mark${n>1?"s":""}`:"Send feedback";
    const sends=async n=>{
      await field(sendLabel(n)).waitFor();
      for(const other of [0,1,2].filter(m=>m!==n)) assert.equal(await field(sendLabel(other)).count(),0);
    };
    const [early,late]=["10:15:02","10:16:40"].map(time=>`saved mark · ${time} UTC`);
    const offered=()=>app.getByLabel(/^(Include|Remove) saved mark · /);
    await sends(0);
    assert.equal(await offered().count(),2);
    assert.equal(await app.getByLabel(/saved mark · 09:58:11 UTC/).count(),0);
    await press("Include "+early);
    await field("Remove "+early).waitFor();
    await sends(1);
    await press("Include "+late);
    await sends(2);
    await press("Remove "+early);
    await field("Include "+early).waitFor();
    assert.equal(await field("Remove "+late).count(),1);
    await sends(1);
    await press("Remove "+late);
    await sends(0);
    await press("Include "+early);
    await field("Remove "+early).waitFor();
    await press("Include "+late);
    await sends(2);
    await press("Saved builds");
    await press("Use two");
    await press("Projects");
    await press("Trials");
    assert.equal(await field("Note on item 1").inputValue(),"Missing date");
    assert.equal(await note.inputValue(),"Preserve timezone");
    await sends(2);
    assert.equal(await field("Remove "+early).count(),1);
    assert.equal(await field("Remove "+late).count(),1);
    await press(sendLabel(2));
    await app.getByText(/practice-delivery/).waitFor();
    const attach=await app.getByRole("button",{name:"Attach files"}).boundingBox();
    const mic=app.getByRole("button",{name:"Record audio"});
    const record=await mic.count()?await mic.boundingBox():null;
    if(record) assert.ok(attach && (record.y >= attach.y+attach.height || record.x >= attach.x+attach.width+8));
    assert.equal(await note.inputValue(),"Preserve timezone");
    // A failed delivery keeps the selection; the retry sends both marks in one batch.
    await sends(2);
    if (width === 599) {
      await press("Remove "+early);
      await press(sendLabel(1));
      await app.getByText(/1 saved mark went with it: 10:16:40 UTC\./).waitFor();
    } else {
      await press(sendLabel(2));
      await app.getByText(/2 saved marks went with it: 10:15:02 UTC, 10:16:40 UTC\./).waitFor();
    }
    // Round 3 begins: round 2 marks are archived, nothing is offered or still selected.
    await field("General feedback").waitFor();
    assert.equal(await app.getByText(/Saved feedback draft|Unsent feedback/).count(),0);
    await press("General feedback");
    await field(sendLabel(0)).waitFor();
    assert.equal(await offered().count(),0);
    assert.equal(await app.getByLabel(/^Send feedback with /).count(),0);
    await press("Evidence");
    await app.getByText(/Your feedback in round 2: Preserve timezone.*Missing date/).waitFor();
    await app.getByText(/Reopening after power loss/).first().waitFor();
    await note.fill("Compare power loss later");
    await press("Keep text for later");
    await app.getByText("Kept in Later.").waitFor();
    await press("Later");
    await app.getByText("Compare power loss later",{exact:true}).waitFor();
    await press("Trials");
    assert.equal(await note.inputValue(),"");
    await press("Understand this");
    await note.fill("Where is it saved?");
    await press("Send to chat");
    await app.getByText("Sent to sample chat.").waitFor();
    await press("Feedback history");
    await app.getByText(/Next submission · acb0401 · round 3/).waitFor();
    await app.getByText(/Understand this · acb0401 · round 3/).waitFor();
    await press("Accept change");
    await press("Cancel");
    await press("Reject");
    await press("Confirm reject");
    await press("Decided candidates");
    await app.getByText("Rejected",{exact:true}).waitFor();
    await page.close();
  }
} finally {await browser.close();rmSync(sandbox,{recursive:true,force:true})}
