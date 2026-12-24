// Exercise the packaged CLI and the Paseo-compiled server against one disposable profile.
import { strict as assert } from "node:assert";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  mkdirSync,
  renameSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { test } from "node:test";
const pkg = resolve(process.env.WF_PACKAGE);
const home = mkdtempSync(join(tmpdir(), "wf-private-"));
const repo = join(home, "repo"),
  data = join(home, "data");
process.env.WORKSHOP_CONFIG = join(home, "workshop.json");
process.env.PASEO_HOME = home;
process.env.HOME = home;
const save = (path, obj) => writeFileSync(path, JSON.stringify(obj));
save(process.env.WORKSHOP_CONFIG, {
  data,
  deck: join(home, "deck"),
  downloads: { host: "127.0.0.1", port: 0 },
});
save(join(home, "config.json"), { plugins: { wayfinder: { path: pkg } } });
const git = (...args) =>
  execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();
mkdirSync(repo);
git("init", "-q", "-b", "main");
writeFileSync(join(repo, "a.txt"), "repeat\nopen speaker\nrepeat\n");
git("add", "a.txt");
git(
  "-c",
  "user.name=test",
  "-c",
  "user.email=test@example.invalid",
  "commit",
  "-qm",
  "first",
);
const revision = git("rev-parse", "HEAD");
const command = (...args) =>
  spawnSync(join(pkg, "bin/wayfinder"), ["--json", ...args], {
    encoding: "utf8",
  });
