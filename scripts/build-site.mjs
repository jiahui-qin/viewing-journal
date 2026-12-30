// 构建个人观影记录展示页（杂志编辑风），零依赖、零 import src/。
// 读 data/movies.json + 扫描 posters/ → 生成自包含 dist/。
// 源文件位于 site/（index.html / style.css / app.js / fonts.css / og.png），构建时 CSS 内联进 HTML。
//
// 用法：node scripts/build-site.mjs
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, cpSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

function shortHash(s) {
  return createHash("sha1").update(s).digest("hex").slice(0, 8);
}

function escapeHtml(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const DATA_FILE = join(ROOT, "data", "movies.json");
const POSTER_DIR = join(ROOT, "posters");
const SITE_DIR = join(ROOT, "site");
const DIST_DIR = join(ROOT, "dist");
// 生产主站是 Cloudflare Workers 自定义域名 movie.fatezero.tech；GitHub Pages 工作流会显式传入自己的 SITE_URL 覆盖
const SITE_URL = (process.env.SITE_URL || "https://movie.fatezero.tech").replace(/\/+$/, "");

// ---------- 1. 读取并处理数据 ----------
function loadData() {
  if (!existsSync(DATA_FILE)) {
    throw new Error(`找不到 ${DATA_FILE}，请先运行爬虫 (npm start) 生成数据。`);
  }
  const raw = JSON.parse(readFileSync(DATA_FILE, "utf8"));
  const movies = Array.isArray(raw) ? raw : raw.movies || [];
  if (!Array.isArray(movies)) throw new Error("movies.json 结构异常：movies 字段非数组。");
  return movies;
}

function buildPosterIndex() {
  const set = new Set();
  if (existsSync(POSTER_DIR)) {
    for (const f of readdirSync(POSTER_DIR)) if (f.endsWith(".jpg")) set.add(f);
  }
  return set;
}

// 详情有效性判定（与 src/detailParser.js 的 isValidDetail 同一口径）
function isValidDetail(d) {
  if (!d || typeof d !== "object") return false;
  const title = String(d.title || "").trim();
  if (!title) return false;
  if (/^\s*3\d\d\s+(Found|Moved|Temporary|Permanent)/i.test(title)) return false;
  if (/^(访问验证|豆瓣|404|页面不存在|登录)/.test(title)) return false;
  return !!d.year || d.douban_rating != null || (Array.isArray(d.directors) && d.directors.length > 0) || (Array.isArray(d.genres) && d.genres.length > 0);
}

// 解析片长：优先“数字分钟”，回退“数字小时+分钟”，再回退首个数字
function parseRuntime(s) {
  if (!s) return 0;
  const h = String(s).match(/(\d+)\s*小时(?:\s*(\d+)\s*分钟)?/);
  if (h) return parseInt(h[1], 10) * 60 + parseInt(h[2] || "0", 10);
  const m = String(s).match(/(\d+)\s*分钟/);
  if (m) return parseInt(m[1], 10);
  const m2 = String(s).match(/(\d+)/);
  return m2 ? parseInt(m2[1], 10) : 0;
}

function processMovies(movies, posterSet) {
  return movies.map((m) => {
    const id = m.subject_id;
    const hasDetail = isValidDetail(m.detail);
    const d = hasDetail ? m.detail : {};
    let poster = { src: "", kind: "none" };
    if (id && posterSet.has(`${id}.jpg`)) poster = { src: `./posters/${id}.jpg`, kind: "local" };
    else if (m.poster_url) poster = { src: m.poster_url, kind: "remote" };
    return {
      id,
      title: m.title || d.title || "",
      alt: m.alt_title || "",
      url: m.url || "",
      myRating: m.my_rating ?? null,
      myDate: m.my_date || "",
      myComment: m.my_comment || "",
      poster,
      hasDetail,
      year: d.year || "",
      doubanRating: typeof d.douban_rating === "number" ? d.douban_rating : null,
      ratingCount: d.rating_count || 0,
      runtime: parseRuntime(d.runtime),
      directors: d.directors || [],
      actors: (d.actors || []).slice(0, 6),
      genres: d.genres || [],
      countries: d.countries || [],
      aka: (d.aka || []).slice(0, 3),
      imdb: d.imdb || "",
      releaseDates: (d.release_dates || []).slice(0, 2),
    };
  });
}

// ---------- 1.5 按观看年份的章节数据（编年模式的唯一数据源） ----------
function computeChapters(movies) {
  const currentYear = String(new Date().getFullYear());
  const yearsMap = new Map();
  for (const m of movies) {
    if (!m.myDate) continue;
    const y = m.myDate.slice(0, 4);
    if (!yearsMap.has(y)) yearsMap.set(y, []);
    yearsMap.get(y).push(m);
  }
  const years = [...yearsMap.keys()].sort((a, b) => b.localeCompare(a));
  const counts = Object.fromEntries(years.map((y) => [y, yearsMap.get(y).length]));
  const topOf = (map) => { const a = [...map.entries()].sort((x, y) => y[1] - x[1]); return a.length ? { name: a[0][0], count: a[0][1] } : null; };
  return years.map((year) => {
    const ys = yearsMap.get(year).slice().sort((a, b) => (b.myDate || "").localeCompare(a.myDate || "") || String(a.id).localeCompare(String(b.id)));
    const count = ys.length;
    const prevCount = counts[String(Number(year) - 1)] || 0;
    const delta = prevCount ? count - prevCount : null;
    const rated = ys.filter((m) => m.myRating);
    const fiveStar = rated.filter((m) => m.myRating === 5).length;
    const avgMy = rated.length ? +(rated.reduce((s, m) => s + m.myRating, 0) / rated.length).toFixed(2) : null;
    const withDb = ys.filter((m) => m.doubanRating != null);
    const avgDouban = withDb.length ? +(withDb.reduce((s, m) => s + m.doubanRating, 0) / withDb.length).toFixed(1) : null;
    const monthMap = new Map();
    for (const m of ys) tally(monthMap, m.myDate.slice(0, 7));
    let peakMonth = null;
    for (const [month, c] of monthMap) if (!peakMonth || c > peakMonth.count) peakMonth = { month, count: c };
    const gMap = new Map(), cMap = new Map();
    for (const m of ys) { for (const g of m.genres) tally(gMap, g); for (const c of m.countries) tally(cMap, c); }
    const dayMap = new Map();
    for (const m of ys) tally(dayMap, m.myDate);
    const days = [...dayMap.entries()].map(([date, c]) => ({ date, count: c })).sort((a, b) => a.date.localeCompare(b.date));

    // 自动策展：每部只挂一个透明理由，按优先级去重；稀疏年份不凑数
    const picks = [];
    const used = new Set();
    const addPick = (m, reason, detail) => { if (!m || used.has(m.id) || picks.length >= 4) return; used.add(m.id); picks.push({ id: m.id, reason, detail }); };
    const rateText = (m) => m.myRating ? `${m.myRating}★` : "看过，未打分";
    if (count === 1) {
      addPick(ys[0], "唯一一部", rateText(ys[0]));
    } else {
      const ratingPool = ys.filter((m) => m.myRating);
      const maxRating = ratingPool.length ? Math.max(...ratingPool.map((m) => m.myRating)) : 0;
      const top = ratingPool.slice().sort((a, b) => b.myRating - a.myRating || (b.doubanRating ?? 0) - (a.doubanRating ?? 0) || (b.myComment || "").length - (a.myComment || "").length || (b.myDate || "").localeCompare(a.myDate || ""))[0];
      if (top) addPick(top, maxRating >= 4 ? "年度高光" : "当年最高分", `${rateText(top)}` + (top.myComment ? ` · 写了 ${top.myComment.length} 字` : ""));
      addPick(ys[0], "最后一部", `${ys[0].myDate.slice(5).replace("-", ".")} · ${rateText(ys[0])}`);
      const longest = ys.filter((m) => m.myComment && m.myComment.length >= 12 && !used.has(m.id)).sort((a, b) => b.myComment.length - a.myComment.length)[0];
      if (longest) addPick(longest, "写得最长的一次", `${longest.myComment.length} 字 · ${rateText(longest)}`);
      const divPool = ys
        .filter((m) => m.myRating && m.doubanRating != null && !used.has(m.id))
        .map((m) => ({ m, diff: m.myRating - m.doubanRating / 2 }))
        .filter((x) => Math.abs(x.diff) >= 1)
        .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
      if (divPool.length) addPick(divPool[0].m, "和豆瓣差得最远", `我 ${divPool[0].m.myRating}★ / 豆瓣 ${divPool[0].m.doubanRating}`);
    }
    const summary = count === 1
      ? "这一年你只看了 1 部。"
      : `这一年你看了 ${count} 部` + (prevCount ? (delta > 0 ? `，比去年多 ${delta} 部` : delta < 0 ? `，比去年少 ${-delta} 部` : "，和去年一样多") : "") + "。";
    const metaParts = [];
    if (peakMonth) metaParts.push(`${parseInt(peakMonth.month.slice(5, 7), 10)} 月最密（${peakMonth.count} 部）`);
    if (fiveStar) metaParts.push(`五星 ${fiveStar} 部`);
    if (avgMy != null) metaParts.push(`均分 ${avgMy}★`);
    return { year, inProgress: year === currentYear, count, prevCount, delta, fiveStar, avgMy, avgDouban, peakMonth, topGenre: topOf(gMap), topCountry: topOf(cMap), latestDay: days.length ? days[days.length - 1].date : null, days, summary, meta: metaParts.join(" · "), picks };
  });
}

// ---------- 2. 统计计算 ----------
function tally(map, key) {
  map.set(key, (map.get(key) || 0) + 1);
}

function computeStats(movies) {
  const total = movies.length;
  const withDetail = movies.filter((m) => m.hasDetail).length;
  const missingDetail = total - withDetail;
  const withComment = movies.filter((m) => m.myComment).length;
  const dates = movies.map((m) => m.myDate).filter(Boolean).sort();
  const dateRange = dates.length ? { start: dates[0], end: dates[dates.length - 1] } : { start: "", end: "" };
  const dataThrough = dates.length ? dates[dates.length - 1] : "";

  const totalMins = movies.reduce((s, m) => s + (m.runtime || 0), 0);
  const totalDays = +(totalMins / 60 / 24).toFixed(1);

  const ratingDist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let ratedCount = 0;
  for (const m of movies) {
    if (m.myRating && ratingDist[m.myRating] !== undefined) {
      ratingDist[m.myRating]++;
      ratedCount++;
    }
  }
  const fiveStar = ratingDist[5];

  const genreMap = new Map();
  for (const m of movies) {
    for (const g of m.genres) {
      if (!genreMap.has(g)) genreMap.set(g, { count: 0, mySum: 0, myN: 0 });
      const e = genreMap.get(g);
      e.count++;
      if (m.myRating) { e.mySum += m.myRating; e.myN++; }
    }
  }
  const genreCounts = [...genreMap.entries()]
    .map(([name, e]) => ({ name, count: e.count, avgMy: e.myN ? +(e.mySum / e.myN).toFixed(2) : null }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh"));

  const countryMap = new Map();
  for (const m of movies) for (const c of m.countries) tally(countryMap, c);
  const countryCounts = [...countryMap.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh"));

  const decadeMap = new Map();
  for (const m of movies) {
    const y = parseInt(m.year, 10);
    if (!y || isNaN(y)) continue;
    const dec = Math.floor(y / 10) * 10;
    tally(decadeMap, dec);
  }
  const decadeDist = [...decadeMap.entries()].map(([decade, count]) => ({ decade, count })).sort((a, b) => a.decade - b.decade);

  const monthMap = new Map();
  for (const m of movies) if (m.myDate) tally(monthMap, m.myDate.slice(0, 7));
  const monthDist = [...monthMap.entries()].map(([month, count]) => ({ month, count })).sort((a, b) => a.month.localeCompare(b.month));

  const watchYearMap = new Map();
  for (const m of movies) if (m.myDate) tally(watchYearMap, m.myDate.slice(0, 4));
  const watchYears = [...watchYearMap.entries()].map(([year, count]) => ({ year, count })).sort((a, b) => a.year.localeCompare(b.year));

  // 年度趋势：年观影量 + 年均私人评分（仅计已评分）
  const yearTrend = watchYears.map(({ year, count }) => {
    const rat = movies.filter((m) => m.myDate && m.myDate.slice(0, 4) === year && m.myRating).map((m) => m.myRating);
    return { year, count, rated: rat.length, avgMy: rat.length ? +(rat.reduce((s, r) => s + r, 0) / rat.length).toFixed(2) : null };
  });

  const dayMap = new Map();
  for (const m of movies) if (m.myDate) tally(dayMap, m.myDate);
  const dayCounts = [...dayMap.entries()].map(([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date));

  function topCreators(field, min) {
    const map = new Map();
    for (const m of movies) {
      for (const name of m[field]) {
        if (!map.has(name)) map.set(name, { count: 0, mySum: 0, myN: 0 });
        const e = map.get(name);
        e.count++;
        if (m.myRating) { e.mySum += m.myRating; e.myN++; }
      }
    }
    return [...map.entries()]
      .filter(([, e]) => e.count >= min)
      .map(([name, e]) => ({ name, count: e.count, avgMy: e.myN ? +(e.mySum / e.myN).toFixed(2) : null }))
      .sort((a, b) => b.count - a.count || (b.avgMy || 0) - (a.avgMy || 0) || a.name.localeCompare(b.name, "zh"))
      .slice(0, 12);
  }
  const topDirectors = topCreators("directors", 3);
  const topActors = topCreators("actors", 5);

  // 分歧片单：只在样本量足够时评选，避免几百人评的小片被贴上“大众”标签
  const diffed = movies
    .filter((m) => m.myRating && m.doubanRating != null)
    .map((m) => ({
      id: m.id, title: m.title, year: m.year, mine: m.myRating, douban: m.doubanRating,
      diff: +(m.myRating * 2 - m.doubanRating).toFixed(1), votes: m.ratingCount || 0, poster: m.poster,
    }));
  // 宝藏必须是“我高豆瓣低”（diff > 0），无感必须是“我低豆瓣高”（diff < 0）
  const treasures = diffed.filter((m) => m.votes >= 1000 && m.diff > 0).sort((a, b) => b.diff - a.diff).slice(0, 6);
  const overhyped = diffed.filter((m) => m.votes >= 10000 && m.diff < 0).sort((a, b) => a.diff - b.diff).slice(0, 6);

  let peakMonth = null;
  for (const m of monthDist) if (!peakMonth || m.count > peakMonth.count) peakMonth = m;

  const topGenre = genreCounts[0];
  const topCountry = countryCounts[0];

  // 最近写下的短评：放到首屏附近的“新近手记”
  const recentNoteIds = movies
    .filter((m) => m.myComment && m.myDate)
    .sort((a, b) => b.myDate.localeCompare(a.myDate) || String(a.id).localeCompare(String(b.id)))
    .slice(0, 6)
    .map((m) => m.id);

  // 动态文案：不写死“十四载 / 三十种 / 十个年代”，数据变了文案跟着变
  const startYear = dateRange.start ? dateRange.start.slice(0, 4) : "";
  const endYear = dateRange.end ? dateRange.end.slice(0, 4) : "";
  const decades = decadeDist.map((d) => d.decade);
  const desc = {
    numbers: startYear && endYear ? `把 ${startYear}–${endYear} 的银幕时光，折叠成五个数字。` : "把银幕时光，折叠成五个数字。",
    genre: `${genreCounts.length} 种类型，照见口味的色谱。`,
    atlas: `${countryCounts.length} 个国家和地区的银幕足迹。`,
    decade: decades.length ? `从 ${decades[0]}s 到 ${decades[decades.length - 1]}s，银幕流过的 ${decades.length} 个年代。` : "银幕流过的年代。",
    notes: `最近写下的 ${withComment} 条短评里，挑出六封最像私信的字句。`,
  };

  const latestMovie = movies.slice().sort((a, b) => (b.myDate || "").localeCompare(a.myDate || "") || String(a.id).localeCompare(String(b.id)))[0];
  return {
    total, withDetail, missingDetail, withComment, dateRange, dataThrough,
    totalDays, totalMins, ratingDist, ratedCount, fiveStar,
    genreCounts, countryCounts, decadeDist, monthDist, watchYears, yearTrend, dayCounts,
    topDirectors, topActors, treasures, overhyped, peakMonth, topGenre, topCountry,
    recentNoteIds, desc,
    chapters: computeChapters(movies),
    latestId: latestMovie ? latestMovie.id : null,
  };
}

// ---------- 3. 卷首语生成 ----------
function editorNote(stats) {
  const { total, totalDays, dateRange, peakMonth, topGenre, topCountry, fiveStar } = stats;
  const span = dateRange.start && dateRange.end ? `${dateRange.start.slice(0, 7)} 至 ${dateRange.end.slice(0, 7)}` : "—";
  const peak = peakMonth ? `${peakMonth.month}（${peakMonth.count} 部）` : "—";
  const genre = topGenre ? `${topGenre.name}（${topGenre.count} 部）` : "—";
  const country = topCountry ? `${topCountry.name}（${topCountry.count} 部）` : "—";
  return {
    span, peak, genre, country,
    body: `自 ${span}，我在光影间穿行 ${total} 次，累计银幕时长 ${totalDays} 天。最沉浸的月份是 ${peak}；最常造访的类型是 ${genre}，最频繁的国度是 ${country}。其中 ${fiveStar} 部被我郑重授予五星——它们是我私人的电影正典。`,
  };
}

// ---------- 4. 静态预渲染（让首屏、社交爬虫与禁 JS 环境也能看到内容） ----------
function starsText(n) {
  return "★".repeat(n || 0) + "☆".repeat(5 - (n || 0));
}

function mastheadMeta(stats, note) {
  const startYear = stats.dateRange.start ? stats.dateRange.start.slice(0, 4) : "—";
  const items = [
    ["Vol.", startYear],
    ["期数", `${stats.total} 部`],
    ["数据截至", stats.dataThrough || "—"],
    ["编纂", note.span],
  ];
  return items.map(([k, v]) => `<span>${k} · <b>${escapeHtml(v)}</b></span>`).join("");
}

function numbersHtml(stats) {
  const cells = [
    [stats.total, "部", "总观影"],
    [stats.totalDays, "天", "累计时长"],
    [stats.genreCounts.length, "种", "涉猎类型"],
    [stats.countryCounts.length, "国", "到访国度"],
    [stats.fiveStar, "部", "五星正典"],
  ];
  return cells.map(([n, u, l]) => `<div class="cell"><div class="num">${n ?? 0}<span class="unit">${u}</span></div><div class="label">${l}</div></div>`).join("");
}

function posterMedia(p, title) {
  if (!p || p.kind === "none" || !p.src) return `<span class="poster-placeholder">${escapeHtml(title)}</span>`;
  return `<img class="poster-img" src="${escapeHtml(p.src)}" alt="${escapeHtml(title)} 海报" loading="lazy" decoding="async" />`;
}

function notesHtml(stats, movies) {
  const byId = new Map(movies.map((m) => [m.id, m]));
  return stats.recentNoteIds.map((id) => byId.get(id)).filter(Boolean).map((m) => `
    <button class="note-card" type="button" data-id="${escapeHtml(m.id)}" aria-label="查看《${escapeHtml(m.title)}》详情">
      <span class="note-poster">${posterMedia(m.poster, m.title)}</span>
      <span class="note-body">
        <span class="note-top"><span class="note-title">${escapeHtml(m.title)}</span><span class="note-date">${escapeHtml(m.myDate)}</span></span>
        <span class="note-meta">${m.myRating ? `<span class="note-stars" aria-label="${m.myRating} 星">${starsText(m.myRating)}</span>` : `<span class="note-stars none">未评分</span>`}${m.year ? `<span class="note-year">${escapeHtml(m.year)}</span>` : ""}</span>
        <span class="note-text">“${escapeHtml(m.myComment)}”</span>
        <span class="note-more">展开这封私信 <span aria-hidden="true">→</span></span>
      </span>
    </button>`).join("");
}

// ---------- 5. 文件组装 ----------
function readSite(name) {
  const p = join(SITE_DIR, name);
  if (!existsSync(p)) throw new Error(`缺少站点源文件 ${p}`);
  return readFileSync(p, "utf8");
}

function buildHtml({ cssInline, appJs, dataJs, fontsCss, stats, note, movies, generatedAt }) {
  let html = readSite("index.html");
  const cssHash = shortHash(cssInline);
  html = html.replace("<!-- BUILD:STYLE -->", `<style>\n${cssInline}\n</style>`);
  html = html.replace("<!-- BUILD:FONTS -->", `<link rel="stylesheet" href="./fonts.css?v=${shortHash(fontsCss)}" />`);

  const ogBase = SITE_URL || ".";
  const ogImage = `${ogBase}/og.png`.replace(/^\.\//, "./");
  const ogUrl = SITE_URL ? `${SITE_URL}/` : "";
  const ogTags = [
    ogUrl ? `<link rel="canonical" href="${escapeHtml(ogUrl)}" />` : "",
    ogUrl ? `<meta property="og:url" content="${escapeHtml(ogUrl)}" />` : "",
    `<meta property="og:site_name" content="观影手记 · The Viewing Journal" />`,
    `<meta property="og:image" content="${escapeHtml(ogImage)}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="观影手记 · The Viewing Journal" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ].filter(Boolean).join("\n  ");
  html = html.replace("<!-- BUILD:OG -->", ogTags);

  // JSON-LD：构建期写入，社交/搜索爬虫无需执行 JS
  const ld = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "观影手记 · The Viewing Journal",
    description: `一份私人的电影观看记录：${stats.total} 部电影，${stats.withComment} 条短评，${stats.dateRange.start} 至 ${stats.dateRange.end}。`,
    numberOfItems: stats.total,
    itemListElement: movies.slice(0, 50).map((m, i) => ({ "@type": "ListItem", position: i + 1, name: m.title, url: m.url || undefined })),
  };
  html = html.replace("<!-- BUILD:JSONLD -->", JSON.stringify(ld).replace(/</g, "\\u003c"));

  const span5 = (s) => escapeHtml(s);
  const deck = `${stats.total} 部电影，${stats.withComment} 条短评，一部从 ${stats.dateRange.start.slice(0, 7)} 写到 ${stats.dateRange.end.slice(0, 7)} 的私人观影史。`;
  const stamp = `数据截至 ${stats.dataThrough} · 生成于 ${generatedAt.slice(0, 10)} · ${stats.total} titles archived`;
  const coverage = stats.missingDetail > 0
    ? `${stats.withDetail} 部带完整豆瓣资料，${stats.missingDetail} 部资料暂缺（仅计片单信息）`
    : `${stats.total} 部均带完整豆瓣资料`;

  const repl = {
    "<!-- BUILD:TITLE_DESC -->": escapeHtml(`${stats.total} 部电影、${stats.withComment} 条短评的私人观影编年，以杂志编辑风呈现。数据来源：豆瓣电影。`),
    "<!-- BUILD:DECK -->": escapeHtml(deck),
    "<!-- BUILD:MASTHEAD_META -->": mastheadMeta(stats, note),
    "<!-- BUILD:NOTE_BODY -->": escapeHtml(note.body),
    "<!-- BUILD:NOTE_SPAN -->": escapeHtml(note.span),
    "<!-- BUILD:NOTE_PEAK -->": escapeHtml(note.peak),
    "<!-- BUILD:NOTE_GENRE -->": escapeHtml(note.genre),
    "<!-- BUILD:NOTE_COUNTRY -->": escapeHtml(note.country),
    "<!-- BUILD:NOTE_DESC -->": span5(stats.desc.notes),
    "<!-- BUILD:NOTES -->": notesHtml(stats, movies),
    "<!-- BUILD:NUMBERS_DESC -->": escapeHtml(stats.desc.numbers),
    "<!-- BUILD:NUMBERS -->": numbersHtml(stats),
    "<!-- BUILD:GENRE_DESC -->": escapeHtml(stats.desc.genre),
    "<!-- BUILD:ATLAS_DESC -->": escapeHtml(stats.desc.atlas),
    "<!-- BUILD:DECADE_DESC -->": escapeHtml(stats.desc.decade),
    "<!-- BUILD:COLOPHON_STAMP -->": escapeHtml(stamp),
    "<!-- BUILD:COVERAGE -->": escapeHtml(coverage),
  };
  for (const [k, v] of Object.entries(repl)) html = html.split(k).join(v);

  html = html.replace('src="./data.js"', `src="./data.js?v=${shortHash(dataJs)}"`);
  html = html.replace('src="./app.js"', `src="./app.js?v=${shortHash(appJs)}"`);
  return html;
}

// ---------- 5b. 三卷结构（编年 / 片库 / 口味）的静态预渲染 ----------
function coverLatestHtml(stats, byId) {
  const m = byId.get(stats.latestId);
  if (!m) return "";
  const dateShort = m.myDate ? m.myDate.slice(5).replace("-", ".") : "";
  const rate = m.myRating ? starsText(m.myRating) : "看过，未打分";
  return `<button class="latest-card" type="button" data-open-film="${escapeHtml(m.id)}" aria-label="从《${escapeHtml(m.title)}》读起">
    <span class="latest-kicker">最近看过 · ${escapeHtml(dateShort)}</span>
    <span class="latest-main">
      <span class="latest-poster">${posterMedia(m.poster, m.title)}</span>
      <span class="latest-info">
        <span class="latest-title">${escapeHtml(m.title)}</span>
        <span class="latest-rate">${rate}</span>
        ${m.myComment ? `<q class="latest-quote">${escapeHtml(m.myComment)}</q>` : ""}
      </span>
    </span>
    <span class="latest-more">从这部读起 <span aria-hidden="true">→</span></span>
  </button>`;
}

function yearRailHtml(chapters) {
  return chapters.map((ch, i) => `<button class="year-item${i === 0 ? " active" : ""}" type="button" role="tab" aria-selected="${i === 0}" data-year="${ch.year}">
    <span class="year-name">${ch.year}${ch.inProgress ? `<i class="year-live">进行中</i>` : ""}</span>
    <em class="year-count">${ch.count}</em>
  </button>`).join("");
}

function pickMarkup(p, m, feature) {
  if (!m) return "";
  const cls = feature ? "pick-feature" : "pick-row";
  return `<button class="${cls}" type="button" data-open-film="${escapeHtml(m.id)}" aria-label="打开《${escapeHtml(m.title)}》">
    <span class="pick-poster${feature ? "" : " small"}">${posterMedia(m.poster, m.title)}</span>
    <span class="pick-body">
      <span class="reason-tag">${escapeHtml(p.reason)}</span>
      <span class="pick-title">${escapeHtml(m.title)}</span>
      ${m.myComment ? (feature ? `<blockquote>“${escapeHtml(m.myComment)}”</blockquote>` : `<span class="pick-quote">“${escapeHtml(m.myComment)}”</span>`) : ""}
      <span class="pick-meta">${escapeHtml(p.detail)}</span>
    </span>
  </button>`;
}

function chapterStaticHtml(ch, byId) {
  const list = (ch.picks || []).map((p, i) => ({ html: pickMarkup(p, byId.get(p.id), i === 0), feature: i === 0 })).filter((x) => x.html);
  const feature = (list.find((x) => x.feature) || {}).html || "";
  const side = list.filter((x) => !x.feature).map((x) => x.html).join("");
  const picks = `<div class="picks-main">${feature}</div>${side ? `<div class="picks-side">${side}</div>` : ""}`;
  return `<div class="chapter-head">
    <div class="chapter-title">
      <div class="chapter-kicker">${ch.inProgress ? "进行中" : "年度小结"}</div>
      <div class="chapter-year">${ch.year}</div>
    </div>
    <div class="chapter-summary">
      <p>${escapeHtml(ch.summary)}</p>
      <div class="chapter-meta">${escapeHtml(ch.meta)}</div>
    </div>
  </div>
  <div class="picks">${picks}</div>
  <div class="year-calendar" id="yearCalendar">
    <div class="cal-head">
      <div><h3>这一年的每一天</h3><p>点一天，翻到那天的观影。</p></div>
      <span class="sr-only" id="calStatus" aria-live="polite"></span>
    </div>
    <div class="cal-body"><div class="cal-main" id="calMain"></div><div class="day-panel" id="dayPanel"></div></div>
  </div>
  <div class="chapter-foot">
    <button class="more-link" type="button" id="viewAllYear" data-year="${ch.year}">查看 ${ch.year} 全部 ${ch.count} 部 <span aria-hidden="true">→</span></button>
  </div>`;
}

function buildHtmlRedesign({ cssInline, appJs, dataJs, fontsCss, stats, movies, generatedAt }) {
  let html = readSite("index.html");
  const byId = new Map(movies.map((m) => [m.id, m]));
  html = html.replace("<!-- BUILD:STYLE -->", `<style>\n${cssInline}\n</style>`);
  html = html.replace("<!-- BUILD:FONTS -->", `<link rel="stylesheet" href="./fonts.css?v=${shortHash(fontsCss)}" />`);

  const ogBase = SITE_URL || ".";
  const ogImage = `${ogBase}/og.png`.replace(/^\.\//, "./");
  const ogUrl = SITE_URL ? `${SITE_URL}/` : "";
  const ogTags = [
    ogUrl ? `<link rel="canonical" href="${escapeHtml(ogUrl)}" />` : "",
    ogUrl ? `<meta property="og:url" content="${escapeHtml(ogUrl)}" />` : "",
    `<meta property="og:site_name" content="观影手记 · The Viewing Journal" />`,
    `<meta property="og:image" content="${escapeHtml(ogImage)}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="观影手记 · The Viewing Journal" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ].filter(Boolean).join("\n  ");
  html = html.replace("<!-- BUILD:OG -->", ogTags);

  const ld = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "观影手记 · The Viewing Journal",
    description: `一份私人的电影观看记录：${stats.total} 部电影，${stats.withComment} 条短评，${stats.dateRange.start} 至 ${stats.dateRange.end}。`,
    numberOfItems: stats.total,
    itemListElement: movies.slice(0, 50).map((m, i) => ({ "@type": "ListItem", position: i + 1, name: m.title, url: m.url || undefined })),
  };
  html = html.replace("<!-- BUILD:JSONLD -->", JSON.stringify(ld).replace(/</g, "\\u003c"));

  const start = stats.dateRange.start ? stats.dateRange.start.slice(0, 7).replace("-", ".") : "—";
  const end = stats.dateRange.end ? stats.dateRange.end.slice(0, 7).replace("-", ".") : "—";
  const deck = `${stats.total} 部电影 · ${stats.withComment} 条短评 · 一本从 ${start} 翻到 ${end} 的观影手记。`;
  const startYear = stats.dateRange.start ? stats.dateRange.start.slice(0, 4) : "—";
  const endYear = stats.dateRange.end ? stats.dateRange.end.slice(0, 4) : "—";
  const stamp = `数据截至 ${stats.dataThrough} · 生成于 ${generatedAt.slice(0, 10)} · ${stats.total} titles archived`;
  const coverage = stats.missingDetail > 0
    ? `${stats.withDetail} 部带完整豆瓣资料，${stats.missingDetail} 部资料暂缺（仍按看过与评分计入）`
    : `${stats.total} 部均带完整豆瓣资料`;
  const chapters = stats.chapters || [];

  const repl = {
    "<!-- BUILD:TITLE_DESC -->": escapeHtml(`${stats.total} 部电影、${stats.withComment} 条短评的私人观影编年，以杂志编辑风呈现。数据来源：豆瓣电影。`),
    "<!-- BUILD:DECK -->": escapeHtml(deck),
    "<!-- BUILD:COVER_META -->": `<span><b>${stats.total}</b> 部电影</span><span><b>${stats.withComment}</b> 条短评</span><span><b>${startYear}—${endYear}</b></span><span>数据截至 <b>${escapeHtml(stats.dataThrough)}</b></span>`,
    "<!-- BUILD:COVER_LATEST -->": coverLatestHtml(stats, byId),
    "<!-- BUILD:YEAR_RAIL -->": yearRailHtml(chapters),
    "<!-- BUILD:CHAPTER -->": chapters[0] ? chapterStaticHtml(chapters[0], byId) : "",
    "<!-- BUILD:COVERAGE -->": escapeHtml(coverage),
    "<!-- BUILD:STAMP -->": escapeHtml(stamp),
  };
  for (const [k, v] of Object.entries(repl)) html = html.split(k).join(v);

  html = html.replace('src="./data.js"', `src="./data.js?v=${shortHash(dataJs)}"`);
  html = html.replace('src="./app.js"', `src="./app.js?v=${shortHash(appJs)}"`);
  return html;
}

// ---------- 6. 主流程 ----------
function main() {
  const t0 = Date.now();
  const movies = loadData();
  const posterSet = buildPosterIndex();
  const processed = processMovies(movies, posterSet);
  const stats = computeStats(processed);
  const note = editorNote(stats);
  const generatedAt = new Date().toISOString();

  if (existsSync(DIST_DIR)) rmSync(DIST_DIR, { recursive: true, force: true });
  mkdirSync(join(DIST_DIR, "posters"), { recursive: true });

  const dataPayload = { generatedAt, stats, note, movies: processed };
  const dataJs = `window.__MOVIE_DATA__ = ${JSON.stringify(dataPayload)};`;
  writeFileSync(join(DIST_DIR, "data.js"), dataJs, "utf8");

  const appJs = readSite("app.js");
  writeFileSync(join(DIST_DIR, "app.js"), appJs, "utf8");

  // 字体：自托管分片
  const fontsCss = existsSync(join(SITE_DIR, "fonts.css")) ? readSite("fonts.css") : "";
  writeFileSync(join(DIST_DIR, "fonts.css"), fontsCss, "utf8");
  if (existsSync(join(SITE_DIR, "fonts"))) cpSync(join(SITE_DIR, "fonts"), join(DIST_DIR, "fonts"), { recursive: true });

  // 静态资源：分享图 / favicon
  for (const f of ["og.png", "favicon.svg"]) {
    if (existsSync(join(SITE_DIR, f))) cpSync(join(SITE_DIR, f), join(DIST_DIR, f));
  }

  const htmlOut = buildHtmlRedesign({ cssInline: readSite("style.css"), appJs, dataJs, fontsCss, stats, note, movies: processed, generatedAt });
  writeFileSync(join(DIST_DIR, "index.html"), htmlOut, "utf8");

  let copied = 0;
  for (const f of posterSet) { cpSync(join(POSTER_DIR, f), join(DIST_DIR, "posters", f)); copied++; }
  const remoteCount = processed.filter((m) => m.poster.kind === "remote").length;
  const noPoster = processed.filter((m) => m.poster.kind === "none").length;

  console.log("─".repeat(58));
  console.log("  观影记录展示页构建完成");
  console.log("─".repeat(58));
  console.log(`  电影总数      ${String(stats.total).padStart(6)}`);
  console.log(`  观影跨度      ${stats.dateRange.start} → ${stats.dateRange.end}`);
  console.log(`  累计时长      ${stats.totalDays} 天 (${stats.totalMins} 分钟)`);
  console.log(`  五星数量      ${String(stats.fiveStar).padStart(6)}`);
  console.log(`  带资料        ${String(stats.withDetail).padStart(6)}  (资料暂缺 ${stats.missingDetail} 部，已排除出统计)`);
  console.log(`  短评数量      ${String(stats.withComment).padStart(6)}`);
  console.log(`  本地海报      ${String(copied).padStart(6)}  (已复制)`);
  console.log(`  远程兜底      ${String(remoteCount).padStart(6)}  (webp)`);
  console.log(`  无海报        ${String(noPoster).padStart(6)}  (占位图)`);
  console.log(`  输出目录      ${DIST_DIR}`);
  console.log(`  耗时          ${Date.now() - t0} ms`);
  console.log("─".repeat(58));
}

export { isValidDetail, parseRuntime, processMovies, computeStats, editorNote };

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
