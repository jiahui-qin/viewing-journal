/* ============================================================
   观影手记 2.0 · app.js
   三卷结构：编年（默认）/ 片库 / 口味
   ============================================================ */
(function () {
  "use strict";
  const DATA = window.__MOVIE_DATA__ || { stats: {}, note: {}, movies: [] };
  const STATS = DATA.stats || {};
  const MOVIES = DATA.movies || [];
  const CHAPTERS = STATS.chapters || [];
  const MOVIE_BY_ID = new Map(MOVIES.map((m) => [m.id, m]));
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
  const fmtNum = (n) => Number(n).toLocaleString("zh-CN");
  const pad = (n) => String(n).padStart(2, "0");
  const dateStr = (y, m, d) => y + "-" + pad(m) + "-" + pad(d);
  const parseDate = (s) => ({ y: +s.slice(0, 4), m: +s.slice(5, 7), d: +s.slice(8, 10) });
  const isDark = () => DOC_EL.classList.contains("dark");
  function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function debounce(fn, ms) {
    let t;
    return function (...a) { clearTimeout(t); t = setTimeout(() => fn.apply(this, a), ms); };
  }
  MOVIES.forEach((m) => {
    m._hay = [m.title, m.alt, (m.directors || []).join(" "), (m.actors || []).join(" "), (m.countries || []).join(" "), (m.genres || []).join(" "), m.myComment].filter(Boolean).join(" ").toLowerCase();
  });

  // ---------- 状态 ----------
  let mode = "chron";
  let chapterYear = CHAPTERS[0] ? CHAPTERS[0].year : "";
  let selectedDate = null;
  let calMonth = null;
  let compKind = "genre";
  let tasteRendered = false;
  let archiveInitialized = false;
  let filtered = MOVIES.slice();
  let visibleCount = 24;
  const PAGE_SIZE = 24;
  let paletteMatches = [], paletteIndex = -1, paletteLastFocus = null;
  let drawerList = [], drawerIndex = -1, drawerScope = "全部档案", drawerLastFocus = null;

  // ---------- 通用：图表 tooltip / 海报 ----------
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
  function currentChapter() {
    return CHAPTERS.find((c) => c.year === chapterYear) || CHAPTERS[0] || null;
  }

  // ---------- 主题 / 滚动 ----------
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
    btn?.addEventListener("click", () => {
      DOC_EL.classList.toggle("dark");
      try { localStorage.setItem("vj-theme", isDark() ? "dark" : "light"); } catch (e) {}
      syncThemeUI();
    });
  }
  function scrollToTop() {
    window.scrollTo({ top: 0, behavior: "instant" });
    const h = $(".cover-title");
    if (h) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); }
  }
  function initScrollProgress() {
    const bar = $("#scrollProgress");
    const toTop = $("#toTop");
    if (!bar && !toTop) return;
    let ticking = false;
    const update = () => {
      if (bar) {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        bar.style.width = Math.min(100, Math.max(0, max > 0 ? (window.scrollY / max) * 100 : 0)) + "%";
      }
      if (toTop) toTop.hidden = window.scrollY < Math.max(720, window.innerHeight * 1.25);
      ticking = false;
    };
    window.addEventListener("scroll", () => { if (!ticking) { requestAnimationFrame(update); ticking = true; } }, { passive: true });
    window.addEventListener("resize", update, { passive: true });
    update();
  }

  // ---------- 编年：年份书脊 ----------
  function renderYearRail() {
    const rail = $("#yearRail");
    if (!rail) return;
    rail.innerHTML = CHAPTERS.map((ch) => `<button class="year-item${ch.year === chapterYear ? " active" : ""}" type="button" role="tab" aria-selected="${ch.year === chapterYear}" data-year="${ch.year}"><span class="year-name">${ch.year}${ch.inProgress ? '<i class="year-live">进行中</i>' : ""}</span><em class="year-count">${ch.count}</em></button>`).join("");
  }

  // ---------- 编年：章节 ----------
  function pickFeature(p, m) {
    return `<button class="pick-feature" type="button" data-open-film="${escapeHtml(m.id)}" aria-label="打开《${escapeHtml(m.title)}》">
      <span class="pick-poster">${posterHTML(m.poster, m.title)}</span>
      <span class="pick-body">
        <span class="reason-tag">${escapeHtml(p.reason)}</span>
        <span class="pick-title">${escapeHtml(m.title)}</span>
        ${m.myComment ? `<blockquote>“${escapeHtml(m.myComment)}”</blockquote>` : ""}
        <span class="pick-meta">${escapeHtml(p.detail)}</span>
      </span>
    </button>`;
  }
  function pickRow(p, m) {
    return `<button class="pick-row" type="button" data-open-film="${escapeHtml(m.id)}" aria-label="打开《${escapeHtml(m.title)}》">
      <span class="pick-poster small">${posterHTML(m.poster, m.title)}</span>
      <span class="pick-body">
        <span class="reason-tag">${escapeHtml(p.reason)}</span>
        <span class="pick-title">${escapeHtml(m.title)}</span>
        ${m.myComment ? `<span class="pick-quote">“${escapeHtml(m.myComment)}”</span>` : ""}
        <span class="pick-meta">${escapeHtml(p.detail)}</span>
      </span>
    </button>`;
  }
  function renderChapter() {
    const ch = currentChapter(), host = $("#chapter");
    if (!ch || !host) return;
    const picks = (ch.picks || []).map((p) => ({ p, m: MOVIE_BY_ID.get(p.id) })).filter((x) => x.m);
    const feature = picks[0] ? pickFeature(picks[0].p, picks[0].m) : '<p class="day-empty">这一年还没有留下记录。</p>';
    const side = picks.slice(1).map((x) => pickRow(x.p, x.m)).join("");
    host.innerHTML = `<div class="chapter-head">
        <div class="chapter-title">
          <div class="chapter-kicker">${ch.inProgress ? "进行中" : "年度小结"}</div>
          <div class="chapter-year">${ch.year}</div>
        </div>
        <div class="chapter-summary">
          <p>${escapeHtml(ch.summary)}</p>
          <div class="chapter-meta">${escapeHtml(ch.meta)}</div>
        </div>
      </div>
      <div class="picks">
        <div class="picks-main">${feature}</div>
        ${side ? '<div class="picks-side">' + side + "</div>" : ""}
      </div>
      <div class="year-calendar" id="yearCalendar">
        <div class="cal-head"><div><h3>这一年的每一天</h3><p>点一天，翻到那天的观影。</p></div><span class="sr-only" id="calStatus" aria-live="polite"></span></div>
        <div class="cal-body"><div class="cal-main" id="calMain"></div><div class="day-panel" id="dayPanel"></div></div>
      </div>
      <div class="chapter-foot"><button class="more-link" type="button" id="viewAllYear" data-year="${ch.year}">查看 ${ch.year} 全部 ${ch.count} 部 <span aria-hidden="true">→</span></button></div>`;
    wirePosterFallbacks(host);
    renderCalendar();
    renderYearRail();
  }

  // ---------- 编年：单月日历 + 当天片单 ----------
  function maxDayForYear(ch) {
    const end = STATS.dataThrough || ch.year + "-12-31";
    return end.slice(0, 4) === ch.year ? end : ch.year + "-12-31";
  }
  function ensureDateForChapter(ch) {
    const maxDay = maxDayForYear(ch);
    if (!selectedDate || selectedDate.slice(0, 4) !== ch.year || selectedDate > maxDay) {
      selectedDate = ch.latestDay || (ch.year + "-01-01");
    }
    if (!calMonth) calMonth = +selectedDate.slice(5, 7);
  }
  function renderCalendar() {
    const ch = currentChapter(), main = $("#calMain");
    if (!ch || !main) return;
    ensureDateForChapter(ch);
    const year = +ch.year;
    const counts = new Map((ch.days || []).map((d) => [d.date, d.count]));
    const maxDay = maxDayForYear(ch);
    const monthCounts = {};
    for (const d of ch.days || []) { const mo = +d.date.slice(5, 7); monthCounts[mo] = (monthCounts[mo] || 0) + d.count; }
    const monthsHtml = Array.from({ length: 12 }, (_, i) => i + 1).map((mo) => `<button class="cal-month-btn${mo === calMonth ? " active" : ""}" type="button" data-month="${mo}" aria-pressed="${mo === calMonth}">${mo} 月<em>${monthCounts[mo] || 0}</em></button>`).join("");
    const first = new Date(year, calMonth - 1, 1);
    const startDow = (first.getDay() + 6) % 7;
    const dim = new Date(year, calMonth, 0).getDate();
    let cells = "";
    for (let i = 0; i < startDow; i++) cells += '<span class="cal-day blank" aria-hidden="true"></span>';
    for (let d = 1; d <= dim; d++) {
      const ds = dateStr(year, calMonth, d);
      const c = counts.get(ds) || 0;
      const lvl = c > 0 ? Math.min(c, 4) : 0;
      const disabled = ds > maxDay;
      const sel = ds === selectedDate;
      cells += `<button class="cal-day${lvl ? " lv" + lvl : ""}${sel ? " selected" : ""}" type="button" data-date="${ds}" ${disabled ? "disabled" : ""} aria-pressed="${sel}" aria-label="${year} 年 ${calMonth} 月 ${d} 日，${c ? "看了 " + c + " 部" : "没有观影"}">${d}</button>`;
    }
    main.innerHTML = `<div class="cal-months" role="group" aria-label="月份">${monthsHtml}</div>
      <div class="cal-toolbar"><button class="cal-nav" type="button" data-cal-nav="-1" aria-label="上个月"${calMonth <= 1 ? " disabled" : ""}>←</button><span>${year} 年 ${calMonth} 月</span><button class="cal-nav" type="button" data-cal-nav="1" aria-label="下个月"${calMonth >= 12 ? " disabled" : ""}>→</button></div>
      <div class="cal-weekhead" aria-hidden="true"><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span><span>日</span></div>
      <div class="cal-grid" role="group" aria-label="${year} 年 ${calMonth} 月日历">${cells}</div>
      <div class="cal-legend" aria-hidden="true"><span>少</span><i style="background:#e6c14a"></i><i style="background:#d8842a"></i><i style="background:#b8521a"></i><i style="background:#8a2e15"></i><span>多</span><span>· 点一天，翻到当天片单</span></div>`;
    renderDayPanel();
  }
  function dayFilms(date) {
    return MOVIES.filter((m) => m.myDate === date).sort((a, b) => (b.myRating || 0) - (a.myRating || 0) || String(a.id).localeCompare(String(b.id)));
  }
  function renderDayPanel() {
    const ch = currentChapter(), panel = $("#dayPanel");
    if (!ch || !panel || !selectedDate) return;
    const ds = selectedDate, d = parseDate(ds);
    const films = dayFilms(ds);
    const maxDay = maxDayForYear(ch);
    const prevOK = ds > ch.year + "-01-01", nextOK = ds < maxDay;
    const listHtml = films.length
      ? '<ul class="day-films">' + films.map((m) => `<li><button class="day-film" type="button" data-open-film="${escapeHtml(m.id)}" aria-label="打开《${escapeHtml(m.title)}》"><span class="day-poster">${posterHTML(m.poster, m.title)}</span><span class="day-film-body"><span class="day-film-title">${escapeHtml(m.title)}</span><span class="day-film-meta">${m.myRating ? stars(m.myRating) : "看过，未打分"}${m.doubanRating != null ? " · 豆瓣 " + m.doubanRating : ""}${m.year ? " · " + escapeHtml(m.year) : ""}</span>${m.myComment ? `<span class="day-film-quote">“${escapeHtml(m.myComment)}”</span>` : ""}</span></button></li>`).join("") + "</ul>"
      : '<p class="day-empty">这一天没有观影。</p>';
    panel.innerHTML = `<div class="day-panel-head"><span class="day-date">${d.m} 月 ${d.d} 日</span><span class="day-count">${films.length ? films.length + " 部" : "没有观影"}</span></div>
      <div class="day-nav"><button type="button" data-day-step="-1"${prevOK ? "" : " disabled"} aria-label="前一天">← 前一天</button><button type="button" data-day-step="1"${nextOK ? "" : " disabled"} aria-label="后一天">后一天 →</button></div>
      ${listHtml}`;
    wirePosterFallbacks(panel);
  }
  function setSelectedDate(ds, opts = {}) {
    const ch = currentChapter();
    if (!ch || !/^\d{4}-\d{2}-\d{2}$/.test(ds)) return;
    if (ds.slice(0, 4) !== ch.year || ds > maxDayForYear(ch)) return;
    const mo = +ds.slice(5, 7);
    if (mo !== calMonth) {
      calMonth = mo; selectedDate = ds; renderCalendar();
    } else {
      selectedDate = ds;
      $$(".cal-day[data-date]", $("#calMain")).forEach((b) => {
        const on = b.dataset.date === ds;
        b.classList.toggle("selected", on);
        b.setAttribute("aria-pressed", String(on));
      });
      renderDayPanel();
    }
    const status = $("#calStatus"), d = parseDate(ds), c = (ch.days || []).find((x) => x.date === ds);
    if (status) status.textContent = `${d.y} 年 ${d.m} 月 ${d.d} 日，${c ? "看了 " + c.count + " 部" : "没有观影"}`;
    if (!opts.skipUrl) syncURL();
  }
  function stepDay(delta) {
    const ch = currentChapter();
    if (!ch || !selectedDate) return;
    const d = parseDate(selectedDate);
    const next = new Date(d.y, d.m - 1, d.d + delta);
    if (next.getFullYear() !== d.y) return;
    const ds = dateStr(next.getFullYear(), next.getMonth() + 1, next.getDate());
    setSelectedDate(ds);
  }
  function setCalMonth(mo) {
    if (mo < 1 || mo > 12) return;
    calMonth = mo;
    renderCalendar();
    requestAnimationFrame(() => $(".cal-month-btn.active")?.focus());
  }
  function setChapterYear(year, opts = {}) {
    const target = CHAPTERS.find((c) => String(c.year) === String(year));
    if (!target) return;
    chapterYear = target.year;
    selectedDate = target.latestDay || (target.year + "-01-01");
    calMonth = +selectedDate.slice(5, 7);
    renderChapter();
    if (opts.push) syncURL({ push: true });
    else syncURL();
  }

  // ============================================================
  // 卷二：片库（搜索 / 筛选 / 海报墙 / 分批展开）
  // ============================================================
  const ARCHIVE_CHIPS = ["#f-watchYear", "#f-year", "#f-decade", "#f-rating", "#f-genre", "#f-country", "#f-sort"];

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
    root.innerHTML = `<button class="chip-trigger" type="button" aria-haspopup="listbox" aria-expanded="false"><span class="chip-label"></span><span class="chip-caret" aria-hidden="true">▾</span></button><ul class="chip-menu" role="listbox" aria-label="${escapeHtml(ariaName)}" hidden>` +
      list.map(([v, l, c]) => `<li role="presentation"><button class="chip-opt" type="button" role="option" aria-selected="false" data-value="${escapeHtml(v)}" data-label="${escapeHtml(l)}">${escapeHtml(l)}${c != null ? `<span class="opt-count">${c}</span>` : ""}</button></li>`).join("") + "</ul>";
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
    const open = (focusActive) => { closeAllChips(root); menu.hidden = false; root.classList.add("open"); trigger.setAttribute("aria-expanded", "true"); if (focusActive) (root.querySelector(".chip-opt.active") || optsAll()[0])?.focus(); };
    const pick = (opt) => { root._set(opt.dataset.value, true); close(); trigger.focus(); };
    trigger.addEventListener("click", (e) => { e.stopPropagation(); menu.hidden ? open(false) : close(); });
    menu.addEventListener("click", (e) => { const opt = e.target.closest(".chip-opt"); if (opt) { e.stopPropagation(); pick(opt); } });
    document.addEventListener("click", (e) => { if (!root.contains(e.target)) close(); });
    trigger.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") { e.preventDefault(); open(true); } else if (e.key === "Escape") close(); });
    menu.addEventListener("keydown", (e) => {
      const list2 = optsAll(), i = list2.indexOf(document.activeElement);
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

  function initArchiveChips() {
    const watchMap = new Map(), releaseMap = new Map(), decadeMap = new Map(), ratingCounts = {};
    let unrated = 0;
    MOVIES.forEach((m) => {
      if (m.myDate) { const y = m.myDate.slice(0, 4); watchMap.set(y, (watchMap.get(y) || 0) + 1); }
      if (m.year) { releaseMap.set(m.year, (releaseMap.get(m.year) || 0) + 1); const d = String(Math.floor(parseInt(m.year, 10) / 10) * 10); decadeMap.set(d, (decadeMap.get(d) || 0) + 1); }
      if (m.myRating) ratingCounts[m.myRating] = (ratingCounts[m.myRating] || 0) + 1; else unrated++;
    });
    const watchYears = [...watchMap.keys()].sort((a, b) => b.localeCompare(a));
    const releaseYears = [...releaseMap.keys()].sort((a, b) => b.localeCompare(a));
    const decades = [...decadeMap.keys()].sort((a, b) => b.localeCompare(a));
    chipDropdown($("#f-watchYear"), watchYears.map((y) => [y, y + " 年", watchMap.get(y)]), { allLabel: "全部观看年份", ariaName: "观看年份" });
    chipDropdown($("#f-year"), releaseYears.map((y) => [y, y + " 年", releaseMap.get(y)]), { allLabel: "全部上映年份", ariaName: "上映年份" });
    chipDropdown($("#f-decade"), decades.map((d) => [d, d + "s", decadeMap.get(d)]), { allLabel: "全部年代", ariaName: "上映年代" });
    const ratingOpts = [5, 4, 3, 2, 1].map((r) => [String(r), r + " 星", ratingCounts[r] || 0]);
    if (unrated) ratingOpts.push(["none", "未评分", unrated]);
    chipDropdown($("#f-rating"), ratingOpts, { allLabel: "全部评分", ariaName: "我的评分" });
    chipDropdown($("#f-genre"), (STATS.genreCounts || []).map((g) => [g.name, g.name, g.count]), { allLabel: "全部类型", ariaName: "类型" });
    chipDropdown($("#f-country"), (STATS.countryCounts || []).map((c) => [c.name, c.name, c.count]), { allLabel: "全部国家/地区", ariaName: "国家/地区" });
    chipDropdown($("#f-sort"), [
      ["date-desc", "最新观看"], ["date-asc", "最早观看"], ["rating-desc", "我的评分 高→低"], ["rating-asc", "我的评分 低→高"],
      ["douban-desc", "豆瓣评分 高→低"], ["year-desc", "上映年份 新→旧"],
    ], { defaultValue: "date-desc", ariaName: "排列" });
    ARCHIVE_CHIPS.forEach((id) => $(id)?.addEventListener("change", () => applyArchiveFilters({ resetVisible: true })));
    archiveInitialized = true;
  }

  function resetArchiveControls() {
    ARCHIVE_CHIPS.forEach((id) => {
      const r = $(id);
      if (!r || !r._set) return;
      r._set(id === "#f-sort" ? r._default : "", false);
    });
    const q = $("#f-search");
    if (q) q.value = "";
    hideSuggest();
  }
  function setArchiveControls(values) {
    const map = { watchYear: "#f-watchYear", year: "#f-year", decade: "#f-decade", rating: "#f-rating", genre: "#f-genre", country: "#f-country", sort: "#f-sort" };
    for (const k in map) {
      if (values[k] != null && values[k] !== "") $(map[k])?._set?.(String(values[k]), false);
    }
    if (values.q != null) { const inp = $("#f-search"); if (inp) inp.value = values.q; }
  }

  function applyArchiveFilters(opts = {}) {
    if (!archiveInitialized) return;
    const watchYear = $("#f-watchYear")?.dataset.value || "";
    const year = $("#f-year")?.dataset.value || "";
    const decade = $("#f-decade")?.dataset.value || "";
    const rating = $("#f-rating")?.dataset.value || "";
    const genre = $("#f-genre")?.dataset.value || "";
    const country = $("#f-country")?.dataset.value || "";
    const sort = $("#f-sort")?.dataset.value || "date-desc";
    const rawQ = ($("#f-search")?.value || "").trim();
    const q = rawQ.toLowerCase();
    let list = MOVIES.filter((m) => {
      if (watchYear && (m.myDate || "").slice(0, 4) !== watchYear) return false;
      if (year && m.year !== year) return false;
      if (decade) { const y = parseInt(m.year, 10); if (!y || String(Math.floor(y / 10) * 10) !== decade) return false; }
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
    if (opts.resetVisible !== false) visibleCount = PAGE_SIZE;
    renderArchiveGrid();
    renderArchiveActive();
    if (opts.syncURL !== false) syncURL();
  }

  function archiveCard(m) {
    const yearText = m.year || (m.myDate ? "看于 " + m.myDate.slice(5).replace("-", ".") : "");
    const genresText = (m.genres || []).length ? "　" + m.genres.slice(0, 2).join(" · ") : "";
    return `<button class="poster-card archive-card" type="button" data-open-film="${escapeHtml(m.id)}" aria-label="打开《${escapeHtml(m.title)}》${m.myRating ? "，" + m.myRating + " 星" : ""}">
      <span class="poster-frame">${posterHTML(m.poster, m.title)}${m.myRating ? `<span class="poster-rating">${m.myRating}★</span>` : ""}</span>
      <span class="poster-title">${escapeHtml(m.title)}</span>
      <span class="poster-sub">${escapeHtml(yearText)}${escapeHtml(genresText)}</span>
      ${m.myComment ? `<span class="card-quote">“${escapeHtml(m.myComment)}”</span>` : ""}
    </button>`;
  }
  function renderArchiveGrid() {
    const root = $("#archiveGrid"), count = $("#archiveCount"), wrap = $("#loadMoreWrap");
    if (!root) return;
    const base = filtered.length === MOVIES.length ? `共 <b>${MOVIES.length}</b> 部` : `命中 <b>${filtered.length}</b> / 共 ${MOVIES.length} 部`;
    if (wrap) wrap.hidden = true;
    if (!filtered.length) {
      root.innerHTML = '<div class="empty-state">没有找到符合条件的电影。<br /><button class="ctrl-btn" type="button" data-reset-archive>清除全部筛选</button></div>';
      if (count) count.innerHTML = "命中 <b>0</b> 部";
      return;
    }
    const show = filtered.slice(0, visibleCount);
    root.innerHTML = show.map(archiveCard).join("");
    wirePosterFallbacks(root);
    if (count) count.innerHTML = show.length < filtered.length ? `${base} · 已展开 ${show.length} 部` : base;
    if (filtered.length > visibleCount && wrap) {
      wrap.hidden = false;
      const btn = $("#loadMore");
      if (btn) btn.textContent = `继续展开 ${Math.min(PAGE_SIZE, filtered.length - visibleCount)} 部 · 还剩 ${filtered.length - visibleCount} 部`;
    }
  }
  function renderArchiveActive() {
    const box = $("#activeFilters");
    if (!box) return;
    const items = [];
    const wv = $("#f-watchYear")?.dataset.value, y = $("#f-year")?.dataset.value, d = $("#f-decade")?.dataset.value;
    const r = $("#f-rating")?.dataset.value, g = $("#f-genre")?.dataset.value, c = $("#f-country")?.dataset.value;
    const sort = $("#f-sort")?.dataset.value || "date-desc";
    const rawQ = ($("#f-search")?.value || "").trim();
    if (wv) items.push(["watchYear", "观看 " + wv]);
    if (y) items.push(["year", "上映 " + y]);
    if (d) items.push(["decade", d + "s"]);
    if (r) items.push(["rating", r === "none" ? "未评分" : r + " 星"]);
    if (g) items.push(["genre", g]);
    if (c) items.push(["country", c]);
    if (rawQ) items.push(["q", "搜索「" + rawQ + "」"]);
    if (sort !== "date-desc") items.push(["sort", "排列：" + ($("#f-sort .chip-label")?.textContent || sort)]);
    box.innerHTML = items.length
      ? '<span class="active-label">当前：</span>' + items.map(([key, label]) => `<button class="pill" type="button" data-clear="${key}" aria-label="移除筛选：${escapeHtml(label)}"><span>${escapeHtml(label)}</span><span class="pill-x" aria-hidden="true">×</span></button>`).join("")
      : "";
  }
  function clearArchiveFilter(key) {
    if (key === "q") {
      const inp = $("#f-search");
      if (inp) { inp.value = ""; hideSuggest(); }
      applyArchiveFilters({ resetVisible: true });
    } else if (key === "sort") {
      $("#f-sort")?._set?.("date-desc", true);
    } else {
      const map = { watchYear: "#f-watchYear", year: "#f-year", decade: "#f-decade", rating: "#f-rating", genre: "#f-genre", country: "#f-country" };
      const chip = map[key] ? $(map[key]) : null;
      if (chip) chip._set?.("", true);
    }
  }
  function goArchive(opts = {}) {
    resetArchiveControls();
    if (opts.q != null) { const inp = $("#f-search"); if (inp) inp.value = opts.q; }
    setArchiveControls(opts);
    applyArchiveFilters({ resetVisible: true, syncURL: false });
    setModeUI("archive", { push: true, skipRender: true, scroll: true });
  }

  // ---------- 片库搜索建议 ----------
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
  function suggestSnippet(comment, q) {
    const c = comment || "", ci = c.toLowerCase().indexOf(q);
    if (ci < 0) return "";
    const s = Math.max(0, ci - 12), e = Math.min(c.length, ci + q.length + 22);
    return `<span class="s-snippet">${s > 0 ? "…" : ""}${highlight(c.slice(s, e), q)}${e < c.length ? "…" : ""}</span>`;
  }
  let suggestIdx = -1;
  function updateSuggest() {
    const input = $("#f-search"), box = $("#f-suggest");
    if (!input || !box) return;
    const q = input.value.trim().toLowerCase();
    if (!q) { hideSuggest(); return; }
    const matches = MOVIES.filter((m) => m._hay.includes(q)).slice(0, 8);
    if (!matches.length) { hideSuggest(); return; }
    box.innerHTML = matches.map((m, i) => {
      const dir = (m.directors || [])[0] || "";
      return `<li role="option" aria-selected="false" data-film-id="${escapeHtml(m.id)}" data-idx="${i}"><span class="s-title">${escapeHtml(m.title)}</span><span class="s-meta">${escapeHtml(m.year || "")}${dir ? " · " + escapeHtml(dir) : ""}</span>${suggestSnippet(m.myComment, q)}</li>`;
    }).join("");
    box.hidden = false; suggestIdx = -1; input.setAttribute("aria-expanded", "true");
  }
  function moveSuggest(dir) {
    const box = $("#f-suggest");
    if (!box) return;
    const items = $$("li[data-film-id]", box);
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
  function initArchiveSearch() {
    const input = $("#f-search"), box = $("#f-suggest");
    if (!input || !box) return;
    input.addEventListener("input", debounce(() => applyArchiveFilters({ resetVisible: true }), 180));
    input.addEventListener("input", debounce(updateSuggest, 110));
    input.addEventListener("focus", updateSuggest);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { hideSuggest(); return; }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (box.hidden) updateSuggest();
        if (box.hidden) return;
        e.preventDefault();
        moveSuggest(e.key === "ArrowDown" ? 1 : -1);
      } else if (e.key === "Enter") {
        if (!box.hidden && suggestIdx >= 0) {
          const li = $$("li[data-film-id]", box)[suggestIdx];
          if (li) { e.preventDefault(); const m = MOVIE_BY_ID.get(li.dataset.filmId); hideSuggest(); if (m) openFilmById(m.id, filtered.includes(m) ? filtered : ALL_BY_DATE, filtered.includes(m) ? "片库筛选结果" : "全部档案"); }
        } else { hideSuggest(); applyArchiveFilters({ resetVisible: true }); }
      }
    });
  }

  // ---------- 全局命令面板（/ 或 Ctrl/⌘+K） ----------
  function paletteDialogEl() { return $("#paletteDialog"); }
  function renderPalette(rawQ) {
    const input = $("#paletteInput"), list = $("#paletteResults");
    if (!input || !list) return;
    const q = (rawQ || "").trim().toLowerCase();
    paletteMatches = [];
    paletteIndex = -1;
    input.removeAttribute("aria-activedescendant");
    if (!q) {
      list.innerHTML = '<li class="palette-empty">输入片名、导演、演员，或你写过的一个词。</li>';
      input.setAttribute("aria-expanded", "false");
      return;
    }
    const matches = MOVIES.filter((m) => m._hay.includes(q)).sort((a, b) => {
      const ta = ((a.title || "") + " " + (a.alt || "")).toLowerCase().includes(q) ? 0 : 1;
      const tb = ((b.title || "") + " " + (b.alt || "")).toLowerCase().includes(q) ? 0 : 1;
      return ta - tb || (b.myRating || 0) - (a.myRating || 0) || (b.myDate || "").localeCompare(a.myDate || "");
    }).slice(0, 8);
    paletteMatches = matches;
    if (!matches.length) {
      list.innerHTML = `<li class="palette-empty">没有找到「${escapeHtml(rawQ.trim())}」</li>`;
      input.setAttribute("aria-expanded", "false");
      return;
    }
    list.innerHTML = matches.map((m, i) => {
      const dir = (m.directors || [])[0] || "";
      return `<li role="option" id="pal-opt-${i}" aria-selected="false" data-film-id="${escapeHtml(m.id)}" data-idx="${i}"><span class="p-title">${escapeHtml(m.title)}</span><span class="p-meta">${escapeHtml(m.year || "")}${dir ? " · " + escapeHtml(dir) : ""}${m.myRating ? " · " + m.myRating + "★" : " · 看过，未打分"}</span>${suggestSnippet(m.myComment, q)}</li>`;
    }).join("");
    input.setAttribute("aria-expanded", "true");
  }
  function updatePaletteActive(idx) {
    const input = $("#paletteInput"), list = $("#paletteResults");
    if (!input || !list || !paletteMatches.length) return;
    paletteIndex = Math.max(0, Math.min(paletteMatches.length - 1, idx));
    $$("li[data-idx]", list).forEach((li, i) => li.setAttribute("aria-selected", String(i === paletteIndex)));
    const active = $( `li[data-idx="${paletteIndex}"]`, list);
    if (active) { active.scrollIntoView({ block: "nearest" }); input.setAttribute("aria-activedescendant", active.id); }
  }
  function choosePaletteFilm(id) {
    const d = paletteDialogEl();
    if (d && d.open) d.close();
    const m = MOVIE_BY_ID.get(id);
    if (m) openFilmById(m.id, ALL_BY_DATE, "全部档案");
  }
  function openPalette(initialQuery) {
    const d = paletteDialogEl(), input = $("#paletteInput");
    if (!d || !input) return;
    if ($("#filmDialog")?.open) return;
    paletteLastFocus = document.activeElement;
    if (!d.open) d.showModal();
    input.value = initialQuery || "";
    renderPalette(input.value);
    requestAnimationFrame(() => { input.focus(); input.select(); });
  }
  function initPalette() {
    const d = paletteDialogEl(), input = $("#paletteInput"), list = $("#paletteResults");
    if (!d || !input || !list) return;
    input.addEventListener("input", () => { if (!input.isComposing) renderPalette(input.value); });
    input.addEventListener("compositionend", () => renderPalette(input.value));
    input.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (!paletteMatches.length) return;
        e.preventDefault();
        if (paletteIndex < 0) updatePaletteActive(e.key === "ArrowDown" ? 0 : paletteMatches.length - 1);
        else updatePaletteActive(paletteIndex + (e.key === "ArrowDown" ? 1 : -1));
      } else if (e.key === "Enter") {
        if (!paletteMatches.length) return;
        e.preventDefault();
        const idx = paletteIndex < 0 ? 0 : paletteIndex;
        const m = paletteMatches[idx];
        if (m) choosePaletteFilm(m.id);
      }
    });
    list.addEventListener("click", (e) => { const li = e.target.closest("li[data-film-id]"); if (li) choosePaletteFilm(li.dataset.filmId); });
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
    d.addEventListener("close", () => {
      input.setAttribute("aria-expanded", "false");
      paletteMatches = []; paletteIndex = -1;
      if (!document.querySelector("#filmDialog")?.open && paletteLastFocus && document.contains(paletteLastFocus) && paletteLastFocus.focus) paletteLastFocus.focus();
      paletteLastFocus = null;
    });
  }

  // ============================================================
  // 影片抽屉（全局层，原生 dialog）
  // ============================================================
  function drawerDialogEl() { return $("#filmDialog"); }
  function renderDrawer() {
    const card = $("#filmCard");
    const m = drawerList[drawerIndex];
    if (!card || !m) return;
    const prevOn = drawerIndex > 0, nextOn = drawerIndex < drawerList.length - 1;
    let rates = `<div class="drawer-rate mine"><small>我的评分</small><b>${m.myRating ? stars(m.myRating) : "看过，未打分"}</b></div>`;
    if (m.doubanRating != null) rates += `<div class="drawer-rate"><small>豆瓣评分</small><b>${m.doubanRating}</b></div>`;
    if (m.ratingCount) rates += `<div class="drawer-rate"><small>评分人数</small><b>${fmtNum(m.ratingCount)}</b></div>`;
    let facts = "";
    if (m.hasDetail) {
      const rows = [
        ["导演", (m.directors || []).slice(0, 4).join("、")],
        ["主演", (m.actors || []).slice(0, 6).join("、")],
        ["类型", (m.genres || []).join("、")],
        ["国家", (m.countries || []).join("、")],
        ["上映", (m.releaseDates || []).slice(0, 2).join("；")],
        ["片长", m.runtime ? m.runtime + " 分钟" : ""],
        ["又名", (m.aka || []).slice(0, 3).join("、")],
      ].filter(([, v]) => v);
      if (rows.length) facts += `<div class="drawer-facts">${rows.map(([k, v]) => `<div class="row"><span class="k">${k}</span><span>${escapeHtml(v)}</span></div>`).join("")}</div>`;
      const related = [];
      const dir = (m.directors || [])[0], genre = (m.genres || [])[0];
      if (dir) {
        const n = MOVIES.filter((x) => (x.directors || []).includes(dir)).length;
        related.push(`<button class="related-link" type="button" data-related-kind="query" data-related-value="${escapeHtml(dir)}">同导演 · ${escapeHtml(dir)} 的 ${n} 部 →</button>`);
      }
      if (genre) {
        const n = MOVIES.filter((x) => (x.genres || []).includes(genre)).length;
        related.push(`<button class="related-link" type="button" data-related-kind="genre" data-related-value="${escapeHtml(genre)}">同类型 · ${escapeHtml(genre)} 的 ${n} 部 →</button>`);
      }
      if (related.length) facts += `<div class="drawer-related">${related.join("")}</div>`;
    }
    card.innerHTML = `<div class="drawer-nav">
        <div class="drawer-prevnext"><button class="drawer-btn" id="drawerPrev" type="button" ${prevOn ? "" : "disabled"} aria-label="上一部">← 上一部</button><button class="drawer-btn" id="drawerNext" type="button" ${nextOn ? "" : "disabled"} aria-label="下一部">下一部 →</button></div>
        <span class="drawer-pos">${escapeHtml(drawerScope)} · ${drawerIndex + 1} / ${drawerList.length}</span>
        <button class="drawer-close" id="drawerClose" type="button" aria-label="关闭">×</button>
      </div>
      <div class="drawer-top">
        <span class="drawer-poster">${posterHTML(m.poster, m.title)}</span>
        <div class="drawer-heading">
          <h2 class="drawer-title" id="filmDialogTitle">${escapeHtml(m.title)}</h2>
          ${m.alt ? `<p class="drawer-alt">${escapeHtml(m.alt)}</p>` : ""}
          <div class="drawer-rates">${rates}</div>
        </div>
      </div>
      ${m.myDate ? `<p class="drawer-date">看于 ${escapeHtml(m.myDate.replace(/-/g, "."))}</p>` : ""}
      ${m.myComment ? `<blockquote class="drawer-comment"><span class="kicker">My Words</span>${escapeHtml(m.myComment)}</blockquote>` : ""}
      ${facts}
      ${m.url ? `<a class="drawer-link" href="${escapeHtml(m.url)}" target="_blank" rel="noopener">在豆瓣查看 →</a>` : ""}`;
    wirePosterFallbacks(card);
  }
  function cleanupDrawer() {
    document.body.style.overflow = "";
    const usable = drawerLastFocus && document.contains(drawerLastFocus) && drawerLastFocus.focus && !drawerLastFocus.closest("dialog:not([open])");
    if (usable) drawerLastFocus.focus();
    else { const fallback = $("#tab-" + mode); if (fallback) fallback.focus(); }
    drawerLastFocus = null;
    drawerIndex = -1;
  }
  function openFilmById(id, list, scope, opts = {}) {
    const m = MOVIE_BY_ID.get(id);
    if (!m) return;
    drawerList = (list && list.length ? list.slice() : ALL_BY_DATE);
    let idx = drawerList.findIndex((x) => x.id === id);
    if (idx < 0) { drawerList = ALL_BY_DATE; idx = drawerList.findIndex((x) => x.id === id); }
    if (idx < 0) return;
    drawerIndex = idx;
    drawerScope = scope || "全部档案";
    drawerLastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    renderDrawer();
    const d = drawerDialogEl();
    if (d && !d.open) { document.body.style.overflow = "hidden"; d.showModal(); }
    requestAnimationFrame(() => $("#drawerClose")?.focus());
    if (!opts.noPush) {
      try { history.pushState({ vjFilm: id }, "", buildURL("#film-" + encodeURIComponent(id))); } catch (e) {}
    }
  }
  function navigateDrawer(delta) {
    const d = drawerDialogEl();
    if (!d || !d.open) return;
    const n = drawerIndex + delta;
    if (n < 0 || n >= drawerList.length) return;
    drawerIndex = n;
    renderDrawer();
    const m = drawerList[drawerIndex];
    try { history.replaceState({ vjFilm: m.id }, "", buildURL("#film-" + encodeURIComponent(m.id))); } catch (e) {}
    requestAnimationFrame(() => $("#drawerClose")?.focus());
  }
  function closeDrawer(opts = {}) {
    const d = drawerDialogEl();
    if (!d || !d.open) return;
    d.close();
    if (opts.fromHistory) return;
    if (history.state && history.state.vjFilm) history.back();
    else { try { history.replaceState(history.state, "", location.pathname + location.search); } catch (e) {} }
  }
  function dismissDrawerAndGo(fn) {
    const d = drawerDialogEl();
    if (d && d.open) d.close();
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
    fn();
  }
  function syncDrawerFromHash() {
    const d = drawerDialogEl();
    if (!d) return;
    const mm = location.hash.match(/^#film-(.+)$/);
    if (mm) {
      let id = mm[1];
      try { id = decodeURIComponent(id); } catch (e) {}
      const m = MOVIE_BY_ID.get(id);
      if (m) {
        if (!d.open) {
          drawerLastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          drawerList = ALL_BY_DATE.slice();
          drawerIndex = drawerList.findIndex((x) => x.id === m.id);
          drawerScope = "全部档案";
          renderDrawer();
          document.body.style.overflow = "hidden";
          d.showModal();
          requestAnimationFrame(() => $("#drawerClose")?.focus());
        }
      } else {
        try { history.replaceState(history.state, "", location.pathname + location.search); } catch (e) {}
        if (d.open) d.close();
      }
    } else if (d.open) d.close();
  }
  function divergenceMovies() {
    const ids = [];
    for (const x of [...(STATS.treasures || []), ...(STATS.overhyped || [])]) if (MOVIE_BY_ID.has(x.id) && !ids.includes(x.id)) ids.push(x.id);
    return ids.map((id) => MOVIE_BY_ID.get(id));
  }
  function handleOpenFilmTrigger(btn) {
    const id = btn.dataset.openFilm;
    let list = ALL_BY_DATE, scope = "全部档案";
    if (btn.closest("#picks")) {
      const ch = currentChapter();
      list = (ch.picks || []).map((p) => MOVIE_BY_ID.get(p.id)).filter(Boolean);
      scope = ch.year + " 年精选";
    } else if (btn.closest("#dayPanel")) {
      list = dayFilms(selectedDate);
      const d = parseDate(selectedDate);
      scope = d.m + " 月 " + d.d + " 日的片单";
    } else if (btn.closest("#archiveGrid")) {
      list = filtered; scope = "片库筛选结果";
    } else if (btn.closest("#treasureList")) {
      list = (STATS.treasures || []).map((x) => MOVIE_BY_ID.get(x.id)).filter(Boolean); scope = "独爱宝藏";
    } else if (btn.closest("#overhypedList")) {
      list = (STATS.overhyped || []).map((x) => MOVIE_BY_ID.get(x.id)).filter(Boolean); scope = "大众力捧，我独无感";
    } else if (btn.closest("#divergenceChart")) {
      list = divergenceMovies(); scope = "和豆瓣的分歧";
    }
    openFilmById(id, list, scope);
  }
  function initDrawerEvents() {
    const d = drawerDialogEl(), card = $("#filmCard");
    if (d) {
      d.addEventListener("cancel", (e) => { e.preventDefault(); closeDrawer(); });
      d.addEventListener("click", (e) => { if (e.target === d) closeDrawer(); });
      d.addEventListener("close", cleanupDrawer);
    }
    card?.addEventListener("click", (e) => {
      if (e.target.closest("#drawerClose")) { closeDrawer(); return; }
      if (e.target.closest("#drawerPrev")) { navigateDrawer(-1); return; }
      if (e.target.closest("#drawerNext")) { navigateDrawer(1); return; }
      const rel = e.target.closest("[data-related-kind]");
      if (rel) {
        const kind = rel.dataset.relatedKind, value = rel.dataset.relatedValue;
        dismissDrawerAndGo(() => { if (kind === "genre") goArchive({ genre: value }); else goArchive({ q: value }); });
      }
    });
    document.addEventListener("keydown", (e) => {
      const dlg = drawerDialogEl();
      if (!dlg || !dlg.open) return;
      if (e.key === "ArrowLeft" && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || "")) { e.preventDefault(); navigateDrawer(-1); }
      else if (e.key === "ArrowRight" && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || "")) { e.preventDefault(); navigateDrawer(1); }
    });
  }

  // ============================================================
  // 卷三：口味（分歧 / 构成 / 时间）
  // ============================================================
  function renderDivergence() {
    const insight = $("#divergenceInsight"), chart = $("#divergenceChart"), tl = $("#treasureList"), ol = $("#overhypedList");
    const t = (STATS.treasures || [])[0], o = (STATS.overhyped || [])[0];
    if (insight) {
      let text = "";
      if (t) text += `你对《${t.title}》这类片子比豆瓣宽容（你 ${t.mine}★ / 豆瓣 ${t.douban}）`;
      if (t && o) text += "；";
      if (o) text += `对《${o.title}》则更苛刻（你 ${o.mine}★ / 豆瓣 ${o.douban}）`;
      insight.textContent = text + "。下面只列分歧最大的各 6 部。";
    }
    if (chart) {
      const items = [
        ...(STATS.treasures || []).map((x) => ({ ...x, dir: "plus", abs: Math.abs(x.mine - x.douban / 2) })),
        ...(STATS.overhyped || []).map((x) => ({ ...x, dir: "minus", abs: Math.abs(x.mine - x.douban / 2) })),
      ];
      const maxAbs = Math.max(...items.map((x) => x.abs), 1);
      const scored = MOVIES.filter((m) => m.myRating && m.doubanRating != null).length;
      chart.innerHTML = items.map((it) => {
        const pct = Math.max(6, Math.round((it.abs / maxAbs) * 48));
        return `<button class="div-row" type="button" data-open-film="${escapeHtml(it.id)}" aria-label="打开《${escapeHtml(it.title)}》，我 ${it.mine} 星，豆瓣 ${it.douban}"><span class="div-title">${escapeHtml(it.title)}</span><span class="div-track"><i class="div-bar ${it.dir === "plus" ? "plus" : "minus"}" style="width:${pct}%"></i></span><span class="div-meta"><b>我 ${it.mine}★</b> · 豆瓣 ${it.douban}</span></button>`;
      }).join("") + `<p class="bar-tail">金色向右 = 你比豆瓣宽容；暗红向左 = 你比豆瓣苛刻。基于双方都有分的 ${scored} 部样本；未评分与资料暂缺的影片不计入。</p>`;
    }
    const row = (f) => `<li><button class="film-row" type="button" data-open-film="${escapeHtml(f.id)}" aria-label="打开《${escapeHtml(f.title)}》"><span class="ft"><b>${escapeHtml(f.title)}</b><span class="yr">${escapeHtml(f.year || "")}</span></span><span class="fr"><span class="mine">${f.mine}★</span><span class="vs">/</span>${f.douban}</span></button></li>`;
    if (tl) tl.innerHTML = (STATS.treasures || []).map(row).join("");
    if (ol) ol.innerHTML = (STATS.overhyped || []).map(row).join("");
  }

  function compMeta(kind) {
    const TOP = 8;
    const withOther = (items, mapFn, note, otherLabel) => {
      const top = items.slice(0, TOP).map(mapFn);
      const rest = items.slice(TOP);
      const restCount = rest.reduce((s, x) => s + x.count, 0);
      return { items: top, other: rest.length ? { count: restCount, label: otherLabel(rest.length) } : null, note };
    };
    if (kind === "genre") return withOther(STATS.genreCounts || [], (g) => ({ name: g.name, count: g.count, avg: g.avgMy, action: { kind: "genre", value: g.name } }), "单部影片可属于多个类型，合计人次大于 1907；展示前 8 项 + 其他。", (n) => `其他 ${n} 类`);
    if (kind === "country") return withOther(STATS.countryCounts || [], (c) => ({ name: c.name, count: c.count, avg: null, action: { kind: "country", value: c.name } }), "单部影片可属于多个国家/地区，合计人次大于 1907；展示前 8 项 + 其他。", (n) => `其他 ${n} 个国家/地区`);
    if (kind === "decade") return { items: (STATS.decadeDist || []).slice().sort((a, b) => b.decade - a.decade).map((d) => ({ name: d.decade + "s", count: d.count, avg: null, action: { kind: "decade", value: String(d.decade) } })), other: null, note: "按上映年代分桶；缺少上映年份资料的影片不计入。" };
    if (kind === "director") return { items: (STATS.topDirectors || []).map((d) => ({ name: d.name, count: d.count, avg: d.avgMy, action: { kind: "query", value: d.name } })), other: null, note: "只看过 ≥ 3 部的导演，展示前 12 位；点名字查看其全部作品。" };
    return { items: (STATS.topActors || []).map((d) => ({ name: d.name, count: d.count, avg: d.avgMy, action: { kind: "query", value: d.name } })), other: null, note: "只看过 ≥ 5 部的演员，展示前 12 位；点名字查看其全部作品。" };
  }
  function syncCompTabs() {
    $$(".seg-btn").forEach((b) => { const on = b.dataset.comp === compKind; b.classList.toggle("active", on); b.setAttribute("aria-selected", String(on)); });
  }
  function renderComp(kind) {
    const bars = $("#compBars"), note = $("#compNote");
    if (!bars) return;
    const meta = compMeta(kind || compKind);
    const max = Math.max(...meta.items.map((x) => x.count), meta.other ? meta.other.count : 1, 1);
    let html = meta.items.map((it) => {
      const pct = Math.max(2, Math.round((it.count / max) * 100));
      const avg = it.avg != null ? `<em>均 ${it.avg}★</em>` : "";
      return `<button class="comp-row" type="button" data-comp-kind="${it.action.kind}" data-comp-value="${escapeHtml(it.action.value)}" aria-label="在片库查看 ${escapeHtml(it.name)}"><span class="comp-name">${escapeHtml(it.name)}${avg}</span><span class="comp-track"><span class="comp-fill" data-w="${pct}"></span></span><span class="comp-count">${it.count}</span></button>`;
    }).join("");
    if (meta.other) {
      const pct = Math.max(2, Math.round((meta.other.count / max) * 100));
      html += `<div class="comp-row static"><span class="comp-name">${escapeHtml(meta.other.label)}</span><span class="comp-track"><span class="comp-fill" data-w="${pct}"></span></span><span class="comp-count">${meta.other.count}</span></div>`;
    }
    bars.innerHTML = html;
    if (note) note.textContent = meta.note;
    requestAnimationFrame(() => $$(".comp-fill", bars).forEach((b) => { b.style.width = (b.dataset.w || 0) + "%"; }));
  }

  function renderTime() {
    const svg = $("#timeChart"), jumps = $("#timeJumps");
    const data = STATS.yearTrend || [];
    if (!svg || !data.length) return;
    const W = 1000, H = 340, padL = 48, padR = 52, padT = 30, padB = 46;
    const iw = W - padL - padR, ih = H - padT - padB;
    const maxCount = Math.max(...data.map((d) => d.count), 1);
    const yL = (v) => padT + ih - ((v - 1) / 4) * ih;
    const yR = (v) => padT + ih - (v / maxCount) * ih;
    const band = iw / data.length;
    const cx = (i) => padL + band * (i + 0.5);
    const drawable = (d) => d.rated >= 5 && d.avgMy != null;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.setAttribute("aria-label", "每年观影量与年均私人评分：" + data.map((d) => `${d.year} 年 ${d.count} 部${drawable(d) ? "，均分 " + d.avgMy : ""}`).join("；"));
    svg.innerHTML = "";
    for (let i = 0; i <= 4; i++) {
      const v = 1 + i, y = yL(v);
      svg.appendChild(el("line", { x1: padL, y1: y, x2: padL + iw, y2: y, stroke: "var(--rule-fine)", "stroke-width": 1 }));
      if (i === 0 || i === 2 || i === 4) svg.appendChild(el("text", { x: padL - 9, y: y + 3.5, "text-anchor": "end", "font-size": 10.5, fill: "var(--ink-faint)" }, v + "★"));
    }
    [0, Math.round(maxCount / 2), maxCount].forEach((v) => svg.appendChild(el("text", { x: padL + iw + 8, y: yR(v) + 3.5, "font-size": 10.5, fill: "var(--ink-faint)" }, v)));
    const barW = Math.min(26, band * 0.42);
    data.forEach((d, i) => { const y = yR(d.count); svg.appendChild(el("rect", { x: cx(i) - barW / 2, y, width: barW, height: padT + ih - y, fill: "var(--accent)", "fill-opacity": 0.16, rx: 1 })); });
    let lineD = "", started = false;
    data.forEach((d, i) => { if (!drawable(d)) return; lineD += (started ? " L " : "M ") + cx(i) + " " + yL(d.avgMy); started = true; });
    if (lineD) svg.appendChild(el("path", { d: lineD, fill: "none", stroke: "var(--accent)", "stroke-width": 2.2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
    data.forEach((d, i) => {
      if (drawable(d)) svg.appendChild(el("circle", { cx: cx(i), cy: yL(d.avgMy), r: 3.8, fill: "var(--accent)", stroke: "var(--paper)", "stroke-width": 1.4 }));
      else if (d.avgMy != null) svg.appendChild(el("circle", { cx: cx(i), cy: yL(d.avgMy), r: 2.6, fill: "var(--paper)", stroke: "var(--ink-faint)", "stroke-width": 1.2 }));
      svg.appendChild(el("text", { x: cx(i), y: padT + ih + 20, "text-anchor": "middle", "font-size": 10.5, fill: "var(--ink-soft)", "font-family": "var(--serif)" }, String(d.year)));
      const hit = el("rect", { x: padL + band * i, y: padT, width: band, height: ih, fill: "transparent" });
      hit.style.cursor = "pointer";
      const avgTxt = d.avgMy == null ? "—" : drawable(d) ? `<b>${d.avgMy.toFixed(2)}★</b>` : `<b>${d.avgMy.toFixed(2)}★</b>（仅 ${d.rated} 部，样本不足未连入折线）`;
      const tipHtml = `<b>${d.year}</b><br>观影 ${d.count} 部 · 已评 ${d.rated} 部<br>年均私人评分 ${avgTxt}<br><span style="opacity:.75">点击翻到这一年</span>`;
      hit.addEventListener("mouseenter", (e) => showTip(tipHtml, e.clientX, e.clientY));
      hit.addEventListener("mousemove", (e) => showTip(tipHtml, e.clientX, e.clientY));
      hit.addEventListener("mouseleave", hideTip);
      hit.addEventListener("click", () => goChronYear(d.year));
      svg.appendChild(hit);
    });
    if (jumps) {
      const peak = data.slice().sort((a, b) => b.count - a.count)[0];
      const first = data[0], latest = data[data.length - 1];
      const uniq = [];
      const push = (year, label) => { if (year && !uniq.some((u) => u.year === year)) uniq.push({ year, label }); };
      push(first.year, "翻到 " + first.year + " 年（开始）");
      push(peak.year, "翻到 " + peak.year + " 年（峰值 " + peak.count + " 部）");
      push(latest.year, "翻到 " + latest.year + " 年（" + latest.count + " 部）");
      jumps.innerHTML = uniq.map((u) => `<button class="time-jump" type="button" data-year="${u.year}">${escapeHtml(u.label)} →</button>`).join("");
    }
  }
  function ensureTasteRendered() {
    if (tasteRendered) return;
    tasteRendered = true;
    renderDivergence();
    renderTime();
  }
  function showTaste() {
    ensureTasteRendered();
    syncCompTabs();
    renderComp(compKind);
  }
  function initTasteEvents() {
    $("#compTabs")?.addEventListener("click", (e) => {
      const b = e.target.closest(".seg-btn");
      if (!b) return;
      compKind = b.dataset.comp;
      syncCompTabs();
      renderComp(compKind);
      syncURL();
    });
    $("#compTabs")?.addEventListener("keydown", (e) => {
      const b = e.target.closest(".seg-btn");
      if (!b || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      e.preventDefault();
      const all = $$(".seg-btn");
      const i = all.indexOf(b);
      const nb = all[(i + (e.key === "ArrowRight" ? 1 : -1) + all.length) % all.length];
      nb.focus(); nb.click();
    });
    $("#compBars")?.addEventListener("click", (e) => {
      const row = e.target.closest(".comp-row[data-comp-kind]");
      if (!row) return;
      const kind = row.dataset.compKind, value = row.dataset.compValue;
      if (kind === "genre") goArchive({ genre: value });
      else if (kind === "country") goArchive({ country: value });
      else if (kind === "decade") goArchive({ decade: value });
      else if (kind === "query") goArchive({ q: value });
    });
    $("#timeJumps")?.addEventListener("click", (e) => {
      const b = e.target.closest(".time-jump");
      if (b) goChronYear(b.dataset.year);
    });
  }

  // ============================================================
  // 模式 / URL / 历史 / 启动
  // ============================================================
  let lastSearch = location.search;
  function currentArchiveParams() {
    const out = {};
    const wv = $("#f-watchYear")?.dataset.value, y = $("#f-year")?.dataset.value, d = $("#f-decade")?.dataset.value;
    const r = $("#f-rating")?.dataset.value, g = $("#f-genre")?.dataset.value, c = $("#f-country")?.dataset.value;
    const sort = $("#f-sort")?.dataset.value || "date-desc";
    const q = ($("#f-search")?.value || "").trim();
    if (wv) out.watchYear = wv;
    if (y) out.year = y;
    if (d) out.decade = d;
    if (r) out.rating = r;
    if (g) out.genre = g;
    if (c) out.country = c;
    if (sort !== "date-desc") out.sort = sort;
    if (q) out.q = q;
    return out;
  }
  function buildURL(hashArg) {
    const p = new URLSearchParams(location.search);
    ["mode", "cy", "day", "watchYear", "year", "decade", "rating", "genre", "country", "sort", "q", "comp"].forEach((k) => p.delete(k));
    if (mode !== "chron") p.set("mode", mode);
    if (mode === "chron") {
      const def = CHAPTERS[0] ? CHAPTERS[0].year : "";
      if (chapterYear && chapterYear !== def) p.set("cy", chapterYear);
      const ch = currentChapter();
      if (selectedDate && ch && selectedDate !== ch.latestDay && selectedDate.slice(0, 4) === chapterYear) p.set("day", selectedDate);
    }
    if (mode === "archive") {
      const vals = currentArchiveParams();
      for (const k in vals) p.set(k, vals[k]);
    }
    if (mode === "taste" && compKind !== "genre") p.set("comp", compKind);
    const hash = hashArg !== undefined ? hashArg : location.hash;
    const qs = p.toString();
    return location.pathname + (qs ? "?" + qs : "") + (hash || "");
  }
  function syncURL(opts = {}) {
    try {
      const url = buildURL();
      if (opts.push) history.pushState({ vjMode: mode }, "", url);
      else history.replaceState(history.state, "", url);
      lastSearch = location.search;
    } catch (e) {}
  }
  function setModeUI(m, opts = {}) {
    if (!["chron", "archive", "taste"].includes(m)) return;
    mode = m;
    $$(".mode-tab").forEach((b) => { const on = b.dataset.mode === m; b.classList.toggle("active", on); b.setAttribute("aria-selected", String(on)); });
    const views = { chron: $("#chronView"), archive: $("#archiveView"), taste: $("#tasteView") };
    for (const k in views) if (views[k]) views[k].hidden = k !== m;
    if (!opts.skipRender) {
      if (m === "chron") { renderYearRail(); renderChapter(); }
      else if (m === "archive") { applyArchiveFilters({ resetVisible: true, syncURL: false }); }
      else if (m === "taste") { showTaste(); }
    }
    if (opts.push) syncURL({ push: true });
    else if (!opts.skipURL) syncURL();
    if (opts.scrollToChapter) {
      requestAnimationFrame(() => { const ch = $("#chapter"); if (ch) window.scrollTo({ top: Math.max(0, ch.getBoundingClientRect().top + window.scrollY - 70), behavior: "instant" }); });
    } else if (opts.scroll !== false) {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }
  function goChronYear(year) {
    const ch = CHAPTERS.find((c) => String(c.year) === String(year));
    if (!ch) return;
    chapterYear = ch.year;
    selectedDate = ch.latestDay || (ch.year + "-01-01");
    calMonth = +selectedDate.slice(5, 7);
    setModeUI("chron", { push: true, scrollToChapter: true });
  }
  function parseURLIntoState() {
    const p = new URLSearchParams(location.search);
    const archiveKeys = ["watchYear", "year", "decade", "rating", "genre", "country", "sort", "q"];
    const hasArchive = archiveKeys.some((k) => p.get(k));
    let m = p.get("mode");
    if (!["chron", "archive", "taste"].includes(m)) m = hasArchive ? "archive" : "chron";
    mode = m;
    if (m === "taste") {
      const c = p.get("comp");
      compKind = ["genre", "country", "decade", "director", "actor"].includes(c) ? c : "genre";
    }
    if (m === "chron") {
      const cy = p.get("cy");
      chapterYear = (CHAPTERS.find((c) => c.year === cy) || CHAPTERS[0] || {}).year || "";
      const ch = currentChapter();
      if (ch) {
        const max = maxDayForYear(ch);
        const day = p.get("day");
        if (day && /^\d{4}-\d{2}-\d{2}$/.test(day) && day.slice(0, 4) === ch.year && day <= max) { selectedDate = day; calMonth = +day.slice(5, 7); }
        else { selectedDate = ch.latestDay || (ch.year + "-01-01"); calMonth = +selectedDate.slice(5, 7); }
      }
    }
    const f = { watchYear: p.get("watchYear") || "", year: p.get("year") || "", decade: p.get("decade") || "", rating: p.get("rating") || "", genre: p.get("genre") || "", country: p.get("country") || "", sort: p.get("sort") || "date-desc", q: p.get("q") || "" };
    return f;
  }
  function handleLocationChange() {
    const nowSearch = location.search;
    if (nowSearch !== lastSearch) {
      lastSearch = nowSearch;
      const f = parseURLIntoState();
      resetArchiveControls();
      setArchiveControls(f);
      setModeUI(mode, { scroll: false, skipURL: true });
    }
    syncDrawerFromHash();
  }

  function initBindings() {
    $$(".mode-tab").forEach((b) => b.addEventListener("click", () => { if (b.dataset.mode !== mode) setModeUI(b.dataset.mode, { push: true, scroll: true }); }));
    $("#brandLink")?.addEventListener("click", (e) => {
      e.preventDefault();
      if (mode !== "chron" || chapterYear !== (CHAPTERS[0]?.year || "")) {
        chapterYear = CHAPTERS[0]?.year || chapterYear;
        const ch = currentChapter();
        if (ch) { selectedDate = ch.latestDay || (ch.year + "-01-01"); calMonth = +selectedDate.slice(5, 7); }
        setModeUI("chron", { scroll: true, push: false });
      } else scrollToTop();
    });
    $("#paletteOpen")?.addEventListener("click", () => openPalette());
    $("#coverSearch")?.addEventListener("click", () => openPalette());
    $("#coverRandom")?.addEventListener("click", () => { if (!ALL_BY_DATE.length) return; const m = ALL_BY_DATE[Math.floor(Math.random() * ALL_BY_DATE.length)]; openFilmById(m.id, ALL_BY_DATE, "全部档案"); });
    $("#toTop")?.addEventListener("click", scrollToTop);
    $("#backTop")?.addEventListener("click", scrollToTop);
    $("#yearRail")?.addEventListener("click", (e) => { const b = e.target.closest(".year-item"); if (b) setChapterYear(b.dataset.year, { push: true }); });

    const chron = $("#chronView");
    chron?.addEventListener("click", (e) => {
      const all = e.target.closest("#viewAllYear");
      if (all) { goArchive({ watchYear: all.dataset.year }); return; }
      const mb = e.target.closest(".cal-month-btn");
      if (mb) { setCalMonth(+mb.dataset.month); return; }
      const nav = e.target.closest("[data-cal-nav]");
      if (nav) { const d = +nav.dataset.calNav, nm = Math.max(1, Math.min(12, calMonth + d)); if (nm !== calMonth) { calMonth = nm; renderCalendar(); requestAnimationFrame(() => $( '[data-cal-nav="' + d + '"]', $("#calMain"))?.focus()); } return; }
      const day = e.target.closest(".cal-day[data-date]");
      if (day && !day.disabled) { setSelectedDate(day.dataset.date); return; }
      const step = e.target.closest("[data-day-step]");
      if (step && !step.disabled) { stepDay(+step.dataset.dayStep); }
    });
    chron?.addEventListener("keydown", (e) => {
      const btn = e.target.closest(".cal-day[data-date]");
      if (!btn) return;
      let delta = 0;
      if (e.key === "ArrowLeft") delta = -1; else if (e.key === "ArrowRight") delta = 1; else if (e.key === "ArrowUp") delta = -7; else if (e.key === "ArrowDown") delta = 7; else return;
      e.preventDefault();
      const ch = currentChapter(); if (!ch) return;
      const d = parseDate(btn.dataset.date);
      const next = new Date(d.y, d.m - 1, d.d + delta);
      if (next.getFullYear() !== d.y) return;
      const ds = dateStr(next.getFullYear(), next.getMonth() + 1, next.getDate());
      if (ds > maxDayForYear(ch)) return;
      setSelectedDate(ds);
      requestAnimationFrame(() => $( '.cal-day[data-date="' + ds + '"]', $("#calMain"))?.focus());
    });

    document.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-open-film]");
      if (btn) handleOpenFilmTrigger(btn);
    });
    $("#loadMore")?.addEventListener("click", () => { visibleCount += PAGE_SIZE; renderArchiveGrid(); const b = $("#loadMore"); if (b && !b.closest("[hidden]")) b.focus(); else $$("#archiveGrid .poster-card").pop()?.focus(); });
    $("#activeFilters")?.addEventListener("click", (e) => { const b = e.target.closest("[data-clear]"); if (!b) return; clearArchiveFilter(b.dataset.clear); requestAnimationFrame(() => { ($("#activeFilters .pill") || $("#f-search"))?.focus?.(); }); });
    $("#archiveGrid")?.addEventListener("click", (e) => { const reset = e.target.closest("[data-reset-archive]"); if (reset) { resetArchiveControls(); applyArchiveFilters({ resetVisible: true }); } });
    $("#f-reset")?.addEventListener("click", () => { resetArchiveControls(); applyArchiveFilters({ resetVisible: true }); });
    $("#f-suggest")?.addEventListener("click", (e) => {
      const li = e.target.closest("li[data-film-id]");
      if (!li) return;
      const m = MOVIE_BY_ID.get(li.dataset.filmId);
      hideSuggest();
      if (m) openFilmById(m.id, filtered.includes(m) ? filtered : ALL_BY_DATE, filtered.includes(m) ? "片库筛选结果" : "全部档案");
    });

    initPalette();
    initDrawerEvents();
    initTasteEvents();
    initTheme();
    initScrollProgress();
    document.addEventListener("keydown", (e) => {
      if (e.defaultPrevented) return;
      const t = e.target;
      const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      const slash = e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey;
      const cmdK = e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey);
      if (slash || cmdK) { if ($("#filmDialog")?.open || $("#paletteDialog")?.open) return; e.preventDefault(); openPalette(); }
    });
    window.addEventListener("popstate", handleLocationChange);
    $$(".reveal").forEach((x) => x.classList.add("in"));
  }

  function init() {
    initArchiveChips();
    initArchiveSearch();
    const f = parseURLIntoState();
    resetArchiveControls();
    setArchiveControls(f);
    setModeUI(mode, { scroll: false, skipURL: true });
    lastSearch = location.search;
    initBindings();
    if (/^#film-/.test(location.hash)) syncDrawerFromHash();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
