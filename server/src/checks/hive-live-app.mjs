import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const requireClient = createRequire(new URL('../../../client/package.json', import.meta.url));
const { chromium } = requireClient('playwright');
const { expect } = requireClient('@playwright/test');

export async function fixtureContext(browser, apiBase, user) {
  const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1440, height: 900 } });
  await context.route('**/socket.io/**', route => route.abort());
  await context.route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: {
      userId: user.id, fullName: user.role, emailVerified: true, hasProfile: true, hasActiveHive: true,
    } } });
    const headers = { cookie: user.cookie, 'content-type': request.headers()['content-type'] ?? 'application/json' };
    if (request.headers().range) headers.Range = request.headers().range;
    const response = await fetch(apiBase + url.pathname + url.search, {
      method: request.method(), headers,
      body: request.postDataBuffer() ?? undefined,
    });
    if (response.status === 204) return route.fulfill({ status: 204 });
    return route.fulfill({
      status: response.status, body: Buffer.from(await response.arrayBuffer()),
      contentType: response.headers.get('content-type') ?? 'application/json',
      headers: Object.fromEntries(['accept-ranges', 'content-range'].flatMap(name =>
        response.headers.has(name) ? [[name, response.headers.get(name)]] : [])),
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
    await expect(owner.panel.getByRole('status')).toContainText('1 participant');
    assert.equal(await verifyDenied(), 403);
    await owner.panel.getByRole('button', { name: 'Leave call' }).click();
    await expect(owner.panel).toHaveCount(0);
    console.log('PASS Chat call UI, two-way synthetic media, persistent controls, membership eviction and join denial');
  } finally {
    await browser.close();
  }
}

export async function verifyDirectCallApp({ appBase, apiBase, hiveId, conversationId, channelId, users, checkHosted }) {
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
    const profile = caller.waitForResponse(response => response.url().endsWith('/api/users/' + users[1].id + '/profile'));
    await caller.goto(appBase + '/profile/' + users[1].id);
    const profileResponse = await profile;
    assert.equal(profileResponse.status(), 200);
    assert.equal((await profileResponse.json()).shares_active_hive, true);
    const profileCall = caller.getByRole('button', { name: 'Voice call', exact: true });
    await expect(profileCall).toBeVisible();
    await profileCall.click();
    await incoming.getByRole('button', { name: 'Decline call' }).click();
    await expect(outgoing.getByRole('status')).toContainText('Declined');
    await caller.goto(appBase + '/hive/' + hiveId + '/members');
    const memberCard = caller.locator('.hmv2-member-card').filter({ hasText: 'Fixture Member' });
    await memberCard.getByRole('button', { name: 'Member actions' }).press('Enter');
    await memberCard.getByRole('button', { name: /^Video call/ }).click();
    console.log('PASS authenticated call initiation from the member profile and Members action menu');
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
    const commands = await checkHosted();
    const actions = group.locator('details').filter({ hasText: 'Actions for Fixture Member' });
    await actions.locator('summary').press('Enter');
    await group.screenshot({ path: join(tmpdir(), 'truehive-5f2-host-transfer.png') });
    caller.once('dialog', dialog => dialog.accept());
    await actions.getByRole('button', { name: 'Transfer host' }).click();
    await expect(group.getByRole('button', { name: 'End call for everyone' })).toHaveCount(0);
    const memberPanel = media(recipient);
    await expect(memberPanel.getByRole('button', { name: 'End call for everyone' })).toBeVisible();
    try {
      await commands.beforeEnd();
      recipient.once('dialog', dialog => dialog.accept());
      await memberPanel.getByRole('button', { name: 'End call for everyone' }).click();
      await commands.verifyEnd();
    } finally { commands.restoreProvider(); }
    await expect(group.getByRole('status')).toContainText('disconnected');
    await group.getByRole('button', { name: 'Leave call' }).click();
    console.log('PASS group invitation, host transfer, end for everyone and durable generation cleanup');
  } finally { await browser.close(); }
}

