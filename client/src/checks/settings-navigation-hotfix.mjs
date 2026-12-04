import { chromium } from 'playwright';
import { expect } from '@playwright/test';
import { join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { settingsCategories } from '../components/settings/settingsCatalog.js';

const base = process.env.SETTINGS_HOTFIX_URL ?? 'http://127.0.0.1:5188';
const baseline = process.env.SETTINGS_HOTFIX_BASELINE;
const output = join(tmpdir(), 'truehive-settings-hotfix');
await mkdir(output, { recursive: true });
const browser = await chromium.launch();

async function fixture(width, theme) {
  const context = await browser.newContext({ viewport: { width, height: 950 }, reducedMotion: 'reduce', colorScheme: theme });
  await context.addInitScript(mode => localStorage.setItem('truehive-theme', mode), theme);
  let state = 'ending';
  let signedIn = Boolean(baseline);
  const requests = [];
  const end = '2090-02-01T12:00:00Z';
  const account = {
    userId: 'fixture', fullName: 'Jordan Morgan', email: 'jordan@example.invalid', emailVerified: true,
    hasProfile: true, hasActiveHive: true, isPlus: true, memberId: 'TH-2026-01234',
  };
  await context.route('**/socket.io/**', route => route.abort());
  await context.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    requests.push(path);
    const plus = ['active', 'ending', 'trial', 'failed', 'creator'].includes(state);
    let response = {};
    if (path === '/api/auth/login') { signedIn = true; response = { user: account }; }
    if (path === '/api/auth/me') {
      if (!signedIn) return route.fulfill({ status: 401, json: { error: 'Not authenticated' } });
      response = { user: { ...account, isPlus: plus } };
    }
    if (path === '/api/billing/plan') response = {
      plan: plus ? 'plus' : 'free', prices: { month: 799, year: 6999 },
      limits: { ownedHives: { used: 1, limit: 3 }, freeHiveJoins: { used: 2, limit: plus ? null : 3 } },
    };
    if (path === '/api/billing/summary') {
      const plusSub = { id: 'plus', kind: 'plus', status: state === 'expired' ? 'expired' : state === 'trial' ? 'trialing' : state === 'failed' ? 'past_due' : 'active',
        interval: 'month', price_cents: 799, paid_through: end, access_until: end,
        hasCustomer: true, cancel_at_period_end: ['ending', 'trial', 'expired'].includes(state), access_revoked: state === 'expired' };
      const subscriptions = plus || state === 'expired' ? [plusSub] : [];
      if (state === 'paid') subscriptions.push({ id: 'paid', kind: 'hive', hive_id: 'fixture-hive', hive_name: 'Sunday Workshop',
        status: 'active', interval: 'month', price_cents: 1200, paid_through: end, access_until: end });
      response = { plus, subscriptions, purchasesEnabled: true, invoices: state === 'expired' ? [{ stripe_invoice_id: 'inv', subscription_id: 'plus', created_at: end, amount_paid_cents: 799 }] : [],
        refunds: [], refundRequests: [], ownedHives: [], connection: state === 'creator' ? { status: 'connected' } : null };
    }
    if (path.endsWith('/portal')) return route.fulfill({ status: 409, json: { error: 'Fixture portal unavailable' } });
    if (path === '/api/account/security') response = {
      email: account.email, email_verified: true, has_password: true, has_google: true, mfa_available: true,
      mfa_enabled: true, session_count: 2, tracked: true, recent: true,
    };
    if (path === '/api/account/sessions') response = { sessions: [] };
    if (path === '/api/account/security/activity') response = { events: [] };
    if (path === '/api/account/deletion-check') response = { canDelete: true, blockers: [], soloOwnedHives: [], reauthRequired: 'password' };
    if (path === '/api/users/profile') response = { profile: { full_name: account.fullName, max_distance_miles: 25 } };
    if (path === '/api/account/email-prefs') response = { prefs: { emailJoins: true, emailDigest: true, emailNews: false } };
    if (path === '/api/blocks') response = { blocked: [] };
    if (path === '/api/notifications') response = { notifications: [], unreadCount: 0 };
    await route.fulfill({ json: response });
  });
  return { context, page: await context.newPage(), requests, state: value => { state = value; } };
}

