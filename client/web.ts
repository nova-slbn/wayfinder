import { format, validBytes, pickerTypes } from "../wayfinder/evidence/attachments";
import type { Media } from "../wayfinder/evidence/contract";
import React from "react";
import type { PluginTheme } from "@getpaseo/plugin";
import { Platform } from "react-native";

interface WebStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

interface WebIframeElement {
  title: string;
  srcdoc: string;
  referrerPolicy: string;
  readonly contentWindow: unknown;
  readonly style: {
    width: string;
    height: string;
    border: string;
    display: string;
    borderRadius: string;
    backgroundColor: string;
  };
  setAttribute(name: string, value: string): void;
  remove(): void;
}

interface WebContainerElement {
  innerHTML: string;
  appendChild(child: WebIframeElement): void;
}

interface WebMessageEvent {
  readonly source: unknown;
  readonly data: unknown;
}

interface WebGlobal {
  readonly localStorage?: WebStorage;
  readonly document?: {
    createElement(tag: "iframe"): WebIframeElement;
  };
  readonly window?: {
    addEventListener(type: "message", listener: (event: WebMessageEvent) => void): void;
    removeEventListener(type: "message", listener: (event: WebMessageEvent) => void): void;
    readonly location?: { readonly pathname: string };
    readonly history?: { pushState(state: null, unused: string, url: string): void };
    dispatchEvent?(event: unknown): boolean;
  };
  readonly PopStateEvent?: new (type: "popstate") => unknown;
}

const memoryStore = new Map<string, string>();

function getWeb(): WebGlobal | null {
  if (Platform.OS !== "web") return null;
  return globalThis as unknown as WebGlobal;
}

export function readStorage(key: string): string | null {
  const web = getWeb();
  if (web) {
    try {
      if (!web.localStorage) throw Error();
      return web.localStorage.getItem(key);
    } catch {
      // Fall back to memory store
    }
  }
  return memoryStore.get(key) ?? null;
}

export function writeStorage(key: string, value: string): void {
  memoryStore.set(key, value);
  const web = getWeb();
  if (web) {
    try {
      if (!web.localStorage) throw Error();
      web.localStorage.setItem(key, value);
    } catch {
      // Ignore quota errors
    }
  }
}

export function canRenderWebIframe(): boolean {
  const web = getWeb();
  return Platform.OS === "web" && Boolean(web?.document && web?.window);
}

const CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:";

const BASE_STYLES = `*,*::before,*::after{box-sizing:border-box}
html,body{margin:0;padding:0;background:transparent}
html{color:var(--foreground);font-family:ui-sans-serif,system-ui,sans-serif;font-size:14px;line-height:1.5}
code,kbd,pre,samp{font-family:ui-monospace,monospace}
img,video,canvas{max-width:100%}
button,input,select,textarea{font:inherit;color:inherit;margin:0}
button{cursor:pointer;padding:6px 12px;border:1px solid var(--border);border-radius:8px;background:var(--background);line-height:1.25}
input,select,textarea{padding:6px 10px;border:1px solid var(--border);border-radius:8px;background:var(--background)}`;

const BOOTSTRAP = `(function(){
var host=window.parent,last=-1;
function post(m){m.source="genui-app";host.postMessage(m,"*");}
function measure(){
var b=document.body,h=Math.ceil(Math.max(document.documentElement.getBoundingClientRect().height,b?b.scrollHeight:0));
if(h!==last){last=h;post({type:"height",height:h});}
}
var ro=new ResizeObserver(measure);
ro.observe(document.documentElement);
document.addEventListener("DOMContentLoaded",function(){if(document.body)ro.observe(document.body);measure();});
addEventListener("load",measure);
addEventListener("error",function(e){post({type:"error",message:String(e.message||"Script error")});});
})();`;

export function appThemeStyles(theme: PluginTheme): string {
  const c = theme.colors;
  const vars = [
    `--background:${c.surface0}`,
    `--card:${c.surface1}`,
    `--muted:${c.surface2}`,
    `--border:${c.border}`,
    `--foreground:${c.foreground}`,
    `--muted-foreground:${c.foregroundMuted}`,
    `--subtle-foreground:${c.foregroundMuted}`,
    `--primary:${c.accent}`,
    `--primary-foreground:${c.accentForeground}`,
    `--accent:${c.accent}`,
    `--success:${c.statusSuccess}`,
    `--warning:${c.statusWarning}`,
    `--destructive:${c.statusDanger}`,
  ].join(";");
  return ["<style>" + BASE_STYLES + "</style>", '<style id="genui-theme">:root{' + vars + "}</style>"].join(
    "\n",
  );
}

