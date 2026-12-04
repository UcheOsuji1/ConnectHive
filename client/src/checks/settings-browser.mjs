import { chromium } from 'playwright';
import { expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { settingsCategories } from '../components/settings/settingsCatalog.js';

const base = process.env.SETTINGS_BASE_URL ?? 'http://127.0.0.1:5188';
const directory = process.env.SETTINGS_SCREENSHOTS ?? join(tmpdir(), 'truehive-settings-review');
const fixtureUser = {
  userId: 'settings-fixture', fullName: 'Jordan Morgan', hasProfile: true, hasActiveHive: true,
  hasGoogle: true, emailVerified: true, email: 'jordan@example.invalid', createdAt: '2026-06-15T12:00:00Z',
  memberId: 'TH-2026-02384', isPlus: true, accountStatus: 'active',
};
const fixturePlan = {
  plan: 'plus', prices: { month: 799, year: 6999 },
  limits: { ownedHives: { used: 1, limit: 3 }, freeHiveJoins: { used: 2, limit: null } },
};
const fixtureBilling = {
  plus: true, purchasesEnabled: true, ownedHives: [], invoices: [], refunds: [], refundRequests: [],
  subscriptions: [{ id: 'plus-fixture', kind: 'plus', status: 'active', interval: 'month',
    price_cents: 799, paid_through: '2027-01-02T12:00:00Z', hasCustomer: true }],
};

await mkdir(directory, { recursive: true });
const browser = await chromium.launch();
try {
  for (const [size, width] of [['desktop', 1440], ['tablet', 820], ['mobile', 390]]) {
    const context = await browser.newContext({ viewport: { width, height: 950 }, colorScheme: 'light', reducedMotion: 'reduce' });
    let emailPrefs = { emailJoins: true, emailDigest: true, emailNews: false };
    let radius = 25;
    let handles = { venmo_handle: 'jordan', cashapp_handle: '', paypal_handle: '' };
    let blocked = [{ user_id: 'blocked-fixture', full_name: 'Casey Rivera' }];
    let failPreference = false;
    let signedIn = true;
    const errors = [];
    await context.route('**/socket.io/**', route => route.abort());
    await context.route('**/api/**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const method = request.method();
      let response = {};
      if (path === '/api/auth/me') {
        if (!signedIn) return route.fulfill({ status: 401, json: { error: 'Authentication required' } });
        response = { user: fixtureUser };
      }
      if (path === '/api/billing/plan') response = fixturePlan;
      if (path === '/api/billing/summary') response = fixtureBilling;
      if (path === '/api/account/security') response = {
        email: fixtureUser.email, email_verified: true, has_password: true, has_google: true,
        session_count: 1, tracked: true, mfa_available: true, mfa_enabled: false,
      };
      if (path === '/api/users/profile') {
        if (method === 'PUT') {
          const { venmoHandle, cashappHandle, paypalHandle } = request.postDataJSON();
          handles = { venmo_handle: venmoHandle, cashapp_handle: cashappHandle, paypal_handle: paypalHandle };
        }
        response = { profile: { full_name: fixtureUser.fullName, max_distance_miles: radius, ...handles } };
      }
      if (path === '/api/users/max-distance') {
        radius = request.postDataJSON().maxDistanceMiles;
        response = { max_distance_miles: radius };
      }
      if (path === '/api/account/email-prefs') {
        if (method === 'PATCH') {
          if (failPreference) return route.fulfill({ status: 500, json: { error: 'Fixture save failure' } });
          emailPrefs = { ...emailPrefs, ...request.postDataJSON() };
        }
        response = { prefs: emailPrefs };
      }
      if (path === '/api/blocks') response = { blocked };
      if (path === '/api/blocks/blocked-fixture' && method === 'DELETE') { blocked = []; response = { blocked: false }; }
      if (path === '/api/account/deletion-check') response = {
        canDelete: false, blockers: [{ hive_id: 'owned-fixture', hive_name: 'The Sunday Workshop', other_members: 2 }],
        billingMessage: 'Resolve outstanding paid memberships before deleting your account.',
      };
      if (path === '/api/notifications') response = { notifications: [], unreadCount: 0 };
      await route.fulfill({ json: response });
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));

    await page.goto(base + '/settings');
    const categories = page.getByRole('navigation', { name: 'Settings categories' });
    await expect(categories.getByRole('link')).toHaveCount(11);
    if (size === 'mobile') {
      await expect(page.getByRole('heading', { name: 'Account & Profile' })).toBeHidden();
      await page.screenshot({ path: join(directory, 'mobile-light-settings-index.png'), fullPage: true });
    } else {
      await expect(page.getByRole('heading', { name: 'Account & Profile' })).toBeVisible();
    }

    for (const theme of ['light', 'dark']) {
      await page.goto(base + '/settings/appearance');
      await page.getByRole('radio', { name: new RegExp("^" + theme + "$", "i") }).check();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      for (const [key, settings] of Object.entries(settingsCategories)) {
        await page.goto(base + '/settings/' + key);
        await expect(page.getByRole('heading', { name: settings.title, exact: true })).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        if (key === 'billing') {
          await expect(page.getByRole('heading', { name: 'TrueHive Plus' })).toBeVisible();
          await expect(page.getByRole('tab', { name: 'My subscriptions' })).toBeVisible();
          await expect(page.getByLabel('Venmo')).toHaveValue('jordan');
        }
        if (key === 'privacy') await expect(page.getByText('Casey Rivera')).toBeVisible();
        if (key === 'notifications') await expect(page.getByRole('switch', { name: 'Activity digest' })).toBeVisible();
        if (key === 'discovery') await expect(page.getByLabel('Distance in miles')).toHaveValue('25');
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
        expect(overflow, key + ' at ' + width + 'px').toBe(false);
        await page.evaluate(() => document.fonts.ready);
        if (size === 'desktop' || ['account', 'billing', 'appearance'].includes(key)) {
          await page.screenshot({ path: join(directory, [size, theme, key].join('-') + '.png'), fullPage: true });
        }
      }
    }

    await page.goto(base + '/settings');
    const search = page.getByRole('searchbox', { name: 'Search settings' });
    await search.fill('location');
    await expect(page.getByRole('link', { name: /Profile location.*Hive & Discovery/ })).toBeVisible();
    await search.fill('password');
    await page.getByRole('link', { name: /Change password.*Sign-In & Security/ }).click();
    await expect(page).toHaveURL(/settings\/security#password$/);
    await expect(page.locator('#password')).toBeFocused();
    await page.goBack();
    await expect(search).toBeVisible();
    await page.goForward();
    await expect(page.getByRole('heading', { name: 'Sign-In & Security' })).toBeVisible();

    await page.goto(base + '/settings#notifications');
    await expect(page).toHaveURL(/settings\/notifications$/);
    const digest = page.getByRole('switch', { name: 'Activity digest' });
    await digest.click();
    await expect(digest).toHaveAttribute('aria-checked', 'false');
    await page.reload();
    await expect(digest).toHaveAttribute('aria-checked', 'false');
    failPreference = true;
    await digest.click();
    await expect(page.getByRole('alert')).toContainText('Could not save');
    await expect(digest).toHaveAttribute('aria-checked', 'false');

    await page.goto(base + '/settings/discovery');
    const distance = page.getByLabel('Distance in miles');
    await distance.fill('42');
    await page.getByRole('button', { name: 'Save radius' }).click();
    await expect(page.getByText('Discovery radius saved.')).toBeVisible();
    await page.reload();
    await expect(distance).toHaveValue('42');

    await page.goto(base + '/settings/privacy');
    await page.getByRole('button', { name: 'Unblock' }).click();
    await expect(page.getByText("You haven't blocked anyone.")).toBeVisible();
    await page.reload();
    await expect(page.getByText("You haven't blocked anyone.")).toBeVisible();

    await page.goto(base + '/settings?billing=canceled');
    await expect(page).toHaveURL(/settings\/billing\?billing=canceled$/);
    await expect(page.getByText('Checkout canceled.', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel Plus' }).click();
    const cancelDialog = page.getByRole('dialog', { name: 'Cancel TrueHive Plus?' });
    await expect(cancelDialog).toBeVisible();
    await cancelDialog.getByRole('button', { name: 'Keep membership' }).click();
    await expect(cancelDialog).toBeHidden();
    await page.getByLabel('Venmo').fill('new-handle');
    await page.getByRole('button', { name: 'Save payment handles' }).click();
    await expect(page.getByText('Saved.', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Venmo')).toHaveValue('new-handle');

    await page.goto(base + '/settings?confirmDelete=1');
    await expect(page).toHaveURL(/settings\/account-management$/);
    await expect(page.getByText(/The Sunday Workshop/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Delete My Account' })).toHaveCount(0);

    signedIn = false;
    await page.goto(base + '/settings/privacy');
    await expect(page).toHaveURL(/\/login(?:\?|$)/);
    expect(errors).toEqual([]);
    await context.close();
    console.log('PASS ' + size + ' category routes, themes, search, navigation, preference saves and account guards');
  }
  console.log('Screenshots written to ' + directory);
} finally {
  await browser.close();
}
