// node client/src/checks/onboarding-browser.mjs
//
// Prompt 110 — app onboarding v2, screens 01-03. Fully mocked API (no
// backend needed): the Vite dev server is the only thing this script
// talks to over HTTP, and every /api/** call is intercepted by Playwright.
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = process.env.ONB_BASE_URL ?? 'http://127.0.0.1:5199';
const directory = process.env.ONB_SCREENSHOTS ?? join(tmpdir(), 'truehive-onboarding-review');
await mkdir(directory, { recursive: true });

const baseUser = {
  userId: 'onb-fixture', fullName: null, hasProfile: false, hasActiveHive: false,
  hasGoogle: false, emailVerified: true, email: 'onb@example.invalid', createdAt: '2026-06-15T12:00:00Z',
  memberId: 'TH-2026-09001', isPlus: false, accountStatus: 'active', accessStatus: 'active',
  youreInPending: false, appOnboardingV2: true, pendingHiveInvite: null, isSiteAdmin: false,
};

function journeyState({ currentScreen = 'welcome', purposes = [], responses = {} } = {}) {
  return { journeyId: 'journey-fixture', version: 'v1', status: 'active', currentScreen, purposes, responses };
}

async function mockApi(context, { youreInPending = false, resumed = false, hasProfile = false, flagOn = true, youreInReason = null } = {}) {
  let journey = journeyState({ currentScreen: resumed ? 'purpose' : 'welcome' });
  await context.route('**/socket.io/**', route => route.abort());
  await context.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    let response = {};
    let status = 200;
    if (path === '/api/auth/me') {
      response = { user: { ...baseUser, youreInPending, appOnboardingV2: flagOn, hasProfile } };
    } else if (path === '/api/config' || path === '/api/site-status') {
      response = {};
    } else if (path === '/api/waitlist/youre-in') {
      response = youreInReason
        ? { reason: youreInReason, groupCount: 42, letInAt: new Date().toISOString(), firstName: 'Jordan' }
        : {};
    } else if (path === '/api/waitlist/youre-in/seen') {
      response = { saved: true };
    } else if (path === '/api/app-onboarding') {
      response = { ...journey, resumed };
    } else if (path === '/api/app-onboarding/state' && method === 'PUT') {
      const body = request.postDataJSON();
      journey = { ...journey, ...(body.currentScreen ? { currentScreen: body.currentScreen } : {}), ...(body.purposes ? { purposes: body.purposes } : {}) };
      response = journey;
    } else if (path === '/api/app-onboarding/answers/L1' && method === 'PUT') {
      const body = request.postDataJSON();
      journey.responses = { ...journey.responses, L1: { answer: body.skipped ? null : body.answer, skipped: !!body.skipped } };
      response = { questionId: 'L1', answer: body.skipped ? null : body.answer, skipped: !!body.skipped };
    } else if (path === '/api/app-onboarding/complete-handoff' && method === 'POST') {
      response = { next: '/profile-setup?from=onboarding' };
    } else if (path === '/api/app-onboarding/prefill') {
      response = { purposes: [] };
    } else if (path === '/api/notifications' || path === '/api/notifications/unread-count') {
      response = { notifications: [], count: 0 };
    } else {
      status = 200;
    }
    return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(response) });
  });
}

const browser = await chromium.launch();
let shot = 0;
// A settled screenshot, not a mid-fade one: .onb-screen's 0.4s entrance
// animation (and, for welcome, the 1.5s/1.8s CTA fade — covered separately
// by the longer waits already added at those call sites) needs to finish
// before a screenshot is representative rather than a half-opacity capture.
async function screenshot(page, name) { shot++; await page.waitForTimeout(500); await page.screenshot({ path: join(directory, `${name}.png`) }); }

