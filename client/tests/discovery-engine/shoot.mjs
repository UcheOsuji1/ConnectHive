// Screenshot driver for the Discovery Engine (mocked API only, Vite dev server
// on :5173, no backend). Usage: node shoot.mjs <outDir> <phase: before|after>
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { installMocks, RESULTS, EMPTY, SEARCHES } from './mockApi.js';

const [, , outDir = 'shots', phase = 'after'] = process.argv;
mkdirSync(outDir, { recursive: true });
const BASE = 'http://localhost:5173/hive-discovery';
const browser = await chromium.launch();
const VIEWPORTS = { desktop: { width: 1440, height: 900 }, mobile: { width: 390, height: 844 } };

async function open({ vp = 'desktop', theme = 'light', search = SEARCHES.social, match, reducedMotion = 'no-preference', seenBefore = false }) {
  const ctx = await browser.newContext({ viewport: VIEWPORTS[vp] ?? vp, reducedMotion, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const mocks = await installMocks(page, { match, theme, searchState: search, seenBefore });
  await page.goto(BASE);
  return { ctx, page, errors, mocks };
}
const slow = ms => async () => ({ json: RESULTS, delayMs: ms });
const settle = page => page.waitForFunction(() => document.getAnimations()
  .every(a => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity), null, { timeout: 5000 }).catch(() => {});
const shot = (page, name) => page.screenshot({ path: `${outDir}/${name}.png` });

const jobs = [];
for (const vp of ['desktop', 'mobile']) for (const theme of ['light', 'dark']) {
  jobs.push(async () => {
    const { ctx, page } = await open({ vp, theme, match: slow(60000) });
    await page.waitForTimeout(phase === 'before' ? 1500 : 6800);
    await shot(page, `${phase}-loader-${vp}-${theme}`);
    await ctx.close();
  });
  jobs.push(async () => {
    const { ctx, page } = await open({ vp, theme, match: async () => ({ json: RESULTS }), seenBefore: true });
    await page.getByText('Your matches are ready').waitFor({ timeout: 20000 });
    await page.waitForTimeout(900); await settle(page);
    await shot(page, `${phase}-results-${vp}-${theme}`);
    await ctx.close();
  });
  jobs.push(async () => {
    const { ctx, page } = await open({ vp, theme, match: async () => ({ json: EMPTY }), seenBefore: true });
    await page.getByText('Become the founder').waitFor({ timeout: 20000 });
    await page.waitForTimeout(900); await settle(page);
    await shot(page, `${phase}-founder-${vp}-${theme}`);
    await ctx.close();
  });
}
for (const j of jobs) await j();
await browser.close();
console.log('done', outDir);