function buildSrcdoc(html: string, theme: PluginTheme): string {
  const doctype = "<!doctype html>";
  const metaCsp = '<meta http-equiv="Content-Security-Policy" content="' + CSP + '">';
  const metaVp = '<meta name="viewport" content="width=device-width,initial-scale=1">';
  const scriptBoot = "<script>" + BOOTSTRAP + "</script>";
  return [doctype, metaCsp, metaVp, appThemeStyles(theme), scriptBoot, html].join("\n");
}

export function mountSandboxedAppIframe(
  hostRef: unknown,
  options: {
    html: string;
    theme: PluginTheme;
    height: number;
    onMessage?(message: unknown): void;
    fixed?: boolean;
    onHeight(height: number): void;
    onError(message: string): void;
  },
): () => void {
  const web = getWeb();
  if (!web?.document || !web.window || !hostRef || typeof hostRef !== "object") {
    return () => {};
  }
  const container = hostRef as WebContainerElement;
  if (typeof container.appendChild !== "function") return () => {};

  const iframe = web.document.createElement("iframe");
  iframe.title = "Interactive App";
  iframe.setAttribute("sandbox", "allow-scripts");
  iframe.referrerPolicy = "no-referrer";
  iframe.style.width = "100%";
  iframe.style.height = `${options.height}px`;
  iframe.style.border = "0";
  iframe.style.display = "block";
  iframe.style.borderRadius = "8px";
  iframe.style.backgroundColor = "transparent";
  iframe.srcdoc = buildSrcdoc(options.html, options.theme);

  container.innerHTML = "";
  container.appendChild(iframe);

  const onMessage = (event: WebMessageEvent) => {
    if (event.source !== iframe.contentWindow) return;
    if (typeof event.data !== "object" || event.data === null) return;
    const data = event.data as Record<string, unknown>;
    // A view's remembered state, and its answer when asked for a picture of itself.
    if (data.type === "genui.view.1" || data.type === "wayfinder.pictured") options.onMessage?.(data);
    if (data.source !== "genui-app") return;
    if (
      !options.fixed &&
      data.type === "height" &&
      typeof data.height === "number" &&
      Number.isFinite(data.height)
    ) {
      const clamped = Math.min(1400, Math.max(80, Math.ceil(data.height)));
      iframe.style.height = `${clamped}px`;
      options.onHeight(clamped);
    } else if (data.type === "error" && typeof data.message === "string") {
      options.onError(data.message.slice(0, 500));
    }
  };

  web.window.addEventListener("message", onMessage);
  return () => {
    web.window?.removeEventListener("message", onMessage);
    iframe.remove();
  };
}

/**
 * Opens an absolute file path in a file tab of the workspace on screen, the way the
 * host does for file links in chat. The plugin SDK has no call for it, so this goes
 * through the host's `?open=file:<base64url path>` route. Web and desktop only.
 */
export function canOpenWorkspaceFile(path:string) {
  return path.startsWith("/") && /^\/h\/[^/]+\/workspace\/[^/]+/.test(getWeb()?.window?.location?.pathname ?? "");
}