try {
  // ── 01 Welcome — two eyebrow variants, with/without reason line ───────
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
    const page = await context.newPage();
    await mockApi(context, { youreInPending: true, youreInReason: null });
    await page.goto(`${base}/onboarding`);
    await page.getByText('Begin your journey').waitFor();
    await page.waitForTimeout(2000);
    await screenshot(page, 'desktop-light-01-welcome-youre-off-waitlist-no-reason');
    await context.close();
  }
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
    const page = await context.newPage();
    await mockApi(context, { youreInPending: true, youreInReason: 'group' });
    await page.goto(`${base}/onboarding`);
    await page.getByText(/one of 42 people/).waitFor();
    await page.waitForTimeout(2000);
    await screenshot(page, 'desktop-light-01-welcome-with-reason-line');
    await context.close();
  }

  // ── 02 Purpose, desktop — nothing / Friends+Career / exploring ────────
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
    const page = await context.newPage();
    await mockApi(context, { youreInPending: true });
    await page.goto(`${base}/onboarding`);
    await page.getByText('Begin your journey').click();
    await page.getByText('What would you like more of in your life?').waitFor();
    await screenshot(page, 'desktop-light-02-purpose-none-selected-disabled');

    await page.getByText('Meaningful friendships').click();
    await page.getByText('Career opportunities').click();
    await screenshot(page, 'desktop-light-02-purpose-friends-career-selected');

    await page.getByText("I'm just exploring").click();
    await screenshot(page, 'desktop-light-02-purpose-just-exploring');
    // explore clears the two picks; re-pick for the rest of the walk-through
    await page.getByText("I'm just exploring").click();
    await page.getByText('Meaningful friendships').click();
    await page.getByText('Career opportunities').click();

    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByText('What chapter of life are you in right now?').waitFor();
    await screenshot(page, 'desktop-light-03-life-chapter-none-selected');

    await page.getByText('Recently graduated').click();
    await screenshot(page, 'desktop-light-03-life-chapter-recently-graduated');

    // Back from 03 -> 02 keeps the selections
    await page.getByLabel('Back').click();
    await page.getByText('What would you like more of in your life?').waitFor();
    const friendsPressed = await page.getByText('Meaningful friendships').locator('xpath=ancestor::button').getAttribute('aria-pressed');
    console.log(`CHECK back-from-03-keeps-selections aria-pressed="${friendsPressed}" (expect true)`);
    await screenshot(page, 'desktop-light-02-purpose-after-back-from-03-selections-kept');

    await context.close();
  }

  // ── Mobile, 390x844 ────────────────────────────────────────────────────
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
    const page = await context.newPage();
    await mockApi(context, { youreInPending: true });
    await page.goto(`${base}/onboarding`);
    await page.waitForTimeout(2000);
    await screenshot(page, 'mobile-light-01-welcome');
    await page.getByText('Begin your journey').click();
    await page.getByText('What would you like more of in your life?').waitFor();
    await screenshot(page, 'mobile-light-02-purpose-none-selected');
    const hScroll = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const overflowEl = await page.evaluate(() => {
      const all = document.querySelectorAll('.onb-shell *');
      for (const el of all) if (el.getBoundingClientRect().right > window.innerWidth + 1) return el.className;
      return null;
    });
    console.log(`CHECK mobile-02-no-overflow scrollWidth-clientWidth=${hScroll} offendingElement=${overflowEl}`);
    await context.close();
  }

  // ── Dark theme, desktop + mobile ──────────────────────────────────────
  for (const [tag, viewport] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
    const context = await browser.newContext({ viewport, colorScheme: 'dark' });
    const page = await context.newPage();
    await mockApi(context, { youreInPending: true });
    await page.addInitScript(() => { try { localStorage.setItem('truehive-theme', 'dark'); } catch {} });
    await page.goto(`${base}/onboarding`);
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await page.waitForTimeout(2000);
    await screenshot(page, `${tag}-dark-01-welcome`);
    await page.getByText('Begin your journey').click();
    await page.getByText('What would you like more of in your life?').waitFor();
    await screenshot(page, `${tag}-dark-02-purpose`);
    await context.close();
  }

  // ── Resume line ─────────────────────────────────────────────────────────
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
    const page = await context.newPage();
    await mockApi(context, { youreInPending: false, resumed: true });
    await page.goto(`${base}/onboarding`);
    await page.getByText('Welcome back. Picking up where you left off.').waitFor();
    await page.waitForTimeout(2000);
    await screenshot(page, 'desktop-light-resume-banner');
    await context.close();
  }

  // ── Reduced motion: nothing animates ────────────────────────────────────
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce' });
    const page = await context.newPage();
    await mockApi(context, { youreInPending: true });
    await page.goto(`${base}/onboarding`);
    await page.getByText('Begin your journey').waitFor();
    const anims = await page.evaluate(() => document.getAnimations().length);
    console.log(`CHECK reduced-motion-no-animations activeAnimations=${anims} (expect 0)`);
    await screenshot(page, 'desktop-light-reduced-motion-welcome');
    await context.close();
  }

  // ── Existing user, profile already set, flag OFF: no redirect to /onboarding ──
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' });
    const page = await context.newPage();
    await mockApi(context, { youreInPending: false, hasProfile: true, flagOn: false });
    await page.goto(`${base}/find-your-hive`);
    await page.waitForLoadState('networkidle');
    const url = new URL(page.url());
    console.log(`CHECK flag-off-existing-user-no-redirect path=${url.pathname} (expect /find-your-hive, not /onboarding)`);
    await screenshot(page, 'desktop-light-flag-off-existing-user-unaffected');
    await context.close();
  }

  console.log(`\n${shot} screenshots written to ${directory}`);
} finally {
  await browser.close();
}
