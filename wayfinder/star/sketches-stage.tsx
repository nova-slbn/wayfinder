// The floor under a sketch: one frame for A, one for B when something is put
// beside it. Both stay registered, so trying B never disturbs A.
import React, { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, useContext } from "react";
import { Platform, ScrollView, Text, View } from "react-native";
import type { PluginTheme } from "@getpaseo/plugin";
import { HtmlFrame as HostFrame, ScrollView as PanelScrollView, type HtmlFrameHandle } from "@getpaseo/plugin/client/ui";
import { runtimePrefix } from "../../shared/runtime";
import { checkpoint, hasView, resumeScript, sketchKey, sketchTitle } from "../../shared/logic/preview";
import { appThemeStyles, canRenderWebIframe, fitScript, mountSandboxedAppIframe } from "../../client/web";
import { isFragment, isReceiving, type Sketch } from "./found";
import { ink, type } from "./ink";
import { NOTICE, front, pageError, type Edit } from "./sketches-studio";
import { Notice } from "./sketches-words";
import { PictureScope, framePicture, offerPicture, pictureScript } from "./marks-pictures";

// Older hosts and the offline preview have no frame of their own.
const HtmlFrame = HostFrame as typeof HostFrame | undefined;
export const frames = () => !!HtmlFrame || canRenderWebIframe();
const DARK = "#0f151b";
/** The words the earlier view showed while a sketch was still arriving. */
export const RECEIVING = "receiving sketch";
/**
 * The floor cannot grow, so a sketch on it is fitted whole. Two ways are
 * tried and the one that leaves the page larger is kept. Shrinking the page
 * lets it lay out wider, which suits text; but a picture that keeps its
 * proportions only grows taller again, so the other way holds the page at its
 * own width and scales all of it, centred. "zoom" shows the page at its own
 * size and scrolls. A page that would have to go below LEAST is only narrowed
 * to the floor, and scrolls.
 */
export const floorScript = String.raw`<script>
(()=>{
 const LEAST=.4,root=document.documentElement;
 let zoom=false,queued=false,seen='';
 const sizing=document.createElement("style");
 sizing.textContent="body>main,body>section,body>article,body>div:not([role]){max-width:100%;box-sizing:border-box} img,video,svg[viewBox]{max-width:100%}";
 document.head.append(sizing);sizing.disabled=true;
 const cut=n=>Math.floor(n*1000)/1000;
 // The scale at which the page, laid out again at each step, fits. 0 when it never does.
 const reflow=(b,w,room)=>{
   let scale=1;b.style.zoom='';
   for(let i=0;i<8;i++){
     const over=Math.max(root.scrollWidth/w,room?root.scrollHeight/room:0);
     if(over<=1.002)return scale;
     scale=cut(scale/over);
     if(scale<LEAST)break;
     b.style.zoom=String(scale);
   }
   b.style.zoom='';
   return 0;
 };
 const fit=()=>{
   queued=false;
   const b=document.body,w=root.clientWidth,room=root.clientHeight;
   if(!b||!w||!room)return;
   seen=w+'x'+room;
   sizing.disabled=true;b.style.zoom=b.style.width=b.style.marginInline='';
   if(zoom)return;
   if(Math.max(b.scrollWidth,root.scrollWidth)>w)sizing.disabled=false;
   const wide=root.scrollWidth>w+1,tall=root.scrollHeight;
   if(!wide&&tall<=room+1)return;
   const own=getComputedStyle(b).width;
   const again=reflow(b,w,room);
   let whole=wide?0:cut(room/tall);
   if(whole>again&&whole>=LEAST){
     b.style.width=own;b.style.marginInline='auto';
     for(let i=0;i<4;i++){
       b.style.zoom=String(whole);
       const over=root.scrollHeight/room;
       if(over<=1.002)break;
       whole=cut(whole/over);
     }
   }else if(!again)reflow(b,w,0);
 };
 const queue=()=>{if(!queued){queued=true;requestAnimationFrame(fit)}};
 addEventListener('message',e=>{
   const v=e.data?.wayfinderFit;
   if(e.source!==parent||!v)return;
   zoom=!!v.zoom;queue();
 });
 addEventListener('resize',()=>{if(root.clientWidth+'x'+root.clientHeight!==seen)queue()});
 addEventListener('load',queue);
 addEventListener('DOMContentLoaded',()=>{
   let pending=false;
   new MutationObserver(()=>{if(!pending){pending=true;setTimeout(()=>{pending=false;queue()},120)}})
    .observe(document.body,{childList:true,subtree:true,characterData:true});
   document.fonts?.ready.then(queue);queue();
 });
})();
</script>`;
/** How a `ui` sketch is drawn. The room that owns the stage supplies it. */
export type UiStage = ComponentType<{ source: string; agentId?: string; fragment?: boolean; receiving?: boolean }>;
type Mounted = { title: string; style: { height: string; borderRadius: string; colorScheme: string }; contentWindow?: { postMessage(m: unknown, o: string): void }; addEventListener(n: "load", f: () => void): void };

