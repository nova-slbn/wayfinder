// Read a map document for its stations, and prepare it for the floor.
import { pictureScript } from "./marks-pictures";
import type { Selection } from "./journal-page";

export type Source = { repository?: string; revision?: string; path: string; symbol: string; span: string; test?: boolean; permalink?: string };
export type Station = { label: string; role: string; method: string; question?: string; gap?: string; sources: Source[] };
export type Route = { scope: string; stations: Record<string, Station>; order: string[] };

const START = "const dataset = ";
const text = (v: unknown) => (typeof v === "string" ? v : "");
/** The words the map itself uses for who acts at a station. */
export const ROLE: Record<string, string> = { work: "system", decision: "choice", human: "you" };

/** The stations a map document carries, in the order it draws them. Nothing when it cannot be read. */
export function routeOf(page: string): Route | undefined {
  const start = page.indexOf(START);
  const end = page.indexOf(";\nconst {positions", start);
  if (start < 0 || end < 0) return;
  try {
    const data = JSON.parse(page.slice(start + START.length, end)) as { scope?: unknown; stations?: unknown; positions?: unknown };
    if (!data.stations || typeof data.stations !== "object") return;
    const stations: Record<string, Station> = {};
    for (const [key, raw] of Object.entries(data.stations as Record<string, Record<string, unknown> | null>)) {
      if (!raw || typeof raw !== "object") continue;
      stations[key] = {
        label: text(raw.label) || key,
        role: text(raw.role),
        method: text(raw.method),
        question: text(raw.question) || undefined,
        gap: text(raw.gap) || undefined,
        sources: (Array.isArray(raw.sources) ? raw.sources : [])
          .filter((s): s is Record<string, unknown> => !!s && typeof s === "object")
          .map((s) => ({ repository: text(s.repository) || undefined, revision: text(s.revision) || undefined, path: text(s.path), symbol: text(s.symbol), span: text(s.span), test: s.test === true || undefined, permalink: text(s.permalink) || undefined })),
      };
    }
    const placed = data.positions && typeof data.positions === "object" ? Object.keys(data.positions as object).filter((k) => Object.hasOwn(stations, k)) : [];
    return { scope: text(data.scope), stations, order: [...placed, ...Object.keys(stations).filter((k) => !placed.includes(k))] };
  } catch {
    return;
  }
}

// The document already reports its station to the host. This lets the host
// name one in return, through the document's own navigation.
const LISTEN =
  '<script>addEventListener("message",function(e){var m=e.data;if(!m||m.type!=="wayfinder.show"||typeof m.key!=="string")return;go(m.key,m.mode==="source");if(m.mode==="revealed"){var b=document.querySelector("#question button");if(b)b.click()}})</script>';
// A mark can be drawn on the map, so the map hands over a picture of itself when asked.
/** The picture is drawn through an image the frame makes of itself, which its policy must allow. */
const POLICY = "style-src 'unsafe-inline'\">";
export const show = (point: Selection) => ({ type: "wayfinder.show", key: point.key, mode: point.mode });

/** The document as the floor runs it: embedded, and starting at the remembered station. */
export function mapDocument(page: string, resume?: Selection) {
  const at = resume ? { key: resume.key, mode: resume.mode } : null;
  return page
    .replace(POLICY, () => POLICY.replace("\">", "; img-src data: blob:\">"))
    .replace("<script>", () => LISTEN + pictureScript + "<script>")
    .replace("const dataset = {", () => 'const dataset = {"embedded":true,"resume":' + JSON.stringify(at).replaceAll("<", "\\u003c") + ",");
}