export async function verifyDedicatedLiveRooms({ appBase, apiBase, hiveId, users, verifyVoice, revokeVideo, verifyModeration, verifyRemoved, privateImageFixture }) {
  const browser = await chromium.launch({ args: [
    '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
    '--auto-select-tab-capture-source-by-title=TrueHive Media Fixture',
  ] });
  const base = appBase + '/hive/' + hiveId;
  const open = async user => {
    const context = await fixtureContext(browser, apiBase, user);
    await context.addInitScript(() => {
      const media = navigator.mediaDevices;
      const capture = media.getUserMedia.bind(media);
      media.getUserMedia = constraints => capture(constraints.audio ? {
        ...constraints,
        audio: { ...constraints.audio, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      } : constraints);
    });
    return context.newPage();
  };
  const visiblePanel = page => page.getByRole('region', { name: 'Hive Live', exact: true });
  const preview = page => page.getByRole('region', { name: 'Live room preview' });
  const joinConversation = async page => {
    await preview(page).getByRole('button', { name: 'Join conversation' }).click();
    const panel = visiblePanel(page);
    await expect(panel.getByRole('status')).toContainText(/^connected\b/);
    return panel;
  };
  try {
    const [owner, member] = await Promise.all(users.map(open));
    let signal;
    let signalCount = 0;
    let signalBlockedUntil = 0;
    await owner.routeWebSocket(url => url.hostname === '127.0.0.1' && url.port === '7880', socket => {
      signalCount++;
      if (Date.now() < signalBlockedUntil) {
        socket.close({ code: 1011, reason: 'Fixture signaling unavailable' });
        return;
      }
      signal = { client: socket, upstream: socket.connectToServer() };
    });

    await owner.goto(base + '/chat/' + privateImageFixture.channelId);
    await expect(owner.getByRole('heading', { name: 'Private Images' })).toBeVisible();
    await owner.locator('input.hc-file-input[accept]').setInputFiles({
      name: 'fixture.png', mimeType: 'image/png', buffer: privateImageFixture.bytes,
    });
    await owner.getByRole('button', { name: 'Send message' }).click({ timeout: 8000 });
    const storedImage = owner.locator('.hc-att-img[src*="/private-images/"]').first();
    await expect(storedImage).toBeVisible();
    await expect.poll(() => storedImage.evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
    await owner.locator('.hc-center').screenshot({ path: join(tmpdir(), 'truehive-increment5f-private-image.png') });
    console.log('PASS Chat attaches and renders an authenticated private image');
    await owner.locator('input.hc-file-input:not([accept])').setInputFiles({
      name: 'fixture.wav', mimeType: 'audio/wav', buffer: privateImageFixture.wave,
    });
    await owner.getByRole('button', { name: 'Send message' }).click({ timeout: 8000 });
    const audio = owner.locator('audio[src*="/private-images/"]').last();
    await expect(audio).toBeVisible();
    await expect.poll(() => audio.evaluate(element => element.duration)).toBeGreaterThan(0);
    await owner.locator('.hc-center').screenshot({ path: join(tmpdir(), 'truehive-5f2-private-audio.png') });
    console.log('PASS Chat renders browser-playable authenticated WAV audio');

    await owner.goto(base + '/rooms');
    await owner.getByLabel('Room type').selectOption('voice');
    await owner.getByLabel('New room name').fill('Drop-in Voice');
    await owner.getByLabel('New room description').fill('Open audio conversation');
    await owner.getByLabel('New room icon').fill('🎙');
    await owner.getByLabel('New room section').fill('Collaboration');
    await owner.locator('.hmr-create-form').screenshot({ path: joinPath('rooms-management') });
    await owner.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(owner.getByText('Drop-in Voice', { exact: true })).toBeVisible();
    await owner.goto(base + '/chat');
    await owner.getByRole('button', { name: /Drop-in Voice/ }).click();
    await expect(preview(owner)).toContainText('Inactive · 0 connected');
    await preview(owner).screenshot({ path: joinPath('voice-empty-preview') });
    const voiceUrl = owner.url();
    await verifyVoice(voiceUrl.split('/').at(-1));
    await expect(owner.locator('.hl-panel')).toHaveCount(0);
    const voiceOwner = await joinConversation(owner);
    const admission = owner.waitForResponse(response => response.url().endsWith('/live-access') && response.ok());
    const originalSignal = signal;
    assert.ok(originalSignal);
    signalBlockedUntil = Date.now() + 1500;
    await Promise.all([
      originalSignal.client.close({ code: 1011, reason: 'Fixture signaling interruption' }),
      originalSignal.upstream.close({ code: 1011, reason: 'Fixture signaling interruption' }),
    ]);
    await expect(voiceOwner.getByRole('status')).toContainText(/^reconnecting/);
    await voiceOwner.screenshot({ path: join(tmpdir(), 'truehive-5g-reconnecting.png') });
    await expect.poll(() => signalCount, { timeout: 15_000 }).toBeGreaterThan(1);
    await admission;
    await expect(voiceOwner.getByRole('status')).toContainText(/^connected\b.*1 participant/, { timeout: 15_000 });
    await expect(voiceOwner.getByRole('button', { name: 'Turn on microphone' })).toBeVisible();
    console.log('PASS deliberate LiveKit signaling interruption reconnects and rechecks authorization with capture off');
    await expect(voiceOwner.getByRole('button', { name: 'Turn on camera' })).toHaveCount(0);
    await expect(voiceOwner.getByRole('button', { name: 'Turn on microphone' })).toBeVisible();
    await voiceOwner.getByRole('button', { name: 'Turn on microphone' }).press('Enter');

    const duplicate = await open(users[0]);
    await duplicate.goto(voiceUrl);
    await preview(duplicate).getByRole('button', { name: 'Join conversation' }).click();
    await expect(visiblePanel(duplicate).getByRole('alert')).toContainText('existing call');
    await duplicate.context().close();

    await member.goto(voiceUrl);
    await expect(preview(member)).toContainText('Active · 1 connected');
    await expect(preview(member).getByText(/Fixture Owner.*Mic on/)).toBeVisible();
    await preview(member).screenshot({ path: joinPath('voice-active-preview') });
    const voiceMember = await joinConversation(member);
    await voiceMember.getByRole('button', { name: 'Turn on microphone' }).click();
    await expect(voiceOwner.getByText(/Speaking/).first()).toBeVisible({ timeout: 15_000 });
    for (const [page, panel] of [[owner, voiceOwner], [member, voiceMember]]) {
      await expect(panel.getByRole('status')).toContainText('2 participants');
      await page.waitForFunction(() => document.querySelector('.hl-panel audio')?.readyState >= 2);
      await panel.getByRole('button', { name: 'Mute microphone' }).click();
      await panel.getByRole('button', { name: 'Turn on microphone' }).click();
    }
    await voiceOwner.screenshot({ path: joinPath('voice-dark-desktop') });
    await voiceOwner.getByRole('button', { name: 'Minimize call' }).click();
    await owner.getByRole('link', { name: 'Plans', exact: true }).first().click();
    await expect(owner).toHaveURL(/\/events$/);
    await expect(voiceOwner.getByRole('status')).toContainText('2 participants');
    await voiceOwner.getByRole('button', { name: 'Expand call' }).click();
    await owner.getByRole('link', { name: 'Members', exact: true }).first().click();
    await expect(owner).toHaveURL(/\/members$/);
    await expect(voiceOwner.getByRole('status')).toContainText('2 participants');
    await voiceOwner.getByRole('button', { name: 'Leave call' }).click();
    await member.reload();
    await expect(preview(member)).toContainText('Inactive · 0 connected');
    const rejoined = await joinConversation(member);
    await rejoined.getByRole('button', { name: 'Leave call' }).click();
    await expect(preview(member)).toContainText('Inactive · 0 connected');
    console.log('PASS dedicated Voice creation, audio, speaking, duplicate tabs, refresh, persistence and rejoin');

    await owner.goto(base + '/chat');
    await owner.getByRole('button', { name: 'Create a room' }).click();
    await owner.getByLabel('Room name', { exact: true }).fill('drop-in-video');
    await owner.getByRole('button', { name: 'Video Room', exact: true }).click();
    await owner.getByRole('dialog', { name: 'Create Room' }).screenshot({ path: joinPath('create-video-room') });
    await owner.getByRole('button', { name: 'Create Room', exact: true }).click();
    await expect(preview(owner)).toContainText('Video Room');
    const videoUrl = owner.url();
    await preview(owner).getByRole('button', { name: 'Device preferences' }).click();
    await expect(preview(owner).getByRole('combobox', { name: 'Camera' })).toBeVisible();
    const videoOwner = await joinConversation(owner);
    await owner.getByRole('button', { name: /Drop-in Voice/ }).click();
    await expect(preview(owner)).toContainText('Leave or resolve your current call');
    await expect(videoOwner.getByRole('status')).toContainText(/^connected\b/);
    await owner.getByRole('button', { name: /drop-in-video/ }).click();
    await preview(owner).getByRole('button', { name: 'Return to conversation' }).click();

    await member.goto(videoUrl);
    const videoMember = await joinConversation(member);
    for (const panel of [videoOwner, videoMember]) {
      await expect(panel.getByText('Camera off').first()).toBeVisible();
      await panel.getByRole('button', { name: 'Turn on microphone' }).click();
      await panel.getByRole('button', { name: 'Turn on camera' }).click();
    }
    for (const page of [owner, member]) await page.waitForFunction(() =>
      document.querySelector('.hl-panel video[data-local="false"]')?.videoWidth > 0 &&
      document.querySelector('.hl-panel audio')?.readyState >= 2);
    await videoOwner.getByRole('button', { name: 'Media devices' }).click();
    await videoOwner.getByRole('combobox', { name: 'Camera' }).selectOption({ index: 1 });
    await videoOwner.getByRole('button', { name: 'Speaker layout' }).click();
    await expect(videoOwner.getByRole('button', { name: 'Speaker layout' })).toHaveAttribute('aria-pressed', 'true');
    if (process.env.HIVE_LIVE_TEST_SCREEN === '1') {
      const source = await owner.context().newPage();
      await source.setContent('<title>TrueHive Media Fixture</title><h1>Screen sharing fixture</h1>');
      await owner.bringToFront();
      await videoOwner.getByRole('button', { name: 'Share screen' }).click();
      await expect(videoMember.getByText(/is sharing$/)).toBeVisible();
      await videoOwner.getByRole('button', { name: 'Stop sharing' }).click();
      await source.close();
    }
    await owner.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await expect(owner.locator('html')).toHaveAttribute('data-theme', 'light');
    for (const width of [850, 390]) {
      await owner.setViewportSize({ width, height: 900 });
      await expect.poll(() => videoOwner.evaluate(panel => {
        const bounds = panel.getBoundingClientRect();
        return bounds.left >= 0 && bounds.right <= window.innerWidth;
      })).toBe(true);
      await videoOwner.screenshot({ path: joinPath('video-light-' + width) });
    }
    await owner.setViewportSize({ width: 1440, height: 900 });
    await videoOwner.getByText('Actions for Fixture Member', { exact: true }).click();
    await owner.emulateMedia({ colorScheme: 'dark' });
    await expect(owner.locator('html')).toHaveAttribute('data-theme', 'dark');
    await videoOwner.screenshot({ path: join(tmpdir(), 'truehive-increment5f-moderation.png') });
    await owner.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await expect(owner.locator('html')).toHaveAttribute('data-theme', 'light');
    for (const width of [850, 390]) {
      await owner.setViewportSize({ width, height: 900 });
      await expect.poll(() => videoOwner.evaluate(panel => {
        const bounds = panel.getBoundingClientRect();
        return bounds.left >= 0 && bounds.right <= window.innerWidth;
      })).toBe(true);
      await videoOwner.screenshot({ path: join(tmpdir(), 'truehive-increment5f-moderation-' + width + '.png') });
    }
    await owner.setViewportSize({ width: 1440, height: 900 });
    await videoOwner.getByRole('button', { name: 'Mute participant' }).click();
    await expect(videoMember.getByRole('button', { name: 'Turn on microphone' })).toBeVisible();
    for (const action of ['Restrict microphone', 'Restrict camera', 'Restrict screen sharing']) {
      await videoOwner.getByRole('button', { name: action }).click();
      await expect(videoOwner.getByText('Moderation action recorded.')).toBeVisible();
    }
    await verifyModeration(videoUrl.split('/').at(-1));
    for (const action of ['Restore microphone permission', 'Restore camera permission', 'Restore screen-sharing permission']) {
      await videoOwner.getByRole('button', { name: action }).click();
    }
    await expect(videoMember.getByRole('button', { name: 'Turn on microphone' })).toBeVisible();
    await expect(videoMember.getByRole('button', { name: 'Turn on camera' })).toBeVisible();
    await videoMember.getByRole('button', { name: 'Turn on microphone' }).click();
    await expect(videoMember.getByRole('button', { name: 'Mute microphone' })).toBeVisible();
    console.log('PASS restored publication permits explicit microphone activation');
    const guest = await open(users[2]);
    await guest.goto(videoUrl);
    const guestPanel = await joinConversation(guest);
    await expect(videoOwner.getByRole('status')).toContainText('3 participants');
    const guestActions = videoOwner.locator('details').filter({ hasText: 'Actions for Fixture Guest' });
    await guestActions.locator('summary').click();
    owner.once('dialog', dialog => dialog.accept());
    await guestActions.getByRole('button', { name: 'Remove participant' }).click();
    await expect(guestPanel.getByRole('status')).toContainText('disconnected');
    await expect(videoOwner.getByRole('status')).toContainText('2 participants');
    await verifyRemoved(videoUrl.split('/').at(-1));
    await guest.context().close();
    console.log('PASS host removal disconnects the targeted guest and denies a fresh grant without ending the call');
    await revokeVideo(videoUrl.split('/').at(-1), async count => {
      await expect(videoMember.getByRole('status')).toContainText('disconnected');
      if (count) await expect(videoOwner.getByRole('status')).toContainText('1 participant');
      else await expect(videoOwner.getByRole('status')).toContainText('disconnected');
    });
    console.log('PASS dedicated Video creation, media, screen sharing, devices, conflict handling and live revocation');
  } finally {
    await browser.close();
  }
}

function joinPath(name) {
  return join(tmpdir(), 'truehive-increment5e-' + name + '.png');
}

export async function verifyHiveMembershipLifecycle({ appBase, apiBase, hiveId, channelId, users, leave, removeHive }) {
  const browser = await chromium.launch();
  try {
    const panels = await Promise.all(users.map(async user => {
      const context = await fixtureContext(browser, apiBase, user);
      const page = await context.newPage();
      await page.goto(appBase + '/hive/' + hiveId + '/chat/' + channelId);
      await page.getByRole('button', { name: 'Join conversation' }).click();
      const panel = page.getByRole('region', { name: 'Hive Live', exact: true });
      await expect(panel.getByRole('status')).toContainText(/^connected\b/);
      return panel;
    }));
    await leave();
    await expect(panels[1].getByRole('status')).toContainText('disconnected');
    await expect(panels[0].getByRole('status')).toContainText('2 participants');
    await removeHive();
    for (const panel of [panels[0], panels[2]]) {
      await expect(panel.getByRole('status')).toContainText('disconnected');
    }
    console.log('PASS voluntary Hive leave and fixture Hive deletion evict connected media, revoke sockets and deny grants');
  } finally {
    await browser.close();
  }
}
