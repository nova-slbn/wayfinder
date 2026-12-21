import React from "react";
import { createRoot } from "react-dom/client";
import { call } from "./host";
import { StarOn } from "../star/client";
document.head.appendChild(
  Object.assign(document.createElement("style"), {
    textContent: `
body,html{background:transparent!important;overflow:hidden}
#root{height:100dvh;display:flex;flex-direction:column}
#root>div{background:transparent!important}
output{position:fixed;bottom:18px;left:24%;max-width:52%;white-space:pre-line;background:#222a3c;color:#e9edff;font:15px radio;padding:14px}
output:empty{display:none}
`,
  }),
);
const toast = document.body.appendChild(document.createElement("output"));
let timer;
window.addEventListener("notice", ({ detail }) => {
  toast.textContent = detail;
  clearTimeout(timer);
  timer = setTimeout(() => (toast.textContent = ""), 6000);
});
call({ op: "desk" }).then(({ id, host, reviews }) => {
  window.wayfinderDesktop = true;
  document.title = id ? "wayfinder · " + id : "wayfinder";
  // In the standalone window there is no Paseo client to supply PluginTheme.
  // Sketches consume these colors both on the floor and in their sandbox.
  const theme = { colors: {
    surface0:"#0f151b", surface1:"#192339", surface2:"#283950", border:"#475675",
    foreground:"#e9edff", foregroundMuted:"#b9c6dd", accent:"#b8caff",
    accentForeground:"#101519", statusSuccess:"#a8dfd5", statusWarning:"#f4c482", statusDanger:"#f1b4ad",
  }};
  const surface = { theme, host: { id: host }, params: { candidate: id, reviews }, layout: { platform: "web", compact: false }, openScreen: () => {} };
  createRoot(document.getElementById("root")).render(<StarOn surface={surface} entry={id ? "line" : reviews ? "reviews" : "wayfinder"} />);
});
