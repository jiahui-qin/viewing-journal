import { chromium } from "playwright-core";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const BASE = "http://127.0.0.1:8765/";
const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await ctx.newPage();
const errs = [];
page.on("pageerror", (e) => errs.push(e.message));
const results = [];
const ok = (name, cond, extra = "") => { results.push(`${cond ? "PASS" : "FAIL"} ${name}${extra ? " — " + extra : ""}`); };
await page.goto(BASE, { waitUntil: "load" });
await page.waitForTimeout(800);

// 1. 海报卡是 button，可键盘打开灯箱并恢复焦点
const card = page.locator("#posterGrid .poster-card").first();
ok("poster card is <button>", (await card.evaluate((e) => e.tagName)) === "BUTTON");
await card.focus();
await page.keyboard.press("Enter");
await page.waitForTimeout(300);
ok("Enter opens lightbox", await page.locator("#lightbox").isVisible());
ok("hash reflects film", (await page.evaluate(() => location.hash)).startsWith("#film-"));
await page.keyboard.press("ArrowRight");
await page.waitForTimeout(300);
const idxAfter = await page.locator(".lb-pos").textContent();
ok("ArrowRight navigates to next film", idxAfter.trim().startsWith("2 /"), idxAfter);
await page.keyboard.press("Escape");
await page.waitForTimeout(500);
ok("Escape closes lightbox", !(await page.locator("#lightbox").isVisible()));
ok("focus returns to card", await page.evaluate(() => document.activeElement?.classList.contains("poster-card")));
ok("URL hash cleared after close", (await page.evaluate(() => location.hash)) === "");

// 2. 筛选 chip 键盘操作 + URL 同步 + 计数变化
const trig = page.locator("#f-rating .chip-trigger");
await trig.focus();
await page.keyboard.press("ArrowDown");
await page.waitForTimeout(200);
ok("chip menu opens via keyboard", await page.locator("#f-rating .chip-menu").isVisible());
await page.keyboard.press("ArrowDown"); // 5 星
await page.keyboard.press("Enter");
await page.waitForTimeout(500);
ok("chip pick updates value", (await page.locator("#f-rating").getAttribute("data-value")) === "5");
ok("URL syncs rating filter", (await page.evaluate(() => location.search)).includes("rating=5"));
const cnt = await page.locator("#collCount").textContent();
ok("count reflects filter", cnt.includes("408"), cnt);
ok("active summary shows pill", (await page.locator("#collActive").textContent()).includes("5 星"));

// 3. 搜索建议键盘
await page.fill("#f-search", "是枝裕和");
await page.waitForTimeout(700);
ok("search suggestions appear", await page.locator("#f-suggest").isVisible());
await page.keyboard.press("ArrowDown");
await page.keyboard.press("Enter");
await page.waitForTimeout(400);
ok("Enter on suggestion opens lightbox", await page.locator("#lightbox").isVisible());
const lbTitle = await page.locator("#lbTitle").textContent();
ok("opened the expected film", ["小偷家族", "如父如子", "海街日记"].includes(lbTitle.trim()), lbTitle);
await page.keyboard.press("Escape");
await page.waitForTimeout(500);

// 4. 深链恢复筛选
await page.goto(BASE + "?genre=科幻&rating=5&sort=rating-desc", { waitUntil: "load" });
await page.waitForTimeout(800);
ok("deep-link restores filters", (await page.locator("#f-genre").getAttribute("data-value")) === "科幻" && (await page.locator("#f-rating").getAttribute("data-value")) === "5");
const cnt2 = await page.locator("#collCount").textContent();
ok("deep-link count correct", cnt2.includes("38"), cnt2);

// 5. 重置筛选
await page.locator("#f-reset").click();
await page.waitForTimeout(500);
ok("reset restores defaults", (await page.locator("#f-genre").getAttribute("data-value")) === "" && (await page.locator("#f-search").inputValue()) === "");

// 5b. 未评分筛选与可移除筛选 pill
await page.locator("#f-rating .chip-trigger").click();
await page.locator('#f-rating .chip-opt[data-value="none"]').click();
await page.waitForTimeout(500);
ok("unrated filter works", (await page.locator("#f-rating").getAttribute("data-value")) === "none");
const unratedCount = await page.locator("#collCount").textContent();
ok("unrated count shown", unratedCount.includes("49"), unratedCount);
ok("unrated active pill visible", (await page.locator("#collActive").textContent()).includes("未评分"));
await page.locator('#collActive .pill[data-clear="rating"]').click();
await page.waitForTimeout(400);
ok("removing pill clears that filter", (await page.locator("#f-rating").getAttribute("data-value")) === "");

