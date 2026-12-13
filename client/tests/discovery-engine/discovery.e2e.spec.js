import { test, expect } from '@playwright/test';
import { installMocks, RESULTS, EMPTY, SEARCHES, hive } from './mockApi.js';

// Discovery Engine acceptance matrix (spec §11) against a mocked API only.
// Known environment noise, not app errors: the PostHog key is unset in this
// sandbox and off-origin font/CDN requests are deliberately aborted.
const NOISE = [/VITE_POSTHOG_KEY/, /Failed to load resource/];

async function open(page, opts) {
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !NOISE.some(r => r.test(m.text()))) errors.push(m.text()); });
  const mocks = await installMocks(page, { searchState: SEARCHES.social, ...opts });
  await page.goto('/hive-discovery');
  return { errors, ...mocks };
}
const respond = (json, delayMs = 0, status = 200) => async () => ({ json, delayMs, status });
const resultsHeading = page => page.getByRole('heading', { name: /Your matches are ready/ });

test('success: real request starts at once, skip is offered the moment it answers, payload and order unchanged', async ({ page }) => {
  const { matchCalls, errors } = await open(page, { match: respond(RESULTS, 1500) });
  await expect(page.getByRole('heading', { name: 'Understanding who you are…' })).toBeVisible();
  await expect.poll(() => matchCalls.length, { timeout: 1000 }).toBe(1);        // not delayed by the animation
  expect(matchCalls[0]).toMatchObject({ category: 'social', searchMetroKey: 'los-angeles', searchMode: 'area',
    refineFilters: { maxDistance: 25, connection: ['in-person', 'hybrid'] }, ageBands: ['25–32'], genderPref: 'none' });
  const skip = page.getByRole('button', { name: 'View results now' });
  await expect(skip).toBeVisible({ timeout: 2500 });
  await expect(page.getByRole('heading', { name: 'Your search is complete' })).toBeVisible();
  await expect(page.getByText('3 Hives ready for you.')).toBeVisible();
  await skip.click();
  await expect(resultsHeading(page)).toBeVisible();
  const names = await page.locator('.hmd-hive-name').allTextContents();
  expect(names).toEqual(RESULTS.hives.map(h => h.hive_name));                   // ranking preserved
  await expect(page.getByText('86% Hive fit')).toBeVisible();                    // real score only
  expect(matchCalls.length).toBe(1);
  expect(errors).toEqual([]);
});

test('first visit plays the ~11.5s sequence, reveal headline, then auto hand-off', async ({ page }) => {
  await open(page, { match: respond(RESULTS, 500) });
  const t0 = Date.now();
  await expect(page.getByRole('heading', { name: 'Your next circle awaits.' })).toBeVisible({ timeout: 13000 });
  await expect(resultsHeading(page)).toBeVisible({ timeout: 4000 });
  const ms = Date.now() - t0;
  expect(ms).toBeGreaterThan(10000);
  expect(ms).toBeLessThan(13500);
});

test('repeat search with the same answers uses the short 1–3s pacing', async ({ page }) => {
  await open(page, { match: respond(RESULTS, 100), seenBefore: true });
  await page.getByRole('button', { name: 'View results now' }).click();
  await expect(resultsHeading(page)).toBeVisible();
  await page.reload();                                                            // same answers → repeat
  await page.locator('.de-root').waitFor();
  const t0 = Date.now();                                                          // from engine on screen
  await expect(resultsHeading(page)).toBeVisible({ timeout: 5000 });
  expect(Date.now() - t0).toBeLessThan(3200);
});

