import { readFileSync, writeFileSync } from "node:fs";

// 与 src/detailParser.js 的 isValidDetail 保持同一判定（此处独立实现，避免依赖 cheerio）
function isValidDetail(d) {
  if (!d || typeof d !== "object") return false;
  const title = String(d.title || "").trim();
  if (!title) return false;
  if (/^\s*3\d\d\s+(Found|Moved|Temporary|Permanent)/i.test(title)) return false;
  if (/^(访问验证|豆瓣|404|页面不存在|登录)/.test(title)) return false;
  return !!d.year || d.douban_rating != null || (Array.isArray(d.directors) && d.directors.length > 0) || (Array.isArray(d.genres) && d.genres.length > 0);
}

const file = process.argv[2] || "data/movies.json";
const data = JSON.parse(readFileSync(file, "utf8"));
let cleaned = 0;
for (const m of data.movies) {
  if (m.detail != null && !isValidDetail(m.detail)) {
    m.detail = null;
    cleaned++;
  }
}
writeFileSync(file, JSON.stringify(data, null, 2) + "\n", "utf8");
console.log(`已清理无效详情 ${cleaned} 条，剩余 ${data.movies.filter((m) => m.detail).length} 条有效`);
