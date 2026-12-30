import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const BASE = process.env.BASE || "http://127.0.0.1:8765/";
mkdirSync("shots/qa-v2", { recursive: true });
const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const errors = [], results = [];
const ok = (name, cond, extra = "") => results.push((cond ? "PASS " : "FAIL ") + name + (extra ? " — " + String(extra).slice(0, 150) : ""));
async function make(w, h, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: !!opts.mobile, hasTouch: !!opts.mobile, colorScheme: opts.dark ? "dark" : "light" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push("PAGEERROR: " + e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push("CONSOLE: " + m.text()); });
  await page.goto(BASE + (opts.query || ""), { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(650);
  return { ctx, page };
}
const search = (page) => page.evaluate(() => location.search);
const dialogOpen = (page, id) => page.locator(id).evaluate((d) => d.open);

// 1. 默认编年、年份书脊、自动选片、日历与当天片单
{
  const { ctx, page } = await make(1440, 1000);
  ok("default mode is chron", (await page.locator(".mode-tab.active").textContent()).trim() === "编年");
  ok("15 year rail items", (await page.locator("#yearRail .year-item").count()) === 15);
  ok("2026 chapter active", (await page.locator(".chapter-year").textContent()).trim() === "2026");
  ok("4 auto picks with reasons", (await page.locator(".picks .reason-tag").count()) === 4, await page.locator(".picks .reason-tag").allTextContents());
  ok("12 month buttons", (await page.locator(".cal-month-btn").count()) === 12);
  ok("selected day panel shows film", /画廊主/.test(await page.locator("#dayPanel").textContent()));
  await page.locator('.cal-month-btn[data-month="7"]').click();
  await page.waitForTimeout(250);
  await page.locator('.cal-day[data-date="2026-07-29"]').click();
  await page.waitForTimeout(350);
  ok("click day updates panel", /7 月 29 日/.test(await page.locator("#dayPanel").textContent()));
  await page.locator('.cal-day[data-date="2026-07-29"]').focus();
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(350);
  ok("keyboard arrows select previous day", /7 月 28 日/.test(await page.locator("#dayPanel").textContent()));
  // year switch
  await page.locator('.year-item[data-year="2022"]').click();
  await page.waitForTimeout(450);
  ok("year switch renders 2022", (await page.locator(".chapter-year").textContent()).trim() === "2022");
  ok("URL reflects chapter year", (await search(page)).includes("cy=2022"), await search(page));
  ok("2022 summary shows 304", /304/.test(await page.locator(".chapter-summary").textContent()));
  // view all year -> archive filtered by watch year
  await page.locator("#viewAllYear").click();
  await page.waitForTimeout(500);
  ok("view-all-year switches to archive", (await page.locator(".mode-tab.active").textContent()).trim() === "片库");
  ok("archive keeps watchYear=2022", (await page.locator("#f-watchYear").getAttribute("data-value")) === "2022");
  const cnt = await page.locator("#archiveCount").textContent();
  ok("archive watchYear count 304", cnt.includes("304"), cnt);
  await ctx.close();
}

// 2. 片库旧链接兼容、筛选、pill 撤销、搜索
{
  const { ctx, page } = await make(1440, 1000, { query: "?year=2022&rating=5" });
  ok("old year+rating deep link enters archive", (await page.locator(".mode-tab.active").textContent()).trim() === "片库");
  ok("old year maps to release year", (await page.locator("#f-year").getAttribute("data-value")) === "2022");
  const expected = await page.evaluate(() => window.__MOVIE_DATA__.movies.filter((m) => m.year === "2022" && m.myRating === 5).length);
  const cnt = await page.locator("#archiveCount").textContent();
  ok("legacy filter count matches data", cnt.includes(String(expected)), expected + " / " + cnt);
  await page.locator('#activeFilters .pill[data-clear="rating"]').click();
  await page.waitForTimeout(400);
  ok("pill clears only rating", (await page.locator("#f-rating").getAttribute("data-value")) === "" && (await page.locator("#f-year").getAttribute("data-value")) === "2022");
  ok("URL keeps year removes rating", /year=2022/.test(await search(page)) && !/rating=/.test(await search(page)), await search(page));
  await page.fill("#f-search", "是枝裕和");
  await page.waitForTimeout(550);
  ok("search suggestions appear", await page.locator("#f-suggest").isVisible());
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(400);
  ok("Enter opens drawer from suggestion", await dialogOpen(page, "#filmDialog"));
  ok("drawer hash set", (await page.evaluate(() => location.hash)).startsWith("#film-"));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  ok("Escape closes drawer", !(await dialogOpen(page, "#filmDialog")));
  ok("archive URL preserved after drawer", /year=2022/.test(await search(page)));
  await ctx.close();
}

// 3. 命令面板、缺资料影片、关联跳转、历史
{
  const { ctx, page } = await make(1440, 1000, { query: "?mode=archive" });
  await page.keyboard.press("/");
  await page.waitForTimeout(300);
  ok("slash opens command palette", await dialogOpen(page, "#paletteDialog"));
  await page.locator("#paletteInput").fill("太对味");
  await page.waitForTimeout(350);
  ok("palette searches comments", /克里夫/.test(await page.locator("#paletteResults").textContent()));
  await page.keyboard.press("Enter");
  await page.waitForTimeout(400);
  ok("palette Enter opens film drawer", await dialogOpen(page, "#filmDialog"));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(350);
  // missing detail deep link
  await page.goto(BASE + "#film-36812879", { waitUntil: "load" });
  await page.waitForTimeout(700);
  ok("missing-detail deep link opens", await dialogOpen(page, "#filmDialog"));
  const dtxt = await page.locator("#filmCard").textContent();
  ok("missing-detail drawer has no undefined/fake facts", !/undefined/.test(dtxt) && (await page.locator(".drawer-facts").count()) === 0, dtxt.slice(0, 80));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  ok("deep-link Escape clears hash", (await page.evaluate(() => location.hash)) === "");
  // related jump: X圣治 -> same director
  await page.goto(BASE + "#film-1304665", { waitUntil: "load" });
  await page.waitForTimeout(700);
  await page.locator('.related-link[data-related-kind="query"]').first().click();
  await page.waitForTimeout(600);
  ok("related director jumps to archive search", (await page.locator(".mode-tab.active").textContent()).trim() === "片库" && (await page.locator("#f-search").inputValue()) === "黑泽清");
  ok("hash cleared after related jump", (await page.evaluate(() => location.hash)) === "");
  await ctx.close();
}

// 4. 口味：构成切换、钻取与返回、时间跳转
{
  const { ctx, page } = await make(1440, 1000, { query: "?mode=taste" });
  ok("taste mode active", (await page.locator(".mode-tab.active").textContent()).trim() === "口味");
  ok("divergence has 12 rows", (await page.locator("#divergenceChart .div-row").count()) === 12);
  ok("no duplicated divergence lists", (await page.locator(".diverge-cols, #treasureList, #overhypedList").count()) === 0);
  ok("divergence rows include year and threshold note", /2024/.test(await page.locator("#divergenceChart").textContent()) && /过千/.test(await page.locator("#divergenceNote").textContent()) && /过万/.test(await page.locator("#divergenceNote").textContent()));
  ok("composition has 5 dimensions", (await page.locator("#compTabs .seg-btn").count()) === 5);
  await page.locator('.seg-btn[data-comp="country"]').click();
  await page.waitForTimeout(350);
  ok("composition switches to country", (await page.locator("#compBars .comp-name").first().textContent()).includes("美国"));
  await page.locator("#compBars .comp-row").first().click();
  await page.waitForTimeout(500);
  ok("composition bar drills to archive", (await page.locator(".mode-tab.active").textContent()).trim() === "片库" && (await page.locator("#f-country").getAttribute("data-value")) === "美国");
  await page.goBack();
  await page.waitForTimeout(600);
  ok("browser Back returns to taste", (await page.locator(".mode-tab.active").textContent()).trim() === "口味");
  const jump = page.locator("#timeJumps .time-jump").filter({ hasText: "2022" }).first();
  await jump.click();
  await page.waitForTimeout(600);
  ok("time jump opens 2022 chapter", (await page.locator(".mode-tab.active").textContent()).trim() === "编年" && (await page.locator(".chapter-year").textContent()).trim() === "2022");
  await ctx.close();
}

// 5. 移动端三模式与抽屉
{
  const { ctx, page } = await make(390, 844, { mobile: true });
  const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  ok("mobile chron no horizontal overflow", await noOverflow());
  ok("mobile calendar day target >= 40px", (await page.locator('.cal-day[data-date]').first().boundingBox()).height >= 40);
  await page.locator('.mode-tab[data-mode="archive"]').click();
  await page.waitForTimeout(400);
  ok("mobile archive no horizontal overflow", await noOverflow());
  ok("cover subtitle Chinese falls back to Noto Serif SC", (await page.evaluate(() => getComputedStyle(document.querySelector(".cover-sub")).fontFamily)).includes("Noto Serif SC"));
  ok("mobile search input is 16px to avoid iOS zoom", parseFloat(await page.locator("#f-search").evaluate((e) => getComputedStyle(e).fontSize)) >= 16);
  await page.locator("#archiveGrid .poster-card").first().click();
  await page.waitForTimeout(350);
  ok("mobile drawer opens", await dialogOpen(page, "#filmDialog"));
  ok("mobile drawer full width", (await page.locator("#filmDialog").boundingBox()).width >= 389);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(350);
  await page.locator('.mode-tab[data-mode="taste"]').click();
  await page.waitForTimeout(450);
  ok("mobile taste no horizontal overflow", await noOverflow());
  await ctx.close();
}

// 6. 主题持久化
{
  const { ctx, page } = await make(1440, 1000);
  await page.locator("#themeToggle").click();
  await page.waitForTimeout(250);
  ok("theme toggles dark", await page.evaluate(() => document.documentElement.classList.contains("dark")));
  await page.reload({ waitUntil: "load" });
  await page.waitForTimeout(500);
  ok("theme persists after reload", await page.evaluate(() => document.documentElement.classList.contains("dark")));
  await ctx.close();
}
console.log(results.join("\n"));
console.log("PAGE ERRORS", JSON.stringify(errors));
await browser.close();
