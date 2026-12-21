// Colour and type by role. The palette comes from the star itself.
import { Platform } from "react-native";

declare const WAYFINDER_FONTS: string | undefined;
export const ink = {
  ground: "#0b0e1a",
  leaf: { text: "#e9edff", quiet: "#b9c6dd", accent: "#b8caff", head: "#d0b7de", works: "#a8dfd5", open: "#f1b4ad" },
  floor: { text: "#202639", quiet: "#465471", accent: "#3b437c", head: "#594162" },
  line: "#e9edff",
};
const web = Platform.OS === "web";
/** Names of works, actions and explanations, exact facts. */
export const type = {
  name: web ? { fontFamily: '"wayfinder andada",Georgia,serif' } : {},
  act: web ? { fontFamily: '"wayfinder radio",system-ui,sans-serif' } : {},
  fact: web ? { fontFamily: '"wayfinder mono",ui-monospace,monospace' } : { fontFamily: "monospace" },
};
let loaded = false;
/** The three faces ship inside the package; nothing is fetched. */
export function fonts() {
  if (loaded || !web || typeof WAYFINDER_FONTS === "undefined") return;
  loaded = true;
  const doc = (globalThis as { document?: { head: { append(n: unknown): void }; createElement(t: string): { textContent: string } } }).document;
  if (!doc) return;
  const style = doc.createElement("style");
  style.textContent = WAYFINDER_FONTS.replace(/font-family:(andada|radio|mono)/g, 'font-family:"wayfinder $1"');
  style.textContent += `
  [data-testid="star-work"]{box-shadow:0 1px 0 #edf1ff,0 -2px 1px #13192790,0 4px 15px #24365630}
  [data-testid^="star-leaf-"] [role=button],[data-testid^="star-point-"],[data-testid="star-fold"]{transition:filter 130ms,transform 120ms}
  [data-testid^="star-leaf-"] [role=button]:hover,[data-testid^="star-point-"]:hover{filter:brightness(1.21) drop-shadow(0 0 7px #899dcc66)}
  [data-testid^="star-leaf-"] [role=button]:active,[data-testid^="star-point-"]:active{transform:translateY(1px)}
  [data-testid^="star-leaf-"] [role=button][aria-pressed=true]{background:linear-gradient(90deg,#899dcc,#d5c5e7) bottom left /100% 1.5px no-repeat}
  [data-testid^="star-leaf-"] textarea{border-bottom:1px solid #899dcc50!important}
  [data-testid^="star-leaf-"] textarea:focus{border-bottom-color:#b7c6fb!important}
  [data-testid="star-desk"] [role=button]:focus-visible{outline:1px solid currentColor;outline-offset:1px}
  .wayfinder-save{width:23px;height:23px;position:relative;display:inline-block;flex:none}
  .wayfinder-save>span{position:absolute;inset:0;background:currentColor;clip-path:var(--from)}
  [data-glyph=pending]>span{animation:paper-pulse 1100ms calc(var(--i)*135ms) ease-in-out infinite}
  [data-glyph=saved]>span{animation:paper-check 196ms calc(var(--i)*22ms) linear both;clip-path:var(--to)}
  [data-glyph=help] path{transition:transform 160ms ease}
  @keyframes paper-pulse{0%,65%,100%{opacity:.52}32%{opacity:1}}
  @keyframes paper-check{from{clip-path:var(--from)}to{clip-path:var(--to)}}
  .clasp button{display:grid;place-items:center;position:absolute;top:-23px;height:46px;background:none;border:0;padding:0;touch-action:none;cursor:grab;transition:transform 180ms ease,filter 160ms}
  .clasp button:disabled{opacity:.42;cursor:default}
  .clasp svg,.clasp img,.clasp span{pointer-events:none}
  .clasp g,.clasp img,.clasp span{transition:transform 180ms,top 180ms}
  .clasp button:is(:hover,:focus-visible):enabled{filter:brightness(1.3)}
  .clasp button:focus-visible{filter:brightness(1.6) saturate(1.6)!important}
  .clasp button:active{cursor:grabbing}
  .clasp [data-testid="star-all"]:is(:hover,:focus-visible):enabled{transform:scaleX(1.13)}
  .clasp [data-testid="star-fold"]:is(:hover,:focus-visible):enabled img{transform:rotate(14deg)}
  .clasp [data-testid="star-settings"]:is(:hover,:focus-visible){transform:translateY(3px)}
  [data-testid^="star-point-"]:focus-visible{filter:brightness(1.4);outline:none!important}
  .query-light{display:flex;align-items:center;position:relative;color:#b8caff}
  .query-light button{position:relative;width:32px;height:36px;padding:0;background:none;border:0;color:inherit;cursor:pointer}
  .query-light button:is(:hover,:focus-visible){color:white}
  .query-light svg>*{transition:transform 160ms,opacity 160ms;transform-origin:-5px -5px}
  [data-writing=true] svg>path:first-child{transform:translateY(11px) rotate(-45deg)}
  [data-writing=true] svg>:not(:first-child){opacity:0}
  .query-beam{position:absolute;pointer-events:none;top:50%;left:-7px;display:flex;align-items:center;gap:5px;opacity:0;transition:opacity 140ms}
  [data-writing=true] .query-beam{opacity:1}
  .query-beam:before{content:"";position:absolute;inset:-11px 0;background:#adbbff30;clip-path:polygon(0 50%,100% 0,100% 100%)}
  .query-beam i{height:6px;width:6px;flex:none;background:currentColor;transform:translateY(-3px)}
  .query-beam i:first-child{margin-left:calc(100% + 3px)}
  [data-writing=true] .query-beam i:first-child{animation:paper-pulse 900ms infinite}
  @media(prefers-reduced-motion:reduce){
    .query-light *{animation:none!important;transition:none!important}
    .clasp *{transition:none!important}
    [data-testid="star-desk"] [role=button]{transition:none!important}
    .wayfinder-save>span{animation:none!important}
    [data-glyph=help] path{transition:none}
  }
  `;
  doc.head.append(style);
}