test('empty result routes to the existing founder/queue page with both actions; no success reveal', async ({ page }) => {
  const seen = [];
  const { errors } = await open(page, { match: respond(EMPTY, 300), seenBefore: true });
  page.on('framenavigated', () => {});
  const watcher = setInterval(async () => { try { seen.push(await page.locator('h1').first().textContent()); } catch { /* nav */ } }, 150);
  await expect(page.getByRole('button', { name: 'Continue' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Become the founder' })).toBeVisible({ timeout: 4000 });
  clearInterval(watcher);
  expect(seen.join('|')).not.toContain('Your next circle awaits');
  await expect(page.getByRole('button', { name: 'Create This Hive →' })).toBeVisible();
  await page.getByRole('button', { name: 'Hold My Spot' }).click();
  await expect(page.getByRole('button', { name: 'Spot Held ✓' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('slow search: honest "Still searching", retry offered at 25s, never routed to empty', async ({ page }) => {
  test.setTimeout(70000);
  const { matchCalls } = await open(page, { match: async (_b, i) => (i === 0 ? { json: RESULTS, delayMs: 40000 } : { json: RESULTS, delayMs: 200 }) });
  await expect(page.getByRole('heading', { name: 'Still searching…' })).toBeVisible({ timeout: 14000 });
  await expect(page.getByText('Become the founder')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible({ timeout: 16000 });
  await expect(page.locator('.de-status')).toContainText('This is taking longer than usual');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('button', { name: 'View results now' })).toBeVisible({ timeout: 4000 });
  expect(matchCalls.length).toBe(2);
});

test('server error shows retry state, never the founder page; retry recovers', async ({ page }) => {
  const { matchCalls } = await open(page, { match: async (_b, i) => (i === 0 ? { status: 500, json: { error: 'Failed to run matching.' } } : { json: RESULTS }), seenBefore: true });
  await expect(page.getByRole('heading', { name: 'We couldn’t finish your search' })).toBeVisible();
  await expect(page.getByText('Become the founder')).toHaveCount(0);
  await expect(page.getByText('Failed to run matching.')).toHaveCount(0);       // 5xx text not leaked
  await expect(page.getByRole('button', { name: 'Try again' })).toBeFocused();
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.getByRole('button', { name: 'View results now' }).click();
  await expect(resultsHeading(page)).toBeVisible();
  expect(matchCalls.length).toBe(2);
});

test('4xx shows the server’s user-facing message; offline is an error too', async ({ page }) => {
  await open(page, { match: respond({ error: 'Set your gender (private) to see these Hives.', needs_gender: true }, 0, 400) });
  await expect(page.getByText('Set your gender (private) to see these Hives.').first()).toBeVisible();
  await expect(page.getByText('Become the founder')).toHaveCount(0);
});
test('network failure is an error, not an empty search', async ({ page }) => {
  await open(page, { match: async () => ({ abort: true }) });
  await expect(page.getByRole('heading', { name: 'We couldn’t finish your search' })).toBeVisible();
  await expect(page.getByText('Become the founder')).toHaveCount(0);
});

test('cancel returns to the Deep Dive with answers; the late response is discarded', async ({ page }) => {
  const { errors } = await open(page, { match: respond(RESULTS, 2500) });
  await page.getByRole('button', { name: 'Cancel search' }).click();
  await expect(page).toHaveURL(/\/category-deep-dive$/);
  const state = await page.evaluate(() => history.state?.usr);
  expect(state.category).toBe('social');
  expect(state.chips.types).toContain('🎮 Game nights');
  await page.waitForTimeout(3000);
  await expect(page).toHaveURL(/\/category-deep-dive$/);                      // no late redirect
  expect(errors).toEqual([]);
});

test('out-of-order: a retried search wins; the original late response never lands', async ({ page }) => {
  test.setTimeout(80000);
  const OLD = { ...RESULTS, hives: [hive('old', 'Stale Hive', 'Social Groups', 99)] };
  const NEW = { ...RESULTS, hives: [hive('new', 'Fresh Hive', 'Social Groups', 70)] };
  const { matchCalls } = await open(page, { seenBefore: true,
    match: async (_b, i) => (i === 0 ? { json: OLD, delayMs: 30000 } : { json: NEW, delayMs: 200 }) });
  const retry = page.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeVisible({ timeout: 27000 });
  await retry.click();
  await retry.click({ timeout: 300 }).catch(() => {});        // rapid double click: button is already gone
  await page.getByRole('button', { name: 'View results now' }).click();
  await expect(page.locator('.hmd-hive-name')).toHaveText(['Fresh Hive']);
  await page.waitForTimeout(5000);                             // request #1 answers at ~30s
  await expect(page.locator('.hmd-hive-name')).toHaveText(['Fresh Hive']);
  expect(matchCalls.length).toBe(2);
});

test('widen radius after an empty, distance-limited result re-runs one search and preserves the flow', async ({ page }) => {
  const LIMITED = { ...EMPTY, limitedByDistance: true };
  const { matchCalls } = await open(page, { match: async (_b, i) => (i === 0 ? { json: LIMITED } : { json: RESULTS }), seenBefore: true });
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: /Widen to 50 mi/ }).click();
  await page.getByRole('button', { name: 'View results now' }).click();
  await expect(resultsHeading(page)).toBeVisible();
  expect(matchCalls.map(c => c.refineFilters.maxDistance)).toEqual([25, 50]);
});

for (const [key, s] of Object.entries(SEARCHES)) {
  test(`category ${key}: personalized copy and only real context`, async ({ page }) => {
    const { matchCalls } = await open(page, { searchState: s, match: respond(RESULTS, 60000), seenBefore: true });
    const HEAD = {
      social: 'Finding people who share your lifestyle…', professional: 'Connecting you with people who share your ambition…',
      travel: 'Finding people ready for your next adventure…', project: 'Discovering people who complement your talents…',
      event: 'Finding people to share your next experience with…', specialized: 'Discovering communities built around your passion…',
    };
    const NAME = { social: 'Social Groups', professional: 'Professional Networking', travel: 'Travel Buddies',
      project: 'Project Collaboration', event: 'Event Buddies', specialized: 'Specialized Groups' };
    await expect(page.locator('.de-status')).toHaveText(HEAD[key]);
    const chips = await page.locator('.de-context li').allTextContents();
    expect(chips[0]).toBe(NAME[key]);
    if (key === 'travel') expect(chips).toContain('Online only');
    if (key === 'event') expect(chips).toEqual(['Event Buddies', 'Long Beach', 'Within 10 mi', 'Ages 21–26, 25–32']);
    if (key === 'specialized') expect(chips).toEqual(['Specialized Groups', 'Pasadena']);
    await expect(page.getByText(/\bAI\b/)).toHaveCount(0);                     // no AI claims
    await expect(page.getByText(/\d+%/)).toHaveCount(0);                        // no percentages while searching
    expect(matchCalls.length).toBe(1);
    expect(matchCalls[0].category).toBe(key);
  });
}

test('reduced motion: no animation, results shown as soon as they arrive', async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await open(page, { match: respond(RESULTS, 800) });
  const anim = await page.locator('.de-scan').evaluate(el => getComputedStyle(el).animationName);
  expect(anim).toBe('none');
  const t0 = Date.now();
  await expect(resultsHeading(page)).toBeVisible({ timeout: 3000 });
  expect(Date.now() - t0).toBeLessThan(2000);
  await ctx.close();
});

test('accessibility: polite status region, keyboard reachable controls, no progressbar', async ({ page }) => {
  await open(page, { match: respond(RESULTS, 60000) });
  await expect(page.locator('[role="status"][aria-live="polite"]')).toHaveText('Searching for Social Groups Hives.');
  await expect(page.locator('[role="progressbar"]')).toHaveCount(0);
  await expect(page.locator('.de-root')).toHaveAttribute('aria-busy', 'true');
  const cancel = page.getByRole('button', { name: 'Cancel search' });
  for (let i = 0; i < 25 && !(await cancel.evaluate(el => el === document.activeElement)); i++) await page.keyboard.press('Tab');
  await expect(cancel).toBeFocused();
  const outline = await cancel.evaluate(el => getComputedStyle(el).outlineStyle);
  expect(outline).toBe('solid');
});

for (const width of [360, 390, 768, 1280, 1920]) {
  for (const theme of ['light', 'dark']) {
    test(`no horizontal overflow, controls visible at ${width}px ${theme}`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width, height: 860 } });
      const page = await ctx.newPage();
      await open(page, { theme, match: respond(RESULTS, 60000) });
      await page.waitForTimeout(400);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      // Element bounds too (CLAUDE.md): overflow-x: hidden on .hd-page could mask a
      // child poking out while the document check passes. Decorative drifting hexes
      // are allowed to bleed off-screen; nothing else is.
      const offenders = await page.evaluate(() => [...document.querySelectorAll('.de-stage *')]
        .filter(el => !el.closest('.de-emblem-svg, .de-bg'))
        .map(el => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0 && (r.left < -0.5 || r.right > window.innerWidth + 0.5))
        .map(({ el, r }) => `${el.className || el.tagName} ${Math.round(r.left)}..${Math.round(r.right)}`));
      expect(offenders).toEqual([]);
      await expect(page.getByRole('button', { name: 'Cancel search' })).toBeInViewport();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await ctx.close();
    });
  }
}
