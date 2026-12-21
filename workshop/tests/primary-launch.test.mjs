// Exercise the card RPC and the launch RPC together. Only the OS window launch is intercepted.
import assert from "node:assert/strict";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Store } from "../server/core/store.ts";

let hasPluginSdk = true;
try { import.meta.resolve("@getpaseo/plugin/server"); } catch { hasPluginSdk = false; }
test("preview and native launch RPCs keep their destinations on preview-only and dual-target cards", {skip: !hasPluginSdk}, async t => {
  const { contributeServer } = await import("../server/paseo.ts");
  const dir = mkdtempSync(join(tmpdir(), "assembly-primary-launch-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const cfg = join(dir, "config.json");
  writeFileSync(cfg, JSON.stringify({data:dir, repo:dir, deck:join(dir, "deck"), downloads:{host:"127.0.0.1", port}}));
  const oldConfig = process.env.ASSEMBLY_CONFIG, oldPath = process.env.PATH;
  process.env.ASSEMBLY_CONFIG = cfg;
  process.env.PATH = dir + ":" + oldPath;
  t.after(() => {
    if (oldConfig === undefined) delete process.env.ASSEMBLY_CONFIG; else process.env.ASSEMBLY_CONFIG = oldConfig;
    process.env.PATH = oldPath;
  });
  writeFileSync(join(dir, "google-chrome-stable"), "#!/bin/sh\nexit 1\n", {mode:0o700});
  writeFileSync(join(dir, "systemd-run"), '#!/bin/sh\nfor arg do case "$arg" in --app=*) printf "%s" "${arg#--app=}" > "$0.url"; exit 0;; esac; done\nexit 0\n', {mode:0o700});
  const handlers = new Map();
  const stop = contributeServer({addHook(){}, handle(contract, fn){handlers.set(contract.name, fn);}});
  t.after(stop);
  const call = (name, input) => handlers.get(name)(input, {paseo:{}});
  await call("line.list", {}); // start reconciliation with an empty store
  const id = "example-review", revision = "a".repeat(40), round = 9;
  const key = "b".repeat(32);
  const url = `http://127.0.0.1:${port}/d/${key}/example.html`;
  mkdirSync(join(dir, "downloads", key));
  writeFileSync(join(dir, "downloads", key, "example.html"), "<button>Try sample</button>");
  const store = new Store(dir);
  const saved = store.save({id, revision, round, commit:revision, project:"example", branch:"review", base:"main",
    title:"Test the example", summary:"Try the app", checkout:dir, worktree:dir, agentId:"fixture", remote:"local",
    stage:"ready", event:{code:"ready"}, history:[], createdAt:new Date().toISOString(),
    trial:{form:"looks", declared:true, inside:true, with:[], items:[{title:"Test the app",expect:"A button appears",
      proof:"project:preview",proofUrl:url}]}});
  let card;
  for (let i=0; i<20; i++) {
    card = (await call("line.list", {})).cards[0];
    if (card.compactUrl) break;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  const kept = await call("line.act", {id, revision, expected:{round,lastFeedback:""}, action:"keep", text:"Check the other device"});
  assert.equal(kept.ok, true);
  const [note] = await call("line.later", {});
  assert.equal(note.revision, revision);
  assert.deepEqual(await call("line.later", {dismiss:note.key}), []);
  assert.deepEqual(await call("line.feedback_history", {id}), []);
  assert.ok(card.gaps.length);
  assert.equal(card.launchable, false); // legacy clients only use this flag for a native launch
  assert.ok(card.compactUrl);
  assert.equal(card.trial.items[0].proof.live, true);
  assert.equal((await call("line.launch", {id, revision})).ok, false);
  assert.equal((await call("line.compact_window", {id, revision, round:8})).ok, false);
  const result = await call("line.compact_window", {id, revision, round});
  assert.equal(result.message, "Compact window opened on the host.");
  const page = await fetch(readFileSync(join(dir,"systemd-run.url"),"utf8"));
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Test the example/);
  store.save({...saved, build:{kind:"artifact", tree:dir, launch:["native-app"], commit:revision}});
  const dual = (await call("line.list", {})).cards[0];
  assert.ok(dual.launchable && dual.compactUrl);
  assert.equal((await call("line.compact_window", {id, revision, round})).message, result.message);
  assert.equal((await call("line.launch", {id, revision, round:8})).ok, false);
  assert.equal((await call("line.launch", {id, revision, round})).message, "Started on this machine: native-app");
  assert.equal((await call("line.launch", {id, revision})).message, "Started on this machine: native-app");
  const build = {kind:"artifact", tree:dir, launch:["native-app"], commit:revision,
    links:[{label:"Package",url:"https://example.invalid/test.apk",open:false}]};
  for (const requested of [["assembly","android"], ["android"], ["host"]]) {
    const edited = {...saved, build, trial:{...saved.trial, destinations:{defaults:["assembly"], requested}}};
    store.move(edited, "submitted", "submitted");
    const event = store.get(id).history.at(-1);
    assert.deepEqual(event.submission, {revision, round, destinations:edited.trial.destinations});
    store.move(edited, "ready", "ready");
    const card = (await call("line.list", {})).cards[0];
    assert.deepEqual(card.unavailableDestinations, requested.filter(d => d === "android"));
    assert.equal(!!card.compactUrl, requested.includes("assembly"));
    assert.equal(!!card.trial.items[0].proof?.live, requested.includes("assembly"));
    assert.equal(card.launchable, requested.includes("host"));
    assert.equal(card.links[0].url, build.links[0].url);
    assert.equal((await call("line.compact_window", {id,revision,round})).ok, requested.includes("assembly"));
    assert.equal((await call("line.launch", {id,revision,round})).ok, requested.includes("host"));
  }
  // Native-only reviews use the same signed round page even without a web proof.
  const { nativeMarksDir } = await import("../server/core/native-marks.ts");
  const native = { ...saved, build: {kind:"artifact", tree:dir, launch:["native-app"], commit:revision},
    trial: {...saved.trial, nativeMarks:"qt", inside:undefined, destinations:{defaults:["host"], requested:["host"]},
      items:[{title:"Review the native app",expect:"Save a pin"}]} };
  store.save(native);
  const markedCard = (await call("line.list", {})).cards[0];
  assert.equal(markedCard.compactUrl, undefined);
  assert.ok(markedCard.marksUrl);
  const pressOpen = () => call("line.launch", {id, revision, round});
  const invoked = join(dir, "host-invoked");
  writeFileSync(join(dir, "systemd-run"), `#!/bin/sh
touch "${invoked}"
while [ "$1" != -- ]; do shift; done
shift
exec "$@"
`, {mode:0o700});
  const absent = await pressOpen();
  assert.equal(absent.ok, false);
  assert.match(absent.message, /native-marks-required$/);
  assert.equal(existsSync(invoked), false, "missing hook must never start the desktop command");

  mkdirSync(join(dir, "tools/native"), {recursive:true});
  copyFileSync(new URL("../tools/native/qt_marks.py", import.meta.url), join(dir, "tools/native/qt_marks.py"));
  writeFileSync(join(dir, "native-app"), `#!/bin/sh
[ "$ASSEMBLY_NATIVE_MARKS" = none ] && exit 0
[ "$ASSEMBLY_MARKS_REVISION" = "${revision}" ] && [ "$ASSEMBLY_MARKS_ROUND" = "${round}" ] || exit 1
[ -f "$ASSEMBLY_QT_MARKS_HOOK" ] || exit 1
touch "$ASSEMBLY_MARKS_ATTEMPT/ready"
`, {mode:0o700});
  assert.equal((await pressOpen()).ok, true);
  writeFileSync(join(dir, "native-app"), "#!/bin/sh\nexit 0\n", {mode:0o700});
  writeFileSync(join(dir, "systemctl"), "#!/bin/sh\nexit 3\n", {mode:0o700});
  assert.equal((await pressOpen()).ok, false, "a prior launch receipt cannot satisfy a new attempt");
  store.save({...native, trial:{...native.trial, nativeMarks:"none"}});
  writeFileSync(join(dir, "native-app"), '#!/bin/sh\n[ "$ASSEMBLY_NATIVE_MARKS" = none ]\n', {mode:0o700});
  assert.equal((await pressOpen()).ok, true, "explicit opt-out launches normally");
  store.save(native);
  const marks = nativeMarksDir(dir, id, revision, round);
  const keyName = "20261210-121500-000-aabbccdd";
  writeFileSync(join(marks, keyName + ".json"), JSON.stringify({note:"Align the download count"}));
  writeFileSync(join(marks, keyName + "-marked.png"), "test-image");
  const view = await fetch(markedCard.marksUrl);
  assert.equal(view.status, 200);
  assert.match(await view.text(), /Align the download count/);
  store.save({...native,round:round+1});
  assert.equal((await fetch(markedCard.marksUrl)).status, 409);
  const nextCard = (await call("line.list", {})).cards[0];
  assert.doesNotMatch(await (await fetch(nextCard.marksUrl)).text(), /Align the download count/);
});