export function openWorkspaceFile(path: string): boolean {
  const web = getWeb();
  const win = web?.window;
  if (!win?.location || !win.history || !win.dispatchEvent || !web?.PopStateEvent) return false;
  if (!path.startsWith("/")) return false;
  const match = /^\/h\/[^/]+\/workspace\/[^/]+/.exec(win.location.pathname);
  if (match === null) return false;
  const token = btoa(unescape(encodeURIComponent(path)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  win.history.pushState(null, "", `${match[0]}?open=${encodeURIComponent(`file:${token}`)}`);
  win.dispatchEvent(new web.PopStateEvent("popstate"));
  return true;
}

export function trackStyle() {
  return getWeb() ? { touchAction: "pan-y" as const, userSelect: "none" as const } : {};
}

interface NumericEvent {
  key: string;
  deltaY: number;
  preventDefault(): void;
  stopPropagation(): void;
}
export function numericEvents(input: unknown, step: (by: number) => void, cancel: () => void) {
  const node = input as {
    addEventListener?(event: string, listener: (e: NumericEvent) => void, options?: { passive: boolean }): void;
    removeEventListener(event: string, listener: (e: NumericEvent) => void): void;
  } | null;
  if (!getWeb() || !node?.addEventListener) return;
  function keys(e: NumericEvent) {
    if (e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") cancel();
      else step(e.key === "ArrowUp" ? 1 : -1);
    }
  }
  function wheel(e: NumericEvent) {
    if (node === (getWeb()?.document as { activeElement?: unknown })?.activeElement) {
      e.preventDefault();
      step(Math.sign(-e.deltaY));
    }
  }
  node.addEventListener("keydown", keys);
  node.addEventListener("wheel", wheel, { passive: false });
  return () => {
    node.removeEventListener("keydown", keys);
    node.removeEventListener("wheel", wheel);
  };
}

// The outer file contains no agent script, even when HTML contains quotes,
// closing tags or entity references. The page still runs at an opaque origin.
export function portableFile(html: string, theme: PluginTheme) {
  const source = buildSrcdoc(html, theme)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return (
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>sketch</title><body style="margin:0;background:' +
    theme.colors.surface0.replace(/[^#a-z0-9(),. %]/gi, "") +
    '"><iframe title="sketch" sandbox="allow-scripts" referrerpolicy="no-referrer" style="width:100%;height:100dvh;border:none;display:block" srcdoc="' +
    source +
    '"></iframe>'
  );
}
export function downloadSketch(html: string, theme: PluginTheme, original = false) {
  const doc = getWeb()?.document as unknown as
    { createElement(tag: "a"): { download: string; href: string; click(): void } } | undefined;
  if (!doc) return false;
  try {
    const link = doc.createElement("a");
    if (!("download" in link)) return false;
    const url = URL.createObjectURL(
      // Original HTML must never execute with the plugin host's origin.
      new Blob([original ? html : portableFile(html, theme)], { type: original ? "application/octet-stream" : "text/html;charset=utf-8" }),
    );
    try {
      link.href = url;
      link.download = original ? "original.html" : "sketch.html";
      link.click();
      return true;
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
  } catch {
    return false;
  }
}

// Keep Paseo's file anchor for link observers and replayed clicks.
export function workspaceLink(label: string, child: React.ReactElement, open: () => void) {
  if (!getWeb()) return child;
  return React.createElement(
    "a",
    {
      href: label,
      style: { display: "contents" },
      onClick: (e: { preventDefault(): void }) => {
        e.preventDefault();
        open();
      },
    },
    child,
  );
}

// Paseo's sandboxed proof frames do not have microphone or screen permissions.
// Capture only from a user gesture on the host web client, outside those frames.
type CaptureStream = {
  getTracks(): {stop():void; onended:(()=>void)|null}[];
};
type CaptureRecorder = {
  mimeType:string;state:string;start(interval:number):void;stop():void;
  ondataavailable:(event:{data:Blob})=>void;onstop:()=>void;onerror:()=>void;
};
type CaptureHost = {
  navigator?:{mediaDevices?:{
    getUserMedia?(options:{audio:true}):Promise<CaptureStream>;
    getDisplayMedia?(options:{video:true;audio:false}):Promise<CaptureStream>;
  }};
  MediaRecorder?:{
    new(stream:CaptureStream, options?:{mimeType:string;videoBitsPerSecond:number}):CaptureRecorder;
    isTypeSupported(type:string):boolean;
  };
  FileReader:new()=>{onload:()=>void;onerror:()=>void;readAsDataURL(blob:Blob):void;result:unknown};
};
export type RecordingType="voice"|"screen";
export function captureHost(){
  const host=getWeb() as CaptureHost|null;
  const devices=host?.navigator?.mediaDevices,Recorder=host?.MediaRecorder;
  if(!host||!devices||!Recorder)return;
  const supported=(kind:RecordingType)=>(kind==="voice"?["audio/webm","audio/mp4","audio/ogg"]:["video/webm","video/mp4"])
    .find(t=>Recorder.isTypeSupported(t));
  return {
    voice:!!devices.getUserMedia && !!supported("voice"),
    screen:!!devices.getDisplayMedia && !!supported("screen"),
    async begin(kind:RecordingType,limit:number,complete:(type:string,base64:string)=>void,failed:(reason?:"limit")=>void,cancelled:()=>boolean){
      const mimeType=supported(kind);
      if(!mimeType)throw Error();
      const stream=await (kind==="voice"?devices.getUserMedia!({audio:true}):devices.getDisplayMedia!({video:true,audio:false}));
      const end=()=>stream.getTracks().forEach(track=>{track.onended=null;track.stop()});
      if(cancelled()){end();return}
      try{
        const recorder=new Recorder(stream,{mimeType,videoBitsPerSecond:750000});
        const chunks:Blob[]=[];
        let bytes=0,bad=false;
        const stop=()=>{if(recorder.state!=="inactive")recorder.stop();end()};
        recorder.ondataavailable=({data})=>{
          bytes+=data.size;
          if(bytes>limit){bad=true;stop()}else chunks.push(data);
        };
        recorder.onerror=()=>{bad=true;end();if(!cancelled())failed()};
        recorder.onstop=()=>{
          end();
          if(cancelled())return;
          if(!bytes||bad)return failed(bytes>limit?"limit":undefined);
          const reader=new host.FileReader();
          reader.onload=()=>{if(!cancelled())complete(mimeType,String(reader.result).split(",")[1])};
          reader.onerror=()=>{if(!cancelled())failed()};
          reader.readAsDataURL(new Blob(chunks,{type:mimeType}));
        };
        stream.getTracks().forEach(track=>track.onended=stop);
        recorder.start(400);
        return stop;
      }catch(e){end();throw e}
    }
  }
}
export function playCapture(type:string,base64:string){
  if(!getWeb())return null;
  return React.createElement(type.startsWith("audio/")?"audio":"video",{
    controls:true,playsInline:true,src:"data:"+type+";base64,"+base64,
    style:{width:"100%",maxHeight:260},
  });
}

// Outside a self-contained sketch only the user can choose which window is visible.
type StillVideo = {
  srcObject: CaptureStream | null; muted: boolean; playsInline: boolean;
  videoWidth: number; videoHeight: number; play(): Promise<void>; pause(): void;
};
type StillCanvas = {
  width: number; height: number; toDataURL(type: string): string;
  getContext(type:"2d"): { drawImage(video: StillVideo,x:number,y:number,w:number,h:number): void } | null;
};
export function screenPicture() {
  const web = getWeb() as (CaptureHost & {document?:{createElement(tag:"video"):StillVideo;createElement(tag:"canvas"):StillCanvas}}) | null;
  const devices = web?.navigator?.mediaDevices, doc = web?.document;
  if (!devices?.getDisplayMedia || !doc) return;
  return async (cancelled:()=>boolean) => {
    const stream = await devices.getDisplayMedia!({video:true,audio:false});
    let video: StillVideo|undefined;
    let timer:ReturnType<typeof setTimeout>|undefined;
    try {
      if(cancelled()) throw Error();
      video = doc.createElement("video");
      video.muted = video.playsInline = true;
      video.srcObject = stream;
      await Promise.race([video.play(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error()),5000)})]);
      const w=video.videoWidth,h=video.videoHeight;
      if(!w||!h||cancelled())throw Error();
      const canvas=doc.createElement("canvas"),ctx=canvas.getContext("2d");
      if(!ctx)throw Error();
      for(const limit of [1600,1200,900]){
        const k=Math.min(1,limit/Math.max(w,h));
        canvas.width=Math.round(w*k);canvas.height=Math.round(h*k);
        ctx.drawImage(video,0,0,canvas.width,canvas.height);
        const png=canvas.toDataURL("image/png");
        if(png.length<3900000)return png;
      }
      throw Error();
    } finally {
      clearTimeout(timer);
      stream.getTracks().forEach(track=>track.stop());
      if(video){video.pause();video.srcObject=null}
    }
  };
}

// The embedded document can measure its own layout, including fixed canvases.
// Use the actual column and host height budget. Never read the surrounding chat.
export const fitScript = String.raw`<script>
(()=>{
 let budget=0,zoom=false,queued=false,lastWidth=0;
 const sizing=document.createElement("style");
 sizing.textContent="body>main,body>section,body>article,body>div:not([role]){max-width:100%;box-sizing:border-box} img,video,svg[viewBox]{max-width:100%}";
 document.head.append(sizing);sizing.disabled=true;
 const fit=()=>{
   queued=false;
   const b=document.body,w=document.documentElement.clientWidth;
   if(!b||!w)return;

   sizing.disabled=true;
   b.style.zoom='';
   if(!zoom&&Math.max(b.scrollWidth,document.documentElement.scrollWidth)>w)sizing.disabled=false;
   // Flowing layouts and media get a chance to wrap before shrinking.
   const width=Math.max(w,b.scrollWidth,document.documentElement.scrollWidth);
   const h=Math.max(b.scrollHeight,b.getBoundingClientRect().height);
   // Leave long reading surfaces legible. The host can grow to their height.
   const ratio=Math.min(w/width,budget&&h>budget?Math.max(.70,budget/h):1);
   const scale=zoom?1:Math.floor(ratio*1000)/1000;
   if(scale>0&&scale<1)b.style.zoom=String(scale);
   lastWidth=w;
 };
 const queue=()=>{if(!queued){queued=true;requestAnimationFrame(fit)}};
 addEventListener('message',e=>{
   const v=e.data?.wayfinderFit;
   if(e.source!==parent||!v||!Number.isFinite(v.height))return;
   budget=v.height;zoom=!!v.zoom;queue();
 });
 addEventListener('resize',()=>{if(document.documentElement.clientWidth!==lastWidth)queue()});
 addEventListener('load',queue);
 addEventListener('DOMContentLoaded',()=>{
   let pending=false;
   new MutationObserver(()=>{if(!pending){pending=true;setTimeout(()=>{pending=false;queue()},120)}})
    .observe(document.body,{childList:true,subtree:true,characterData:true});
   document.fonts?.ready.then(queue);queue();
 });
})();
</script>`;

// File picking stays inside the mark, with no filesystem paths or clipboard access.
export function markFilePicker() {
  if (!getWeb()?.document) return;
  return (accept: string): Promise<File | undefined> => new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0]);
    input.oncancel = () => resolve(undefined);
    input.click();
  });
}

