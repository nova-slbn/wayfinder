declare const WF_REACT: string;
declare const WF_JSX: string;

const WF_UI_CSS =
  ":root{--wf-bg:#f8fafc;--wf-surface:#ffffff;--wf-surface-2:#f1f5f9;--wf-fg:#0f172a;--wf-muted:#475569;--wf-accent:#2563eb;--wf-accent-fg:#ffffff;--wf-good:#059669;--wf-warn:#d97706;--wf-bad:#dc2626;--wf-border:#e2e8f0;--wf-radius:10px;--wf-font-sans:system-ui,-apple-system,sans-serif;--wf-font-mono:ui-monospace,SFMono-Regular,monospace}" +
  "@media (prefers-color-scheme:dark){:root{--wf-bg:#0f172a;--wf-surface:#1e293b;--wf-surface-2:#273449;--wf-fg:#f1f5f9;--wf-muted:#94a3b8;--wf-accent:#60a5fa;--wf-accent-fg:#0f172a;--wf-border:#334155}}" +
  "[data-theme=light]{--wf-bg:#f8fafc;--wf-surface:#ffffff;--wf-fg:#0f172a;--wf-muted:#475569;--wf-border:#e2e8f0}" +
  "[data-theme=dark]{--wf-bg:#0f172a;--wf-surface:#1e293b;--wf-fg:#f1f5f9;--wf-muted:#94a3b8;--wf-border:#334155}" +
  "*,*::before,*::after{box-sizing:border-box}" +
  "body.wf-app,.wf-shell{margin:0;background:var(--wf-bg);color:var(--wf-fg);font-family:var(--wf-font-sans);line-height:1.45}" +
  ".wf-shell{max-width:1200px;margin:0 auto;padding:16px;width:100%}" +
  ".wf-stack{display:flex;flex-direction:column;gap:12px}" +
  ".wf-row{display:flex;flex-wrap:wrap;align-items:center;gap:10px}" +
  ".wf-between{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px}" +
  ".wf-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:12px}" +
  ".wf-grid-2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}" +
  ".wf-grid-3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}" +
  "@media (max-width:520px){.wf-grid-2,.wf-grid-3{grid-template-columns:minmax(0,1fr)}}" +
  ".wf-card{background:var(--wf-surface);border:1px solid var(--wf-border);border-radius:var(--wf-radius);padding:14px;min-width:0}" +
  ".wf-badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600;background:var(--wf-surface-2);color:var(--wf-fg);border:1px solid var(--wf-border)}" +
  ".wf-badge-good{color:var(--wf-good);border-color:var(--wf-good)}.wf-badge-warn{color:var(--wf-warn);border-color:var(--wf-warn)}.wf-badge-bad{color:var(--wf-bad);border-color:var(--wf-bad)}.wf-badge-accent{color:var(--wf-accent);border-color:var(--wf-accent)}" +
  ".wf-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:36px;padding:6px 14px;border-radius:calc(var(--wf-radius) - 2px);border:1px solid var(--wf-border);background:var(--wf-surface);color:var(--wf-fg);font:inherit;font-weight:600;cursor:pointer}" +
  ".wf-btn-primary{background:var(--wf-accent);color:var(--wf-accent-fg);border-color:var(--wf-accent)}" +
  ".wf-input{width:100%;min-height:36px;padding:6px 10px;border-radius:calc(var(--wf-radius) - 2px);border:1px solid var(--wf-border);background:var(--wf-surface);color:var(--wf-fg);font:inherit}" +
  ".wf-kpi{display:flex;flex-direction:column;gap:2px}.wf-kpi>span:first-child{font-size:12px;color:var(--wf-muted)}.wf-kpi>span:last-child{font:600 20px var(--wf-font-mono)}" +
  ".wf-table-wrap{width:100%;overflow-x:auto}.wf-table{width:100%;border-collapse:collapse;font-size:13px}.wf-table th,.wf-table td{padding:6px 10px;border-bottom:1px solid var(--wf-border);text-align:left}" +
  ".wf-muted{color:var(--wf-muted)}.wf-mono{font-family:var(--wf-font-mono)}" +
  "@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}";
export const capabilities = {
  format: "offline HTML with inline CSS and JavaScript",
  react:
    'React 19 and ReactDOM.createRoot in the sketch frame. Request with <meta name="wayfinder-runtime" content="react"> or use JSX.',
  jsx: 'Use <script type="text/jsx"> after the root element. Inline JSX compiles locally. Imports there are limited to react, react-dom and react-dom/client. No Babel global.',
  frames:
    "Use srcdoc and postMessage with source checks. Each child needs its own dependencies. No direct child DOM access, remote scripts or package downloads.",
  uiCss:
    'Offline UI token & utility stylesheet (--wf-bg, --wf-surface, --wf-fg, --wf-accent, .wf-shell, .wf-grid, .wf-card, .wf-row, .wf-stack, .wf-btn, .wf-badge, .wf-kpi, .wf-table). Request with <meta name="wayfinder-runtime" content="ui-css"> or "react,ui-css".',
  state:
    "In conversation previews window.wayfinder.remember(value) (alias window.genui.remember) saves small non-sensitive JSON for reopening.",
  check:
    "Call wayfinder_check with the complete HTML and optional click selectors. Inspect the actual target for layout, reversal, reduced motion and relevant inputs.",
};
export function runtimeGuide(medium = "") {
  if (
    !/\b(html5?|app|react|jsx|interactive|sketch|canvas|iframe|javascript|web|svg)\b/i.test(
      medium,
    )
  )
    return "";
  return Object.values(capabilities).join("\n");
}
export function runtimePrefix(html: string) {
  const jsx =
    /<script\b[^>]*\btype\s*=\s*["']?(?:text\/(?:jsx|babel)|application\/jsx)\b/i.test(
      html,
    );
  const metaContent = (word: string) =>
    new RegExp(
      "<meta\\b[^>]*\\bname\\s*=\\s*[\"']?wayfinder-runtime\\b[^>]*\\bcontent\\s*=\\s*(?:[\"'][^\"']*\\b" +
        word +
        "\\b[^\"']*[\"']|" +
        word +
        "\\b)",
      "i",
    ).test(html);
  const explicit = metaContent("react");
  const uiCss = metaContent("ui-css");
  // Support older inline sketches with a direct mount, without changing capability probes.
  const mount =
    /\bReactDOM\s*\.\s*(?:createRoot|hydrateRoot)\s*\(/.test(html) &&
    !/\b(?:var|let|const|function|class)\s+ReactDOM\b|\b(?:window|globalThis)\.ReactDOM\s*=/.test(
      html,
    );
  const style = uiCss ? '<style id="wf-ui-css">' + WF_UI_CSS + "</style>\n" : "";
  if (!(jsx || explicit || mount) || typeof WF_REACT === "undefined") return style;
  const script = (s: string) =>
    "<script>" + s.replace(/<\/script/gi, "<\\/script") + "</script>\n";
  return style + script(WF_REACT) + (jsx ? script(WF_JSX) : "");
}
