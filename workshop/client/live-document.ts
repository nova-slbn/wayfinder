// Runs inside the opaque trial frame. The surrounding plugin alone owns persistence and delivery.
import snapshotLibrary from "./vendor/snapshot.ts";

import { offlinePolicy as policy } from "../shared/offline-policy.ts";

const inspector = String.raw`
(() => {
  const history = [];
  let drag = null;
  let comparison = null;
  async function startSpacing() {
    if (!selected?.isConnected || history.length >= 20 || applying) return;
    const el = selected;
    const original = el.style.getPropertyValue("padding");
    const priority = el.style.getPropertyPriority("padding");
    const previous = getComputedStyle(el).padding;
    const state = { el, previous, pending: null, ready: false, ended: false,
      undo: () => el.style.setProperty("padding", original, priority) };
    drag = state;
    try {
      if (!history.length) baseline = (await capture()).split(",")[1];
      if (drag !== state) return;
      state.ready = true;
      updateSpacing(state.pending, state.ended);
    } catch { drag = null; send("adjustFailed"); }
  }
  function updateSpacing(value, end) {
    if (!drag) return;
    if (Number.isInteger(value)) drag.pending = Math.max(0, Math.min(99, value));
    drag.ended = end;
    if (!drag.ready || drag.pending === null) return;
    const css = drag.pending + "px";
    drag.el.style.setProperty("padding", css, "important");
    if (end) {
      history.push({ undo: drag.undo, description: name(drag.el) + " · padding: " + drag.previous + " → " + css });
      drag = null;
      send("changed", { count: history.length });
    }
  }
  let selecting = false, selected = null, baseline = null, applying = false;
  const send = (kind, data = {}) => parent.postMessage({ proofEvent: kind, ...data }, "*");
  const name = el => el.id ? "#" + el.id : el.getAttribute("data-testid") || el.getAttribute("aria-label") ||
    el.tagName.toLowerCase() + " " + (el.textContent || "").trim().slice(0, 60);
  const select = (el, event) => {
    if (selecting === "comment" && el instanceof Element) {
      const box = el.getBoundingClientRect();
      const x = event.type === "click" && event.detail ? event.clientX : box.left + box.width / 2;
      const y = event.type === "click" && event.detail ? event.clientY : box.top + box.height / 2;
      selecting = false;
      const control = el.closest("[data-testid], [data-proof-id], button, a, input, select, textarea, [role]") || el;
      const id = control.getAttribute("data-proof-id") || control.getAttribute("data-testid") || control.id;
      const label = control.getAttribute("aria-label") || (control.labels?.[0]?.textContent) || (control.childElementCount ? "" : control.textContent);
      const subject = [control.tagName.toLowerCase(), id, (label || "").trim().slice(0, 100)].filter(Boolean).join(" \u00b7 ").slice(0, 300);
      send("pointed", { subject, x: Math.max(0, Math.min(1, x / innerWidth)), y: Math.max(0, Math.min(1, y / innerHeight)) });
      return;
    }
    if (!(el instanceof HTMLElement) || el === document.body || el === document.documentElement) return;
    selected = el;
    selecting = false;
    const rect = el.getBoundingClientRect();
    send("selected", { x: rect.left / innerWidth, y: rect.top / innerHeight, width: rect.width / innerWidth,
      padding: parseFloat(getComputedStyle(el).paddingLeft) || 0, name: name(el), text: el.childElementCount ? null : el.textContent.slice(0, 240) });
  };
  document.addEventListener("click", event => {
    if (!selecting) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    select(event.target, event);
  }, true);
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      selecting = false;
      send("exit");
    } else if (selecting && event.key === "Enter") {
      event.preventDefault();
      event.stopImmediatePropagation();
      select(event.target, event);
    }
  }, true);
  async function capture() {
    const w = innerWidth, h = innerHeight;
        return await htmlToImage.toPng(document.documentElement, {
          canvasWidth: w, canvasHeight: h, width: w, height: h,
          pixelRatio: Math.min(1, 1600 / Math.max(w, h)), skipFonts: false,
          style: { transform: "translate(" + -scrollX + "px," + -scrollY + "px)", transformOrigin: "top left" },
          backgroundColor: getComputedStyle(document.documentElement).backgroundColor === "rgba(0, 0, 0, 0)" ? "#fff" : getComputedStyle(document.documentElement).backgroundColor,
        });
  }
  window.addEventListener("message", async event => {
    if (event.source !== parent) return;
    const cmd = event.data || {};
    if (cmd.action === "spacing-start") { await startSpacing(); return; }
    if (cmd.action === "spacing-move" || cmd.action === "spacing-end") {
      updateSpacing(cmd.value, cmd.action === "spacing-end"); return;
    }
    if (cmd.action === "spacing-cancel") { drag?.undo(); drag = null; return; }
    if (cmd.action === "cancel") { selecting = false; return; }
    if (cmd.action === "compare") {
      comparison?.remove(); comparison = null;
      if (cmd.show && baseline) {
        const img = document.createElement("img");
        comparison = img;
        img.dataset.assemblyComparison = "";
        img.src = "data:image/png;base64," + baseline;
        img.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483647;pointer-events:none";
        document.documentElement.append(img);
      }
      return;
    }
    if (cmd.action === "pick") { selecting = cmd.mode === "comment" ? "comment" : "edit"; send("picking"); return; }
    if (cmd.action === "undo") {
      const change = history.pop();
      if (change) change.undo();
      if (!history.length) baseline = null;
      send("changed", { count: history.length });
      return;
    }
    if (cmd.action === "apply" && selected?.isConnected && history.length < 20) {
      const el = selected, key = cmd.property, value = String(cmd.value).slice(0, 240);
      if (applying) return;
      applying = true;
      try {
        if (!history.length) baseline = (await capture()).split(",")[1];
      } catch { send("adjustFailed"); return; }
      finally { applying = false; }
      const label = name(el);
      let previous, undo;
      if (key === "text" && !el.childElementCount) {
        previous = el.textContent;
        el.textContent = value;
        undo = () => { el.textContent = previous; };
      } else if ((key === "color" && /^#[a-f0-9]{6}$/i.test(value)) ||
                 (key === "padding" && /^(0|[1-9][0-9]?)px$/.test(value))) {
        const inline = el.style.getPropertyValue(key), priority = el.style.getPropertyPriority(key);
        previous = getComputedStyle(el).getPropertyValue(key);
        el.style.setProperty(key, value, "important");
        undo = () => el.style.setProperty(key, inline, priority);
      } else return;
      history.push({ undo, description: label + " · " + key + ": " + String(previous).slice(0, 160) + " → " + value });
      send("changed", { count: history.length });
    }
    if (cmd.action === "capture") {
      try {
        const png = await capture();
        send("captured", { png: png.split(",")[1], before: history.length ? baseline : undefined, changes: history.map(item => item.description).join("\n").slice(0, 4000) });
      } catch { send("captureFailed"); }
    }
  });
})();
`;

