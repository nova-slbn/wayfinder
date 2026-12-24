import { lookup } from "node:dns/promises";
import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";
import { previewLimits } from "../shared/preview-limits";

export interface CaptureOptions {
  url: string;
  width?: number;
  height?: number;
  waitMs?: number;
  disallowedPorts?: ReadonlySet<number>;
}

export type CaptureResult =
  | {
      ok: true;
      url: string;
      title: string;
      html: string;
      imageBase64: string;
      width: number;
      height: number;
    }
  | { ok: false; code: string; detail?: string };

export type CaptureRunner = (opts: CaptureOptions) => Promise<CaptureResult>;

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const LOOPBACK_ADDRS = new Set(["127.0.0.1", "::1"]);

function portOf(u: URL): number {
  return Number(u.port || (u.protocol === "https:" ? 443 : 80));
}

export function isAllowedLoopbackUrl(
  raw: string,
  disallowedPorts?: ReadonlySet<number>,
): { ok: true; url: URL } | { ok: false; code: string } {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, code: "capture-invalid-url" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, code: "capture-forbidden-url" };
  }
  if (parsed.username || parsed.password) return { ok: false, code: "capture-forbidden-url" };
  if (!LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    return { ok: false, code: "capture-forbidden-url" };
  }
  if (disallowedPorts?.has(portOf(parsed))) return { ok: false, code: "capture-forbidden-port" };
  return { ok: true, url: parsed };
}

export async function validateCaptureUrl(
  raw: string,
  disallowedPorts?: ReadonlySet<number>,
): Promise<{ ok: true; url: URL } | { ok: false; code: string; detail?: string }> {
  const sync = isAllowedLoopbackUrl(raw, disallowedPorts);
  if (!sync.ok) return sync;
  try {
    const addrs = await lookup(sync.url.hostname.replace(/^\[|\]$/g, ""), { all: true });
    if (!addrs.length || !addrs.every((a) => LOOPBACK_ADDRS.has(a.address))) {
      return { ok: false, code: "capture-forbidden-url", detail: "host does not resolve to loopback" };
    }
  } catch {
    return { ok: false, code: "capture-forbidden-url", detail: "host did not resolve" };
  }
  return sync;
}

async function findChrome(): Promise<string | undefined> {
  const cache = join(homedir(), ".cache/ms-playwright");
  const candidates = [
    process.env.WAYFINDER_CHROME,
    ...(await readdir(cache).catch(() => []))
      .sort()
      .reverse()
      .map((dir) => join(cache, dir, "chrome-linux64/chrome")),
    "/usr/bin/chromium",
  ];
  return candidates.find((x) => x && existsSync(x));
}

function loadPlaywright() {
  const req = createRequire(import.meta.url);
  try {
    return req("./playwright-core");
  } catch {
    return req("playwright-core");
  }
}

// Runs inside the captured page. Produces self-contained, script-free HTML.
const SERIALIZE_SRC = `(() => {
  const neutralize = (css) =>
    String(css)
      .replace(/@import[^;]*;/gi, "")
      .replace(/url\\(\\s*(['"]?)(?!data:)[^)]*?\\1\\s*\\)/gi, "none");
  let css = "";
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      for (const rule of Array.from(sheet.cssRules)) {
        if (rule.type === 3) continue;
        css += neutralize(rule.cssText) + "\\n";
      }
    } catch (e) {}
  }
  const imgs = Array.from(document.images);
  const inlined = new Map();
  imgs.forEach((img, i) => {
    img.setAttribute("data-wf-i", String(i));
    if (!img.complete || img.naturalWidth <= 0 || img.naturalWidth > 1600 || img.naturalHeight > 1200) return;
    try {
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext("2d").drawImage(img, 0, 0);
      const d = c.toDataURL("image/png");
      if (d.length < 200000) inlined.set(String(i), d);
    } catch (e) {}
  });
  const placeholder = (w, h) =>
    "data:image/svg+xml;utf8," +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '"><rect width="100%" height="100%" fill="#e2e8f0"/></svg>');
  const origFields = Array.from(document.querySelectorAll("input,textarea,select"));
  const clone = document.documentElement.cloneNode(true);
  const cloneFields = Array.from(clone.querySelectorAll("input,textarea,select"));
  origFields.forEach((o, i) => {
    const c = cloneFields[i];
    if (!c) return;
    if (o.tagName === "TEXTAREA") c.textContent = o.value;
    else if (o.tagName === "SELECT") Array.from(c.options).forEach((opt, j) => { if (o.options[j] && o.options[j].selected) opt.setAttribute("selected", ""); else opt.removeAttribute("selected"); });
    else if (o.type === "checkbox" || o.type === "radio") { if (o.checked) c.setAttribute("checked", ""); else c.removeAttribute("checked"); }
    else c.setAttribute("value", o.value);
  });
  clone.querySelectorAll("script,noscript,link,base,object,embed,style,meta[http-equiv]").forEach((n) => n.remove());
  clone.querySelectorAll("*").forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      const n = attr.name.toLowerCase();
      if (n.startsWith("on") || n === "srcset" || n === "srcdoc" || n === "poster" || n === "ping") el.removeAttribute(attr.name);
    }
    const tag = el.tagName.toLowerCase();
    if (tag === "img") {
      const key = el.getAttribute("data-wf-i");
      const w = el.getAttribute("width") || el.naturalWidth || 120;
      const h = el.getAttribute("height") || el.naturalHeight || 80;
      el.setAttribute("src", inlined.get(key) || placeholder(parseInt(w) || 120, parseInt(h) || 80));
      el.removeAttribute("data-wf-i");
      el.removeAttribute("loading");
    } else if (tag === "iframe") {
      el.setAttribute("src", "about:blank");
    } else if (tag === "image" || tag === "use") {
      for (const a of ["href", "xlink:href"]) { const v = el.getAttribute(a); if (v && !v.startsWith("data:") && !v.startsWith("#")) el.removeAttribute(a); }
    } else if (el.hasAttribute("src")) {
      const v = el.getAttribute("src");
      if (!v.startsWith("data:") && v !== "about:blank") el.removeAttribute("src");
    }
    if (el.hasAttribute("style")) el.setAttribute("style", neutralize(el.getAttribute("style")));
  });
  const head = clone.querySelector("head") || clone.insertBefore(document.createElement("head"), clone.firstChild);
  const title = document.title || "Captured page";
  head.insertAdjacentHTML(
    "afterbegin",
    '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title></title><style id="wf-captured-css">*,*::before,*::after{box-sizing:border-box;max-width:100%}html,body{overflow-x:hidden}\\n' + css.replace(/<\\/style/gi, "<\\\\/style") + "</style>",
  );
  head.querySelector("title").textContent = title;
  return {
    title,
    html: "<!doctype html>\\n" + clone.outerHTML,
    height: Math.min(4000, Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0)),
  };
})()`;

