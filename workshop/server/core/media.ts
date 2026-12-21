// Evidence shown inside the Line screen: pictures, recordings and text an agent published, made small
// enough to travel over the plugin's RPC. Paseo's plugin kit has no video player on phones, so a
// recording is also cut into stills the card steps through; desktops play the video itself.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { run } from "./run.ts";

export type MediaKind = "image" | "video" | "text";

const IMAGES = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"]);
const VIDEOS = new Set([".mp4", ".webm", ".mov", ".mkv", ".m4v", ".avi"]);
const TEXTS = new Set([".txt", ".log", ".md", ".json", ".jsonl", ".csv", ".tsv", ".diff", ".patch", ".xml", ".yml", ".yaml", ".out"]);
/** Text up to this many bytes is shown whole; of a longer one, its beginning and its end. */
const TEXT_WHOLE = 600 * 1024;
/** Pictures and videos up to this size go as they are; larger ones are made smaller first. */
const AS_IS = 3 * 1024 * 1024;

export function mediaKind(name: string): MediaKind | null {
  const ext = extname(name.split("?")[0]).toLowerCase();
  return IMAGES.has(ext) ? "image" : VIDEOS.has(ext) ? "video" : TEXTS.has(ext) ? "text" : null;
}

const MIME: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
  ".mp4": "video/mp4", ".webm": "video/webm",
};

export interface Shown {
  mime: string;
  base64: string;
}

export class Media {
  private dir: string;

  constructor(dataDir: string) {
    this.dir = join(dataDir, "media");
    mkdirSync(this.dir, { recursive: true });
  }

  /** The folder previews of this exact file version are kept in. */
  private cache(file: string, make = true): string {
    const stat = statSync(file);
    const key = createHash("sha1").update(`${file}\0${stat.size}\0${stat.mtimeMs}`).digest("hex").slice(0, 20);
    const dir = join(this.dir, key);
    if (make) mkdirSync(dir, { recursive: true });
    return dir;
  }

  private read(file: string, mime: string): Shown {
    return { mime, base64: readFileSync(file).toString("base64") };
  }

  /** A picture as it is when small and in a common format, else a JPEG at most 1600 pixels wide. */
  async image(file: string): Promise<Shown> {
    const ext = extname(file).toLowerCase();
    if (MIME[ext] && statSync(file).size <= AS_IS) return this.read(file, MIME[ext]);
    const out = join(this.cache(file), "image.jpg");
    if (!existsSync(out)) await ffmpeg(["-i", file, "-frames:v", "1", "-vf", "scale='min(1600,iw)':-2", "-q:v", "4", out]);
    return this.read(out, "image/jpeg");
  }

  /** A still, bounded on both axes, for the drawing surface and its exported PNG. */
  async markupImage(file: string): Promise<string> {
    const cache = this.cache(file);
    const out = join(cache, "markup.png");
    if (existsSync(out)) return out;
    const staging = mkdtempSync(join(cache, "render-"));
    try {
      const frame = join(staging, "frame.png");
      await ffmpeg(["-i", file, "-frames:v", "1",
        "-vf", "scale='min(iw,1800)':'min(ih,1800)':force_original_aspect_ratio=decrease", frame]);
      renameSync(frame, out);
      return out;
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
  }

  /**
   * A text file to read in the card. A long one keeps its first two thirds of the limit and its last third,
   * cut at line ends, with one line between saying how much was left out; the original stays a download.
   */
  text(file: string): string {
    const bytes = readFileSync(file);
    if (bytes.subarray(0, 8192).includes(0)) throw new Error("This file is not text.");
    if (bytes.length <= TEXT_WHOLE) return bytes.toString("utf8");
    const head = bytes.subarray(0, Math.floor((TEXT_WHOLE * 2) / 3)).toString("utf8");
    const tail = bytes.subarray(bytes.length - Math.floor(TEXT_WHOLE / 3)).toString("utf8");
    const first = head.slice(0, Math.max(0, head.lastIndexOf("\n")));
    const last = tail.slice(tail.indexOf("\n") + 1);
    const left = bytes.length - Buffer.byteLength(first) - Buffer.byteLength(last);
    return `${first}\n\n[… ${Math.round(left / 1024)} KB in the middle are not shown here; download the original for all of it …]\n\n${last}`;
  }

  /** Frames of the recording, two a second (at most 150), each with the second it shows: a silent player for phones. */
  async stills(file: string): Promise<{ at: number; image: Shown }[]> {
    const dir = this.cache(file);
    const seconds = await duration(file);
    const count = Math.max(1, Math.min(150, Math.ceil(seconds * 2)));
    const pattern = join(dir, "frame-%03d.jpg");
    if (!existsSync(join(dir, "frame-001.jpg"))) {
      await ffmpeg(["-i", file, "-vf", `fps=${count}/${seconds},scale='min(420,iw)':-2`, "-frames:v", String(count), "-q:v", "12", pattern]);
    }
    const frames = readdirSync(dir).filter((name) => /^frame-\d{3}\.jpg$/.test(name)).sort();
    return frames.map((name, index) => ({ at: Math.round(((index + 0.5) * seconds * 10) / frames.length) / 10, image: this.read(join(dir, name), "image/jpeg") }));
  }

  /** The recording to play: as it is when it is a small MP4 or WebM, else a smaller MP4. */
  async video(file: string): Promise<Shown> {
    const ext = extname(file).toLowerCase();
    if ((ext === ".mp4" || ext === ".webm") && statSync(file).size <= AS_IS * 3) return this.read(file, MIME[ext]);
    const out = join(this.cache(file), "video.mp4");
    if (!existsSync(out)) {
      await ffmpeg(["-i", file, "-t", "600", "-vf", "scale='min(960,iw)':-2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "30",
        "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart", out]);
    }
    return this.read(out, "video/mp4");
  }

  /** Remove previews of files that no longer exist or have changed. */
  sweep(keepFiles: string[]): void {
    const keep = new Set(keepFiles.filter((file) => existsSync(file)).map((file) => this.cache(file, false)));
    for (const name of readdirSync(this.dir)) {
      const dir = join(this.dir, name);
      if (!keep.has(dir)) rmSync(dir, { recursive: true, force: true });
    }
  }
}

async function ffmpeg(args: string[]): Promise<void> {
  const done = await run("ffmpeg", ["-v", "error", "-y", ...args], { cwd: "/", timeoutMs: 300000 });
  if (done.code !== 0) throw new Error(`ffmpeg: ${done.out.slice(-400)}`);
}

async function duration(file: string): Promise<number> {
  const done = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { cwd: "/", timeoutMs: 60000 });
  const seconds = Number.parseFloat(done.out.trim());
  return Number.isFinite(seconds) && seconds > 0 ? seconds : 1;
}
