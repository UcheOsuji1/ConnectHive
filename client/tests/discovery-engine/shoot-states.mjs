// State screenshots for the report (mocked API only). Usage: node shoot-states.mjs <outDir>
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { installMocks, RESULTS, EMPTY, SEARCHES } from './mockApi.js';

const outDir = process.argv[2] ?? 'states';
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch();

async function capture(name, { vp = { width: 1440, height: 900 }, theme = 'light', search = SEARCHES.social, match, at, seenBefore = false, reducedMotion = 'no-preference', before }) {
  const ctx = await browser.newContext({ viewport: vp, reducedMotion });
  const page = await ctx.newPage();
  await installMocks(page, { match, theme, searchState: search, seenBefore });
  await page.goto('http://localhost:5173/hive-discovery');
  await page.locator('.de-root').waitFor();
  const t0 = Date.now();
  if (before) await before(page);
  await page.waitForTimeout(Math.max(0, at - (Date.now() - t0)));
  await page.screenshot({ path: `${outDir}/${name}.png` });
  await ctx.close();
}
const never = async () => ({ json: RESULTS, delayMs: 120000 });
const after = (ms, json = RESULTS, status = 200) => async () => ({ json, delayMs: ms, status });

// Chapters (first visit, 11.5s window, search still running)
for (const [i, t] of [[1, 800], [2, 2700], [3, 4600], [4, 6600], [5, 8500]]) {
  await capture(`chapter-${i}-light`, { match: never, at: t });
}
await capture('chapter-6-reveal-light', { match: after(500), at: 10700 });
await capture('chapter-6-reveal-dark', { theme: 'dark', match: after(500), at: 10700 });
await capture('ready-early-dark', { theme: 'dark', match: after(1200), at: 2600 });
await capture('ready-early-mobile-light', { vp: { width: 390, height: 844 }, match: after(1200), at: 2600 });
await capture('empty-transition-light', { match: after(600, EMPTY), seenBefore: true, at: 900 });
await capture('still-searching-light', { match: never, at: 12500 });
await capture('slow-retry-dark', { theme: 'dark', match: never, at: 25800 });
await capture('error-light', { match: after(300, { error: 'Failed to run matching.' }, 500), at: 1500 });
await capture('error-mobile-dark', { vp: { width: 390, height: 844 }, theme: 'dark', match: after(300, {}, 500), at: 1500 });
await capture('reduced-motion-light', { reducedMotion: 'reduce', match: never, at: 1200 });
await capture('how-calculated-dark', { theme: 'dark', match: never, at: 1500, before: p => p.getByText('How matches are calculated').click() });
for (const key of Object.keys(SEARCHES)) {
  await capture(`category-${key}-interests`, { search: SEARCHES[key], match: never, at: 2700 });
  await capture(`category-${key}-compat-dark`, { search: SEARCHES[key], theme: 'dark', match: never, at: 6600 });
}
for (const w of [360, 768, 1920]) await capture(`width-${w}-light`, { vp: { width: w, height: w === 1920 ? 1080 : 900 }, match: never, at: 4600 });
await browser.close();
console.log('done');