/** One sketch, alive. Its remembered view state returns when it is shown again. */
/** `auto` lets the page say how tall it is, up to the budget, as a sketch in a conversation does. */
export function Frame({ html, title, viewKey, theme, zoom, budget, attempt, auto, picture, onView, onFail }: { picture?: boolean; html: string; title: string; viewKey: string; theme: PluginTheme; zoom: boolean; budget: number; attempt: number; auto?: boolean; onView(): void; onFail(key: string): void }) {
  const page = useMemo(() => pictureScript + resumeScript(viewKey) + runtimePrefix(html) + html, [viewKey, html, attempt]);
  const host = useRef<View>(null);
  const handle = useRef<HtmlFrameHandle>(null);
  const [tall, grow] = useState(180);
  const live = useRef({ theme, onView, onFail, fit: { height: budget, zoom }, post: (_: unknown) => {} });
  Object.assign(live.current, { theme, onView, onFail, fit: { height: budget, zoom } });
  // A running sketch can hand "draw" a picture of itself; nothing is taken until asked.
  const camera = useMemo(() => framePicture((m) => (HtmlFrame ? handle.current?.postMessage(m) : live.current.post(m))), []);
  const part = useContext(PictureScope);
  useEffect(() => (picture ? offerPicture({ name: title, take: camera.take }, part) : undefined), [picture, title, camera, part]);
  const hear = useCallback((data: unknown) => {
    camera.hear(data);
    const first = !hasView(viewKey);
    checkpoint(viewKey, data);
    if (first && hasView(viewKey)) live.current.onView();
  }, [viewKey, camera]);
  const failed = useCallback(() => live.current.onFail(viewKey), [viewKey]);
  const fit = useCallback(() => {
    if (!live.current.fit.height) return;
    const message = { wayfinderFit: live.current.fit };
    if (HtmlFrame) handle.current?.postMessage(message);
    else live.current.post(message);
  }, []);
  const colours = JSON.stringify(theme.colors);
  useEffect(() => {
    if (HtmlFrame || !canRenderWebIframe()) return;
    const release = mountSandboxedAppIframe(host.current, { html: (auto ? fitScript : floorScript) + page, theme: live.current.theme, height: auto ? live.current.fit.height || 180 : 180, fixed: !auto, onHeight: grow, onError: failed, onMessage: hear });
    const frame = (host.current as unknown as { firstChild?: Mounted } | null)?.firstChild;
    if (frame) {
      frame.title = title;
      if (!auto) frame.style.height = "100%";
      frame.style.borderRadius = "0";
      // A frame is only see-through when it and its page agree on a colour scheme.
      frame.style.colorScheme = "light";
      live.current.post = (m) => frame.contentWindow?.postMessage(m, "*");
      // A page that reports its own height is never also scaled to a budget.
      if (!auto) frame.addEventListener("load", fit);
    }
    return () => {
      live.current.post = () => {};
      release();
    };
  }, [page, attempt, colours, title, hear, failed, fit, auto]);
  useEffect(() => {
    if (HtmlFrame || !auto) fit();
  }, [budget, zoom, fit, auto]);
  if (!HtmlFrame) return <View ref={host} style={auto ? { width: "100%", minHeight: tall } : { flex: 1 }} />;
  const frame = auto ? (
    <HtmlFrame key={attempt} ref={handle} html={appThemeStyles(theme) + fitScript + page} height={budget} autoHeight={{ min: 80, max: Math.max(budget, 2400) }} scrollEnabled={zoom || undefined} onLoad={fit} onError={failed} onMessage={hear} testID="genui-app-preview" />
  ) : (
    <HtmlFrame key={attempt} ref={handle} html={appThemeStyles(theme) + floorScript + page} fill scrollEnabled onLoad={fit} onError={failed} onMessage={hear} testID="wayfinder-star-sketch" />
  );
  // Paseo's horizontal surface blocks the shell's panel pans. Keep its
  // content exactly one viewport wide so the sketch owns the drag.
  return Platform.OS === "android" || Platform.OS === "ios" ? (
    <PanelScrollView horizontal scrollEnabled={false} contentContainerStyle={{ flex: 1 }}>
      <View style={{ flex: 1 }}>{frame}</View>
    </PanelScrollView>
  ) : (
    frame
  );
}

