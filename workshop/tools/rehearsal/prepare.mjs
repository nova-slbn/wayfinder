import {execFileSync} from "node:child_process";
execFileSync("npm", ["ci","--ignore-scripts","--no-audit","--no-fund"], {cwd:import.meta.dirname,stdio:"inherit"});
await import("./build.mjs");
await import("../live/compact-sample.mjs");