function cli(...args) {
  const result = command("map", ...args);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  return JSON.parse(result.stdout).data;
}
const input = join(home, "case.json");
const source = { path: "a.txt", anchor: "open speaker", symbol: "request" };
const claim = {
  role: "work",
  label: "Open",
  method: "Open a speaker </script> $&",
  question: "Which device?",
  sources: [source],
};
const spec = {
  id: "sound",
  github: "fixture/music",
  title: "Output",
  scope: "simulated",
  revision,
  stations: { play: claim },
  routes: [],
};
save(input, spec);
const note = { kind: "friction", text: "private example" };
test("Shared CLI and Paseo records", async (t) => {
  const base = join(
    process.env.TEST_PASEO_SERVER,
    "dist/server/server/plugins",
  );
  const { compileDirectoryPlugin } = await import(base + "/compiler-build.js");
  const { evaluateBundle } = await import(base + "/bundle-evaluator.js");
  const version = JSON.parse(
    readFileSync(join(process.env.TEST_PASEO_SERVER, "package.json")),
  ).version;
  const { serverBundle } = await compileDirectoryPlugin(pkg, version);
  let api,open;
  const sent = [];
  const fixture = {
    agents: {
      ref: (id) => ({
        refresh: async () => ({ agent: { status: "idle" } }),
        send: async (text) => sent.push({ id, text }),
      }),
    },
  };
  const start = () =>
    evaluateBundle(serverBundle)({
      handle(rpc, fn) {
        if (rpc.name === "wayfinder.evidence")
          api = async (op) =>
            rpc.output.parse(await fn(op, { paseo: fixture }));
      },
      addHook(name,fn) { if(name==="agent.open.before")open=fn; },
      registerSettings: () => ({
        read: async () => ({ status: "empty" }),
        subscribe: () => () => {},
      }),
    });
  let stop = start();
  t.after(async () => {
    await stop();
  });
  assert.ok(api);
  await t.test("private app check through Paseo's packaged tool", async()=>{
    const request={agentId:"private-check",tools:[],reason:"create",env:{}};
    const {tools}=await open({request});
    const check=tools.find(tool=>tool.name==="wayfinder_check");
    const guide=tools.find(tool=>tool.name==="wayfinder_guide");
    const res=await guide.execute({medium:"React"});
    assert.match(res.text,/text\/jsx/);
    const report=await check.execute({html:readFileSync(new URL("../../runtime/fixture.html",import.meta.url),"utf8"),clicks:["#counter"],expectText:"open"});
    assert.equal(JSON.parse(report.text).ok,true,report.text);
    assert.deepEqual(sent,[]);
  });

  await t.test(
    "daily friction persists across a restart and links to a retest",
    async () => {
      const daily = cli("show", "daily");
      assert.equal(daily.basis, (await api({ op: "read", id: "daily" })).basis);
      const saved = await api({
        op: "record",
        id: "daily",
        basis: daily.basis,
        station: "maps",
        entry: note,
      });
      assert.equal(saved.entries.length, 1);
      await stop();
      stop = start();
      const first = cli("history", "daily")[0];
      cli(
        "record",
        "daily",
        "maps",
        daily.basis,
        JSON.stringify({ ...note, kind: "retested", follows: first.uid }),
      );
      const result = await api({ op: "read", id: "daily" });
      assert.equal(result.entries[1].follows, first.uid);
      assert.equal(
        result.entries[1].build,
        JSON.parse(readFileSync(join(pkg, "provenance.json"))).packageIdentity,
      );
    },
  );
  let earlier;
  if (process.env.WF_PREVIOUS_PACKAGE)
    await t.test(
      "read a journal from the previous package without rewriting its entries",
      async () => {
        const old = (...args) =>
          JSON.parse(
            execFileSync(
              join(process.env.WF_PREVIOUS_PACKAGE, "bin/wayfinder"),
              ["--json", "map", ...args],
              { encoding: "utf8" },
            ),
          ).data;
        const { basis } = old("show", "daily");
        earlier = old(
          "record",
          "daily",
          "delivery",
          basis,
          JSON.stringify({ kind: "changed", text: "An earlier observation" }),
        ).entries.at(-1);
        const journal = await api({ op: "read", id: "daily" });
        assert.notEqual(journal.basis, basis);
        assert.deepEqual(journal.entries.at(-1), earlier);
        assert.equal(
          cli("history", "daily", basis).title,
          old("show", "daily").title,
        );
      },
    );
  await t.test("The star on phone and desktop", async () => {
    const { journeys } = await import("../star/journeys.mjs");
    journeys(pkg);
  });
  await t.test(
    "A private mark stores its files separately and survives a CLI rollback",
    async () => {
      const before = cli("history", "daily");
      const png =
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+s4ioAAAAASUVORK5CYII=";
      const mark = {
        op: "record",
        id: "daily",
        station: "feedback",
        basis: cli("show", "daily").basis,
        entry: { text: "review this", kind: "friction" },
        media: [{ type: "image/png", base64: png }],
      };
      const stale = await api({ ...mark, basis: "0".repeat(64) });
      assert.equal(stale.kind, "changed");
      const invalid = await api({
        ...mark,
        media: [...mark.media, { type: "audio/webm", base64: png }],
      });
      assert.equal(invalid.kind, "unavailable");
      assert.deepEqual(cli("history", "daily"), before);
      const response = await api(mark);
      const note = cli("history", "daily").find(
        (item) => item.uid === response.recorded,
      );
      assert.equal(note.files.length, 1);
      assert.equal(readFileSync(note.files[0]).toString("base64"), png);
      if (process.env.WF_PREVIOUS_PACKAGE) {
        const previous = JSON.parse(
          execFileSync(
            join(process.env.WF_PREVIOUS_PACKAGE, "bin/wayfinder"),
            ["--json", "map", "history", "daily"],
            { encoding: "utf8" },
          ),
        ).data;
        assert.equal(
          previous.find((item) => item.uid === note.uid).text,
          mark.entry.text,
        );
      }
    },
  );
  await t.test(
    "Git anchors, edited explanations, history and offline export",
    async () => {
      const { basis } = cli("import", input, repo);
      const original = await api({ op: "read", id: "sound" });
      assert.equal(original.freshness, "current");
      assert.ok(!original.page.includes("speaker </script>"));
      assert.equal(cli("show", "sound", "play").claim.sources[0].span, "2-2");
      cli("record", "sound", "play", basis, JSON.stringify(note));
      const output = join(home, "export.html");
      cli("export", "sound", output);
      assert.ok(!readFileSync(output, "utf8").includes(note.text));
      claim.method = "Another explanation";
      save(input, spec);
      assert.notEqual(cli("import", input, repo).basis, basis);
      assert.match(
        cli("history", "sound", basis).stations.play.method,
        /speaker/,
      );
      assert.equal(
        (
          await api({
            op: "record",
            id: "sound",
            station: "play",
            basis,
            entry: note,
          })
        ).kind,
        "changed",
      );
      source.anchor = "repeat";
      save(input, spec);
      assert.equal(
        JSON.parse(command("map", "import", input, repo).stdout).error.code,
        "wayfinder-map-anchor",
      );
      source.anchor = "open speaker";
      save(input, spec);
    },
  );
  await t.test(
    "trial identity changes on the same commit without modifying delivery state",
    async () => {
      const file = join(data, "candidates", "fixture.json");
      const record = {
        id: "fixture",
        project: "audio",
        title: "sound",
        agentId: "fixture-agent",
        round: 1,
        run: 1,
        commit: revision,
        stage: "ready",
        trail: {
          binding: {
            id: "private-id",
            change: "private-change",
            commit: revision,
          },
        },
        history: [],
      };
      save(file, record);
      const { basis } = cli("import", input, repo, "fixture");
      const linked = await api({ op: "read", id: "sound" });
      assert.equal(linked.entire.id, "private-id");
      assert.ok(!linked.page.includes("private-id"));
      assert.ok(
        linked.page.includes(
          "https://github.com/fixture/music/blob/" + revision + "/a.txt#L2-L2",
        ),
      );
      save(file, { ...record, pendingFeedback: { token: "private" } });
      assert.equal(cli("show", "sound").freshness, "trial changed");
      save(file, { ...record, round: 2 });
      const before = readFileSync(file, "utf8");
      assert.equal(cli("show", "sound").freshness, "trial changed");
      assert.equal(
        (
          await api({
            op: "record",
            id: "sound",
            station: "play",
            entry: note,
            basis,
          })
        ).kind,
        "changed",
      );
      assert.equal(readFileSync(file, "utf8"), before);
      assert.notEqual(cli("import", input, repo, "fixture").basis, basis);
    },
  );
  await t.test(
    "a reviewed mark uses the plugin session and rejects reassignment",
    async () => {
      const file = join(data, "candidates", "fixture.json");
      const c = JSON.parse(readFileSync(file));
      const { basis, destination: target } = await api({
        op: "read",
        id: "daily",
        trial: "fixture",
      });
      const mark = {
        op: "record",
        id: "daily",
        basis,
        station: "delivery",
        entry: note,
        send: { target, intent: "observe" },
      };
      save(file, { ...c, agentId: "other" });
      assert.equal((await api(mark)).kind, "changed");
      save(file, c);
      assert.equal((await api(mark)).delivery, "sent");
      assert.equal((await api(mark)).kind, "changed");
      assert.equal(sent.length, 1);
      assert.equal(sent[0].id, c.agentId);
      assert.ok(sent[0].text.includes(note.text));
      assert.equal(cli("show", "sound").freshness, "trial changed");
      cli("import", input, repo, "fixture");
    },
  );
  await t.test(
    "dirty, different and unavailable checkouts stay distinct",
    async () => {
      writeFileSync(join(repo, "a.txt"), "new");
      assert.equal(cli("show", "sound").freshness, "dirty");
      git(
        "-c",
        "user.name=test",
        "-c",
        "user.email=test@example.invalid",
        "commit",
        "-am",
        "second",
        "-q",
      );
      assert.equal(cli("show", "sound").freshness, "different revision");
      renameSync(repo, repo + "-offline");
      assert.equal(cli("show", "sound").freshness, "unknown");
    },
  );
});
