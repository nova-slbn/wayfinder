// Views that can hand over a picture of themselves to draw on. A destination
// offers one while its work is on the floor; nothing is taken until "draw".
// This is the one place the drawing library is carried from.
import { createContext, useContext, useSyncExternalStore } from "react";
import snapshotLibrary from "../../workshop/client/vendor/snapshot.ts";
import { LIMITS, picture } from "./marks-draft";

export type Picture = { name: string; take: () => Promise<string> };
type Offer = { picture: Picture; scope?: string };
let offered: Offer[] = [];
let views = new Map<string | undefined, Picture[]>();
const watchers = new Set<() => void>();
const tell = () => {
  views = new Map();
  watchers.forEach((w) => w());
};

/**
 * Offer a picture of a view. Returns the way to withdraw it. A picture
 * offered with a scope is seen only by marks standing in that scope.
 */
export function offerPicture(picture: Picture, scope?: string) {
  const offer: Offer = { picture, scope };
  offered = [...offered, offer];
  tell();
  return () => {
    offered = offered.filter((o) => o !== offer);
    tell();
  };
}
/**
 * Which part of a page a mark stands in. Inside one, "draw" is offered the
 * pictures of that part only: a reply's mark never draws on another reply's sketch.
 */
export const PictureScope = createContext<string | undefined>(undefined);
/** Take the pictures a view of this name has offered without a scope into this one. */
export function adoptPictures(scope: string, name: string) {
  let changed = false;
  for (const offer of offered)
    if (offer.scope === undefined && offer.picture.name === name) {
      offer.scope = scope;
      changed = true;
    }
  if (changed) tell();
}
const watch = (w: () => void) => {
  watchers.add(w);
  return () => void watchers.delete(w);
};
const seen = (scope?: string) => {
  let list = views.get(scope);
  if (!list) views.set(scope, (list = offered.filter((o) => o.scope === scope).map((o) => o.picture)));
  return list;
};
/** The pictures offered where this mark stands. */
export function usePictures() {
  const scope = useContext(PictureScope);
  return useSyncExternalStore(watch, () => seen(scope), () => seen(scope));
}

// A view that runs in its own frame cannot be photographed from outside. Its
// document carries this script instead and answers one numbered request with
// a PNG of what is in view, or with nothing. The picture is made inside the
// frame; nothing is fetched, and the frame never sees the page around it.
const inline = (code: string) => "<script>" + code.replace(/<\/script/gi, "<\\/script") + "</script>";
const answer = `;(()=>{
const clear=(c)=>!c||c==="transparent"||/,\\s*0\\)$/.test(c);
addEventListener("message",async(e)=>{
  const m=e.data;
  if(!m||m.type!=="wayfinder.picture"||!Number.isSafeInteger(m.id))return;
  let png=null;
  try{
    const w=innerWidth,h=innerHeight,k=Math.min(1,1600/Math.max(w,h));
    // What lies behind a see-through page is the asker's to say.
    const under=typeof m.ground==="string"&&/^#[0-9a-f]{3,8}$/i.test(m.ground)?m.ground:"#ffffff";
    let own=getComputedStyle(document.body).backgroundColor;
    if(clear(own))own=getComputedStyle(document.documentElement).backgroundColor;
    const svg=await htmlToImage.toSvg(document.documentElement,{width:w,height:h,canvasWidth:w,canvasHeight:h,pixelRatio:k,backgroundColor:clear(own)?under:own,
      style:{transform:"translate("+-scrollX+"px,"+-scrollY+"px)",transformOrigin:"top left"}});
    const image=new Image();
    await new Promise((ok,no)=>{image.onload=ok;image.onerror=no;image.src=svg});
    const canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(w*k));canvas.height=Math.max(1,Math.round(h*k));
    const c=canvas.getContext("2d");
    c.fillStyle=under;c.fillRect(0,0,canvas.width,canvas.height);
    c.drawImage(image,0,0,canvas.width,canvas.height);
    const out=canvas.toDataURL("image/png");
    if(out.length<${LIMITS.picture})png=out;
  }catch{}
  parent.postMessage({type:"wayfinder.pictured",id:m.id,png},"*");
});
})();`;
/** Put this in a frame's document (its policy must allow `img-src data:`). */
export const pictureScript = inline(snapshotLibrary) + inline(answer);

let asked = 0;
/**
 * The two ends of asking a frame for its picture. Give it the way to post a
 * message into the frame, pass every message the frame sends to `hear`, and
 * offer `take`. One request is open at a time: asking again, an answer to an
 * earlier request, one that is not a whole PNG of a size a mark can hold, or
 * none in time, all end without a picture. `ground` is the paper under the frame.
 */
export function framePicture(post: (message: unknown) => void, wait = 15000, ground?: string) {
  let pending: { id: number; settle(png?: unknown): void } | undefined;
  return {
    /** A message from the frame. True when it answered the open request. */
    hear(message: unknown) {
      const m = message as { type?: unknown; id?: unknown; png?: unknown } | null;
      if (!pending || !m || typeof m !== "object" || m.type !== "wayfinder.pictured" || m.id !== pending.id) return false;
      pending.settle(m.png);
      return true;
    },
    take: () =>
      new Promise<string>((resolve, reject) => {
        pending?.settle();
        const id = ++asked;
        const timer = setTimeout(() => pending?.id === id && pending.settle(), wait);
        pending = {
          id,
          settle(png) {
            clearTimeout(timer);
            pending = undefined;
            if (picture(png)) resolve(png);
            else reject(new Error("picture"));
          },
        };
        try {
          post({ type: "wayfinder.picture", id, ...(ground ? { ground } : {}) });
        } catch {
          pending.settle();
        }
      }),
    /** The frame is gone; nothing more will come. */
    drop: () => pending?.settle(),
  };
}
