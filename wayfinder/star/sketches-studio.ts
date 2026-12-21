// What a person has done to one sketch: the version beside it, the side in
// front, and a copy being edited. Pure, so it can be kept and tested.
import { sketchTitle } from "../../shared/logic/preview";

export type Edit = { other?: string; side: "A" | "B"; draft: string | null };
export const FRESH: Edit = { side: "A", draft: null };

/** The same key the earlier room used, so one sketch in one scope has one memory. */
export const editKey = (scope: string, source: string) => scope + "\n" + source;
export const recall = (edits: ReadonlyMap<string, Edit>, key: string): Edit => edits.get(key) ?? FRESH;
/** Only a comparison or an unsent edit is worth remembering. */
export function retain(edits: Map<string, Edit>, key: string, edit: Edit) {
  if (edit.draft !== null || edit.other !== undefined) edits.set(key, edit);
  else edits.delete(key);
}
/** The source in front. A is never replaced; B is whatever was put beside it. */
export const selected = (edit: Edit, html: string) => (edit.side === "B" && edit.other !== undefined ? edit.other : html);
export const front = (edit: Edit): "A" | "B" => (edit.side === "B" && edit.other !== undefined ? "B" : "A");
export const compared = (edit: Edit, version: string): Edit => ({ ...edit, other: version, side: "B" });
export const turned = (edit: Edit, side: "A" | "B"): Edit => ({ ...edit, side });
export const editing = (edit: Edit, html: string): Edit => ({ ...edit, draft: selected(edit, html) });
export const typed = (edit: Edit, draft: string): Edit => ({ ...edit, draft });
export const cancelled = (edit: Edit): Edit => ({ ...edit, draft: null });
/** An untouched copy of A starts from A's remembered view; anything else starts clean. */
export const copiesView = (edit: Edit, html: string) => edit.draft === html && edit.other !== html;
export const tried = (edit: Edit): Edit => (edit.draft === null ? edit : { other: edit.draft, side: "B", draft: null });
export const unsent = (edit: Edit, html: string) => edit.draft !== null && edit.draft !== selected(edit, html);
export const tabs = (html: string, other: string) => ["A · " + sketchTitle(html), "B · " + sketchTitle(other)] as const;

export type Finding = "idle" | "loading" | "ready" | "failed";
export const compareWord = (status: Finding, menu: boolean) => (status === "loading" ? "finding…" : status === "failed" ? "retry" : menu ? "hide versions" : "compare");
/** What goes out: the source in front, with its view state only when it was pinned. */
export const handoff = (pinned: { prefix: string } | undefined, html: string) => (pinned?.prefix ?? "") + html;
export const pinnedFact = (side: "A" | "B" | undefined, json: string) => (side ? side + " · " : "") + "pinned JSON " + json;

export const NOTICE = {
  incomplete: "Things left as they were\nwayfinder did not run this sketch. Its closing fence is missing.\nOpen source to recover the fragment.\nWF-PREVIEW-INCOMPLETE",
  unavailable: "Things left as they were\nThis client has no wayfinder preview frame. Open source to copy the HTML.\nWF-PREVIEW-UNAVAILABLE",
  frame: "Things left as they were\nThis sketch tries to read a separate frame. Its contents are private to that frame.\nUse postMessage to exchange the values.\nWF-PREVIEW-ERROR",
  page: "Things left as they were\nThe sketch reported a page error.\nWF-PREVIEW-ERROR",
  versions: "Things I could not read\nwayfinder kept this sketch open. I could not read recent previews.\nRetry the conversation lookup.\nWF-PREVIEW-HISTORY",
  copy: "Things left as they were\nwayfinder could not copy the source. Select the text to copy it.\nWF-PREVIEW-COPY",
  export: "Things left as they were\nwayfinder could not start the download. Copy the sketch source.\nWF-PREVIEW-EXPORT",
  spec: "I kept the source.\nInspect the source before using it.\ngenui-spec",
  specIncomplete: "I kept the answer as text.\nIts closing fence is missing.\nOpen source to copy it.\ngenui-spec-incomplete",
} as const;
export const pageError = (html: string) => (/\.content(Document|Window\.document)\b/.test(html) ? NOTICE.frame : NOTICE.page);
/** A notice is a heading, its observations, and the stable code alone on the last line. */
export function parts(message: string) {
  const lines = message.split(/\n+/).filter(Boolean);
  const code = lines.pop() ?? "";
  return { heading: lines.shift() ?? "", lines, code };
}