/** Preserve originals in a single batch, or leave the draft as it was. */
export async function pickOriginals(slots:number, limit:number, pasted?:File[]):Promise<Media[] | undefined> {
  const files=pasted ?? await new Promise<File[]>((resolve)=>{
    const input=document.createElement("input");
    input.type="file"; input.accept=pickerTypes; input.multiple=true;
    input.onchange=()=>resolve(Array.from(input.files ?? []));
    input.oncancel=()=>resolve([]);
    input.click();
  });
  if(files.length>slots || files.reduce((n,f)=>n+3*Math.ceil(f.size/3),0)>limit) return;
  const out: Media[]=[];
  for(const file of files){
    const type=format(file.name,file.type);
    if(!type || !validBytes(type,new Uint8Array(await file.arrayBuffer()))) throw Error("file");
    const base64=await new Promise<string>((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(String(reader.result).split(",")[1]);
      reader.onerror=reader.onabort=()=>reject(Error("read"));
      reader.readAsDataURL(file);
    });
    out.push({type,base64});
  }
  return out;
}

export async function markFile(file: File, limit: number) {
  if (!file.size) throw Error();
  if (file.type === "video/webm" || file.type === "video/mp4") {
    if (file.size > limit) return;
    const bytes = new Uint8Array(await file.slice(0,12).arrayBuffer());
    const head = String.fromCharCode(...bytes);
    if (file.type === "video/webm" ? !head.startsWith("\x1a\x45\xdf\xa3") : head.slice(4,8) !== "ftyp") throw Error();
    const base64 = await new Promise<string>((resolve,reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.onerror = reader.onabort = () => reject(Error());
      reader.readAsDataURL(file);
    });
    return {type:file.type,base64} as const;
  }
  if (!["image/png","image/jpeg","image/webp","image/bmp","image/avif","image/gif"].includes(file.type)) throw Error();
  if (file.size > 24 * 1024 * 1024) return;
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    for (const edge of [1600,1200,900,640]) {
      const scale = Math.min(1,edge/Math.max(image.width,image.height));
      canvas.width = Math.max(1,Math.round(image.width*scale));
      canvas.height = Math.max(1,Math.round(image.height*scale));
      canvas.getContext("2d")!.drawImage(image,0,0,canvas.width,canvas.height);
      const png = canvas.toDataURL("image/png");
      if (png.length < 3900000 && png.length * .75 <= limit) return png;
    }
  } finally { image.close(); }
}