export function Stage({ sketch, scope, edit, shown, zoom, theme, agentId, failed, attempts, ui: UiSketch, onView, onFail }: { sketch: Sketch; scope: string; edit: Edit; shown: boolean; zoom: boolean; theme: PluginTheme; agentId?: string; failed: Record<string, boolean>; attempts: Record<string, number>; ui?: UiStage; onView(): void; onFail(key: string): void }) {
  const [size, measure] = useState({ w: 0, h: 0 });
  const wide = size.w >= 720;
  const side = front(edit);
  const receiving = isReceiving(sketch);
  const fragment = isFragment(sketch) && !receiving;
  const cells: ["A" | "B", string][] = edit.other === undefined ? [["A", sketch.source]] : [["A", sketch.source], ["B", edit.other]];
  return (
    <View onLayout={(e) => measure({ w: Math.round(e.nativeEvent.layout.width), h: Math.round(e.nativeEvent.layout.height) })} style={{ display: shown ? "flex" : "none", flex: 1, flexDirection: "row", gap: 12, backgroundColor: DARK }}>
      {sketch.kind === "ui" ? (
        <ScrollView style={{ flex: 1 }}>{UiSketch && <UiSketch source={sketch.source} agentId={agentId} fragment={fragment} receiving={receiving} />}</ScrollView>
      ) : receiving ? (
        <View accessibilityLiveRegion="polite" style={{ padding: 20, flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View aria-hidden style={{ flexDirection: "row", gap: 5 }}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={{ width: 6, height: 6, backgroundColor: ink.leaf.quiet }} />
            ))}
          </View>
          <Text style={{ ...type.act, fontSize: 14, color: ink.leaf.text }}>{RECEIVING}</Text>
        </View>
      ) : fragment || !frames() ? (
        <View style={{ padding: 20 }}>
          <Notice message={fragment ? NOTICE.incomplete : NOTICE.unavailable} />
        </View>
      ) : (
        cells.map(([name, value]) => {
          const key = sketchKey(scope, value, name);
          return (
            <View key={key} style={{ display: wide || name === side ? "flex" : "none", flex: 1, minWidth: 0, backgroundColor: theme.colors.surface0 }}>
              {cells.length > 1 && (
                <Text numberOfLines={1} style={{ ...type.fact, fontSize: 11, lineHeight: 20, paddingHorizontal: 10, color: name === side ? ink.leaf.accent : ink.leaf.quiet, fontWeight: name === side ? "700" : "400" }}>
                  {name + " · " + sketchTitle(value)}
                </Text>
              )}
              {failed[key] && (
                <View style={{ paddingHorizontal: 20 }}>
                  <Notice message={pageError(value)} />
                </View>
              )}
              <Frame picture={shown && name === side} html={value} title={cells.length > 1 && name === "B" ? "B · " + sketchTitle(value) : sketch.title} viewKey={key} theme={theme} zoom={zoom} budget={size.h} attempt={attempts[key] ?? 0} onView={onView} onFail={onFail} />
            </View>
          );
        })
      )}
    </View>
  );
}
