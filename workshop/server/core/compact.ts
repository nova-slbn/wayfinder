// A browser view of one revision. Candidate state and feedback delivery belong to Line.
import { escapeHtml as esc } from "./markup.ts";
import type { Mark } from "./trial.ts";
import { offlinePolicy } from "../../shared/offline-policy.ts";

import { recordingFormats } from "./transcribe.ts";
import { compactEditor } from "./compact-editor.ts";
import type { CompactMedia } from "./compact-feedback.ts";
import { intents, intentLabels, type Intent, MAX_FEEDBACK_BYTES, MAX_FEEDBACK_FILES } from "../../shared/feedback.ts";

export interface CompactTrial {
  nativeMarks?: string;
  title: string;
  project: string;
  revision: string;
  round: number;
  lastFeedback: string;
  works: string;
  fails: string;
  items: { title: string; expect: string; proofPath?: string }[];
}

export function intentField(value: Intent = "change") {
  return `<label>Feedback type <select name="intent">${intents.map(key =>
    `<option value="${key}"${key === value ? " selected" : ""}>${intentLabels[key]}</option>`).join("")}</select></label>`;
}

export type CompactDraft = { intent?: Intent; text: string; marks: Mark[]; media?: CompactMedia; notes?: string[]; nativeSelection?: string[] };

export function compactHtml(trial: CompactTrial, draft: CompactDraft, message = "", destination?: string, nativeMarkup = ""): string {
  const items = trial.items.map((item, i) => {
    const n = i + 1;
    const mark = draft.marks.find(mark => mark.item === n);
    const verdict = mark?.verdict;
    const choices = (["works", "fails"] as const).map(value =>
      `<label><input type="radio" name="mark${n}" value="${value}" ${verdict === value ? "checked" : ""}> ${esc(trial[value])}</label>`).join("");
    return `<fieldset data-item="${n}"><legend>${esc(item.title)}</legend><p>${esc(item.expect)}</p>
      ${item.proofPath ? `<div class="stage"><button type="button" data-proof="${esc(item.proofPath)}">Try build</button></div><button hidden type="button" data-place="${n}">Pin a comment</button><div class="pins"></div>` : ""}
      <div class="choices">${choices}</div><div data-feedback="item-${n}"><textarea aria-label="Mark note" placeholder="Mark note" name="note${n}" maxlength="4000">${esc(draft.notes?.[i] ?? mark?.note ?? "")}</textarea></div></fieldset>`;
  }).join("");
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(trial.title)} · assembly</title><style>
:root{font:16px/1.4 system-ui;color:#292922;background:#f6f4eb;accent-color:#2d493d}
*{box-sizing:border-box}body{width:min(100%,530px);margin:auto;padding:12px}
pre,legend{overflow-wrap:anywhere}h1{font:600 1.5rem/1.2 Georgia,serif;margin:.25rem 0 1rem}
fieldset{min-width:0;margin:0 0 1rem;padding:0;border:0}legend{font-weight:650;padding:0}
fieldset p{margin:.25rem 0}.choices,footer{display:flex;gap:1rem;flex-wrap:wrap}
button,textarea{font:inherit;background:none;border:0;padding:0;color:inherit}
button,label{cursor:pointer}button,.choices label{min-height:44px}
button{font-weight:550;color:#295441}button[value=send]{font-weight:750}
button:disabled{opacity:.55}button:enabled:is(:hover,:active,:focus-visible),label:has(:focus-visible){color:#8e3608}
button:focus-visible,textarea:focus-visible{outline:none}button:focus-visible,label:has(:focus-visible){text-decoration:underline}
.choices label{display:flex;align-items:center;gap:.3rem}.choices input{margin:0}
.choices label:has(:checked){font-weight:700;color:#295441}
textarea{display:block;width:100%;min-height:44px;resize:vertical;field-sizing:content}
textarea:focus{color:#8e3608}textarea::placeholder{color:#68675e}
.stage{position:relative}.stage:has([data-proof]) .dot{display:none}.stage:has(iframe){line-height:0}.dot:enabled:is(:hover,:active,:focus-visible){background:#8e3608;color:white}.dot{min-height:0;width:32px;height:32px;touch-action:none;cursor:grab;position:absolute;transform:translate(-50%,-50%);border-radius:100%;padding:0;background:#2d493d;color:white}.overlay{position:absolute;inset:0;background:#ffffff38;cursor:crosshair}.pins>div{margin:.5rem 0}audio{max-width:100%;vertical-align:middle}[data-feedback] button,.pins button{margin-right:1rem}iframe{width:100%;height:min(46vh,24rem);border:0;background:white}pre{white-space:pre-wrap}small{color:#57574e}</style>
<header><small>${esc(trial.project)} · ${esc(trial.revision.slice(0, 7))} · round ${trial.round}</small><h1>${esc(trial.title)}</h1>
</header>
<form method="post" data-destination="${esc(destination ?? "")}"><input type="hidden" name="lastFeedback" value="${esc(trial.lastFeedback)}"><input type="hidden" name="media" value="${esc(JSON.stringify(draft.media ?? { pins: [], files: [] }))}"><main>${items}${nativeMarkup}</main><div data-feedback="general"><textarea id="notes" aria-label="Feedback" placeholder="Feedback" rows="2" name="text" maxlength="4000">${esc(draft.text)}</textarea></div>
${intentField(draft.intent)}
<footer><button name="action" value="save">Save draft</button><button name="action" value="send">Send to agent</button></footer>
<pre role="status">${esc(message)}</pre></form>
<script>
if(location.hash==='#saved')document.querySelector('[role=status]').textContent='Draft saved for this revision.';
for(const button of document.querySelectorAll('[data-proof]')) button.onclick=()=>{
  const frame=document.createElement('iframe');frame.title='Running trial app';frame.sandbox='allow-scripts';frame.referrerPolicy='no-referrer';
  frame.src=button.dataset.proof;button.closest('fieldset').querySelector('[data-place]').hidden=false;button.replaceWith(frame);
};
document.querySelector('form').onsubmit=e=>{if(e.target.dataset.busy){e.preventDefault();return}e.target.dataset.busy='1'};
window.onpageshow=()=>delete document.querySelector('form').dataset.busy;
const audioTypes=${JSON.stringify(Object.keys(recordingFormats))};
const MAX_FILES=${MAX_FEEDBACK_FILES},MAX_BYTES=${MAX_FEEDBACK_BYTES};
${compactEditor}
</script></html>`;
}

export const proofHeaders = {
  "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy": "sandbox allow-scripts; " + offlinePolicy,
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "no-store",
};
