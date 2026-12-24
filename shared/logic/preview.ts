// Opaque view state from untrusted pages. Never interpret it as an action,
// interpolate it as markup, or expose one document's state to another.
const states = new Map<string, string>();
const maxBytes = 8192;
const maxKeys = 16;

export function sketchKey(scope: string, html: string, side: "A" | "B" = "A") {
  return side + scope.length + ":" + scope + html;
}
export function checkpoint(key: string, message: unknown) {
  if (!message || typeof message !== "object" || key.length > 512000) return;
  const { type, json } = message as Record<string, unknown>;
  if ((type !== "genui.view.1" && type !== "wayfinder.view.1") || typeof json !== "string" || json.length > maxBytes) return;
  try {
    JSON.parse(json);
  } catch {
    return;
  }
  states.delete(key);
  if (states.size >= maxKeys) states.delete(states.keys().next().value!);
  states.set(key, json);
}
// Only duplicate a view for the exact same source in the same conversation.
export function vary(scope: string, html: string) {
  const json = states.get(sketchKey(scope, html));
  const target = sketchKey(scope, html, "B");
  states.delete(target);
  if (json !== undefined) checkpoint(target, { type: "genui.view.1", json });
}
export function hasView(key: string) {
  return states.has(key);
}
// Explicit snapshot only. Reopening a draft honors subsequent interactions.
export function snapshot(key: string) {
  const json = states.get(key);
  if (json === undefined) return;
  const value = quote(json);
  return {
    json,
    prefix:
      "<script>window.genui??={remember(value){this.state=value}};window.genui.state??=JSON.parse(" +
      value +
      ");window.wayfinder=window.genui;</script>\n",
  };
}
function quote(json: string) {
  return JSON.stringify(json)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
export function resumeScript(key: string) {
  const literal = quote(states.get(key) ?? "null");
  return (
    "<script>window.genui={state:JSON.parse(" +
    literal +
    "),remember:function(value){var json=JSON.stringify(value);if(json && json.length<=" +
    maxBytes +
    ')parent.postMessage({type:"genui.view.1",json:json},"*")}};window.wayfinder=window.genui;</script>'
  );
}
export function pinInspectorScript() {
  return (
    '<script>(function(){if(window.__wfPinInspector)return;window.__wfPinInspector=true;' +
    'function cssPath(el){if(!el||el.nodeType!==1)return"";if(el.id)return"#"+CSS.escape(el.id);' +
    'var tid=el.getAttribute("data-testid");if(tid)return"[data-testid="+JSON.stringify(tid)+"]";' +
    'var parts=[];var cur=el;for(var d=0;cur&&cur.nodeType===1&&d<4&&cur!==document.body;d++){' +
    'var tag=cur.tagName.toLowerCase();var sib=cur.parentElement?Array.prototype.filter.call(cur.parentElement.children,function(c){return c.tagName===cur.tagName}):[];' +
    'var idx=sib.length>1?(sib.indexOf(cur)+1):0;parts.unshift(idx?tag+":nth-of-type("+idx+")":tag);cur=cur.parentElement;}' +
    'return parts.join(" > ")||"body";}' +
    'function toNorm(r){var vw=Math.max(1,window.innerWidth||document.documentElement.clientWidth||1);' +
    'var vh=Math.max(1,window.innerHeight||document.documentElement.clientHeight||1);' +
    'return{x:Math.max(0,Math.min(1000,Math.round((r.x/vw)*1000))),y:Math.max(0,Math.min(1000,Math.round((r.y/vh)*1000))),' +
    'width:Math.max(0,Math.min(1000,Math.round((r.width/vw)*1000))),height:Math.max(0,Math.min(1000,Math.round((r.height/vh)*1000)))};}' +
    'window.addEventListener("message",function(ev){var d=ev.data;if(!d)return;' +
    'var target=ev.source||window.parent;if(!target||typeof target.postMessage!=="function")return;' +
    'if(d.type==="wf:inspect-point"){' +
    'var x=Number(d.x),y=Number(d.y);if(!Number.isFinite(x)||!Number.isFinite(y))return;' +
    'var el=document.elementFromPoint(x,y);var rect=el?el.getBoundingClientRect():null;' +
    'var rawRect=rect?{x:Math.round(rect.x),y:Math.round(rect.y),width:Math.round(rect.width),height:Math.round(rect.height)}:{x:Math.round(x),y:Math.round(y),width:0,height:0};' +
    'var txt=el&&typeof el.innerText==="string"?el.innerText.trim().slice(0,160):"";' +
    'target.postMessage({type:"wf:inspect-result",requestId:d.requestId||null,selector:el?cssPath(el):null,tag:el?el.tagName.toLowerCase():null,' +
    'rect:rect?rawRect:null,normRect:toNorm(rawRect),textSnippet:txt,' +
    'state:window.wayfinder&&window.wayfinder.state!==undefined?window.wayfinder.state:null},"*");}' +
    'else if(d.type==="wf:inspect-selectors"&&Array.isArray(d.selectors)){' +
    'var matches={};for(var i=0;i<d.selectors.length&&i<50;i++){var sel=String(d.selectors[i]||"");if(!sel)continue;' +
    'try{var found=document.querySelector(sel);if(found){var fr=found.getBoundingClientRect();' +
    'var rr={x:Math.round(fr.x),y:Math.round(fr.y),width:Math.round(fr.width),height:Math.round(fr.height)};' +
    'matches[sel]={rect:rr,normRect:toNorm(rr)};}}catch(_e){}}' +
    'target.postMessage({type:"wf:selectors-result",requestId:d.requestId||null,matches:matches},"*");}' +
    '});})();</script>'
  );
}
export function continueWith(html: string) {
  const fence = "`".repeat(1 + (html.match(/`+/g) ?? []).reduce((n, s) => Math.max(n, s.length), 2));
  return "\nUse this exact preview as the starting version.\n" + fence + "app\n" + html + "\n" + fence + "\n";
}
export function sketchTitle(html: string) {
  return /<title>([^<]{1,100})<\/title>/i.exec(html)?.[1]?.trim() || "untitled";
}
