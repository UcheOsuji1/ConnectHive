import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const requireClient = createRequire(new URL('../../../client/package.json', import.meta.url));
const { chromium } = requireClient('playwright');
const { expect } = requireClient('@playwright/test');

export async function verifyHiveLiveApp({ appBase, apiBase, hiveId, channelId, users, evict, verifyDenied }) {
  const browser = await chromium.launch({
    args: [
      '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
      '--auto-select-tab-capture-source-by-title=TrueHive Media Fixture',
    ],
  });
  try {
    const pages = await Promise.all(users.map(async user => {
      const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1440, height: 900 } });
      await context.route('**/socket.io/**', route => route.abort());
      await context.route('**/api/**', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: {
          userId: user.id, fullName: user.role, emailVerified: true, hasProfile: true, hasActiveHive: true,
        } } });
        const response = await fetch(apiBase + url.pathname + url.search, {
          method: request.method(), headers: { cookie: user.cookie, 'content-type': 'application/json' },
          body: request.postData() ?? undefined,
        });
        if (response.status === 204) return route.fulfill({ status: 204 });
        return route.fulfill({
          status: response.status, body: Buffer.from(await response.arrayBuffer()),
          contentType: response.headers.get('content-type') ?? 'application/json',
        });
      });
      const page = await context.newPage();
      await page.goto(appBase + '/hive/' + hiveId + '/chat/' + channelId);
      await page.getByRole('button', { name: 'Join live room' }).click();
      const panel = page.getByRole('region', { name: 'Hive Live' });
      await expect(panel.getByRole('status')).toContainText(/^connected\b/);
      await panel.getByRole('button', { name: 'Turn on microphone' }).click();
      await panel.getByRole('button', { name: 'Turn on camera' }).click();
      return { page, panel };
    }));
    for (const { page, panel } of pages) {
      await expect(panel.getByRole('status')).toContainText('2 participants');
      await page.waitForFunction(() => document.querySelector('.hl-panel video[data-local="false"]')?.videoWidth > 0 &&
        document.querySelector('.hl-panel audio')?.readyState >= 2);
    }
    const [owner, admin] = pages;
    await owner.panel.getByRole('button', { name: 'Media devices' }).click();
    const microphone = owner.panel.getByRole('combobox', { name: 'Microphone' });
    await expect(microphone).toBeEnabled();
    await microphone.selectOption({ index: 1 });
    const camera = owner.panel.getByRole('combobox', { name: 'Camera' });
    await expect(camera).toBeEnabled();
    await camera.selectOption({ index: 1 });
    await owner.panel.screenshot({ path: join(tmpdir(), 'truehive-increment5b-devices.png') });
    await owner.page.emulateMedia({ colorScheme: 'light' });
    await expect(owner.page.locator('html')).toHaveAttribute('data-theme', 'light');
    for (const width of [850, 390]) {
      await owner.page.setViewportSize({ width, height: 900 });
      await expect(owner.panel.getByRole('status')).toContainText('2 participants');
      const bounds = await owner.panel.boundingBox();
      assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width);
      await owner.panel.screenshot({ path: join(tmpdir(), 'truehive-increment5b-devices-' + width + '.png') });
    }
    await owner.page.setViewportSize({ width: 1440, height: 900 });
    await owner.page.emulateMedia({ colorScheme: 'dark' });
    await owner.panel.getByRole('button', { name: 'Media devices' }).click();
    await owner.panel.getByRole('button', { name: 'Speaker layout' }).click();
    await expect(owner.panel.getByRole('button', { name: 'Speaker layout' })).toHaveAttribute('aria-pressed', 'true');
    await owner.panel.getByRole('button', { name: 'Mute microphone' }).click();
    await expect(owner.panel.getByRole('button', { name: 'Turn on microphone' })).toBeVisible();
    await owner.panel.getByRole('button', { name: 'Turn off camera' }).click();
    await expect(owner.panel.getByRole('button', { name: 'Turn on camera' })).toBeVisible();
    await owner.panel.getByRole('button', { name: 'Turn on camera' }).click();
    if (process.env.HIVE_LIVE_TEST_SCREEN === '1') {
      const source = await owner.page.context().newPage();
      await source.setContent('<title>TrueHive Media Fixture</title><h1>Screen sharing fixture</h1>');
      await owner.page.bringToFront();
      await owner.panel.getByRole('button', { name: 'Share screen' }).click();
      await expect(owner.panel.getByRole('button', { name: 'Stop sharing' })).toBeVisible({ timeout: 8000 });
      await expect(admin.panel.getByText(/is sharing$/)).toBeVisible();
      await owner.panel.getByRole('button', { name: 'Stop sharing' }).click();
      await expect(admin.panel.getByText(/is sharing$/)).toHaveCount(0);
      await source.close();
      console.log('PASS browser tab screen sharing starts, renders to the subscriber and stops');
    }
    await owner.panel.getByRole('button', { name: 'Minimize call' }).click();
    await owner.page.getByRole('link', { name: 'Plans', exact: true }).first().click();
    await expect(owner.page).toHaveURL(/\/events$/);
    await expect(owner.panel.getByRole('status')).toContainText('2 participants');
    await owner.panel.getByRole('button', { name: 'Expand call' }).click();
    await owner.panel.screenshot({ path: join(tmpdir(), 'truehive-increment5-live.png') });
    await evict();
    await expect(admin.panel.getByRole('status')).toContainText('disconnected');
    await expect(owner.panel.getByRole('status')).toContainText('1 participants');
    assert.equal(await verifyDenied(), 403);
    await owner.panel.getByRole('button', { name: 'Leave call' }).click();
    await expect(owner.panel).toHaveCount(0);
    console.log('PASS Chat call UI, two-way synthetic media, persistent controls, membership eviction and join denial');
  } finally {
    await browser.close();
  }
}
