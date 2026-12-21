declare const WF_REACT: string;
declare const WF_JSX: string;
export const capabilities = {
  format: "offline HTML with inline CSS and JavaScript",
  react:
    'React 19 and ReactDOM.createRoot in the sketch frame. Request with <meta name="wayfinder-runtime" content="react"> or use JSX.',
  jsx: 'Use <script type="text/jsx"> after the root element. Inline JSX compiles locally. Imports there are limited to react, react-dom and react-dom/client. No Babel global.',
  frames:
    "Use srcdoc and postMessage with source checks. Each child needs its own dependencies. No direct child DOM access, remote scripts or package downloads.",
  state:
    "In conversation previews window.genui.remember(value) saves small non-sensitive JSON for reopening.",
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
  const explicit =
    /<meta\b[^>]*\bname\s*=\s*["']?wayfinder-runtime\b[^>]*\bcontent\s*=\s*["']?react\b/i.test(
      html,
    );
  // Support older inline sketches with a direct mount, without changing capability probes.
  const mount =
    /\bReactDOM\s*\.\s*(?:createRoot|hydrateRoot)\s*\(/.test(html) &&
    !/\b(?:var|let|const|function|class)\s+ReactDOM\b|\b(?:window|globalThis)\.ReactDOM\s*=/.test(
      html,
    );
  if (!(jsx || explicit || mount) || typeof WF_REACT === "undefined") return "";
  const script = (s: string) =>
    "<script>" + s.replace(/<\/script/gi, "<\\/script") + "</script>\n";
  return script(WF_REACT) + (jsx ? script(WF_JSX) : "");
}
