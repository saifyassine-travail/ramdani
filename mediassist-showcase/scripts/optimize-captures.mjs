// One-off: downscale + convert the MediAssist screenshots to WebP so the
// showcase loads fast. Writes <name>.webp next to each <name>.png.
import sharp from "sharp";
import { readdir } from "node:fs/promises";
import path from "node:path";

const DIR = path.join(process.cwd(), "public", "captures");
const files = (await readdir(DIR)).filter((f) => f.endsWith(".png"));

let before = 0;
let after = 0;
for (const f of files) {
  const src = path.join(DIR, f);
  const out = path.join(DIR, f.replace(/\.png$/, ".webp"));
  const img = sharp(src);
  const meta = await img.metadata();
  const info = await img
    .resize({ width: Math.min(meta.width ?? 1600, 1600), withoutEnlargement: true })
    .webp({ quality: 80, effort: 5 })
    .toFile(out);
  const bytes = (await sharp(src).metadata()).size ?? 0;
  before += bytes;
  after += info.size;
  console.log(`${f} -> ${path.basename(out)}  ${(info.size / 1024).toFixed(0)}KB`);
}
console.log(`\nTotal: ${(before / 1e6).toFixed(1)}MB PNG -> ${(after / 1e6).toFixed(1)}MB WebP`);
