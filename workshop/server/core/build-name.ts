// Keep the order stable. Each round reserves a pair in the line's data directory.
// Atomic reservations also work when the CLI and plugin submit at the same time.
import { createHash } from "node:crypto";
import { mkdirSync, readlinkSync, symlinkSync } from "node:fs";
import { join } from "node:path";

const natures = "Hardy Lonely Brave Adamant Naughty Bold Docile Relaxed Impish Lax Timid Hasty Serious Jolly Naive Modest Mild Quiet Bashful Rash Calm Gentle Sassy Careful Quirky".split(" ");
const characters = "Kiki|Chihiro|San|Sophie Hatter|Nausicaä|Sheeta|Haruhi Suzumiya|Mikasa Ackerman|Violet Evergarden|Sakura Kinomoto|Usagi Tsukino|Ami Mizuno|Rei Hino|Makoto Kino|Minako Aino|Rei Ayanami|Asuka Langley|Winry Rockbell|Riza Hawkeye|Faye Valentine|Motoko Kusanagi|Akane Tendo|Kagome Higurashi|Tohru Honda|Yuki Nagato|Shoko Nishimiya|Haruhi Fujioka|Anya Forger|Yor Forger|Frieren|Fern|Maomao".split("|");

export function buildName(data: string, id: string, revision: string, round: number): string {
  const key = createHash("sha256").update(JSON.stringify([id, revision, round])).digest();
  const owner = key.toString("hex");
  const count = natures.length * characters.length;
  const first = key.readUInt32BE() % count;
  const dir = join(data, "build-names");
  mkdirSync(dir, { recursive: true });
  for (let offset = 0; ; offset++) {
    const index = (first + offset) % count;
    const edition = Math.floor(offset / count) + 1;
    const pair = natures[index % natures.length] + " " + characters[Math.floor(index / natures.length)];
    const name = edition === 1 ? pair : pair + " " + edition;
    const file = join(dir, name);
    try {
      symlinkSync(owner, file);
      return name;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (readlinkSync(file) === owner) return name;
    }
  }
}
