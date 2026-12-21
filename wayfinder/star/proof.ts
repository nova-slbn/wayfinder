// Fetch one live proof. The host sends small builds whole and large ones in parts.
import { LIVE_CHUNK, type LiveRequest, type LiveResult, type MarkupTarget } from "../../workshop/shared/markup.ts";
import { liveDocument } from "../../workshop/client/live-document.ts";

/**
 * A proof draws its page colour on the body, and a browser spreads that colour over the whole
 * window. The frame's own picture of itself does not: it asks for the colour of the root, finds
 * none and paints white, which shows as a band under a body shorter than the window. So the
 * picture-taker the frame was given is handed the body's colour whenever the root has none.
 * Nothing the proof shows on screen is touched.
 */
const GROUND = `<script>(()=>{
  const clear = c => !c || c === "transparent" || /^rgba\\(.*,\\s*0\\)$/.test(c);
  const lib = window.htmlToImage, take = lib && lib.toPng;
  if (!take) return;
  lib.toPng = (node, options) => {
    const root = document.documentElement, body = document.body;
    if (node === root && body && clear(getComputedStyle(root).backgroundColor)) {
      const colour = getComputedStyle(body).backgroundColor;
      if (!clear(colour)) options = { ...options, backgroundColor: colour };
    }
    return take.call(lib, node, options);
  };
})()</script>`;
/** The proof with its ground kept in its own pictures. The doctype stays first, where the frame looks for it. */
export function grounded(html: string): string {
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html)?.[0] ?? "";
  return doctype + GROUND + html.slice(doctype.length);
}

export type ProofRead = { ok: true; document: string } | { ok: false; message: string };
export async function readProof(
  ask: (request: LiveRequest) => Promise<LiveResult>,
  target: MarkupTarget,
  wanted: () => boolean = () => true,
): Promise<ProofRead | undefined> {
  const opened = await ask({ action: "open", target });
  if (!wanted()) return;
  if (!opened.ok) return { ok: false, message: opened.message };
  let html = opened.html;
  if (!html && opened.size && opened.fileKey) {
    const bytes = new Uint8Array(opened.size);
    for (let offset = 0; offset < bytes.length; offset += LIVE_CHUNK) {
      const part = await ask({ action: "chunk", target, offset, fileKey: opened.fileKey });
      if (!wanted()) return;
      if (!part.ok || !part.data) return { ok: false, message: part.message };
      bytes.set(Uint8Array.from(atob(part.data), (c) => c.charCodeAt(0)), offset);
    }
    html = new TextDecoder().decode(bytes);
  }
  return html ? { ok: true, document: liveDocument(grounded(html)) } : { ok: false, message: "" };
}
