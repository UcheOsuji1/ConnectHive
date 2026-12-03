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
    ['dark', 850, 'admin'], ['dark', 390, 'member'], ['light', 390, null],
  ]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: mode, reducedMotion: 'reduce' });
    await context.route('**/socket.io/**', route => route.abort());
    await context.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname;
      let data = {};
      if (path === '/api/auth/me') data = { user: { userId: 'viewer', fullName: 'Sam Rivera', emailVerified: true, hasProfile: true, hasActiveHive: true } };
      if (path === '/api/hives/sample') data = { hive: {
        hive_id: 'sample', hive_name: 'Sunday Workshop', category_name: 'Social Groups', category_slug: 'social',
        my_role: role, role, member_count: 2, max_members: 10, welcome_seen_at: '2026-12-01', onboarding_status: 'completed',
        chat_background: 'gold-glow',
      } };
      if (path.endsWith('/channels')) data = { channels: [
        { channel_id: 'general-id', name: 'general', channel_type: 'text', kind: 'room', is_default: true },
        { channel_id: 'announcements-id', name: 'Announcements', channel_type: 'announcement', kind: 'room' },
      ] };
      if (path.endsWith('/members')) data = { members: [
        { user_id: 'viewer', full_name: 'Sam Rivera', role: role ?? 'member' },
        { user_id: 'other', full_name: 'Jordan Chen', role: 'member' },
      ] };
      if (path.endsWith('/tools')) data = { tools: [{ key: 'find_time', enabled: true }, { key: 'goals', enabled: true }] };
      if (path.endsWith('/messages')) data = { messages: [{
        message_id: 'message-fixture', sender_user_id: 'other', message_text: 'See everyone Sunday! #workshop',
        sender: { user_id: 'other', full_name: 'Jordan Chen' }, sent_at: '2026-12-01T18:00:00Z',
      }], has_more: false };
      await route.fulfill({ json: data });
    });
    const page = await context.newPage();
    const prefix = [before ? 'before' : 'after', mode, width, role ?? 'outsider'].join('-');
    await page.goto(base + '/hive/sample/chat/general-id');
    if (role) {
      const composer = page.getByRole('textbox', { name: 'Message input' });
      await expect(composer).toBeVisible();
      await expect(page.getByText('See everyone Sunday! #workshop')).toBeVisible();
      if (!before) await expect(composer).toHaveAttribute('placeholder', 'Message General…');
      if (!before && role === 'owner') {
        await expect(page.locator('.hc-root')).toHaveAttribute('data-chat-background', 'gold-glow');
        await page.getByRole('checkbox', { name: 'Use the classic background' }).check();
        await page.reload();
        await expect(page.locator('.hc-root')).toHaveAttribute('data-chat-background', 'classic');
        await page.getByRole('checkbox', { name: 'Use the classic background' }).uncheck();
        await page.getByRole('searchbox', { name: 'Filter members' }).fill('Jordan');
        await expect(page.getByRole('link', { name: /Jordan Chen/ })).toBeVisible();
        await page.getByRole('searchbox', { name: 'Filter members' }).clear();
        await page.getByText('See everyone Sunday! #workshop').hover();
        await page.getByRole('button', { name: 'Draft a plan' }).click();
        await expect(page.locator('.plans-form textarea').first()).toHaveValue('See everyone Sunday! #workshop');
        await page.getByRole('dialog', { name: 'Create a Plan' }).getByRole('button', { name: 'Cancel', exact: true }).click();
        await page.getByRole('button', { name: 'Add to this message' }).click();
        await page.getByRole('menuitem', { name: 'Goals' }).click();
        await expect(page).toHaveURL(/\/hive\/sample\/tools\/goals$/);
        await page.goBack();
        await expect(composer).toBeVisible();
      }
      if (!before && role === 'member') {
        await page.goto(base + '/hive/sample/chat/announcements-id');
        await expect(page.getByText('Only Hive owners and admins can post in Announcements.')).toBeVisible();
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
        }
      }
    } else {
      await expect(page.getByRole('textbox', { name: 'Message input' })).toHaveCount(0);
    }
    await context.close();
    console.log('PASS ' + prefix);
  }
} finally {
  await browser.close();
}
