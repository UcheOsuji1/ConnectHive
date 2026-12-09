import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fixtureContext } from './hive-live-app.mjs';

const require = createRequire(new URL('../../../client/package.json', import.meta.url));
const { chromium } = require('playwright');
const { expect } = require('@playwright/test');

export async function verifyCustomizationApp({ appBase, apiBase, hiveId, roomId, pngBytes, users }) {
  const browser = await chromium.launch();
  try {
    const [ownerContext, memberContext] = await Promise.all(users.map(user => fixtureContext(browser, apiBase, user)));
    const owner = await ownerContext.newPage();
    const member = await memberContext.newPage();
    const hive = appBase + '/hive/' + hiveId;
    const chat = hive + '/chat/' + roomId;
    await owner.goto(hive + '/appearance');
    const assets = owner.getByRole('region', { name: 'Custom Hive emojis and stickers' });
    await expect(assets).toBeVisible();
    await expect(assets.getByText('gold_bee', { exact: true })).toBeVisible();
    await assets.getByLabel('Name', { exact: true }).fill('browser_bee');
    await assets.getByLabel('Image', { exact: true }).setInputFiles([{ name: 'fixture.png', mimeType: 'image/png', buffer: pngBytes }]);
    await expect(assets.getByAltText('Upload preview')).toBeVisible();
    await assets.getByRole('button', { name: 'Upload emoji' }).click();
    await expect(assets.getByText('browser_bee', { exact: true })).toBeVisible();
    await assets.screenshot({ path: join(tmpdir(), 'truehive-7-asset-management.png') });

    await member.goto(chat);
    await expect(member.getByAltText('gold_bee emoji').first()).toBeVisible();
    await expect(member.getByAltText('gold_hive sticker').first()).toBeVisible();
    const composer = member.locator('.hc-composer-tools');
    await composer.getByRole('button', { name: 'Emoji picker' }).click();
    await member.getByRole('button', { name: 'Stickers', exact: true }).click();
    await member.getByRole('textbox', { name: 'Search Hive emojis and stickers' }).fill('gold_hive');
    await member.getByRole('button', { name: 'gold_hive sticker', exact: true }).click();
    await member.getByRole('group', { name: 'Emoji choices' }).screenshot({ path: join(tmpdir(), 'truehive-7-sticker-picker.png') });
    await member.getByRole('button', { name: 'Add sticker to message' }).click();
    await member.getByRole('button', { name: 'Send message' }).click();
    await member.reload();
    await expect(member.getByAltText('gold_hive sticker')).toHaveCount(2);
    console.log('PASS customization UI collection, searchable picker, formatted emoji and explicit sticker send after reload');

    await owner.goto(hive + '/rooms');
    await owner.locator('.hmr-row').filter({ hasText: 'Customization fixture' })
      .getByRole('button', { name: 'Edit', exact: true }).click();
    const row = owner.locator('.hmr-row').filter({ has: owner.getByRole('textbox', { name: 'Room name' }) });
    await row.getByText('Room appearance', { exact: true }).click();
    const editor = row.getByRole('group', { name: 'Shared room appearance' });
    await editor.getByLabel('Preset').selectOption('gold-glow');
    await editor.getByLabel('Accent').fill('#b48b54');
    await editor.getByLabel('Room wallpaper').setInputFiles([{ name: 'wallpaper.png', mimeType: 'image/png', buffer: pngBytes }]);
    await editor.getByRole('button', { name: 'Save appearance' }).click();
    await expect(row.getByRole('status')).toContainText('Room appearance saved.');
    await owner.emulateMedia({ colorScheme: 'light' });
    await editor.getByLabel('Preview theme').selectOption('light');
    await editor.screenshot({ path: join(tmpdir(), 'truehive-7-room-appearance.png') });
    await member.reload();
    await expect(member.locator('.hc-root')).toHaveAttribute('data-chat-background', 'gold-glow');
    await expect.poll(() => member.locator('.hc-root').evaluate(node => node.style.getPropertyValue('--hc-accent'))).toBe('#b48b54');
    await expect(member.locator('.hc-root')).toHaveAttribute('data-chat-wallpaper', 'visible');
    await member.getByRole('button', { name: 'Chat appearance', exact: true }).click();
    const appearance = member.getByRole('dialog', { name: 'Chat appearance' });
    await appearance.getByLabel('Hide uploaded wallpapers').check();
    await appearance.getByLabel('Message text').selectOption('large');
    await appearance.getByLabel('Message spacing').selectOption('roomy');
    await appearance.getByLabel('Reduce chat motion').check();
    await appearance.getByLabel('Personal accent').fill('#c8a454');
    await member.getByRole('button', { name: 'Close appearance' }).click();
    await expect(member.locator('.hc-root')).not.toHaveAttribute('data-chat-wallpaper', 'visible');
    await expect(member.locator('.hc-root')).toHaveAttribute('data-chat-size', 'large');
    await expect(member.locator('.hc-root')).toHaveAttribute('data-chat-spacing', 'roomy');
    await expect(member.locator('.hc-root')).toHaveAttribute('data-chat-motion', 'reduce');
    await expect.poll(() => member.locator('.hc-root').evaluate(node => node.style.getPropertyValue('--hc-accent'))).toBe('#c8a454');
    await member.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await member.setViewportSize({ width: 390, height: 850 });
    await expect(member.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(member.getByAltText('gold_hive sticker').first()).toBeVisible();
    console.log('PASS room appearance editor saves and member Chat preserves light mode and mobile sticker rendering');
  } finally { await browser.close(); }
}