let runtimePrefixHook: ((html: string) => string) | null = null;

export function setRuntimePrefix(hook: ((html: string) => string) | null): void {
  runtimePrefixHook = hook;
}

export function liveDocument(html: string): string {
  const script = (code: string) => "<script>" + code.replace(/<\/script/gi, "<\\/script") + "</script>";
  const prelude = '<meta http-equiv="Content-Security-Policy" content="' + policy + '"><meta name="referrer" content="no-referrer">' +
    script(snapshotLibrary) + script(inspector);
  // Put the policy before every byte supplied by the trial, including documents with no head.
  const inner = "<!doctype html>" + prelude + (runtimePrefixHook ? runtimePrefixHook(html) : "") + html.replace(/^\s*<!doctype[^>]*>/i, "");
  // The parent frame's CSP also governs navigations of its child. The app cannot replace
  // this wrapper or leave its own frame for a network URL.
  const relay = `const child = document.querySelector("iframe");
    window.addEventListener("message", e => {
      if (e.source === child.contentWindow) parent.postMessage(e.data, "*");
      else if (e.source === parent) child.contentWindow.postMessage(e.data, "*");
    });
    child.srcdoc = ${JSON.stringify(inner).replace(/</g, "\\u003c")};`;
  return '<!doctype html><meta http-equiv="Content-Security-Policy" content="' +
    policy.replace("frame-src 'none'", "frame-src about:") + '">' +
    '<style>html,body,iframe{margin:0;width:100%;height:100%;border:0;display:block}</style>' +
    '<iframe sandbox="allow-scripts" title="Running trial app" referrerpolicy="no-referrer"></iframe>' + script(relay);
}
