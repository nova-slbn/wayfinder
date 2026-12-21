import { defaults } from "../server/core/config.ts";
import { Blob } from "node:buffer";
// The feedback page: files and words reach the handler, and only for a candidate taking feedback.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Downloads } from "../server/core/downloads.ts";
import { Media, mediaKind } from "../server/core/media.ts";

test("feedback page saves files and hands them over", async () => {
  const data = mkdtempSync(join(tmpdir(), "assembly-feedback-"));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const downloads = new Downloads(data, "127.0.0.1", port);
  const tested = "a".repeat(40);
  let sentIntent: string | undefined;
  let sentRevision: string | undefined;
  let got: { id: string; text: string; files: string[] } | null = null;
  downloads.feedbackTitle = (id) => (id === "c1" ? { title: "A candidate", revision: "b".repeat(40) } : null);
  downloads.onFeedback = async (id, text, files, revision, _marks, _expected, intent) => { sentIntent = intent; sentRevision = revision; got = { id, text, files }; return { ok: true, message: "ok" }; };
  await downloads.start();
  try {
    assert.match(await (await fetch(downloads.feedbackUrl("c1"))).text(), /Send to the agent/);
    // Node's built-in FormData; avoid React Native's ambient overloads.
    const form = new FormData() as unknown as {
      set(name: string, value: string): void;
      append(name: string, value: Blob, filename: string): void;
    };
    form.set("intent", "observe");
    form.set("text", "bigger font");
    form.append("files", new Blob([Buffer.from("log line")]), "../run.log");
    const sent = await fetch(downloads.feedbackUrl("c1", tested), { method: "POST", body: form as unknown as NonNullable<Parameters<typeof fetch>[1]>["body"] });
    assert.equal(sent.status, 200);
    assert.equal(sentRevision, tested);
    assert.equal(sentIntent, "observe");
    assert.ok(got);
    const { id, text, files } = got as { id: string; text: string; files: string[] };
    assert.equal(id, "c1");
    assert.equal(text, "bigger font");
    assert.equal(files.length, 1);
    assert.ok(files[0].startsWith(join(data, "feedback", "c1")), "saved under the candidate's folder");
    assert.equal(readFileSync(files[0], "utf8"), "log line");
    assert.equal((await fetch(downloads.feedbackUrl("c2"))).status, 404);
    assert.equal((await fetch(`http://127.0.0.1:${port}/f/${"0".repeat(32)}/c1`)).status, 404);
    downloads.sweepFeedback([]);
    assert.equal(existsSync(files[0]), false);
  } finally {
    await downloads.stop();
  }
});

test("media kinds", () => {
  assert.equal(mediaKind("http://x/d/t/a.PNG"), "image");
  assert.equal(mediaKind("rec.mp4"), "video");
  assert.equal(mediaKind("notes.md"), "text");
  assert.equal(mediaKind("http://x/d/t/run-0a1b2c3.log?x=1"), "text");
  assert.equal(mediaKind("install.sh"), null);
});

test("a text proof is read whole when short, and by its two ends when long; a binary file is refused", () => {
  const dir = mkdtempSync(join(tmpdir(), "assembly-text-"));
  try {
    const media = new Media(dir);
    writeFileSync(join(dir, "short.log"), "one\ntwo\n");
    assert.equal(media.text(join(dir, "short.log")), "one\ntwo\n");
    const lines = Array.from({ length: 60000 }, (_, n) => `line ${n} ${"x".repeat(20)}`);
    writeFileSync(join(dir, "long.log"), lines.join("\n"));
    const shown = media.text(join(dir, "long.log"));
    assert.ok(shown.length < 700 * 1024);
    assert.ok(shown.startsWith("line 0 "));
    assert.ok(shown.endsWith(lines.at(-1)!));
    assert.match(shown, /KB in the middle are not shown here/);
    for (const line of shown.split("\n")) assert.ok(line === "" || line.startsWith("line ") || line.startsWith("[… "), line.slice(0, 40));
    writeFileSync(join(dir, "binary.txt"), Buffer.from([1, 2, 0, 3]));
    assert.throws(() => media.text(join(dir, "binary.txt")), /not text/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a host window uses loopback and submits to the same trial as the configured downloads address", async () => {
  const dir = mkdtempSync(join(tmpdir(), "assembly-host-window-"));
  const config = defaults(dir);
  config.transcribe = [process.execPath, "-e", "process.stdout.write(require('node:fs').readFileSync(process.argv[1]))"];
  const downloads = new Downloads(dir, "127.0.0.2", 20000 + Math.floor(Math.random() * 20000), config);
  const revision = "a".repeat(40);
  const received: string[] = [];
  downloads.compactTrial = () => ({ title: "Test trial", project: "test", revision, round: 1,
    lastFeedback: "", items: [], works: "Works", fails: "Fails" });
  downloads.onFeedback = async (id, text) => { received.push(id + " " + text); return { ok: true, message: "" }; };
  await downloads.start();
  try {
    const [url, again] = await Promise.all([downloads.desktopUrl("example", revision, 1), downloads.desktopUrl("example", revision, 1)]);
    assert.equal(url.href, again.href);
    assert.equal(url.hostname, "127.0.0.1");
    const publicUrl = downloads.compactUrl("example", revision, 1);
    assert.equal(url.pathname, new URL(publicUrl).pathname);
    assert.match(await (await fetch(url)).text(), /Record audio/);
    const hear = (origin: string, destination: string) => fetch(url, { method: "POST", headers: {
      origin, "content-type": "audio/webm", "x-transcribe-with": encodeURIComponent(destination) }, body: "spoken words" });
    assert.equal((await hear(new URL(publicUrl).origin, "configured host command")).status, 403);
    assert.equal((await hear(url.origin, "old destination")).status, 409);
    assert.equal(await (await hear(url.origin, "configured host command")).text(), "spoken words");
    assert.deepEqual(received, []);
    const post = (origin: string, action: string) => fetch(url, { method: "POST", headers: { origin },
      body: new URLSearchParams({ action, text: "Recorded on this page", lastFeedback: "" }), redirect: "manual" });
    assert.equal((await post(new URL(publicUrl).origin, "save")).status, 403);
    assert.equal((await post(url.origin, "save")).status, 303);
    assert.match(await (await fetch(publicUrl)).text(), /Recorded on this page/);
    assert.equal((await post(url.origin, "send")).status, 303);
    assert.deepEqual(received, ["example Recorded on this page"]);
    assert.equal((await fetch(new URL("/f/unknown", url))).status, 404);
  } finally { await downloads.stop(); rmSync(dir, { recursive: true, force: true }); }
});
