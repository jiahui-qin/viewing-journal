/* ============================================================
   观影手记 · app.js
   原生 JS，无框架。读 window.__MOVIE_DATA__ 驱动整页。
   信息架构：新近手记前置 / 片单时间线默认 / URL 可分享
   ============================================================ */
(function () {
  "use strict";
  const DATA = window.__MOVIE_DATA__ || { stats: {}, note: {}, movies: [] };
  const STATS = DATA.stats || {};
  const NOTE = DATA.note || {};
  const MOVIES = DATA.movies || [];
  const MOVIE_BY_ID = new Map(MOVIES.map((m) => [m.id, m]));
  // 灯箱在无当前筛选上下文时按观看日期倒序翻页（避免沿用数据文件的任意存储顺序）
  const ALL_BY_DATE = MOVIES.slice().sort((a, b) => (b.myDate || "").localeCompare(a.myDate || "") || String(a.id).localeCompare(String(b.id)));
  const DOC_EL = document.documentElement;

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const svgNS = "http://www.w3.org/2000/svg";
  const el = (tag, attrs = {}, children) => {
    const n = document.createElementNS(svgNS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (children != null) n.textContent = children;
    return n;
  };
  const stars = (n) => "★".repeat(n || 0) + "☆".repeat(5 - (n || 0));
  const fmtDate = (s) => (s ? s.replace(/-/g, ".") : "");
  const isDark = () => DOC_EL.classList.contains("dark");
  const fmtNum = (n) => Number(n).toLocaleString("zh-CN");
  function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function debounce(fn, ms) {
    let t;
    return function (...a) {
      clearTimeout(t);
      t = setTimeout(() => fn.apply(this, a), ms);
    };
  }
  // 搜索索引预计算（标题、别名、导演、演员、国家、类型、短评都可搜）
  MOVIES.forEach((m) => {
    m._hay = [m.title, m.alt, (m.directors || []).join(" "), (m.actors || []).join(" "), (m.countries || []).join(" "), (m.genres || []).join(" "), m.myComment]
      .filter(Boolean).join(" ").toLowerCase();
  });

  // ---------- 图表 tooltip ----------
  const tip = $("#chartTip");
  function showTip(html, x, y) {
    if (!tip) return;
    tip.innerHTML = html;
    tip.classList.add("show");
    const r = tip.getBoundingClientRect();
    let px = x + 14, py = y + 14;
    if (px + r.width > window.innerWidth - 8) px = Math.max(8, x - r.width - 14);
    if (py + r.height > window.innerHeight - 8) py = Math.max(8, y - r.height - 14);
    tip.style.left = px + "px";
    tip.style.top = py + "px";
  }
  function hideTip() { if (tip) tip.classList.remove("show"); }

  // ---------- 海报图 + 失败兜底 ----------
  function posterHTML(p, title) {
    if (!p || p.kind === "none" || !p.src) return `<span class="poster-placeholder">${escapeHtml(title)}</span>`;
    return `<img class="poster-img" src="${escapeHtml(p.src)}" alt="${escapeHtml(title)} 海报" loading="lazy" decoding="async" />`;
  }
  function wirePosterFallbacks(scope) {
    $$("img.poster-img", scope).forEach((img) => {
      if (img.dataset.wired) return;
      img.dataset.wired = "1";
      img.addEventListener("error", () => {
        const ph = document.createElement("span");
        ph.className = "poster-placeholder";
        ph.textContent = img.alt.replace(/ 海报$/, "");
        img.replaceWith(ph);
      }, { once: true });
    });
  }

  // ---------- 刊头统计行与导语 ----------
  function renderMasthead() {
    const meta = $("#mastheadMeta");
    const dr = STATS.dateRange || {};
    const items = [
      ["Vol.", dr.start ? dr.start.slice(0, 4) : "—"],
      ["期数", (STATS.total || 0) + " 部"],
      ["数据截至", STATS.dataThrough || "—"],
      ["编纂", NOTE.span || "—"],
    ];
    if (meta) meta.innerHTML = items.map(([k, v]) => `<span>${k} · <b>${escapeHtml(v)}</b></span>`).join("");
    const deck = $("#mastheadDeck");
    if (deck && dr.start && dr.end) {
      deck.textContent = `${STATS.total} 部电影，${STATS.withComment || 0} 条短评，一部从 ${dr.start.slice(0, 7)} 写到 ${dr.end.slice(0, 7)} 的私人观影史。`;
    }
  }

  function renderEditorNote() {
    const body = $("#editorNoteBody");
    if (body && NOTE.body) body.textContent = NOTE.body;
    const map = { noteSpan: NOTE.span, notePeak: NOTE.peak, noteGenre: NOTE.genre, noteCountry: NOTE.country };
    for (const id in map) { const n = $("#" + id); if (n && map[id]) n.textContent = map[id]; }
  }

  function renderNumbers() {
    const grid = $("#numbersGrid");
    if (!grid) return;
    const cells = [
      [STATS.total, "部", "总观影"],
      [STATS.totalDays, "天", "累计时长"],
      [(STATS.genreCounts || []).length, "种", "涉猎类型"],
      [(STATS.countryCounts || []).length, "国", "到访国度"],
      [STATS.fiveStar, "部", "五星正典"],
    ];
    grid.innerHTML = cells.map(([n, u, l]) => `<div class="cell"><div class="num">${n ?? 0}<span class="unit">${u}</span></div><div class="label">${l}</div></div>`).join("");
  }

  // ---------- 新近手记 ----------
  function renderRecentNotes() {
    const box = $("#recentNotes");
    if (!box) return;
    const notes = (STATS.recentNoteIds || []).map((id) => MOVIE_BY_ID.get(id)).filter(Boolean);
    box.innerHTML = notes.map((m) => `
      <button class="note-card" type="button" data-id="${escapeHtml(m.id)}" aria-label="查看《${escapeHtml(m.title)}》详情">
        <span class="note-poster">${posterHTML(m.poster, m.title)}</span>
        <span class="note-body">
          <span class="note-top"><span class="note-title">${escapeHtml(m.title)}</span><span class="note-date">${escapeHtml(m.myDate)}</span></span>
          <span class="note-meta">${m.myRating ? `<span class="note-stars" aria-label="${m.myRating} 星">${stars(m.myRating)}</span>` : `<span class="note-stars none">未评分</span>`}${m.year ? `<span class="note-year">${escapeHtml(m.year)}</span>` : ""}</span>
          <span class="note-text">“${escapeHtml(m.myComment)}”</span>
          <span class="note-more">展开这封私信 <span aria-hidden="true">→</span></span>
        </span>
      </button>`).join("");
    wirePosterFallbacks(box);
  }

  // ---------- 目录导航 ----------
  const TOC_LABELS = [
    ["sec-note", "卷首"], ["sec-notes", "手记"], ["sec-numbers", "数说"], ["sec-collection", "片单"],
    ["sec-calendar", "日历"], ["sec-scatter", "坐标"], ["sec-spectrum", "光谱"], ["sec-time", "时间"],
    ["sec-company", "创作者"], ["sec-year", "年度"], ["sec-colophon", "版权"],
  ];
  function renderTOC() {
    const toc = $("#toc");
    if (!toc) return;
    const sections = TOC_LABELS.map(([id, label]) => ({ id, label, node: document.getElementById(id) })).filter((s) => s.node);
    toc.innerHTML = sections.map((s) => `<li><a href="#${s.id}" data-id="${s.id}">${s.label}</a></li>`).join("");
    const links = $$(".toc a");
    if ("IntersectionObserver" in window) {
      const obs = new IntersectionObserver((entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) links.forEach((l) => l.classList.toggle("active", l.dataset.id === e.target.id));
        });
      }, { rootMargin: "-42% 0px -53% 0px" });
      sections.forEach((s) => obs.observe(s.node));
    }
    links.forEach((l) => l.addEventListener("click", () => {
      const nav = $("#topNav"), t = $("#navToggle");
      if (nav && nav.classList.contains("open")) {
        nav.classList.remove("open");
        if (t) { t.setAttribute("aria-expanded", "false"); t.textContent = "☰"; }
      }
    }));
  }

  function initNavToggle() {
    const btn = $("#navToggle"), nav = $("#topNav");
    if (!btn || !nav) return;
    const closeNav = () => {
      nav.classList.remove("open");
      btn.setAttribute("aria-expanded", "false");
      btn.textContent = "☰";
    };
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = nav.classList.toggle("open");
      btn.setAttribute("aria-expanded", String(open));
      btn.textContent = open ? "✕" : "☰";
    });
    // 点击菜单外部、按 Esc 或回到桌面宽度时自动收起
    document.addEventListener("click", (e) => {
      if (nav.classList.contains("open") && !nav.contains(e.target) && !btn.contains(e.target)) closeNav();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && nav.classList.contains("open")) { closeNav(); btn.focus(); }
    });
    window.addEventListener("resize", () => { if (window.innerWidth > 1024 && nav.classList.contains("open")) closeNav(); });
  }

  // ---------- 观影日历（按年小多图，默认最近 6 年） ----------
  let calShowAll = false;
  const CAL_RECENT = 6;
  const CAL_COLORS = {
    light: ["#e6c14a", "#d8842a", "#b8521a", "#8a2e15", "#5e1810"],
    dark: ["#f0d068", "#e8a040", "#d06828", "#b04020", "#8e2818"],
  };
  function calColorFor(c, colors) {
    if (c <= 0) return "var(--cal-empty)";
    if (c >= 5) return colors[4];
    return colors[Math.min(c, 5) - 1];
  }
  function buildCalYear(yr, dmap, colors) {
    const cell = 10, gap = 2, step = cell + gap, cols = 54;
    const padL = 22, padT = 20, padR = 6, padB = 4;
    const W = padL + cols * step + padR, H = padT + 7 * step + padB;
    const svg = el("svg", { class: "cal-svg", viewBox: `0 0 ${W} ${H}`, role: "img", tabindex: "0", "aria-label": "" });
    const jan1 = new Date(yr, 0, 1);
    const firstDow = (jan1.getDay() + 6) % 7;
    const monday = new Date(yr, 0, 1 - firstDow);
    const weekCol = (d) => Math.floor(Math.round((d - monday) / 86400000) / 7);
    const monthCounts = new Array(12).fill(0);
    let total = 0;
    for (const [date, c] of dmap) { const mo = parseInt(date.slice(5, 7), 10) - 1; monthCounts[mo] += c; total += c; }
    let peakMo = 0;
    for (let i = 1; i < 12; i++) if (monthCounts[i] > monthCounts[peakMo]) peakMo = i;
    svg.setAttribute("aria-label", `${yr} 年观影日历：共 ${total} 部` + (total ? `，最盛为 ${peakMo + 1} 月（${monthCounts[peakMo]} 部）` : ""));
    // 月份标签
    for (let mo = 0; mo < 12; mo++) {
      const col = weekCol(new Date(yr, mo, 1));
      if (col >= cols) continue;
      svg.appendChild(el("text", { x: padL + col * step, y: 13, "font-size": 9.5, fill: "var(--ink-faint)", "font-family": "var(--sans)" }, (mo + 1) + "月"));
    }
    // 周几标签（一 / 四 / 日）
    [[0, "一"], [3, "四"], [6, "日"]].forEach(([i, lb]) => {
      svg.appendChild(el("text", { x: padL - 5, y: padT + i * step + cell - 1, "text-anchor": "end", "font-size": 8.5, fill: "var(--ink-faint)" }, lb));
    });
    const fmt = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    const end = new Date(yr, 11, 31);
    for (let d = new Date(yr, 0, 1); d <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
      const col = weekCol(d);
      if (col >= cols) continue;
      const dow = (d.getDay() + 6) % 7;
      const ds = fmt(d);
      const c = dmap.get(ds) || 0;
      const r = el("rect", {
        class: "cell", x: padL + col * step, y: padT + dow * step, width: cell, height: cell, rx: 2.2,
        fill: calColorFor(c, colors), stroke: "var(--paper)", "stroke-width": 1,
      });
      const tipText = `${ds}　${c > 0 ? c + " 部" : "未观影"}`;
      r.addEventListener("mouseenter", (e) => showTip(tipText, e.clientX, e.clientY));
      r.addEventListener("mousemove", (e) => showTip(tipText, e.clientX, e.clientY));
      r.addEventListener("mouseleave", hideTip);
      r.addEventListener("click", () => { const b = r.getBoundingClientRect(); showTip(tipText, b.left + b.width / 2, b.top + b.height / 2); setTimeout(hideTip, 2200); });
      svg.appendChild(r);
    }
    return { svg, total, peakMo, peakCount: monthCounts[peakMo] };
  }
  function renderCalendar() {
    const box = $("#calendarChart");
    if (!box) return;
    const dayCounts = STATS.dayCounts || [];
    if (!dayCounts.length) return;
    const dr = STATS.dateRange || {};
    const y0 = parseInt((dr.start || "").slice(0, 4), 10) || parseInt(dayCounts[0].date.slice(0, 4), 10);
    const y1 = parseInt((dr.end || "").slice(0, 4), 10) || parseInt(dayCounts[dayCounts.length - 1].date.slice(0, 4), 10);
    const years = [];
    for (let y = y0; y <= y1; y++) years.push(y);
    const byYear = new Map();
    for (const { date, count } of dayCounts) {
      const y = date.slice(0, 4);
      if (!byYear.has(y)) byYear.set(y, new Map());
      byYear.get(y).set(date, count);
    }
    const colors = isDark() ? CAL_COLORS.dark : CAL_COLORS.light;
    const shown = calShowAll ? years : years.slice(-CAL_RECENT);
    box.innerHTML = "";
    shown.slice().reverse().forEach((yr) => {
      const dmap = byYear.get(String(yr)) || new Map();
      const { svg, total, peakMo, peakCount } = buildCalYear(yr, dmap, colors);
      const card = document.createElement("div");
      card.className = "cal-year";
      const head = document.createElement("div");
      head.className = "cal-head";
      head.innerHTML = `<span class="cal-yr">${yr}</span><span class="cal-sum">${total ? `共 ${total} 部 · 最盛 ${peakMo + 1} 月` : "无记录"}</span>`;
      const scroller = document.createElement("div");
      scroller.className = "cal-scroll";
      scroller.appendChild(svg);
      card.append(head, scroller);
      box.appendChild(card);
    });
    const legend = $("#calendarLegend");
    if (legend) legend.innerHTML = colors.map((c) => `<span class="sw" style="background:${c}"></span>`).join("");
    const toggle = $("#calToggle");
    if (toggle) {
      toggle.hidden = years.length <= CAL_RECENT;
      toggle.textContent = calShowAll ? `收起至最近 ${CAL_RECENT} 年 ↑` : `展开全部 ${years.length} 个年份 ↓`;
      toggle.setAttribute("aria-expanded", String(calShowAll));
    }
  }
  function initCalendarToggle() {
    const toggle = $("#calToggle");
    if (!toggle) return;
    toggle.addEventListener("click", () => { calShowAll = !calShowAll; renderCalendar(); hideTip(); });
  }

  // ---------- 品味坐标散点 ----------
  function renderScatter() {
    const svg = $("#scatterChart");
    if (!svg) return;
    const pts = MOVIES.filter((m) => m.myRating && m.doubanRating != null).map((m) => ({
      x: m.doubanRating, y: m.myRating * 2, count: m.ratingCount || 1, m,
    }));
    if (!pts.length) return;
    const W = 1000, H = 440, padL = 58, padR = 30, padT = 24, padB = 54;
    const iw = W - padL - padR, ih = H - padT - padB;
    const xMin = 2, xMax = 10, yMin = 2, yMax = 10;
    const sx = (x) => padL + ((x - xMin) / (xMax - xMin)) * iw;
    const sy = (y) => padT + ih - ((y - yMin) / (yMax - yMin)) * ih;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.setAttribute("aria-label", `品味坐标散点图：${pts.length} 部同时有私人评分与豆瓣评分的电影。对角线为口味一致线；金色圆点为独爱宝藏，菱形为大众力捧但我独无感。明细见下方片单。`);
    svg.innerHTML = "";
    // 网格 + 轴：纵轴坐标仍是十分制（与对角一致线对齐），刻度标成 1★–5★
    for (let i = 0; i <= 4; i++) {
      const xv = xMin + (i * (xMax - xMin)) / 4;
      svg.appendChild(el("line", { x1: sx(xv), y1: padT, x2: sx(xv), y2: padT + ih, stroke: "var(--rule-fine)", "stroke-width": 1 }));
      svg.appendChild(el("text", { x: sx(xv), y: H - padB + 17, "text-anchor": "middle", "font-size": 11, fill: "var(--ink-faint)" }, xv.toFixed(1)));
      const yv = yMin + (i * (yMax - yMin)) / 4;
      svg.appendChild(el("line", { x1: padL, y1: sy(yv), x2: padL + iw, y2: sy(yv), stroke: "var(--rule-fine)", "stroke-width": 1 }));
      svg.appendChild(el("text", { x: padL - 10, y: sy(yv) + 4, "text-anchor": "end", "font-size": 11, fill: "var(--ink-faint)" }, (yv / 2).toFixed(0) + "★"));
    }
    svg.appendChild(el("text", { x: padL + iw / 2, y: H - 10, "text-anchor": "middle", "font-size": 11.5, fill: "var(--ink-soft)", "font-family": "var(--serif)", "font-style": "italic" }, "豆瓣评分 →"));
    const yTitle = el("text", { x: 17, y: padT + ih / 2, "text-anchor": "middle", "font-size": 11.5, fill: "var(--ink-soft)", "font-family": "var(--serif)", "font-style": "italic", transform: `rotate(-90 17 ${padT + ih / 2})` }, "← 我的评分（★）");
    svg.appendChild(yTitle);
    // 口味一致线
    svg.appendChild(el("line", { x1: sx(2), y1: sy(2), x2: sx(10), y2: sy(10), stroke: "var(--gold)", "stroke-width": 1.2, "stroke-dasharray": "5 5", opacity: 0.6 }));

    const tIds = new Set((STATS.treasures || []).map((t) => t.id));
    const oIds = new Set((STATS.overhyped || []).map((t) => t.id));
    const maxCount = Math.max(...pts.map((p) => p.count));
    pts.sort((a, b) => b.count - a.count); // 大圆先画，小圆在上，便于悬停
    pts.forEach((p) => {
      const r = 3 + Math.sqrt(p.count / maxCount) * 15;
      const cx = sx(p.x), cy = sy(p.y);
      const isT = tIds.has(p.m.id), isO = oIds.has(p.m.id);
      const fill = isT ? "var(--gold)" : "var(--accent)";
      const baseOpacity = isT ? 0.42 : 0.26;
      let c, grow, shrink;
      if (isO) {
        c = el("rect", { x: cx - r, y: cy - r, width: r * 2, height: r * 2, transform: `rotate(45 ${cx} ${cy})`, fill, "fill-opacity": baseOpacity, stroke: fill, "stroke-width": 1, "stroke-opacity": 0.65 });
        grow = () => c.setAttribute("transform", `translate(${cx} ${cy}) rotate(45) scale(1.3) translate(${-cx} ${-cy})`);
        shrink = () => c.setAttribute("transform", `rotate(45 ${cx} ${cy})`);
      } else {
        c = el("circle", { cx, cy, r, fill, "fill-opacity": baseOpacity, stroke: fill, "stroke-width": 1, "stroke-opacity": 0.6 });
        grow = () => c.setAttribute("r", r * 1.3);
        shrink = () => c.setAttribute("r", r);
      }
      const tipHtml = `<b>${escapeHtml(p.m.title)}</b>（${p.m.year || "—"}）<br>我：${stars(p.m.myRating)} ${p.m.myRating} 星<br>豆瓣：${p.m.doubanRating} · ${fmtNum(p.count)} 人评`;
      c.style.cursor = "pointer";
      c.addEventListener("mouseenter", (e) => { c.setAttribute("fill-opacity", 0.55); grow(); showTip(tipHtml, e.clientX, e.clientY); });
      c.addEventListener("mousemove", (e) => showTip(tipHtml, e.clientX, e.clientY));
      c.addEventListener("mouseleave", () => { c.setAttribute("fill-opacity", baseOpacity); shrink(); hideTip(); });
      c.addEventListener("click", () => openLightbox(p.m, ALL_BY_DATE));
      svg.appendChild(c);
    });
    const legend = $("#scatterLegend");
    if (legend) legend.hidden = false;
  }
  function renderFilmLists() {
    const row = (f) => `<li><button class="film-row" type="button" data-id="${escapeHtml(f.id)}" aria-label="查看《${escapeHtml(f.title)}》详情"><span class="ft"><b>${escapeHtml(f.title)}</b><span class="yr">${escapeHtml(f.year || "")}</span></span><span class="fr"><span class="mine">${f.mine}★</span><span class="vs">/</span>${f.douban}</span></button></li>`;
    const tl = $("#treasureList"), ol = $("#overhypedList");
    if (tl) tl.innerHTML = (STATS.treasures || []).map(row).join("");
    if (ol) ol.innerHTML = (STATS.overhyped || []).map(row).join("");
  }

  // ---------- 类型光谱 / 地理版图 ----------
  function renderBars(container, data, opts) {
    const c = $(container);
    if (!c) return;
    if (!data.length) { c.innerHTML = '<p class="bar-tail">暂无数据</p>'; return; }
    const max = Math.max(...data.map((d) => d.count), 1);
    const facet = opts && opts.facet ? opts.facet : "";
    c.innerHTML = data.map((d) => {
      const w = (d.count / max) * 100;
      const avg = d.avgMy != null ? `<span class="bar-avg">均 ${d.avgMy}★</span>` : "";
      const name = facet
        ? `<button class="bar-link" type="button" data-facet="${facet}" data-value="${escapeHtml(d.name)}" title="筛选：${escapeHtml(d.name)}">${escapeHtml(d.name)}</button>`
        : `<span class="bar-text">${escapeHtml(d.name)}</span>`;
      return `<div class="bar-row"><div class="name">${name}${avg}</div><div class="bar-track"><div class="bar-fill" data-w="${w.toFixed(1)}"></div></div><div class="count">${d.count}</div></div>`;
    }).join("") + (opts && opts.tail ? `<p class="bar-tail">${escapeHtml(opts.tail)}</p>` : "");
    requestAnimationFrame(() => { $$(".bar-fill", c).forEach((b) => { b.style.width = b.dataset.w + "%"; }); });
  }
  const SPECTRUM_TOP = 12;
  function renderSpectrum() {
    const genres = STATS.genreCounts || [], countries = STATS.countryCounts || [];
    const gTop = genres.slice(0, SPECTRUM_TOP), gTail = genres.slice(SPECTRUM_TOP);
    const cTop = countries.slice(0, SPECTRUM_TOP), cTail = countries.slice(SPECTRUM_TOP);
    const gSum = gTail.reduce((s, d) => s + d.count, 0);
    const cSum = cTail.reduce((s, d) => s + d.count, 0);
    renderBars("#genreBars", gTop, { facet: "genre", tail: gTail.length ? `其余 ${gTail.length} 种类型合计 ${gSum} 部` : "" });
    renderBars("#countryBars", cTop.map((d) => ({ name: d.name, count: d.count, avgMy: null })), { facet: "country", tail: cTail.length ? `其余 ${cTail.length} 个国家和地区合计 ${cSum} 部` : "" });
    const gn = $("#genreNote"), cn = $("#countryNote");
    if (gn) gn.textContent = `展示前 ${gTop.length} / 共 ${genres.length} 种`;
    if (cn) cn.textContent = `展示前 ${cTop.length} / 共 ${countries.length} 个`;
    const desc = $("#spectrumDesc");
    if (desc && STATS.desc) desc.textContent = `${STATS.desc.genre}${STATS.desc.atlas}点名字可直接筛选对应片单。`;
  }

  // ---------- 年代河流 ----------
  function renderDecades() {
    const svg = $("#decadeChart");
    if (!svg) return;
    const data = STATS.decadeDist || [];
    if (!data.length) return;
    const W = 1000, H = 330, padL = 50, padR = 30, padT = 30, padB = 42;
    const iw = W - padL - padR, ih = H - padT - padB;
    const maxC = Math.max(...data.map((d) => d.count), 1);
    const xAt = (i) => padL + (data.length <= 1 ? iw / 2 : (i / (data.length - 1)) * iw);
    const yAt = (v) => padT + ih - (v / maxC) * ih;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.setAttribute("aria-label", "上映年代分布：" + data.map((d) => `${d.decade}s ${d.count} 部`).join("，"));
    svg.innerHTML = "";
    for (let i = 0; i <= 4; i++) {
      const v = (maxC * i) / 4;
      const y = yAt(v);
      svg.appendChild(el("line", { x1: padL, y1: y, x2: padL + iw, y2: y, stroke: "var(--rule-fine)", "stroke-width": 1 }));
      svg.appendChild(el("text", { x: padL - 9, y: y + 3, "text-anchor": "end", "font-size": 10.5, fill: "var(--ink-faint)" }, Math.round(v)));
    }
    const pts = data.map((d, i) => [xAt(i), yAt(d.count)]);
    const lineD = pts.map((p, i) => (i ? "L" : "M") + p[0] + " " + p[1]).join(" ");
    const areaD = lineD + ` L ${xAt(data.length - 1)} ${padT + ih} L ${xAt(0)} ${padT + ih} Z`;
    svg.appendChild(el("path", { d: areaD, fill: "var(--accent)", "fill-opacity": 0.12 }));
    svg.appendChild(el("path", { d: lineD, fill: "none", stroke: "var(--accent)", "stroke-width": 2 }));
    pts.forEach((p, i) => {
      const d = data[i];
      svg.appendChild(el("text", { x: p[0], y: Math.max(11, p[1] - 10), "text-anchor": "middle", "font-size": 11, fill: "var(--ink-soft)", "font-weight": 600 }, d.count));
      svg.appendChild(el("text", { x: p[0], y: padT + ih + 21, "text-anchor": "middle", "font-size": 11.5, fill: "var(--ink-soft)", "font-family": "var(--serif)" }, d.decade + "s"));
      svg.appendChild(el("circle", { cx: p[0], cy: p[1], r: 4, fill: "var(--accent)", stroke: "var(--paper)", "stroke-width": 1.5 }));
      const hit = el("circle", { cx: p[0], cy: p[1], r: 16, fill: "transparent" });
      hit.style.cursor = "pointer";
      hit.addEventListener("mouseenter", (e) => showTip(`<b>${d.decade}s</b><br>${d.count} 部`, e.clientX, e.clientY));
      hit.addEventListener("mousemove", (e) => showTip(`<b>${d.decade}s</b><br>${d.count} 部`, e.clientX, e.clientY));
      hit.addEventListener("mouseleave", hideTip);
      svg.appendChild(hit);
    });
  }

  // ---------- 评分趋势：年观影量柱 + 年均私人评分线 ----------
  function renderTrend() {
    const svg = $("#trendChart");
    if (!svg) return;
    const data = (STATS.yearTrend || []).filter((d) => d.count > 0);
    if (!data.length) return;
    const W = 1000, H = 330, padL = 46, padR = 46, padT = 28, padB = 42;
    const iw = W - padL - padR, ih = H - padT - padB;
    const maxCount = Math.max(...data.map((d) => d.count), 1);
    const yL = (v) => padT + ih - ((v - 1) / 4) * ih;      // 左轴：1★–5★
    const yR = (v) => padT + ih - (v / maxCount) * ih;     // 右轴：观影量
    const band = iw / data.length;
    const cx = (i) => padL + band * (i + 0.5);
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    // 年均分只有一年里至少 5 部已评分时才画点：避免“只看了一部 1 星”把整条趋势拉出假谷底
    const MIN_RATED = 5;
    const drawable = (d) => d.rated >= MIN_RATED && d.avgMy != null;
    svg.setAttribute("aria-label", "每年观影量与年均私人评分：" + data.map((d) => `${d.year} 年 ${d.count} 部${drawable(d) ? "，均分 " + d.avgMy : ""}`).join("；"));
    svg.innerHTML = "";
    // 横向网格 + 左轴（星级）
    for (let i = 0; i <= 4; i++) {
      const v = 1 + i; // 1..5
      const y = yL(v);
      svg.appendChild(el("line", { x1: padL, y1: y, x2: padL + iw, y2: y, stroke: "var(--rule-fine)", "stroke-width": 1 }));
      if (i === 0 || i === 2 || i === 4) {
        svg.appendChild(el("text", { x: padL - 9, y: y + 3.5, "text-anchor": "end", "font-size": 10.5, fill: "var(--ink-faint)" }, v + "★"));
      }
    }
    // 右轴：观影量刻度
    [0, Math.round(maxCount / 2), maxCount].forEach((v) => {
      svg.appendChild(el("text", { x: padL + iw + 8, y: yR(v) + 3.5, "font-size": 10.5, fill: "var(--ink-faint)" }, v));
    });
    // 柱：年观影量
    const barW = Math.min(26, band * 0.42);
    data.forEach((d, i) => {
      const y = yR(d.count);
      svg.appendChild(el("rect", { x: cx(i) - barW / 2, y, width: barW, height: padT + ih - y, fill: "var(--accent)", "fill-opacity": 0.16, rx: 1 }));
    });
    // 折线：年均评分（跳过无评分年份）
    let lineD = "", started = false;
    data.forEach((d, i) => {
      if (!drawable(d)) return;
      lineD += (started ? " L " : "M ") + cx(i) + " " + yL(d.avgMy);
      started = true;
    });
    if (lineD) svg.appendChild(el("path", { d: lineD, fill: "none", stroke: "var(--accent)", "stroke-width": 2.2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
    data.forEach((d, i) => {
      if (drawable(d)) {
        svg.appendChild(el("circle", { cx: cx(i), cy: yL(d.avgMy), r: 3.8, fill: "var(--accent)", stroke: "var(--paper)", "stroke-width": 1.4 }));
      } else if (d.avgMy != null) {
        svg.appendChild(el("circle", { cx: cx(i), cy: yL(d.avgMy), r: 2.6, fill: "var(--paper)", stroke: "var(--ink-faint)", "stroke-width": 1.2 }));
      }
      if (i % (data.length > 12 ? 2 : 1) === 0) {
        svg.appendChild(el("text", { x: cx(i), y: padT + ih + 21, "text-anchor": "middle", "font-size": 10.5, fill: "var(--ink-soft)", "font-family": "var(--serif)" }, String(d.year)));
      }
      // 整列命中区：悬停/点按显示该年详情
      const hit = el("rect", { x: padL + band * i, y: padT, width: band, height: ih, fill: "transparent" });
      hit.style.cursor = "pointer";
      const avgTxt = d.avgMy == null ? "—" : drawable(d) ? `<b>${d.avgMy.toFixed(2)}★</b>` : `<b>${d.avgMy.toFixed(2)}★</b>（仅 ${d.rated} 部，样本不足未连入折线）`;
      const tipHtml = `<b>${d.year}</b><br>观影 ${d.count} 部 · 已评 ${d.rated} 部<br>年均私人评分 ${avgTxt}`;
      hit.addEventListener("mouseenter", (e) => showTip(tipHtml, e.clientX, e.clientY));
      hit.addEventListener("mousemove", (e) => showTip(tipHtml, e.clientX, e.clientY));
      hit.addEventListener("mouseleave", hideTip);
      hit.addEventListener("click", () => { showTip(tipHtml, window.innerWidth / 2, 120); setTimeout(hideTip, 2400); });
      svg.appendChild(hit);
    });
  }

  // ---------- 常驻创作者 ----------
  function renderCompany() {
    const row = (r, i) => `<li><span class="num">${i + 1}</span><button class="creator-link" type="button" data-name="${escapeHtml(r.name)}" aria-label="在片单中查看 ${escapeHtml(r.name)} 的作品">${escapeHtml(r.name)}</button><span class="meta">${r.count} 部${r.avgMy ? " · 均 " + r.avgMy + "★" : ""}</span></li>`;
    const dr = $("#directorRank"), ar = $("#actorRank");
    if (dr) dr.innerHTML = (STATS.topDirectors || []).map(row).join("");
    if (ar) ar.innerHTML = (STATS.topActors || []).map(row).join("");
  }

  // ---------- 年度回顾（默认最新一年） ----------
  function renderYearReview() {
    const tabs = $("#yearTabs"), panels = $("#yearPanels");
    if (!tabs || !panels) return;
    const years = STATS.watchYears || [];
    if (!years.length) return;
    const yearStats = years.map((y) => {
      const ysMovies = MOVIES.filter((m) => m.myDate && m.myDate.slice(0, 4) === y.year);
      const rated = ysMovies.filter((m) => m.myRating);
      const topRated = [...rated].sort((a, b) => (b.myRating - a.myRating) || (b.doubanRating || 0) - (a.doubanRating || 0)).slice(0, 6);
      const mm = {};
      ysMovies.forEach((m) => { const mo = m.myDate.slice(0, 7); mm[mo] = (mm[mo] || 0) + 1; });
      const peak = Object.entries(mm).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
      const withDb = ysMovies.filter((m) => m.doubanRating != null);
      const avgD = withDb.length ? +(withDb.reduce((s, m) => s + m.doubanRating, 0) / withDb.length).toFixed(1) : null;
      return { ...y, topRated, peak: peak ? { month: peak[0], count: peak[1] } : null, avgDouban: avgD };
    });
    const activeIdx = yearStats.length - 1; // 最新一年
    tabs.innerHTML = yearStats.map((y, i) => `<button class="year-tab${i === activeIdx ? " active" : ""}" type="button" role="tab" id="yt-${y.year}" data-idx="${i}" aria-selected="${i === activeIdx}" aria-controls="yp-${y.year}" tabindex="${i === activeIdx ? "0" : "-1"}">${y.year}</button>`).join("");
    panels.innerHTML = yearStats.map((y, i) => {
      const peakStr = y.peak ? `${parseInt(y.peak.month.slice(5, 7), 10)} 月（${y.peak.count} 部）` : "—";
      const hl = y.topRated.map((m) => `<button class="hl-card" type="button" data-id="${escapeHtml(m.id)}" aria-label="查看《${escapeHtml(m.title)}》详情"><span class="hl-frame">${posterHTML(m.poster, m.title)}</span><span class="hl-title">${escapeHtml(m.title)}</span><span class="hl-stars" aria-label="${m.myRating} 星">${stars(m.myRating)}</span></button>`).join("");
      return `<div class="year-panel${i === activeIdx ? " active" : ""}" role="tabpanel" id="yp-${y.year}" aria-labelledby="yt-${y.year}" data-year="${y.year}">
        <div class="year-stat"><div class="num">${y.count}</div><div class="label">本年观影（部）</div></div>
        <div class="year-stat"><div class="num">${y.avgDouban ?? "—"}</div><div class="label">豆瓣均分</div></div>
        <div class="year-stat"><div class="num">${peakStr.split("（")[0]}</div><div class="label">高产月</div></div>
        <div class="year-stat best"><div class="num">${y.topRated[0] ? escapeHtml(y.topRated[0].title) : "—"}</div><div class="label">年度最佳</div></div>
        ${hl ? `<div class="year-highlights"><h4>该年高光 · 私人评分最高</h4><div class="hl-grid">${hl}</div></div>` : ""}
      </div>`;
    }).join("");
    wirePosterFallbacks(panels);
    const tabEls = $$(".year-tab", tabs);
    function activate(idx, focusTab) {
      tabEls.forEach((t, i) => {
        const on = i === idx;
        t.classList.toggle("active", on);
        t.setAttribute("aria-selected", String(on));
        t.tabIndex = on ? 0 : -1;
      });
      const targetId = tabEls[idx].getAttribute("aria-controls");
      $$(".year-panel", panels).forEach((p) => p.classList.toggle("active", p.id === targetId));
      if (focusTab) tabEls[idx].focus();
    }
    tabEls.forEach((t, i) => {
      t.addEventListener("click", () => activate(i, false));
      t.addEventListener("keydown", (e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          const n = (i + (e.key === "ArrowRight" ? 1 : -1) + tabEls.length) % tabEls.length;
          activate(n, true);
          tabEls[n].scrollIntoView({ block: "nearest", inline: "nearest" });
        }
      });
    });
    panels.addEventListener("click", (e) => {
      const card = e.target.closest(".hl-card");
      if (!card) return;
      const m = MOVIE_BY_ID.get(card.dataset.id);
      if (m) openLightbox(m, ALL_BY_DATE);
    });
    // 初始把最新年份滚到可见（防止手机端藏在横向滚动区右侧）
    requestAnimationFrame(() => {
      const a = tabEls[activeIdx];
      if (a && tabs.scrollWidth > tabs.clientWidth) tabs.scrollLeft = Math.max(0, a.offsetLeft - tabs.clientWidth + a.offsetWidth + 8);
    });
  }

  // ============================================================
  // 片单：筛选、排序、分组、分页展开与 URL 状态
  // ============================================================
  let filtered = MOVIES.slice();
  let visibleCount = 24;
  let gridGen = 0;
  const expandedVolumes = new Set();
  const PREVIEW_N = 12;
  const PAGE_SIZE = 24;
  const CHIP_IDS = ["#f-year", "#f-rating", "#f-genre", "#f-country", "#f-sort", "#f-group"];
  const VOLUMES = [
    { key: 5, stars: "★★★★★", title: "五星正典", en: "The Canon" },
    { key: 4, stars: "★★★★", title: "四星推荐", en: "Recommended" },
    { key: 3, stars: "★★★", title: "三星可观", en: "Fair" },
    { key: 2, stars: "★★☆", title: "两星及以下", en: "Marginal" },
    { key: 0, stars: "", title: "未评分", en: "Unrated" },
  ];
  let suggestIdx = -1;

  function closeAllChips(except) {
    $$(".chip.open").forEach((r) => {
      if (r === except) return;
      const m = $(".chip-menu", r), t = $(".chip-trigger", r);
      if (m) m.hidden = true;
      r.classList.remove("open");
      if (t) t.setAttribute("aria-expanded", "false");
    });
  }

  function chipDropdown(root, opts, cfg) {
    if (!root) return;
    const { allLabel = null, defaultValue = "", ariaName = "筛选" } = cfg || {};
    const items = opts.map((o) => (Array.isArray(o) ? o : [o, o]));
    const list = allLabel != null ? [["", allLabel], ...items] : items;
    const def = defaultValue || (allLabel != null ? "" : items[0] ? items[0][0] : "");
    root.classList.add("chip");
    root._default = def;
    root.innerHTML =
      `<button class="chip-trigger" type="button" aria-haspopup="listbox" aria-expanded="false"><span class="chip-label"></span><span class="chip-caret" aria-hidden="true">▾</span></button>` +
      `<ul class="chip-menu" role="listbox" aria-label="${escapeHtml(ariaName)}" hidden>` +
      list.map(([v, l, c]) => `<li role="presentation"><button class="chip-opt" type="button" role="option" aria-selected="false" data-value="${escapeHtml(v)}" data-label="${escapeHtml(l)}">${escapeHtml(l)}${c != null ? `<span class="opt-count">${c}</span>` : ""}</button></li>`).join("") +
      `</ul>`;
    const trigger = $(".chip-trigger", root), menu = $(".chip-menu", root), label = $(".chip-label", root);
    const optsAll = () => $$(".chip-opt", root);
    root._set = (value, emit) => {
      let opt = optsAll().find((o) => o.dataset.value === value);
      if (!opt) opt = optsAll().find((o) => o.dataset.value === def) || optsAll()[0];
      const real = opt ? opt.dataset.value : "";
      root.dataset.value = real;
      label.textContent = opt ? opt.dataset.label : "";
      root.classList.toggle("has-value", real !== def);
      optsAll().forEach((o) => { const on = o === opt; o.classList.toggle("active", on); o.setAttribute("aria-selected", String(on)); });
      trigger.setAttribute("aria-label", ariaName + "：" + (opt ? opt.dataset.label : ""));
      if (emit) root.dispatchEvent(new Event("change"));
    };
    const close = () => { menu.hidden = true; root.classList.remove("open"); trigger.setAttribute("aria-expanded", "false"); };
    const open = (focusActive) => {
      closeAllChips(root);
      menu.hidden = false; root.classList.add("open"); trigger.setAttribute("aria-expanded", "true");
      if (focusActive) { (root.querySelector(".chip-opt.active") || optsAll()[0])?.focus(); }
    };
    const pick = (opt) => { root._set(opt.dataset.value, true); close(); trigger.focus(); };
    trigger.addEventListener("click", (e) => { e.stopPropagation(); menu.hidden ? open(false) : close(); });
    menu.addEventListener("click", (e) => { const opt = e.target.closest(".chip-opt"); if (opt) { e.stopPropagation(); pick(opt); } });
    document.addEventListener("click", (e) => { if (!root.contains(e.target)) close(); });
    trigger.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") { e.preventDefault(); open(true); }
      else if (e.key === "Escape") close();
    });
    menu.addEventListener("keydown", (e) => {
      const list2 = optsAll();
      const i = list2.indexOf(document.activeElement);
      if (e.key === "ArrowDown") { e.preventDefault(); list2[(i + 1 + list2.length) % list2.length].focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); list2[(i - 1 + list2.length) % list2.length].focus(); }
      else if (e.key === "Home") { e.preventDefault(); list2[0].focus(); }
      else if (e.key === "End") { e.preventDefault(); list2[list2.length - 1].focus(); }
      else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (list2[i]) pick(list2[i]); }
      else if (e.key === "Escape") { e.preventDefault(); close(); trigger.focus(); }
      else if (e.key === "Tab") close();
    });
    root._set(def, false);
  }

  function initCollection() {
    const yearMap = new Map();
    MOVIES.forEach((m) => { if (m.year) yearMap.set(m.year, (yearMap.get(m.year) || 0) + 1); });
    const years = [...yearMap.keys()].sort((a, b) => parseInt(b, 10) - parseInt(a, 10));
    const ratingCounts = {};
    let unrated = 0;
    MOVIES.forEach((m) => { if (m.myRating) ratingCounts[m.myRating] = (ratingCounts[m.myRating] || 0) + 1; else unrated++; });
    chipDropdown($("#f-year"), years.map((y) => [y, y + " 年", yearMap.get(y)]), { allLabel: "全部年份", ariaName: "上映年份" });
    const ratingOpts = [5, 4, 3, 2, 1].map((r) => [String(r), r + " 星", ratingCounts[r] || 0]);
    if (unrated) ratingOpts.push(["none", "未评分", unrated]);
    chipDropdown($("#f-rating"), ratingOpts, { allLabel: "全部评分", ariaName: "我的评分" });
    chipDropdown($("#f-genre"), (STATS.genreCounts || []).map((g) => [g.name, g.name, g.count]), { allLabel: "全部类型", ariaName: "类型" });
    chipDropdown($("#f-country"), (STATS.countryCounts || []).map((c) => [c.name, c.name, c.count]), { allLabel: "全部国家/地区", ariaName: "国家/地区" });
    chipDropdown($("#f-sort"), [
      ["date-desc", "最新观看"], ["date-asc", "最早观看"], ["rating-desc", "我的评分 高→低"], ["rating-asc", "我的评分 低→高"],
      ["douban-desc", "豆瓣评分 高→低"], ["year-desc", "上映年份 新→旧"],
    ], { defaultValue: "date-desc", ariaName: "排列" });
    chipDropdown($("#f-group"), [["timeline", "时间线（不分组）"], ["rating", "按评分分卷"]], { defaultValue: "timeline", ariaName: "分组" });

    CHIP_IDS.forEach((id) => $(id)?.addEventListener("change", () => { expandedVolumes.clear(); applyFilters(); }));

    const input = $("#f-search"), box = $("#f-suggest");
    if (input && box) {
      input.setAttribute("aria-controls", "f-suggest");
      input.setAttribute("aria-autocomplete", "list");
      input.setAttribute("aria-expanded", "false");
      input.addEventListener("input", debounce(() => applyFilters(), 180));
      input.addEventListener("input", debounce(() => updateSuggest(), 110));
      input.addEventListener("focus", () => updateSuggest());
      input.addEventListener("keydown", (e) => {
        if (e.key === "Escape") { hideSuggest(); return; }
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          if (box.hidden) updateSuggest();
          if (box.hidden) return;
          e.preventDefault();
          moveSuggest(e.key === "ArrowDown" ? 1 : -1);
        } else if (e.key === "Enter") {
          if (!box.hidden && suggestIdx >= 0) {
            const li = $$("li[data-id]", box)[suggestIdx];
            if (li) { e.preventDefault(); const m = MOVIE_BY_ID.get(li.dataset.id); hideSuggest(); if (m) openLightbox(m, ALL_BY_DATE); }
          } else { hideSuggest(); applyFilters(); }
        }
      });
      document.addEventListener("click", (e) => { if (!box.contains(e.target) && e.target !== input) hideSuggest(); });
    }
    restoreFromURL();
    applyFilters();
  }

  function restoreFromURL() {
    let params;
    try { params = new URLSearchParams(location.search); } catch { params = new URLSearchParams(); }
    const setIf = (id, key) => { const v = params.get(key); if (v != null) $(id)?._set?.(v, false); };
    setIf("#f-year", "year"); setIf("#f-rating", "rating"); setIf("#f-genre", "genre"); setIf("#f-country", "country");
    setIf("#f-sort", "sort"); setIf("#f-group", "group");
    const q = params.get("q");
    if (q && $("#f-search")) $("#f-search").value = q;
  }

  function syncURL() {
    try {
      const p = new URLSearchParams(location.search);
      ["year", "rating", "genre", "country", "sort", "group", "q"].forEach((k) => p.delete(k));
      const put = (k, val, def) => { if (val && val !== def) p.set(k, val); };
      put("year", $("#f-year")?.dataset.value, "");
      put("rating", $("#f-rating")?.dataset.value, "");
      put("genre", $("#f-genre")?.dataset.value, "");
      put("country", $("#f-country")?.dataset.value, "");
      put("sort", $("#f-sort")?.dataset.value, "date-desc");
      put("group", $("#f-group")?.dataset.value, "timeline");
      put("q", ($("#f-search")?.value || "").trim(), "");
      const qs = p.toString();
      history.replaceState(history.state, "", location.pathname + (qs ? "?" + qs : "") + location.hash);
    } catch (e) { /* file:// 等环境忽略 */ }
  }

  function applyFilters(opts = {}) {
    const year = $("#f-year")?.dataset.value || "";
    const rating = $("#f-rating")?.dataset.value || "";
    const genre = $("#f-genre")?.dataset.value || "";
    const country = $("#f-country")?.dataset.value || "";
    const sort = $("#f-sort")?.dataset.value || "date-desc";
    const rawQ = ($("#f-search")?.value || "").trim();
    const q = rawQ.toLowerCase();
    let list = MOVIES.filter((m) => {
      if (year && m.year !== year) return false;
      if (rating === "none") { if (m.myRating != null) return false; }
      else if (rating && String(m.myRating) !== rating) return false;
      if (genre && !(m.genres || []).includes(genre)) return false;
      if (country && !(m.countries || []).includes(country)) return false;
      if (q && !m._hay.includes(q)) return false;
      return true;
    });
    const dateDesc = (a, b) => (b.myDate || "").localeCompare(a.myDate || "") || String(a.id).localeCompare(String(b.id));
    const dateAsc = (a, b) => (a.myDate || "").localeCompare(b.myDate || "") || String(a.id).localeCompare(String(b.id));
    const cmp = {
      "date-desc": dateDesc,
      "date-asc": dateAsc,
      "rating-desc": (a, b) => (b.myRating || 0) - (a.myRating || 0) || (b.doubanRating ?? -1) - (a.doubanRating ?? -1) || dateDesc(a, b),
      "rating-asc": (a, b) => (a.myRating ?? 6) - (b.myRating ?? 6) || dateDesc(a, b),
      "douban-desc": (a, b) => (b.doubanRating ?? -1) - (a.doubanRating ?? -1) || dateDesc(a, b),
      "year-desc": (a, b) => String(b.year || "").localeCompare(String(a.year || "")) || dateDesc(a, b),
    }[sort] || dateDesc;
    list.sort(cmp);
    filtered = list;
    if (!opts.keepVisible) visibleCount = PAGE_SIZE;
    renderGrid();
    renderActiveSummary();
    if (!opts.skipUrl) syncURL();
  }

  function renderActiveSummary() {
    const box = $("#collActive");
    if (!box) return;
    const items = [];
    const y = $("#f-year")?.dataset.value, r = $("#f-rating")?.dataset.value, g = $("#f-genre")?.dataset.value, c = $("#f-country")?.dataset.value;
    if (y) items.push(["year", y + " 年"]);
    if (r) items.push(["rating", r === "none" ? "未评分" : r + " 星"]);
    if (g) items.push(["genre", g]);
    if (c) items.push(["country", c]);
    const rawQ = ($("#f-search")?.value || "").trim();
    if (rawQ) items.push(["q", "搜索「" + rawQ + "」"]);
    const sort = $("#f-sort")?.dataset.value || "date-desc";
    if (sort !== "date-desc") items.push(["sort", "排列：" + ($("#f-sort .chip-label")?.textContent || sort)]);
    if (($("#f-group")?.dataset.value || "timeline") === "rating") items.push(["group", "按评分分卷"]);
    box.innerHTML = items.length
      ? '<span class="active-label">当前：</span>' + items.map(([key, label]) => `<button class="pill" type="button" data-clear="${key}" aria-label="移除筛选：${escapeHtml(label)}"><span>${escapeHtml(label)}</span><span class="pill-x" aria-hidden="true">×</span></button>`).join("")
      : "";
  }

  function clearActiveFilter(key) {
    if (key === "q") {
      const input = $("#f-search");
      if (input) { input.value = ""; hideSuggest(); }
      applyFilters();
    } else if (key === "sort") {
      $("#f-sort")?._set?.("date-desc", true);
    } else if (key === "group") {
      $("#f-group")?._set?.("timeline", true);
    } else {
      const map = { year: "#f-year", rating: "#f-rating", genre: "#f-genre", country: "#f-country" };
      const chip = map[key] ? $(map[key]) : null;
      if (chip) chip._set?.("", true);
    }
  }

  function makeCard(m) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "poster-card";
    card.dataset.id = m.id;
    card.setAttribute("aria-label", `查看《${m.title}》详情${m.myRating ? "，" + m.myRating + " 星" : ""}`);
    const yearText = m.year || (m.hasDetail ? "—" : (m.myDate ? "看于 " + fmtDate(m.myDate).slice(5) : "资料暂缺"));
    const genresText = (m.genres || []).length ? "　" + m.genres.slice(0, 2).join(" · ") : "";
    card.innerHTML = `<span class="poster-frame">${posterHTML(m.poster, m.title)}${m.myRating ? `<span class="poster-rating">${m.myRating}★</span>` : ""}</span><span class="poster-title">${escapeHtml(m.title)}</span><span class="poster-sub">${escapeHtml(yearText)}${escapeHtml(genresText)}</span>`;
    return card;
  }

  function volKeyOf(m) {
    const r = m.myRating;
    if (r == null) return 0;
    if (r >= 5) return 5;
    if (r >= 4) return 4;
    if (r >= 3) return 3;
    return 2;
  }

  function renderGrid(opts = {}) {
    const root = $("#posterGrid"), count = $("#collCount"), wrap = $("#loadMoreWrap");
    const baseCount = () => filtered.length === MOVIES.length ? `共 <b>${MOVIES.length}</b> 部` : `命中 <b>${filtered.length}</b> / 共 ${MOVIES.length} 部`;
    if (count) count.innerHTML = baseCount();
    if (!root) return;
    gridGen++;
    root.innerHTML = "";
    if (wrap) wrap.hidden = true;
    if (!filtered.length) {
      root.innerHTML = '<div class="empty-state">没有找到符合条件的电影。<br /><button class="ctrl-btn" type="button" data-action="reset">清除全部筛选</button></div>';
      return;
    }
    const group = $("#f-group")?.dataset.value || "timeline";
    if (group === "rating") {
      if (count) count.innerHTML = `${baseCount()} · 每卷先展示 ${PREVIEW_N} 部`;
      const buckets = new Map([[5, []], [4, []], [3, []], [2, []], [0, []]]);
      filtered.forEach((m) => buckets.get(volKeyOf(m)).push(m));
      VOLUMES.forEach((v) => {
        const items = buckets.get(v.key);
        if (!items.length) return;
        const expanded = expandedVolumes.has(v.key);
        const show = expanded ? items : items.slice(0, PREVIEW_N);
        const canToggle = items.length > PREVIEW_N;
        const vol = document.createElement("div");
        vol.className = "volume" + (expanded ? " expanded" : "");
        vol.dataset.vol = v.key;
        vol.innerHTML = `
          <div class="volume-head">
            <div class="volume-title">
              ${v.stars ? `<span class="volume-stars" aria-hidden="true">${v.stars}</span>` : `<span class="volume-stars none" aria-hidden="true">—</span>`}
              <h3>${v.title}</h3>
              <span class="volume-en">${v.en}</span>
            </div>
            <div class="volume-meta">
              <span class="volume-count">${items.length} 部</span>
              ${canToggle ? `<button class="volume-toggle" type="button" data-vol="${v.key}" aria-expanded="${expanded}">${expanded ? "收起本卷 ↑" : `展开本卷全部 ${items.length} 部 ↓`}</button>` : ""}
            </div>
          </div>
          <div class="poster-grid"></div>`;
        const grid = $(".poster-grid", vol);
        const frag = document.createDocumentFragment();
        show.forEach((m) => frag.appendChild(makeCard(m)));
        grid.appendChild(frag);
        root.appendChild(vol);
      });
      if (opts.refocusVol != null) {
        const nb = `.volume-toggle[data-vol="${opts.refocusVol}"]`;
        $(nb, root)?.focus();
      }
      return;
    }
    // 时间线：不分卷，逐批展开
    const show = filtered.slice(0, visibleCount);
    const grid = document.createElement("div");
    grid.className = "poster-grid";
    const frag = document.createDocumentFragment();
    show.forEach((m) => frag.appendChild(makeCard(m)));
    grid.appendChild(frag);
    root.appendChild(grid);
    writeGridCount(show.length);
    if (filtered.length > visibleCount && wrap) {
      wrap.hidden = false;
      const btn = $("#loadMore");
      if (btn) btn.textContent = `继续展开 ${Math.min(PAGE_SIZE, filtered.length - visibleCount)} 部 · 还剩 ${filtered.length - visibleCount} 部`;
    }
  }
  function writeGridCount(shown) {
    const el2 = $("#collCount");
    if (!el2) return;
    const base = filtered.length === MOVIES.length ? `共 <b>${MOVIES.length}</b> 部` : `命中 <b>${filtered.length}</b> / 共 ${MOVIES.length} 部`;
    el2.innerHTML = shown < filtered.length ? `${base} · 已展开 ${shown} 部` : base;
  }

  // ---------- 搜索建议 ----------
  function highlight(text, q) {
    if (!q) return escapeHtml(text);
    const lower = text.toLowerCase();
    let out = "", i = 0;
    while (true) {
      const idx = lower.indexOf(q, i);
      if (idx < 0) { out += escapeHtml(text.slice(i)); break; }
      out += escapeHtml(text.slice(i, idx)) + "<mark>" + escapeHtml(text.slice(idx, idx + q.length)) + "</mark>";
      i = idx + q.length;
    }
    return out;
  }
  function updateSuggest() {
    const input = $("#f-search"), box = $("#f-suggest");
    if (!input || !box) return;
    const q = input.value.trim().toLowerCase();
    if (!q) { hideSuggest(); return; }
    const matches = MOVIES.filter((m) => m._hay.includes(q)).slice(0, 8);
    if (!matches.length) { hideSuggest(); return; }
    box.innerHTML = matches.map((m, i) => {
      const dir = (m.directors || [])[0] || "";
      let snippet = "";
      const comment = m.myComment || "";
      const ci = comment.toLowerCase().indexOf(q);
      if (ci >= 0) {
        const s = Math.max(0, ci - 12), e2 = Math.min(comment.length, ci + q.length + 22);
        snippet = `<span class="s-snippet">${s > 0 ? "…" : ""}${highlight(comment.slice(s, e2), q)}${e2 < comment.length ? "…" : ""}</span>`;
      }
      return `<li role="option" aria-selected="false" data-id="${escapeHtml(m.id)}" data-idx="${i}"><span class="s-title">${escapeHtml(m.title)}</span><span class="s-meta">${escapeHtml(m.year || "")}${dir ? " · " + escapeHtml(dir) : ""}</span>${snippet}</li>`;
    }).join("");
    box.hidden = false;
    suggestIdx = -1;
    input.setAttribute("aria-expanded", "true");
  }
  function moveSuggest(dir) {
    const box = $("#f-suggest");
    if (!box) return;
    const items = $$("li[data-id]", box);
    if (!items.length) return;
    if (suggestIdx < 0) suggestIdx = dir > 0 ? 0 : items.length - 1;
    else suggestIdx = Math.max(0, Math.min(items.length - 1, suggestIdx + dir));
    items.forEach((li, i) => { const on = i === suggestIdx; li.classList.toggle("active", on); li.setAttribute("aria-selected", String(on)); });
    items[suggestIdx].scrollIntoView({ block: "nearest" });
  }
  function hideSuggest() {
    const box = $("#f-suggest"), input = $("#f-search");
    if (box) { box.hidden = true; box.innerHTML = ""; }
    if (input) input.setAttribute("aria-expanded", "false");
    suggestIdx = -1;
  }

  function resetFilters(opts = {}) {
    CHIP_IDS.forEach((id) => {
      const r = $(id);
      if (!r || !r._set) return;
      r._set(id === "#f-sort" || id === "#f-group" ? r._default : "", false);
    });
    const q = $("#f-search");
    if (q) q.value = "";
    hideSuggest();
    expandedVolumes.clear();
    if (!opts.skipApply) applyFilters();
  }
  function goToCollection() {
    const sec = $("#sec-collection");
    if (sec) sec.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function filterByQuery(name) {
    resetFilters({ skipApply: true });
    const q = $("#f-search");
    if (q) q.value = name;
    applyFilters();
    goToCollection();
  }
  function filterByFacet(type, value) {
    resetFilters({ skipApply: true });
    if (type === "genre") $("#f-genre")?._set(value, false);
    else if (type === "country") $("#f-country")?._set(value, false);
    applyFilters();
    goToCollection();
  }

  // ============================================================
  // 灯箱：上一部/下一部、hash 路由、关联筛选
  // ============================================================
  let lbList = MOVIES, lbIndex = -1, lbLastFocus = null;
  const LB_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function lightboxFacts(m) {
    if (!m.hasDetail) return "";
    const chips = (names, type) => names.map((n) => `<button class="fact-link" type="button" data-filter="${type}" data-value="${escapeHtml(n)}">${escapeHtml(n)}</button>`).join("");
    const dirs = (m.directors || []).slice(0, 4);
    const rows = [
      ["导演", dirs.length ? chips(dirs, "director") : "—"],
      ["主演", (m.actors || []).length ? chips(m.actors.slice(0, 6), "actor") : "—"],
      ["类型", (m.genres || []).length ? chips(m.genres, "genre") : "—"],
      ["国家", (m.countries || []).length ? chips(m.countries, "country") : "—"],
      ["年份", escapeHtml(m.year || "—")],
      ["片长", m.runtime ? m.runtime + " 分钟" : "—"],
      ["上映", escapeHtml((m.releaseDates || []).slice(0, 2).join("；") || "—")],
      ["又名", escapeHtml((m.aka || []).slice(0, 3).join("、") || "—")],
    ];
    return `<div class="lightbox-facts">${rows.map(([k, v]) => `<div class="row"><span class="k">${k}</span><span>${v}</span></div>`).join("")}</div>`;
  }

  function renderLightbox() {
    const card = $("#lightboxCard");
    const m = lbList[lbIndex];
    if (!card || !m) return;
    const hasPrev = lbIndex > 0, hasNext = lbIndex < lbList.length - 1;
    card.innerHTML = `
      <div class="lightbox-poster">${posterHTML(m.poster, m.title)}</div>
      <div class="lightbox-body">
        <div class="lb-nav">
          <div class="lb-prevnext">
            <button class="lb-btn" id="lbPrev" type="button" ${hasPrev ? "" : "disabled"} aria-label="上一部">← 上一部</button>
            <button class="lb-btn" id="lbNext" type="button" ${hasNext ? "" : "disabled"} aria-label="下一部">下一部 →</button>
          </div>
          <span class="lb-pos" aria-live="polite">${lbIndex + 1} / ${lbList.length}</span>
          <button class="lb-close" id="lbClose" type="button" aria-label="关闭">×</button>
        </div>
        <h3 class="lb-title" id="lbTitle">${escapeHtml(m.title)}</h3>
        ${m.alt ? `<p class="lb-alt">${escapeHtml(m.alt)}</p>` : ""}
        <div class="lightbox-ratings">
          <div class="blk my"><span class="label">私人评分</span><span class="val">${m.myRating ? stars(m.myRating) : "未评"}</span></div>
          <div class="blk"><span class="label">豆瓣评分</span><span class="val">${m.doubanRating ?? "—"}</span></div>
          <div class="blk"><span class="label">评分人数</span><span class="val">${m.ratingCount ? fmtNum(m.ratingCount) : "—"}</span></div>
        </div>
        ${m.myDate ? `<p class="lb-date">标记于 ${escapeHtml(fmtDate(m.myDate))}</p>` : ""}
        ${m.myComment ? `<blockquote class="lightbox-comment"><span class="kicker">My Words</span>${escapeHtml(m.myComment)}</blockquote>` : ""}
        ${m.hasDetail ? lightboxFacts(m) : `<p class="lb-missing">豆瓣资料页暂未取到，这里只列片单里的信息。</p>`}
        ${m.url ? `<a class="lightbox-link" href="${escapeHtml(m.url)}" target="_blank" rel="noopener">在豆瓣查看 →</a>` : ""}
      </div>`;
    wirePosterFallbacks(card);
    $("#lbClose", card)?.addEventListener("click", closeLightbox);
    $("#lbPrev", card)?.addEventListener("click", () => navigateLightbox(-1));
    $("#lbNext", card)?.addEventListener("click", () => navigateLightbox(1));
    $$(".fact-link", card).forEach((b) => b.addEventListener("click", () => {
      const type = b.dataset.filter, value = b.dataset.value;
      leaveLightboxNoHistory();
      if (type === "genre" || type === "country") filterByFacet(type, value);
      else filterByQuery(value);
    }));
  }

  function showLightboxDom() {
    const lb = $("#lightbox");
    if (!lb) return;
    lb.hidden = false;
    lb.classList.add("open");
    document.body.style.overflow = "hidden";
    lb.addEventListener("keydown", trapFocus);
    requestAnimationFrame(() => $("#lbClose")?.focus());
  }
  function hideLightbox() {
    const lb = $("#lightbox");
    if (!lb || lb.hidden) return;
    lb.hidden = true;
    lb.classList.remove("open");
    lb.removeEventListener("keydown", trapFocus);
    document.body.style.overflow = "";
    if (lbLastFocus && lbLastFocus.focus && lbLastFocus !== document.body && document.contains(lbLastFocus)) lbLastFocus.focus();
    lbLastFocus = null;
    lbIndex = -1;
  }
  function leaveLightboxNoHistory() {
    hideLightbox();
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
  }
  function openLightbox(m, list, opts = {}) {
    if (!m) return;
    lbLastFocus = document.activeElement;
    lbList = (list && list.length ? list.slice() : ALL_BY_DATE);
    let idx = lbList.findIndex((x) => x.id === m.id);
    if (idx < 0) { lbList = ALL_BY_DATE; idx = lbList.findIndex((x) => x.id === m.id); }
    if (idx < 0) return;
    lbIndex = idx;
    renderLightbox();
    showLightboxDom();
    if (!opts.noPush) {
      try { history.pushState({ vjFilm: m.id }, "", location.pathname + location.search + "#film-" + encodeURIComponent(m.id)); } catch (e) {}
    }
  }
  function navigateLightbox(delta) {
    const lb = $("#lightbox");
    if (!lb || lb.hidden) return;
    const n = lbIndex + delta;
    if (n < 0 || n >= lbList.length) return;
    lbIndex = n;
    renderLightbox();
    const m = lbList[lbIndex];
    try { history.replaceState({ vjFilm: m.id }, "", location.pathname + location.search + "#film-" + encodeURIComponent(m.id)); } catch (e) {}
    requestAnimationFrame(() => $("#lbClose")?.focus());
  }
  function closeLightbox() {
    if (history.state && history.state.vjFilm) { history.back(); }
    else { try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {} hideLightbox(); }
  }
  function syncFromHash() {
    const lb = $("#lightbox");
    if (!lb) return;
    const mm = location.hash.match(/^#film-(.+)$/);
    if (mm) {
      let id = mm[1];
      try { id = decodeURIComponent(id); } catch (e) {}
      const movie = MOVIE_BY_ID.get(id);
      if (movie && lb.hidden) {
        lbLastFocus = document.activeElement;
        lbList = filtered.includes(movie) ? filtered.slice() : ALL_BY_DATE;
        lbIndex = lbList.findIndex((x) => x.id === movie.id);
        if (lbIndex < 0) { lbList = ALL_BY_DATE; lbIndex = lbList.findIndex((x) => x.id === movie.id); }
        renderLightbox();
        showLightboxDom();
      }
    } else if (!lb.hidden) {
      hideLightbox();
    }
  }
  function trapFocus(e) {
    if (e.key !== "Tab") return;
    const lb = $("#lightbox");
    const focusables = $$(LB_SELECTOR, lb).filter((n) => n.offsetParent !== null || n === $("#lbClose"));
    if (!focusables.length) return;
    const first = focusables[0], last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  // ---------- 主题切换 ----------
  function syncThemeUI() {
    const btn = $("#themeToggle");
    if (!btn) return;
    const dark = isDark();
    btn.setAttribute("aria-label", dark ? "切换至日间模式" : "切换至夜间模式");
    const ic = $(".tt-icon", btn), lb = $(".tt-label", btn);
    if (ic) ic.textContent = dark ? "☀" : "☾";
    if (lb) lb.textContent = dark ? "日间" : "夜间";
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", dark ? "#14131a" : "#faf8f4");
  }
  function initTheme() {
    const btn = $("#themeToggle");
    syncThemeUI();
    if (!btn) return;
    btn.addEventListener("click", () => {
      DOC_EL.classList.toggle("dark");
      try { localStorage.setItem("vj-theme", isDark() ? "dark" : "light"); } catch (e) {}
      syncThemeUI();
      if ($("#calendarChart")?.children.length) renderCalendar();
    });
  }

  // ---------- 滚动揭示、懒渲染、进度条 ----------
  function initReveal() {
    const items = $$(".reveal");
    if (!("IntersectionObserver" in window)) { items.forEach((i) => i.classList.add("in")); return; }
    const obs = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); obs.unobserve(e.target); } });
    }, { threshold: 0.08 });
    items.forEach((i) => obs.observe(i));
  }
  function lazyRender(selector, fn) {
    const node = $(selector);
    if (!node) { fn(); return; }
    const near = () => node.getBoundingClientRect().top < window.innerHeight + 500;
    if (near()) { fn(); return; }
    if (!("IntersectionObserver" in window)) { fn(); return; }
    const obs = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) { obs.disconnect(); fn(); } });
    }, { rootMargin: "500px 0px" });
    obs.observe(node);
  }
  function initScrollProgress() {
    const bar = $("#scrollProgress");
    const toTop = $("#toTop");
    if (!bar && !toTop) return;
    let ticking = false;
    const update = () => {
      if (bar) {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        const w = max > 0 ? (window.scrollY / max) * 100 : 0;
        bar.style.width = Math.min(100, Math.max(0, w)) + "%";
      }
      if (toTop) toTop.hidden = window.scrollY < Math.max(720, window.innerHeight * 1.25);
      ticking = false;
    };
    window.addEventListener("scroll", () => { if (!ticking) { requestAnimationFrame(update); ticking = true; } }, { passive: true });
    window.addEventListener("resize", update, { passive: true });
    update();
  }

  // ---------- 全局事件绑定 ----------
  function initBindings() {
    $("#heroRandom")?.addEventListener("click", () => {
      const pool = ALL_BY_DATE;
      if (!pool.length) return;
      openLightbox(pool[Math.floor(Math.random() * pool.length)], pool);
    });
    $("#f-random")?.addEventListener("click", () => {
      const pool = filtered.length ? filtered : MOVIES;
      if (!pool.length) return;
      openLightbox(pool[Math.floor(Math.random() * pool.length)], pool);
    });
    $("#f-reset")?.addEventListener("click", () => resetFilters());
    const backToTop = () => {
      window.scrollTo({ top: 0, behavior: "smooth" });
      const h = $("#mastheadTitle");
      if (h) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); }
    };
    $("#backTop")?.addEventListener("click", backToTop);
    $("#toTop")?.addEventListener("click", backToTop);
    // 当前筛选 pills 可单独移除
    $("#collActive")?.addEventListener("click", (e) => {
      const b = e.target.closest("[data-clear]");
      if (b) { clearActiveFilter(b.dataset.clear); $("#collActive .pill")?.focus?.(); }
    });
    // 类型 / 国家条：点名字跳到对应片单筛选
    $("#sec-spectrum")?.addEventListener("click", (e) => {
      const b = e.target.closest(".bar-link");
      if (b) filterByFacet(b.dataset.facet, b.dataset.value);
    });
    // 片单点击委托：海报卡 / 重置 / 分卷展开
    const gridRoot = $("#posterGrid");
    gridRoot?.addEventListener("click", (e) => {
      const reset = e.target.closest('[data-action="reset"]');
      if (reset) { resetFilters(); return; }
      const vt = e.target.closest(".volume-toggle");
      if (vt) {
        const k = +vt.dataset.vol;
        if (expandedVolumes.has(k)) expandedVolumes.delete(k); else expandedVolumes.add(k);
        renderGrid({ refocusVol: k });
        return;
      }
      const card = e.target.closest(".poster-card");
      if (card) {
        const m = MOVIE_BY_ID.get(card.dataset.id);
        if (m) openLightbox(m, filtered);
      }
    });
    // 继续展开
    $("#loadMore")?.addEventListener("click", () => {
      visibleCount += PAGE_SIZE;
      renderGrid();
      const btn = $("#loadMore");
      if (btn && !btn.closest("[hidden]")) btn.focus();
      else $$("#posterGrid .poster-card").pop()?.focus();
    });
    // 新近手记
    $("#recentNotes")?.addEventListener("click", (e) => {
      const card = e.target.closest(".note-card");
      if (!card) return;
      const m = MOVIE_BY_ID.get(card.dataset.id);
      if (!m) return;
      const list = (STATS.recentNoteIds || []).map((id) => MOVIE_BY_ID.get(id)).filter(Boolean);
      openLightbox(m, list);
    });
    // 散点附注片单
    [["#treasureList", "treasures"], ["#overhypedList", "overhyped"]].forEach(([sel, key]) => {
      $(sel)?.addEventListener("click", (e) => {
        const row = e.target.closest(".film-row");
        if (!row) return;
        const m = MOVIE_BY_ID.get(row.dataset.id);
        if (!m) return;
        const list = (STATS[key] || []).map((f) => MOVIE_BY_ID.get(f.id)).filter(Boolean);
        openLightbox(m, list);
      });
    });
    // 创作者名 → 片单搜索
    $("#sec-company")?.addEventListener("click", (e) => {
      const b = e.target.closest(".creator-link");
      if (b) filterByQuery(b.dataset.name);
    });
    // 点灯箱遮罩关闭 + 手机左右滑动翻片
    $("#lightbox")?.addEventListener("click", (e) => { if (e.target.id === "lightbox") closeLightbox(); });
    const lbCard = $("#lightboxCard");
    let touchX = 0, touchY = 0, touchAt = 0;
    lbCard?.addEventListener("touchstart", (e) => {
      if (e.touches.length !== 1) return;
      touchX = e.touches[0].clientX; touchY = e.touches[0].clientY; touchAt = Date.now();
    }, { passive: true });
    lbCard?.addEventListener("touchend", (e) => {
      if (!touchX) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - touchX, dy = t.clientY - touchY;
      touchX = 0;
      if (Date.now() - touchAt > 650) return;
      if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) navigateLightbox(dx < 0 ? 1 : -1);
    }, { passive: true });
    // 灯箱键盘：Esc 关闭，←/→ 翻片
    document.addEventListener("keydown", (e) => {
      const lb = $("#lightbox");
      if (!lb || lb.hidden) return;
      if (e.key === "Escape") { e.preventDefault(); closeLightbox(); }
      else if (e.key === "ArrowLeft" && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || "")) { e.preventDefault(); navigateLightbox(-1); }
      else if (e.key === "ArrowRight" && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || "")) { e.preventDefault(); navigateLightbox(1); }
    });
    // hash 路由：分享 #film-id 或浏览器前进/后退
    window.addEventListener("popstate", syncFromHash);
    window.addEventListener("hashchange", syncFromHash);
    // 主题初始化（head 里的预判脚本已加 .dark，这里只同步按钮文案）
    initTheme();
    initNavToggle();
    initCalendarToggle();
    initReveal();
    initScrollProgress();
  }

  // ---------- 启动 ----------
  function init() {
    renderMasthead();
    renderEditorNote();
    renderRecentNotes();
    renderNumbers();
    renderTOC();
    initCollection();
    initBindings();
    lazyRender("#calendarChart", renderCalendar);
    lazyRender("#sec-scatter", () => { renderScatter(); renderFilmLists(); });
    lazyRender("#sec-spectrum", renderSpectrum);
    lazyRender("#sec-time", () => { renderDecades(); renderTrend(); });
    lazyRender("#sec-company", renderCompany);
    lazyRender("#sec-year", renderYearReview);
    // 打开带筛选条件的分享链接时，直接落到片单结果区
    try {
      const params = new URLSearchParams(location.search);
      const hasFilter = ["year", "rating", "genre", "country", "q", "sort", "group"].some((k) => params.get(k));
      if (hasFilter && !location.hash) {
        requestAnimationFrame(() => {
          const sec = $("#sec-collection");
          if (sec) window.scrollTo({ top: sec.getBoundingClientRect().top + window.scrollY - 68, behavior: "instant" });
        });
      }
    } catch (e) {}
    if (/^#film-/.test(location.hash)) syncFromHash();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
