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
  if (type !== "genui.view.1" || typeof json !== "string" || json.length > maxBytes) return;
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
      ");</script>\n",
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
    ')parent.postMessage({type:"genui.view.1",json:json},"*")}};</script>'
  );
}
export function continueWith(html: string) {
  const fence = "`".repeat(1 + (html.match(/`+/g) ?? []).reduce((n, s) => Math.max(n, s.length), 2));
  return "\nUse this exact preview as the starting version.\n" + fence + "app\n" + html + "\n" + fence + "\n";
}
export function sketchTitle(html: string) {
  return /<title>([^<]{1,100})<\/title>/i.exec(html)?.[1]?.trim() || "untitled";
}