async function capture(page, filename) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(output, filename + '.png'), fullPage: true });
}

async function desktopAction(page, label) {
  await page.getByRole('navigation', { name: 'Main navigation' }).locator('.nav-user-btn').click();
  await page.getByRole('menuitem', { name: label, exact: true }).click();
}

async function menuAction(page, label, mobile) {
  if (!mobile) return desktopAction(page, label);
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('dialog', { name: 'Mobile navigation' }).getByRole('link', { name: label, exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Mobile navigation' })).toBeHidden();
}

async function readable(locator, minimum = 4.5) {
  const contrast = await locator.evaluate(element => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d');
    const draw = color => { context.fillStyle = color; context.fillRect(0, 0, 1, 1); };
    draw('#fff');
    const layers = [];
    for (let node = element; node; node = node.parentElement) layers.unshift(getComputedStyle(node).backgroundColor);
    for (const layer of layers) draw(layer);
    const luminance = () => {
      const [r, g, b] = Array.from(context.getImageData(0, 0, 1, 1).data).map(channel => {
        const srgb = channel / 255;
        return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
      });
      return r * 0.2126 + g * 0.7152 + b * 0.0722;
    };
    const background = luminance();
    draw(getComputedStyle(element).color);
    const foreground = luminance();
    return (Math.max(background, foreground) + 0.05) / (Math.min(background, foreground) + 0.05);
  });
  expect(contrast, await locator.innerText()).toBeGreaterThanOrEqual(minimum);
}

try {
  if (baseline) {
    const { context, page } = await fixture(1440, 'dark');
    await page.goto(base + '/profile');
    await desktopAction(page, 'Settings');
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole('heading', { name: baseline === 'production' ? 'Account & Settings' : 'Account & Profile' })).toBeVisible();
    await capture(page, 'before-' + baseline + '-settings');
    await page.goto(base + '/profile');
    await desktopAction(page, 'Billing & subscriptions');
    await expect(page.getByRole('button', { name: 'Keep Plus' })).toBeVisible();
    await capture(page, 'before-' + baseline + '-billing');
    await context.close();
  } else {
    for (const [size, width] of [['desktop', 1440], ['tablet', 900], ['mobile', 390]]) {
      for (const mode of ['light', 'dark']) {
        const { context, page, requests, state } = await fixture(width, mode);
        const mobile = size === 'mobile';
        await page.goto(base + '/login?next=/home');
        await page.getByLabel('Email Address').fill('jordan@example.invalid');
        await page.getByLabel('Password', { exact: true }).fill('synthetic-password');
        await page.getByRole('button', { name: 'Sign In to TrueHive' }).click();
        await expect(page).toHaveURL(/\/home$/);
        await menuAction(page, 'Settings', mobile);
        await expect(page).toHaveURL(/\/settings$/);
        const categories = page.getByRole('navigation', { name: 'Settings categories' });
        await expect(categories.getByRole('link')).toHaveCount(11);
        if (!mobile) await expect(page.getByRole('heading', { name: 'Account & Profile' })).toBeVisible();
        await capture(page, `after-${size}-${mode}-settings`);

        await categories.getByRole('link', { name: 'Payments & Billing' }).click();
        await expect(page.getByRole('heading', { name: 'Payments & Billing', exact: true })).toBeVisible();
        if (mobile) {
          await expect(categories).toBeHidden();
          await page.getByRole('link', { name: 'All settings' }).click();
          await expect(categories.getByRole('link')).toHaveCount(11);
        } else {
          await expect(categories.getByRole('link', { name: 'Payments & Billing' })).toHaveAttribute('aria-current', 'page');
        }
        await page.goto(base + '/home');
        await menuAction(page, 'Billing & subscriptions', mobile);
        await expect(page).toHaveURL(/\/settings\/billing$/);
        const notice = page.locator('.setbill-state-card');
        const keepPlus = notice.getByRole('button', { name: 'Keep Plus' });
        await expect(keepPlus).toBeVisible();
        for (const locator of [
          page.getByRole('heading', { name: 'Payments & Billing', exact: true }),
          notice.locator('p'), keepPlus, notice.locator('.setbill-state-pill'),
          page.getByRole('tab', { name: 'My subscriptions' }), page.getByRole('tab', { name: 'Owner earnings' }),
        ]) await readable(locator);
        if (!mobile) await readable(categories.getByRole('link', { name: 'Payments & Billing' }));
        if (mode === 'dark') {
          const surface = await notice.evaluate(element => getComputedStyle(element).backgroundColor);
          expect(surface).toBe('rgb(28, 26, 24)');
        }
        await capture(page, `after-${size}-${mode}-billing`);
        await keepPlus.click();
        await expect(page.getByRole('alert')).toContainText('Fixture portal unavailable');
        expect(requests).toContain('/api/billing/subscriptions/plus/portal');

        if (mobile) await page.getByRole('link', { name: 'All settings' }).click();
        await categories.getByRole('link', { name: 'Sign-In & Security' }).click();
        await expect(page.getByRole('heading', { name: 'Account protection' })).toBeVisible();
        for (const name of [/Change password/, /Email addresses/, /Two-factor authentication & recovery codes/, /Connected sign-in methods/, /Where you’re signed in/, /Recent security activity/]) {
          await expect(page.getByRole('link', { name })).toBeVisible();
        }
        await expect(page.getByText('Coming soon', { exact: false })).toHaveCount(0);
        await page.goBack();
        await expect(page).toHaveURL(mobile ? /\/settings$/ : /\/settings\/billing$/);
        await page.goForward();
        await page.reload();
        await expect(page.getByRole('heading', { name: 'Account protection' })).toBeVisible();
        await capture(page, `after-${size}-${mode}-security`);
        if (size === 'desktop') {
          for (const [route, category] of Object.entries(settingsCategories)) {
            await page.goto(base + '/settings/' + route);
            await expect(page.getByRole('heading', { name: category.title, exact: true })).toBeVisible();
          }
          for (const [url, expected] of [
            ['/settings#account', /\/settings\/account$/],
            ['/settings#privacy', /\/settings\/privacy$/],
            ['/settings#notifications', /\/settings\/notifications$/],
            ['/settings#billing', /\/settings\/billing$/],
            ['/settings?billing=canceled&return=fixture', /\/settings\/billing\?billing=canceled&return=fixture$/],
            ['/settings/unknown?billing=activating', /\/settings\/billing\?billing=activating$/],
            ['/settings?confirmDelete=1', /\/settings\/account-management$/],
          ]) {
            await page.goto(base + url);
            await expect(page).toHaveURL(expected);
          }
          await expect(page.getByLabel('Current password')).toBeVisible();
          await page.goto(base + '/settings/security?view=email#verify-email-change=' + 'a'.repeat(64));
          await expect(page.getByRole('button', { name: 'Confirm new email address' })).toBeVisible();
          for (const [subscription, label] of [
            ['free', 'Free'], ['active', 'Manage'], ['trial', 'Keep Plus'], ['failed', 'Update card'],
            ['expired', 'Free'], ['paid', 'Sunday Workshop'], ['creator', 'Owner earnings'],
          ]) {
            state(subscription);
            await page.goto(base + '/settings/billing');
            if (subscription === 'creator') {
              await page.getByRole('tab', { name: label }).click();
              await expect(page.getByText('Your Stripe connection')).toBeVisible();
              await readable(page.getByText('Your Stripe connection'));
            } else if (['free', 'expired', 'paid'].includes(subscription)) {
              await expect(page.getByRole('heading', { name: label, exact: true })).toBeVisible();
              await expect(page.getByRole('button', { name: 'Keep Plus', exact: true })).toHaveCount(0);
              if (subscription === 'paid') {
                await page.getByRole('button', { name: 'Request a refund' }).click();
                const dialog = page.getByRole('dialog', { name: /Request a refund/ });
                await expect(dialog).toBeVisible();
                await readable(dialog.getByLabel('Reason for your request'));
                await capture(page, `after-${mode}-refund-dialog`);
              }
            } else {
              const action = page.locator('.setbill-state-card').getByRole('button', { name: label, exact: true });
              await expect(action).toBeVisible();
              await readable(action);
            }
          }
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await context.close();
        console.log(`PASS ${size} ${mode} profile navigation, unified settings, billing contrast and security`);
      }
    }
  }
} finally {
  await browser.close();
}
