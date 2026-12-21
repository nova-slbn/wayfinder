// Build-time only. Keep the host substitutes out of the installed plugin.
import { build } from "esbuild";
import { join } from "node:path";
import { mkdirSync, writeFileSync } from "node:fs";
const here = import.meta.dirname;
const output = join(here, "../../dist/compact-window");
mkdirSync(output, {recursive:true});
const result = await build({
  absWorkingDir: here, entryPoints: ["screen.jsx"], write:false, bundle:true,
  minify:true, jsx:"automatic", define:{"process.env.NODE_ENV":'"production"'},
  nodePaths:[join(here,"node_modules")],
  alias:{"react-native":"react-native-web","@getpaseo/plugin/client/ui":"./host.js",
    "@getpaseo/plugin/client":"./host.js","@getpaseo/plugin":"./host.js",
    react:join(here,"node_modules/react"), zod:join(here,"node_modules/zod")},
});
writeFileSync(join(output,"line.html"), `<!doctype html><meta charset=utf-8>
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>assembly · practice</title>
<style>body{margin:0;background:#050506;color:#bdb8c2;font:14px system-ui}body,#root{display:flex;flex-direction:column;height:100dvh}
header{padding:10px;text-align:center}output{display:block;color:#ffce84;white-space:pre-line}</style>
<header>Practice · sample data only · reload to reset<output aria-live="polite"></output></header>
<div id="root"></div><script>${result.outputFiles[0].text.replace(/<\/script/gi,"<\\/script")}</script>`);
