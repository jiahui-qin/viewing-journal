import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const BASE = process.env.BASE || "http://127.0.0.1:8765/";
const OUT = "shots/final"; mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: EDGE, headless: true });
const errors = [];
async function make(w, h, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: !!opts.mobile, hasTouch: !!opts.mobile, colorScheme: opts.dark ? "dark" : "light" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(BASE + (opts.query || ""), { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(800);
  return { ctx, page };
}
async function scrollTo(page, sel, off = 68) {
  await page.evaluate(([s, o]) => { document.documentElement.style.scrollBehavior = "auto"; const el = document.querySelector(s); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - o); }, [sel, off]);
  await page.waitForTimeout(500);
}
// Desktop
{
  const { ctx, page } = await make(1440, 1000);
  await page.screenshot({ path: OUT + "/d-chron.png" });
  await scrollTo(page, ".year-calendar");
  await page.screenshot({ path: OUT + "/d-calendar.png" });
  await page.locator('.mode-tab[data-mode="archive"]').click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: OUT + "/d-archive.png" });
  await page.locator("#archiveGrid .poster-card").first().click();
  await page.waitForTimeout(450);
  await page.screenshot({ path: OUT + "/d-drawer.png" });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(350);
  await page.locator('.mode-tab[data-mode="taste"]').click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: OUT + "/d-taste.png" });
  await scrollTo(page, "#tasteComposition");
  await page.locator('.seg-btn[data-comp="country"]').click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: OUT + "/d-taste-comp.png" });
  await ctx.close();
}
// Desktop dark
{
  const { ctx, page } = await make(1440, 1000, { dark: true });
  await page.screenshot({ path: OUT + "/d-dark-chron.png" });
  await page.locator('.mode-tab[data-mode="taste"]').click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: OUT + "/d-dark-taste.png" });
  await ctx.close();
}
// Mobile
{
  const { ctx, page } = await make(390, 844, { mobile: true });
  await page.screenshot({ path: OUT + "/m-chron.png" });
  await scrollTo(page, ".year-calendar", 58);
  await page.screenshot({ path: OUT + "/m-calendar.png" });
  await page.locator('.mode-tab[data-mode="archive"]').click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: OUT + "/m-archive.png" });
  await page.locator("#archiveGrid .poster-card").first().click();
  await page.waitForTimeout(450);
  await page.screenshot({ path: OUT + "/m-drawer.png" });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(350);
  await page.locator('.mode-tab[data-mode="taste"]').click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: OUT + "/m-taste.png" });
  await ctx.close();
}
console.log("ERRORS", JSON.stringify(errors));
await browser.close();