// 5c. 类型条点击钻取到片单
await page.evaluate(() => { document.documentElement.style.scrollBehavior = "auto"; const el = document.querySelector("#sec-spectrum"); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 80); });
await page.waitForTimeout(700);
await page.locator("#genreBars .bar-link").first().click();
await page.waitForTimeout(1500);
ok("genre bar drills into collection", (await page.locator("#f-genre").getAttribute("data-value")) !== "");
const scrollAfterDrill = await page.evaluate(() => window.scrollY);
const collTop = await page.evaluate(() => document.querySelector("#sec-collection").getBoundingClientRect().top + window.scrollY);
ok("genre drill scrolls near collection", Math.abs(scrollAfterDrill - (collTop - 68)) < 120, String(scrollAfterDrill));
ok("bottom back-to-top is visible", await page.locator("#toTop").isVisible());
await page.locator("#toTop").click();
await page.waitForTimeout(700);
ok("back-to-top returns near top", (await page.evaluate(() => window.scrollY)) < 80);

// 5d. 灯箱遮罩点击关闭
await page.locator("#sec-collection .poster-card").first().click();
await page.waitForTimeout(350);
ok("lightbox opens before backdrop test", await page.locator("#lightbox").isVisible());
await page.mouse.click(6, 6);
await page.waitForTimeout(500);
ok("backdrop click closes lightbox", !(await page.locator("#lightbox").isVisible()));

// 6. 主题切换与持久化
await page.locator("#themeToggle").click();
await page.waitForTimeout(300);
ok("theme toggles dark class", await page.evaluate(() => document.documentElement.classList.contains("dark")));
ok("theme saved", (await page.evaluate(() => localStorage.getItem("vj-theme"))) === "dark");
await page.reload({ waitUntil: "load" });
await page.waitForTimeout(500);
ok("theme persists after reload", await page.evaluate(() => document.documentElement.classList.contains("dark")));

// 7. 灯箱焦点陷阱
await page.goto(BASE + "#film-1304665", { waitUntil: "load" });
await page.waitForTimeout(700);
ok("deep-link film opens lightbox", await page.locator("#lightbox").isVisible());
const firstFocus = await page.evaluate(() => document.activeElement?.id);
ok("close button focused on open", firstFocus === "lbClose", firstFocus);
await page.keyboard.press("Tab");
ok("Tab stays inside dialog", await page.evaluate(() => !!document.activeElement?.closest("#lightboxCard")));
const facts = await page.locator(".lightbox-facts .row").count();
ok("full-detail film shows facts", facts >= 6, String(facts));

// 8. 年度回顾默认最新一年
await page.goto(BASE, { waitUntil: "load" });
await page.waitForTimeout(500);
await page.evaluate(() => {
  document.documentElement.style.scrollBehavior = "auto";
  const el = document.querySelector("#sec-year");
  window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 80);
});
await page.waitForTimeout(1000);
const activeYear = await page.locator(".year-tab.active").textContent();
ok("year review defaults to latest", activeYear.trim() === "2026", activeYear.trim());

// 8b. 散点 tooltip 字段完整，不出现 undefined
await page.evaluate(() => {
  document.documentElement.style.scrollBehavior = "auto";
  const el = document.querySelector("#sec-scatter");
  window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 80);
});
await page.waitForTimeout(1000);
await page.evaluate(() => {
  const c = document.querySelector("#scatterChart circle");
  if (c) c.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true, clientX: 400, clientY: 400 }));
});
await page.waitForTimeout(250);
const scatterTip = await page.locator("#chartTip").textContent();
ok("scatter tooltip has no undefined", !/undefined/.test(scatterTip) && /豆瓣：\d/.test(scatterTip), scatterTip);

// 9. 日历可聚焦元素不再爆炸：只在每年 SVG 外层留 1 个 tab stop，格子本身不进 Tab 序列
await page.evaluate(() => {
  document.documentElement.style.scrollBehavior = "auto";
  const el = document.querySelector("#calendarChart");
  window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 80);
});
await page.waitForTimeout(1000);
const calState = await page.evaluate(() => ({
  svgs: document.querySelectorAll("#calendarChart svg").length,
  svgTab: document.querySelectorAll('#calendarChart svg[tabindex="0"]').length,
  cellTab: document.querySelectorAll("#calendarChart rect.cell[tabindex]").length,
}));
ok("calendar renders recent years", calState.svgs >= 1, JSON.stringify(calState));
ok("calendar only year-level tab stops, no per-cell tab stops", calState.svgTab === calState.svgs && calState.cellTab === 0, JSON.stringify(calState));

console.log(results.join("\n"));
console.log("PAGE ERRORS", JSON.stringify(errs));
await browser.close();