export const captureLocalRoute: CaptureRunner = async (opts) => {
  const checked = await validateCaptureUrl(opts.url, opts.disallowedPorts);
  if (!checked.ok) return checked;

  const chrome = await findChrome();
  if (!chrome || process.platform !== "linux") {
    return { ok: false, code: "isolated-browser-unavailable" };
  }

  const width = Math.max(280, Math.min(1920, opts.width ?? 1280));
  const viewportHeight = Math.max(180, Math.min(1440, opts.height ?? 800));
  let browser: { close(): Promise<void>; newPage(o: unknown): Promise<any> } | undefined;
  try {
    const { chromium } = loadPlaywright();
    browser = await chromium.launch({
      executablePath: chrome,
      timeout: 8000,
      args: ["--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost , EXCLUDE 127.0.0.1 , EXCLUDE [::1]"],
    });
    const page = await browser!.newPage({
      viewport: { width, height: viewportHeight },
      serviceWorkers: "block",
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(8000);
    let blockedRedirectUrl: string | undefined;
    page.on("response", (resp: any) => {
      const status: number = resp.status();
      const location: string | undefined = resp.headers()["location"];
      if (status < 300 || status > 399 || !location) return;
      try {
        const next = new URL(location, resp.url()).toString();
        if (!isAllowedLoopbackUrl(next, opts.disallowedPorts).ok) blockedRedirectUrl = next;
      } catch {
        blockedRedirectUrl = location;
      }
    });
    await page.route("**/*", async (route: any) => {
      const reqUrl: string = route.request().url();
      if (reqUrl.startsWith("data:") || reqUrl.startsWith("blob:")) return route.continue();
      const verdict = isAllowedLoopbackUrl(reqUrl, opts.disallowedPorts);
      if (verdict.ok) return route.continue();
      if (route.request().isNavigationRequest() && route.request().frame() === page.mainFrame()) {
        blockedRedirectUrl = reqUrl;
      }
      return route.abort("accessdenied");
    });

    try {
      await page.goto(checked.url.toString(), { waitUntil: "load", timeout: 8000 });
    } catch (err) {
      if (blockedRedirectUrl) return { ok: false, code: "capture-forbidden-redirect" };
      return { ok: false, code: "capture-navigation-failed", detail: String((err as Error).message).slice(0, 200) };
    }
    if (blockedRedirectUrl) return { ok: false, code: "capture-forbidden-redirect" };
    const finalCheck = isAllowedLoopbackUrl(page.url(), opts.disallowedPorts);
    if (!finalCheck.ok) return { ok: false, code: "capture-forbidden-redirect" };

    await page.waitForTimeout(Math.max(0, Math.min(3000, opts.waitMs ?? 150)));
    const png: Buffer = await page.screenshot({ type: "png" });
    const serialized = (await page.evaluate(SERIALIZE_SRC)) as { title: string; html: string; height: number };
    if (Buffer.byteLength(serialized.html) > previewLimits.html) {
      return { ok: false, code: "capture-too-large" };
    }
    return {
      ok: true,
      url: checked.url.toString(),
      title: serialized.title,
      html: serialized.html,
      imageBase64: png.toString("base64"),
      width,
      height: Math.max(viewportHeight, Math.min(1440, serialized.height)),
    };
  } catch (err) {
    return { ok: false, code: "capture-failed", detail: String((err as Error).message).slice(0, 200) };
  } finally {
    await browser?.close().catch(() => {});
  }
};
