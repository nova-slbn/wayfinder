import { compile } from "./core";
import { children } from "./core/validate";
import type { Expr } from "./core/ast";
import type { MessageSegment } from "./segment";

function brief(text:string) {
  const line=text.trim().replace(/\s+/g," ");
  return line.length>64 ? line.slice(0,36)+"…"+line.slice(-24) : line;
}

export function targetLabel(part: MessageSegment) {
  if (part.kind==="text") return "text · "+brief(part.text);
  if (part.language==="app") return "app · "+brief(part.code.match(/<title[^>]*>([^<]+)/i)?.[1] ?? "HTML");
  const {program}=compile(part.code);
  if (!program) return "UI source";
  const types=new Set<string>();
  const seen=new Set<Expr>();
  let title="", fallback="";
  const stack=[...program.roots].reverse();
  while (stack.length) {
    const expr=stack.pop()!;
    if (seen.has(expr)) continue;
    seen.add(expr);
    if (expr.type==="ident") {
      const value=program.named.get(expr.name)?.value;
      if (value) stack.push(value);
    }
    if (expr.type==="call") {
      const first=expr.args[0] ?? expr.named.find(a=>a.name===(expr.name==="File"?"path":"title"))?.value;
      const value=first?.type==="literal" && typeof first.value==="string" ? first.value : "";
      if (expr.name==="Card") title ||= value;
      if (expr.name==="File") {
        types.add(/\.html?$/i.test(value) ? "HTML" : /\.(mp4|webm)$/i.test(value) ? "video" : "file");
        fallback ||= value.split(/[\\/]/).pop() ?? "";
      } else if (/^(Timeline|Table|EditableTable|Chart|Form|Map|Audio|Slider|Image|Video)$/.test(expr.name)) {
        types.add(expr.name);
      } else if (expr.name==="Heading") title ||= value;
    }
    stack.push(...[...children(expr)].reverse());
  }
  return [Array.from(types).join(" + ") || "interactive",brief(title || fallback)].filter(Boolean).join(" · ");
}
