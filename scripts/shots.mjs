import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const BASE = process.env.BASE || "http://127.0.0.1:8765/";
const OUT = "shots/round3";
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const errors = [];

async function makePage(width, height, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, colorScheme: opts.dark ? "dark" : "light", isMobile: opts.mobile || false, hasTouch: opts.mobile || false });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push("PAGEERROR: " + e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push("CONSOLE: " + m.text()); });
  await page.goto(BASE + (opts.query || ""), { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await preload(page);
  return { ctx, page };
}
async function preload(page) {
  await page.evaluate(async () => {
    document.documentElement.style.scrollBehavior = "auto";
    const step = 700;
    for (let y = 0; y <= document.documentElement.scrollHeight; y += step) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 70)); }
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(900);
}
async function shotAt(page, selector, name, offset = 68) {
  await page.evaluate(([sel, off]) => { const el = document.querySelector(sel); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - off); }, [selector, offset]);
  await page.waitForTimeout(650);
  await page.screenshot({ path: `${OUT}/${name}.png` });
}
async function metrics(page, label) {
  const m = await page.evaluate(() => ({ inner: innerWidth, docW: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight, cards: document.querySelectorAll(".poster-card").length, focusableTab0: document.querySelectorAll('[tabindex="0"]').length, count: document.querySelector("#collCount")?.textContent }));
  console.log(label, JSON.stringify(m));
}

// Desktop
{
  const { ctx, page } = await makePage(1440, 1000);
  await metrics(page, "desktop");
  await page.screenshot({ path: `${OUT}/d-hero.png` });
  await shotAt(page, "#sec-notes", "d-notes");
  await shotAt(page, "#sec-collection", "d-collection");
  await shotAt(page, "#sec-calendar", "d-calendar");
  await shotAt(page, "#sec-scatter", "d-scatter");
  await shotAt(page, "#sec-spectrum", "d-spectrum");
  await shotAt(page, "#sec-time", "d-time");
  await shotAt(page, "#trendChart", "d-trend", 110);
  await shotAt(page, "#sec-company", "d-company");
  await shotAt(page, "#sec-year", "d-year");
  // 完整资料灯箱（深链）
  await page.goto(BASE + "#film-1304665", { waitUntil: "load" });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/d-lightbox-full.png` });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  // 分卷模式
  await page.goto(BASE + "?group=rating", { waitUntil: "load" });
  await preload(page);
  await shotAt(page, "#sec-collection", "d-grouped");
  await ctx.close();
}
// Mobile
{
  const { ctx, page } = await makePage(390, 844, { mobile: true });
  await metrics(page, "mobile");
  await page.screenshot({ path: `${OUT}/m-hero.png` });
  await shotAt(page, "#sec-notes", "m-notes");
  await shotAt(page, "#sec-collection", "m-collection");
  await shotAt(page, "#sec-calendar", "m-calendar");
  await shotAt(page, "#sec-scatter", "m-scatter");
  await shotAt(page, "#trendChart", "m-trend", 110);
  await shotAt(page, "#sec-year", "m-year");
  await page.goto(BASE + "#film-1304665", { waitUntil: "load" });
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${OUT}/m-lightbox-full.png` });
  await ctx.close();
}
// Mobile + desktop dark
{
  const d = await makePage(1440, 1000, { dark: true });
  await d.page.screenshot({ path: `${OUT}/d-dark-hero.png` });
  await shotAt(d.page, "#sec-scatter", "d-dark-scatter");
  await shotAt(d.page, "#sec-year", "d-dark-year");
  await d.ctx.close();
  const m = await makePage(390, 844, { mobile: true, dark: true });
  await m.page.screenshot({ path: `${OUT}/m-dark-hero.png` });
  await shotAt(m.page, "#sec-notes", "m-dark-notes");
  await m.ctx.close();
}
console.log("ERRORS", JSON.stringify(errors));
await browser.close();
