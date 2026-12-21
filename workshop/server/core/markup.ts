import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { markupText, type MarkupImage, type MarkupMark } from "../../shared/markup.ts";
import { run } from "./run.ts";

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function pngSize(bytes: Buffer) {
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

export function loadMarkupImage(file: string): MarkupImage {
  const bytes = readFileSync(file);
  return { mime: "image/png", base64: bytes.toString("base64"), ...pngSize(bytes) };
}

function overlay(width: number, height: number, marks: MarkupMark[]): string {
  let number = 0;
  const shapes = marks.map((mark) => {
    if (mark.kind === "comment") {
      const x = mark.at.x * width;
      const y = mark.at.y * height;
      const radius = width / 62;
      return `<circle cx="${x}" cy="${y}" r="${radius}" stroke="#161616" fill="${mark.color}"/>
        <text x="${x}" y="${y + radius * 0.46}" text-anchor="middle" font-family="sans-serif" font-weight="700"
          font-size="${radius * 1.3}" fill="#161616">${++number}</text>`;
    }
    if (mark.kind === "draw") {
      const points = mark.points.map(({ x, y }) => `${x * width},${y * height}`);
      if (points.length === 1) return `<circle cx="${mark.points[0].x * width}" cy="${mark.points[0].y * height}" r="${width / 540}" fill="${mark.color}"/>`;
      return `<polyline points="${points.join(" ")}" fill="none" stroke="${mark.color}" stroke-linecap="round" stroke-linejoin="round" stroke-width="${width / 270}"/>`;
    }
    if (mark.kind === "fill") return `<rect x="${Math.min(mark.start.x, mark.end.x) * width}" y="${Math.min(mark.start.y, mark.end.y) * height}"
      width="${Math.abs(mark.start.x - mark.end.x) * width}" height="${Math.abs(mark.start.y - mark.end.y) * height}" fill="${mark.color}"/>`;
    const { lines, fontRatio } = markupText(mark.at, mark.text);
    const font = fontRatio * width;
    return lines.map((line, i) => `<text x="${mark.at.x * width}" y="${mark.at.y * height + font * (0.84 + i * 1.2)}"
      font-family="sans-serif" font-size="${font}" font-weight="600" fill="${mark.color}" stroke="black"
      stroke-width="${font / 11}" paint-order="stroke">${escapeHtml(line.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ""))}</text>`).join("");
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${shapes.join("")}</svg>`;
}

export async function renderMarkup(source: string, folder: string, name: string, marks: MarkupMark[]): Promise<string> {
  const { width, height } = pngSize(readFileSync(source));
  const layer = join(folder, "markup-layer.svg");
  const output = join(folder, name);
  writeFileSync(layer, overlay(width, height, marks));
  const rendered = await run("ffmpeg", ["-v", "error", "-i", source, "-c:v", "librsvg", "-i", layer, "-filter_complex_threads", "1",
    "-filter_complex", "overlay=format=auto", "-frames:v", "1", output], { timeoutMs: 30000 });
  if (rendered.code !== 0) throw new Error(rendered.out);
  return output;
}
