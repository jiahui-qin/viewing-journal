// 一次性脚本：把 Google Fonts 的样式表与 woff2 分片下载到 site/fonts/，生成自托管 site/fonts.css。
// 运行时零依赖（Node 20 自带 fetch）。生成产物已入库，日常构建不需要重新运行。
// 用法：node scripts/fetch-fonts.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = join(ROOT, "site", "fonts");
const CSS_OUT = join(ROOT, "site", "fonts.css");
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

const FAMILIES = [
  "Noto+Serif+SC:wght@400;700",
  "Noto+Sans+SC:wght@400;600",
  "Playfair+Display:ital,wght@0,600;0,700;1,400",
];

async function fetchBuf(url) {
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  const cssParts = ["/* 自托管字体：由 scripts/fetch-fonts.mjs 从 Google Fonts 下载并改写为相对路径 */"];
  const files = new Map(); // url -> local filename
  for (const fam of FAMILIES) {
    const css = (await fetchBuf(`https://fonts.googleapis.com/css2?family=${fam}&display=swap`)).toString("utf8");
    const blocks = css.match(/@font-face\s*\{[\s\S]*?\}/g) || [];
    for (const block of blocks) {
      const m = block.match(/url\((https:\/\/[^)]+)\)/);
      if (!m) continue;
      const url = m[1];
      if (!files.has(url)) {
        const name = "f" + files.size.toString().padStart(3, "0") + ".woff2";
        files.set(url, name);
      }
      cssParts.push(block.replace(m[1], `./fonts/${files.get(url)}`));
    }
    console.log(`${fam}: ${blocks.length} 个 @font-face`);
  }
  // 并发下载
  const entries = [...files.entries()];
  let done = 0, totalBytes = 0, next = 0;
  async function worker() {
    while (next < entries.length) {
      const [url, name] = entries[next++];
      const buf = await fetchBuf(url);
      writeFileSync(join(OUT_DIR, name), buf);
      totalBytes += buf.length;
      done++;
      if (done % 40 === 0 || done === entries.length) console.log(`  下载 ${done}/${entries.length}`);
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker));
  writeFileSync(CSS_OUT, cssParts.join("\n") + "\n", "utf8");
  console.log(`完成：${entries.length} 个字体文件，合计 ${(totalBytes / 1048576).toFixed(1)} MB → site/fonts/`);
}
main().catch((e) => { console.error(e); process.exit(1); });
