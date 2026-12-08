import { chromium } from 'playwright';
import { expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = process.env.HIVE_CHAT_BASE ?? 'http://127.0.0.1:5188';
const before = process.env.HIVE_CHAT_BEFORE === '1';
const out = join(tmpdir(), 'truehive-chat-modernization');
await mkdir(out, { recursive: true });
const browser = await chromium.launch();
try {
  for (const [mode, width, role] of [
    ['light', 1440, 'owner'], ['dark', 1440, 'owner'],
    ['dark', 1024, 'admin'], ['light', 768, 'admin'], ['dark', 850, 'admin'], ['dark', 390, 'member'], ['light', 390, null],
  ]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: mode, reducedMotion: 'reduce' });
    const rtcRequests = [];
    const rtcSocketOrigins = [];
    let saved = false;
    let roomPostingPolicy = {};
    let wallpaper = true;
    const wallpaperFixture = Buffer.from('UklGRi4AAABXRUJQVlA4ICIAAABwAQCdASoIAAgAAUAmJYgCdAFAAAD+5fo/mb8KPk54oAAA', 'base64');
    await context.route('**/socket.io/**', route => route.abort());
    await context.route('**/api/**', async route => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      if (/\/dm\/calls|\/live-(?:dev-token|room-activity|access|groups)/.test(path)) rtcRequests.push(path);
      const isOtherHive = path.startsWith('/api/hives/other-sample');
      if (path.endsWith('/channels/general-id') && route.request().method() === 'PATCH') {
        roomPostingPolicy = route.request().postDataJSON();
        return route.fulfill({ json: { channel_id: 'general-id', ...roomPostingPolicy } });
      }
      if (path.endsWith('/chat-wallpaper')) {
        const method = route.request().method();
        if (method === 'PUT') wallpaper = true;
        if (method === 'DELETE') wallpaper = false;
        return route.fulfill(method === 'GET' && wallpaper && !isOtherHive
          ? { body: wallpaperFixture, contentType: 'image/webp' }
          : { status: 204 });
      }
      let data;
      if (path === '/api/auth/me') data = { user: { userId: 'viewer', fullName: 'Sam Rivera', emailVerified: true, hasProfile: true, hasActiveHive: true } };
      if (path === '/api/hives/sample' || path === '/api/hives/other-sample') data = { hive: {
        hive_id: isOtherHive ? 'other-sample' : 'sample', hive_name: isOtherHive ? 'Book Club' : 'Sunday Workshop',
        category_name: 'Social Groups', category_slug: 'social',
        my_role: role, role, member_count: 2, max_members: 10, welcome_seen_at: '2026-12-01', onboarding_status: 'completed',
        chat_background: isOtherHive ? 'classic' : 'gold-glow',
      } };
      if (path === '/api/hives/sample/home') data = { recentMessages: [], activity: [], recentPhotos: [], stats: {} };
      if (path.endsWith('/plans')) data = { plans: [], summary: {} };
      if (path.endsWith('/plan-suggestions')) data = { suggestions: [] };
      if (path.endsWith('/channels')) data = { channels: [
        { channel_id: 'general-id', name: 'general', channel_type: 'text', kind: 'room', is_default: true, ...roomPostingPolicy },
        { channel_id: 'announcements-id', name: 'Announcements', channel_type: 'announcement', kind: 'room',
          room_section: 'Updates', icon: '📌', background_preset: 'noir' },
      ] };
      if (path.endsWith('/members')) data = { members: [
        { user_id: 'viewer', full_name: 'Sam Rivera', role: role ?? 'member' },
        { user_id: 'other', full_name: 'Jordan Chen', role: 'member' },
      ] };
      if (path.endsWith('/tools')) data = { tools: [{ key: 'find_time', name: 'Find a time', enabled: true }, { key: 'goals', name: 'Goals', enabled: true }] };
      if (path.endsWith('/collab')) data = { roles: [{ role_id: 'coordinator', title: 'Coordinator' }] };
      if (path.endsWith('/messages')) data = { messages: [{
        message_id: 'message-fixture', sender_user_id: 'other', message_text: 'See everyone Sunday! #workshop',
        sender: { user_id: 'other', full_name: 'Jordan Chen' }, sent_at: '2026-12-01T18:00:00Z',
      }], has_more: false };
      if (path.endsWith('/bookmark')) {
        saved = route.request().method() === 'PUT';
        data = { saved };
      }
      if (path.endsWith('/messages/search')) data = {
        results: url.searchParams.get('saved') === 'true' && !saved ? [] : [{
          message_id: 'message-fixture', channel_id: 'general-id',
          room_name: 'General', full_name: 'Jordan Chen', sent_at: '2026-12-01T18:00:00Z',
          snippet: 'See everyone Sunday! #workshop',
        }],
      };
      await route.fulfill(data === undefined ? { status: 404, json: { error: 'Unavailable in this fixture.' } } : { json: data });
    });
    const page = await context.newPage();
    page.on('websocket', socket => {
      const url = new URL(socket.url());
      if (!url.pathname.startsWith('/socket.io')) rtcSocketOrigins.push(url.origin);
    });
    if (process.env.HIVE_THEME_MATRIX === '1') page.on('console', entry => {
      if (entry.type() === 'error' && !entry.text().startsWith('Failed to load resource')) console.error(page.url(), entry.text().slice(0, 400));
    });
    const prefix = [before ? 'before' : 'after', mode, width, role ?? 'outsider'].join('-');
    await page.goto(base + '/hive/sample/chat/general-id');
    if (role) {
      const composer = page.getByRole('textbox', { name: 'Message input' });
      await expect(composer).toBeVisible();
      if (!before && width <= 768) {
        await page.getByRole('button', { name: 'Show Hive navigation' }).click();
        const navigation = page.locator('.hdl-nav-group').first();
        await expect.poll(() => navigation.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
        const roomHeading = await page.locator('.hc-header-room').boundingBox();
        const roomActions = await page.locator('.hc-header-actions').boundingBox();
        expect(roomActions.y).toBeGreaterThanOrEqual(roomHeading.y + roomHeading.height - 1);
        expect(roomActions.x + roomActions.width).toBeLessThanOrEqual(width + 1);
        const tabs = navigation.getByRole('link');
        for (const tab of await tabs.all()) {
          await tab.focus();
          await expect(tab).toBeFocused();
          const box = await tab.boundingBox();
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
        }
        await page.getByRole('button', { name: 'Hide Hive navigation' }).click();
      }
      if (process.env.HIVE_CHAT_ASSERT_RTC_DISABLED === '1') {
        await expect(page.getByRole('button', { name: 'Join live room' })).toHaveCount(0);
        await expect(page.getByRole('region', { name: 'Hive Live' })).toHaveCount(0);
      }
      await expect(page.getByText('See everyone Sunday! #workshop')).toBeVisible();
      if (!before) await expect(composer).toHaveAttribute('placeholder', 'Message General…');
      if (!before && role === 'owner') {
        await expect(page.locator('.hc-root')).toHaveAttribute('data-chat-background', 'gold-glow');
        const openAppearance = () => page.getByRole('button', { name: 'Chat appearance', exact: true }).click();
        await openAppearance();
        await page.getByRole('checkbox', { name: 'Use the classic background' }).check();
        await page.reload();
        await openAppearance();
        await expect(page.locator('.hc-root')).toHaveAttribute('data-chat-background', 'classic');
        await page.getByRole('checkbox', { name: 'Use the classic background' }).uncheck();
        await expect(page.locator('.hc-root')).toHaveAttribute('data-chat-wallpaper', 'visible');
        await page.getByRole('checkbox', { name: 'Hide uploaded wallpapers' }).check();
        await expect(page.locator('.hc-root')).not.toHaveAttribute('data-chat-wallpaper', 'visible');
        await page.reload();
        await openAppearance();
        await expect(page.getByRole('checkbox', { name: 'Hide uploaded wallpapers' })).toBeChecked();
        await page.getByRole('checkbox', { name: 'Hide uploaded wallpapers' }).uncheck();
        await page.getByLabel('Message text').selectOption('large');
        await page.getByLabel('Message spacing').selectOption('roomy');
        await page.reload();
        await expect(page.locator('.hc-root')).toHaveAttribute('data-chat-size', 'large');
        await expect(page.locator('.hc-root')).toHaveAttribute('data-chat-spacing', 'roomy');
        await page.getByRole('searchbox', { name: 'Filter members' }).fill('Jordan');
        await expect(page.getByRole('link', { name: /Jordan Chen/ })).toBeVisible();
        await page.getByRole('searchbox', { name: 'Filter members' }).clear();
        await page.locator('.hc-msg-row').filter({ hasText: 'See everyone Sunday! #workshop' })
          .getByLabel('More message actions').click();
        await page.getByRole('button', { name: 'Save message', exact: true }).click();
        await page.getByRole('button', { name: 'Find messages' }).click();
        await page.getByRole('searchbox', { name: 'Search message text' }).fill('workshop');
        await page.getByRole('button', { name: 'Find messages', exact: true }).last().click();
        await expect(page.getByRole('link', { name: /See everyone Sunday/ })).toBeVisible();
        await page.getByRole('button', { name: 'Saved messages' }).click();
        const source = page.getByRole('link', { name: /See everyone Sunday/ });
        await expect(source).toBeVisible();
        await page.screenshot({ path: join(out, prefix + '-saved-messages.png') });
        await source.click();
        await expect(page).toHaveURL(/message=message-fixture$/);
        await expect(page.locator('#hive-message-message-fixture')).toBeFocused();
        await page.getByRole('link', { name: 'Return to latest messages' }).click();
        await page.getByRole('button', { name: 'View thread' }).click();
        const thread = page.getByRole('region', { name: 'Message thread' });
        await expect(thread.getByText('Thread', { exact: true })).toBeVisible();
        await thread.getByRole('button', { name: 'Close' }).click();
        await page.locator('.hc-msg-row').filter({ hasText: 'See everyone Sunday! #workshop' })
          .getByLabel('More message actions').click();
        await page.getByRole('button', { name: 'Draft a plan' }).click();
        await expect(page.locator('.plans-form textarea').first()).toHaveValue('See everyone Sunday! #workshop');
        await page.getByRole('dialog', { name: 'Create a Plan' }).getByRole('button', { name: 'Cancel', exact: true }).click();
        await page.getByRole('button', { name: 'Add to this message' }).click();
        await page.getByRole('menuitem', { name: 'Goals' }).click();
        await expect(page).toHaveURL(/\/hive\/sample\/tools\/goals$/);
        await page.goBack();
        await expect(composer).toBeVisible();
        await composer.fill('A draft for General');
        await page.getByRole('button', { name: 'Announcements', exact: true }).click();
        await expect(composer).toHaveValue('');
        await page.getByRole('button', { name: 'General', exact: true }).click();
        await expect(composer).toHaveValue('A draft for General');
        await composer.clear();
      }
      if (!before && role === 'member') {
        await page.goto(base + '/hive/sample/chat/announcements-id');
        await expect(page.getByText('Only Hive owners and admins can post in Announcements.')).toBeVisible();
        await expect(page.locator('.hc-root')).toHaveAttribute('data-chat-background', 'noir');
        await expect(composer).toHaveCount(0);
        await page.goto(base + '/hive/sample/chat/general-id');
        await expect(composer).toBeVisible();
      }
      await page.screenshot({ path: join(out, prefix + '-chat.png') });
      if (role === 'owner') {
        await page.getByRole('button', { name: 'Create a room', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Create Room' })).toBeVisible();
        await page.screenshot({ path: join(out, prefix + '-room-dialog.png') });
        for (const view of ['tools', 'appearance', 'rooms', 'reports']) {
          await page.goto(base + '/hive/sample/' + view);
          await expect(page.getByRole('heading', { name: new RegExp('^' + view + '$', 'i') })).toBeVisible();
          await page.screenshot({ path: join(out, prefix + '-' + view + '.png') });
          if (!before && view === 'rooms') {
            await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
            await page.getByRole('checkbox', { name: 'Only owners and admins can post' }).check();
            await page.getByRole('checkbox', { name: 'Turn off attachments' }).check();
            await page.screenshot({ path: join(out, prefix + '-room-posting-policy.png') });
            const savedPolicy = page.waitForRequest(request =>
              request.method() === 'PATCH' && request.url().endsWith('/channels/general-id'));
            await page.getByRole('button', { name: 'Save', exact: true }).click();
            expect((await savedPolicy).postDataJSON()).toMatchObject({
              staff_posts_only: true, attachments_disabled: true,
            });
            const newAccess = page.getByLabel('New room access');
            await newAccess.selectOption('members');
            await page.getByRole('checkbox', { name: 'Jordan Chen' }).check();
            await newAccess.selectOption('roles');
            await page.getByRole('checkbox', { name: 'Coordinator' }).check();
            const editor = page.getByRole('group', { name: 'Room visibility' }).last();
            await expect(editor).toHaveCSS('background-color', mode === 'dark' ? 'rgb(28, 26, 24)' : 'rgb(255, 255, 255)');
            for (const editorWidth of [1440, 850, 390]) {
              await page.setViewportSize({ width: editorWidth, height: 900 });
              await expect(newAccess).toHaveValue('roles');
              expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
              await editor.screenshot({ path: join(out, prefix + '-room-access-' + editorWidth + '.png') });
            }
            await page.setViewportSize({ width, height: 900 });
          }
          if (!before && view === 'appearance') {
            const preview = page.getByRole('region', { name: 'Chat appearance preview' });
            const editor = page.locator('.hc-appearance-layout');
            const panelIsDark = await editor.evaluate(el => {
              const canvas = document.createElement('canvas').getContext('2d');
              canvas.fillStyle = getComputedStyle(el).backgroundColor;
              canvas.fillRect(0, 0, 1, 1);
              return canvas.getImageData(0, 0, 1, 1).data[0] < 100;
            });
            expect(panelIsDark).toBe(mode === 'dark');
            await page.getByLabel('Preview theme').selectOption(mode);
            await page.getByLabel('Pattern', { exact: true }).selectOption('honeycomb');
            await page.getByLabel('Chat welcome banner').fill('Welcome, neighbors');
            await expect(preview).toHaveAttribute('data-chat-wallpaper', 'visible');
            await expect(preview).toHaveAttribute('data-preview-theme', mode);
            await expect(preview).toHaveAttribute('data-chat-pattern', 'honeycomb');
            await expect(preview).toContainText('Welcome, neighbors');
            await expect(preview.locator('p')).toHaveCSS('color', mode === 'dark' ? 'rgb(248, 244, 234)' : 'rgb(30, 27, 24)');
            const opacity = page.getByRole('slider', { name: 'Background opacity' });
            await opacity.focus();
            await opacity.press('ArrowRight');
            await expect(opacity).toHaveValue('66');
            await editor.screenshot({ path: join(out, prefix + '-appearance-editor.png') });
            for (const editorWidth of [850, 390]) {
              await page.setViewportSize({ width: editorWidth, height: 900 });
              await expect(preview).toBeVisible();
              expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
              await editor.screenshot({ path: join(out, prefix + '-appearance-editor-' + editorWidth + '.png') });
            }
            await page.setViewportSize({ width, height: 900 });
            await page.getByRole('button', { name: 'Reset chat appearance' }).click();
            await expect(page.getByLabel('Chat background')).toHaveValue('classic');
            await page.getByRole('button', { name: 'Cancel edits' }).click();
            await expect(page.getByLabel('Chat background')).toHaveValue('gold-glow');
            await page.getByRole('button', { name: 'Remove wallpaper' }).click();
            await expect(preview).not.toHaveAttribute('data-chat-wallpaper', 'visible');
            await page.getByLabel('Chat wallpaper').setInputFiles({
              name: 'wallpaper.webp', mimeType: 'image/webp', buffer: wallpaperFixture,
            });
            await expect(preview).toHaveAttribute('data-chat-wallpaper', 'visible');
            await page.getByRole('button', { name: 'Save wallpaper' }).click();
            await expect(page.getByRole('button', { name: 'Remove wallpaper' })).toBeEnabled();
          }
        }
        if (!before && process.env.HIVE_THEME_MATRIX === '1') {
          const views = ['', 'chat/general-id', 'events', 'members', 'media', 'tools', 'about',
            'overview', 'requests', 'members-roles', 'rooms', 'reports', 'manage-tools', 'appearance',
            'onboarding', 'analytics', 'settings', 'billing'];
          for (const view of views) {
            await page.goto(base + '/hive/sample' + (view ? '/' + view : ''));
            const workspace = page.locator('.hdl-wrapper');
            await expect(workspace).toContainText('Sunday Workshop');
            await expect(page.locator('html')).toHaveAttribute('data-theme', mode);
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
            await page.screenshot({ path: join(out, prefix + '-matrix-' + (view.replace('/', '-') || 'home') + '.png') });
          }
        }
        if (!before) {
          await page.goto(base + '/hive/sample/appearance');
          await expect(page.getByLabel('Chat background')).toHaveValue('gold-glow');
          await page.evaluate(() => {
            history.pushState(null, '', '/hive/other-sample/appearance');
            dispatchEvent(new PopStateEvent('popstate'));
          });
          await expect(page.locator('.hdl-wrapper')).toContainText('Book Club');
          await expect(page.getByLabel('Chat background')).toHaveValue('classic');
          await expect(page.getByRole('region', { name: 'Chat appearance preview' }))
            .not.toHaveAttribute('data-chat-wallpaper', 'visible');
        }
      }
    } else {
      await expect(page.getByRole('textbox', { name: 'Message input' })).toHaveCount(0);
    }
    if (process.env.HIVE_CHAT_ASSERT_RTC_DISABLED === '1') {
      expect(rtcRequests).toEqual([]);
      expect(rtcSocketOrigins).toEqual([]);
    }
    await context.close();
    console.log('PASS ' + prefix);
  }
} finally {
  await browser.close();
}
