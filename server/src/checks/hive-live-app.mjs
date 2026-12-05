import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const requireClient = createRequire(new URL('../../../client/package.json', import.meta.url));
const { chromium } = requireClient('playwright');
const { expect } = requireClient('@playwright/test');

async function fixtureContext(browser, apiBase, user) {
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
  return context;
}

export async function verifyHiveLiveApp({ appBase, apiBase, hiveId, channelId, users, evict, verifyDenied }) {
  const browser = await chromium.launch({
    args: [
      '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
      '--auto-select-tab-capture-source-by-title=TrueHive Media Fixture',
    ],
  });
  try {
    const pages = await Promise.all(users.map(async user => {
      const context = await fixtureContext(browser, apiBase, user);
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

export async function verifyDirectCallApp({ appBase, apiBase, hiveId, conversationId, channelId, users }) {
  const browser = await chromium.launch({
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  });
  try {
    const [caller, recipient] = await Promise.all(users.map(async user => {
      const context = await fixtureContext(browser, apiBase, user);
      return context.newPage();
    }));
    await caller.goto(appBase + '/messages/' + conversationId);
    await recipient.goto(appBase + '/hive/' + hiveId + '/events');
    const incoming = recipient.getByRole('region', { name: 'Call invitation' });
    const outgoing = caller.getByRole('region', { name: 'Call invitation' });
    const media = page => page.getByRole('region', { name: 'Hive Live' });
    for (const kind of ['Video', 'Voice']) {
      await caller.getByRole('button', { name: new RegExp(kind + ' call') }).click();
      await expect(incoming.getByText('Incoming ' + kind.toLowerCase() + ' call')).toBeVisible();
      if (kind === 'Video') {
        await incoming.screenshot({ path: join(tmpdir(), 'truehive-increment5d-incoming.png') });
        await recipient.emulateMedia({ colorScheme: 'light' });
        await expect(recipient.locator('html')).toHaveAttribute('data-theme', 'light');
        for (const width of [850, 390]) {
          await recipient.setViewportSize({ width, height: 900 });
          await expect(incoming.getByRole('button', { name: 'Accept call' })).toBeVisible();
          const bounds = await incoming.boundingBox();
          assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width);
          await incoming.screenshot({ path: join(tmpdir(), 'truehive-increment5d-incoming-' + width + '.png') });
        }
        await recipient.setViewportSize({ width: 1440, height: 900 });
        await recipient.emulateMedia({ colorScheme: 'dark' });
      }
      await incoming.getByRole('button', { name: 'Accept call' }).click();
      if (kind === 'Video') {
        const status = await caller.evaluate(async path => (await fetch(path, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
        })).status, '/api/hives/' + hiveId + '/channels/' + channelId + '/live-dev-token');
        assert.equal(status, 409);
      }
      for (const page of [caller, recipient]) {
        const panel = media(page);
        await expect(panel.getByRole('status')).toContainText('2 participants');
        await expect(panel.locator('video[data-local="true"]')).toHaveCount(0);
        await panel.getByRole('button', { name: 'Turn on microphone' }).click();
        if (kind === 'Video') await panel.getByRole('button', { name: 'Turn on camera' }).click();
      }
      for (const page of [caller, recipient]) {
        await page.waitForFunction(() => document.querySelector('.hl-panel audio')?.readyState >= 2);
        if (kind === 'Video') {
          await page.waitForFunction(() => document.querySelector('.hl-panel video[data-local="false"]')?.videoWidth > 0);
        } else {
          await expect(media(page).locator('video')).toHaveCount(0);
        }
      }
      if (kind === 'Video') {
        const secondTab = await caller.context().newPage();
        await secondTab.goto(appBase + '/messages/' + conversationId);
        await expect(secondTab.getByRole('region', { name: 'Active call' })).toBeVisible();
        await expect(media(secondTab)).toHaveCount(0);
        await secondTab.close();
        await media(recipient).getByRole('button', { name: 'Minimize call' }).click();
        await recipient.getByRole('link', { name: 'Members', exact: true }).first().click();
        await expect(recipient).toHaveURL(/\/members$/);
        await expect(media(recipient).getByRole('status')).toContainText('2 participants');
        await media(recipient).getByRole('button', { name: 'Expand call' }).click();
        await media(recipient).screenshot({ path: join(tmpdir(), 'truehive-increment5d-video.png') });
      }
      await media(caller).getByRole('button', { name: 'Leave call' }).click();
      await expect(media(caller)).toHaveCount(0);
      await expect(media(recipient)).toHaveCount(0);
    }
    await caller.getByRole('button', { name: /Voice call/ }).click();
    await incoming.getByRole('button', { name: 'Decline call' }).click();
    await expect(outgoing.getByRole('status')).toContainText('Declined');
    await caller.getByRole('button', { name: /Video call/ }).click();
    await expect(incoming.getByRole('button', { name: 'Accept call' })).toBeVisible();
    await outgoing.getByRole('button', { name: 'Cancel call' }).click();
    await expect(incoming.getByRole('button', { name: 'Accept call' })).toHaveCount(0);
    await expect(incoming.getByRole('status')).toContainText('Canceled');
    console.log('PASS direct Chat invitations, two-way synthetic voice/video, navigation, decline, cancel and leave');
    await incoming.getByRole('button', { name: 'Dismiss', exact: true }).click();
    await caller.goto(appBase + '/hive/' + hiveId + '/chat/' + channelId);
    await caller.getByRole('button', { name: 'Join live room' }).click();
    const group = media(caller);
    await expect(group.getByRole('status')).toContainText(/^connected/);
    await group.getByRole('button', { name: 'Invite to group call' }).click();
    await group.getByLabel('Member to invite').selectOption(conversationId);
    await group.getByRole('button', { name: 'Send invitation' }).click();
    await expect(incoming.getByText('Incoming group voice call')).toBeVisible();
    await incoming.getByRole('button', { name: 'Accept call' }).click();
    await expect(group.getByRole('status')).toContainText('2 participants');
    await expect(media(recipient).getByRole('status')).toContainText('2 participants');
    await group.getByRole('button', { name: 'Turn on microphone' }).click();
    await recipient.waitForFunction(() => document.querySelector('.hl-panel audio')?.readyState >= 2);
    await media(recipient).getByRole('button', { name: 'Leave call' }).click();
    await expect(group.getByRole('status')).toContainText('1 participants');
    await group.getByRole('button', { name: 'Leave call' }).click();
    console.log('PASS group invitation admits the member to the existing LiveKit conversation room');
  } finally { await browser.close(); }
}
