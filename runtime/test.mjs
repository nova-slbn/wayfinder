import { build } from "esbuild";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync } from "node:fs";
import assert from "node:assert/strict";
const path = mkdtempSync(tmpdir() + "/wf-check-") + "/check.mjs";
await build({
  entryPoints: ["server/check-tool.ts"],
  platform: "node",
  bundle: true,
  format: "esm",
  outfile: path,
  banner: {
    js: "import {createRequire} from 'node:module';const require=createRequire(import.meta.url);",
  },
});
const { runCheck } = await import(path);
const run = (request) => runCheck(request, resolve(process.argv[2], "runtime"));
const react =
  '<div id="root"></div><script type="text/jsx">import {useState} from "react";import {createRoot} from "react-dom/client";function App(){const [x,set]=useState(false);return <button id="change" onClick={()=>set(!x)}>{x?"open":"closed"}</button>}createRoot(document.getElementById("root")).render(<App/>)</script>';
for (const [html, clicks, expectText, expected] of [
  [react, ["#change"], "open", true],
  [react, ["#change", "#change"], "closed", true],
  [
    '<div id="root"></div><script>ReactDOM.createRoot(document.querySelector("#root")).render(React.createElement("b",null,"ready"))</script>',
    [],
    "ready",
    true,
  ],
  [
    "<b>plain</b><script>if(window.React)throw Error()</script>",
    [],
    "plain",
    true,
  ],
  ["<button>disabled</button>", ["button"], "enabled", false],
  [
    "<p>loaded</p><script>missingLibrary.render()</script>",
    [],
    undefined,
    false,
  ],
  [
    '<script src="https://example.invalid/a.js"></script>',
    [],
    undefined,
    false,
  ],
  [
    '<script type="text/jsx">import m from "unavailable";m()</script>',
    [],
    undefined,
    false,
  ],
  ["<script>const x=<div/></script>", [], undefined, false],
  [
    '<p id="out">waiting</p><iframe sandbox="allow-scripts" srcdoc="<script>parent.postMessage(7,\'*\')</script>"></iframe><script>onmessage=e=>{if(e.source===document.querySelector("iframe").contentWindow&&e.data===7)out.textContent="connected"}</script>',
    [],
    "connected",
    true,
  ],
]) {
  const r = await run({ html, clicks, expectText });
  console.log(expectText, r);
  assert.equal(r.ok, expected);
  assert(!r.problems.includes("isolated-browser-unavailable"));
}
