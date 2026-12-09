import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fixtureContext } from './hive-live-app.mjs';

const requireClient = createRequire(new URL('../../../client/package.json', import.meta.url));
const { chromium } = requireClient('playwright');
const { expect } = requireClient('@playwright/test');

export async function verifyMessagingApp({ appBase, apiBase, hiveId, channelId, conversationId, postId, otherHiveId, users }) {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  try {
    const contexts = await Promise.all(users.map(user => fixtureContext(browser, apiBase, user)));
    await contexts[0].addInitScript(() => {
      window.voiceTracks = [];
      const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async options => {
        const stream = await original(options);
        window.voiceTracks.push(...stream.getTracks());
        return stream;
      };
    });
    const [author, reader] = await Promise.all(contexts.map(context => context.newPage()));
    const path = appBase + '/hive/' + hiveId + '/chat/' + channelId;
    await author.goto(path);
    await expect(author.getByRole('button', { name: 'Join live room' })).toHaveCount(0);
    const menu = () => author.getByRole('button', { name: 'Add to this message' }).click();
    const start = async () => {
      await menu();
      await author.getByRole('menuitem', { name: 'Record voice message' }).click();
      await author.getByRole('button', { name: 'Start recording' }).click();
      await expect(author.getByRole('region', { name: 'Voice recording' }).getByRole('status')).toHaveText('Recording');
    };
    await start();
    await author.getByRole('button', { name: 'Cancel recording' }).click();
    await expect.poll(() => author.evaluate(() => voiceTracks.every(track => track.readyState === 'ended'))).toBe(true);
    await expect(author.getByRole('region', { name: 'Voice recording' })).toHaveCount(0);
    await start();
    await expect(author.getByLabel('Recording duration')).not.toHaveText(/^0 /);
    await author.getByRole('button', { name: 'Stop recording' }).click();
    const preview = author.getByLabel('Preview voice recording');
    await expect.poll(() => preview.evaluate(audio => audio.duration)).toBeGreaterThan(0);
    await author.getByRole('region', { name: 'Voice recording' }).screenshot({ path: join(tmpdir(), 'truehive-6-voice-preview.png') });
    await author.getByRole('button', { name: 'Attach recording' }).click();
    await author.getByRole('textbox', { name: 'Message input' }).fill('Browser voice fixture');
    const sent = author.waitForResponse(response => response.url().endsWith('/messages') && response.request().method() === 'POST');
    await author.getByRole('button', { name: 'Send message' }).click();
    expect((await sent).status()).toBe(201);
    await reader.goto(path);
    const received = reader.getByLabel('Voice message.wav').last();
    await expect.poll(() => received.evaluate(audio => audio.duration)).toBeGreaterThan(0);
    await received.evaluate(audio => audio.play());
    await expect.poll(() => received.evaluate(audio => audio.currentTime)).toBeGreaterThan(0);
    await reader.reload();
    await expect(reader.getByText('Browser voice fixture')).toBeVisible();
    await author.evaluate(() => {
      navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Fixture permission denied', 'NotAllowedError'); };
    });
    await menu();
    await author.getByRole('menuitem', { name: 'Record voice message' }).click();
    await author.getByRole('button', { name: 'Start recording' }).click();
    await expect(author.getByRole('region', { name: 'Voice recording' }).getByRole('alert')).toContainText('browser permissions');
    await author.getByRole('button', { name: 'Cancel recording' }).click();
    console.log('PASS RTC-disabled Chromium records, cancels, previews, sends and plays protected audio after reload');

    await menu();
    await author.getByRole('menuitem', { name: 'Formatting tools' }).click();
    const input = author.getByRole('textbox', { name: 'Message input' });
    await input.fill('Formatted browser fixture');
    await input.press('Control+a');
    await author.getByRole('button', { name: 'Bold', exact: true }).click();
    await author.getByRole('button', { name: 'Send message' }).click();
    await expect(author.locator('strong').getByText('Formatted browser fixture', { exact: true })).toBeVisible();

    await input.fill('/hive/' + hiveId + '/events/' + postId);
    await author.getByRole('button', { name: 'Send message' }).click();
    await author.getByRole('button', { name: 'Preview plan' }).last().click();
    const planCard = author.getByRole('complementary', { name: 'Link preview' });
    await expect(planCard.getByRole('link')).toBeVisible();
    await planCard.getByRole('button', { name: 'Going', exact: true }).click();
    await expect(planCard).toContainText('Your RSVP is going.');
    await planCard.screenshot({ path: join(tmpdir(), 'truehive-8-plan-card.png') });
    await input.fill('/hive/' + otherHiveId + '/events/' + postId);
    await author.getByRole('button', { name: 'Send message' }).click();
    await author.getByRole('button', { name: 'Preview plan' }).last().click();
    await expect(author.getByRole('complementary', { name: 'Link preview' }).last()).toContainText('Preview unavailable');
    await author.getByRole('button', { name: 'Hide preview' }).last().click();


    const shared = '/hive/' + hiveId + '/events/' + postId;
    const restricted = '/hive/' + otherHiveId + '/events/' + postId;
    if (!await author.getByRole('button', { name: 'Bold', exact: true }).isVisible()) { await author.getByRole('button', { name: 'Formatting', exact: true }).click(); }
    const heading = 'Two plans to review';
    await input.fill(heading + ' http://127.0.0.1/ [Workshop plan](' + shared + ') and ' + restricted);
    await input.evaluate((field, count) => field.setSelectionRange(0, count), heading.length);
    await author.getByRole('button', { name: 'Bold', exact: true }).click();
    await author.getByRole('button', { name: 'Send message' }).click();
    const mixed = author.locator('.hc-msg-row').filter({ hasText: 'Two plans to review' });
    await expect(mixed.locator('.hc-formatted-message strong')).toContainText('Two plans to review');
    await expect(mixed.getByRole('button', { name: 'Preview plan' })).toHaveCount(2);
    await expect(mixed).not.toContainText(restricted);
    let transient = true;
    await author.route('**/messages/*/resource?*', async route => {
      if (transient) {
        transient = false;
        await route.fulfill({ status: 503, json: { error: 'Fixture temporary failure' } });
      } else await route.fallback();
    });
    await mixed.getByRole('button', { name: 'Preview plan' }).first().click();
    await expect(mixed.getByText('Preview could not load.')).toBeVisible();
    await mixed.getByRole('button', { name: 'Retry preview' }).click();
    await expect(mixed.getByRole('link', { name: 'Conversation Plan fixture' })).toBeVisible();
    await mixed.getByRole('button', { name: 'Preview plan' }).click();
    const previews = mixed.getByRole('complementary', { name: 'Link preview' });
    await expect(previews.last()).toContainText('Preview unavailable');
    await expect(previews.last().getByRole('link')).toHaveCount(0);
    await mixed.screenshot({ path: join(tmpdir(), 'truehive-10b4-multi-resource.png') });
    await mixed.getByRole('button', { name: 'Hide preview' }).first().click();
    await mixed.getByRole('button', { name: 'Hide preview' }).first().click();
    console.log('PASS formatted multi-resource shares, transient retry and unavailable privacy');

    await mixed.getByRole('button', { name: 'Preview external link' }).click();
    await expect(mixed.getByText('Preview unavailable')).toBeVisible();

    await input.fill('Schedule through Chat');
    await menu();
    await author.getByRole('menuitem', { name: 'Schedule message', exact: true }).click();
    const dialog = author.getByRole('dialog', { name: 'Scheduled messages and reminders' });
    await dialog.getByRole('button', { name: 'Schedule message' }).click();
    await expect(dialog.getByText('Message scheduled.')).toBeVisible();
    await dialog.screenshot({ path: join(tmpdir(), 'truehive-6-scheduled.png') });
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog.getByText('Action canceled.')).toBeVisible();
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await author.getByRole('button', { name: 'Room notifications' }).click();
    const preferences = author.getByRole('dialog', { name: 'Room notifications' });
    await preferences.getByLabel('Notify me about').selectOption('mentions');
    await preferences.getByRole('button', { name: 'Save preferences' }).click();
    await expect(preferences.getByText('Room notification preferences saved.')).toBeVisible();
    await author.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await expect(author.locator('html')).toHaveAttribute('data-theme', 'light');
    for (const width of [850, 390]) {
      await author.setViewportSize({ width, height: 850 });
      await expect.poll(() => preferences.evaluate(element => {
        const box = element.getBoundingClientRect();
        return box.left >= 0 && box.right <= window.innerWidth;
      })).toBe(true);
      await preferences.screenshot({ path: join(tmpdir(), 'truehive-6-room-preferences-' + width + '.png') });
    }

    console.log('PASS formatting, authorized Plan preview, safe external fallback, scheduling and room preferences from Chat');
    await preferences.getByRole('button', { name: 'Close' }).click();
    await author.setViewportSize({ width: 1440, height: 900 });
    await author.reload();
    await author.getByRole('button', { name: 'Preview goal' }).click();
    await expect(author.getByRole('complementary', { name: 'Link preview' })).toContainText('Shared fixture goal');
    await author.getByRole('button', { name: 'Hide preview' }).click();
    await author.getByRole('button', { name: 'Preview idea' }).click();
    await expect(author.getByRole('complementary', { name: 'Link preview' })).toContainText('Preview unavailable');
    await expect(author.getByText('Archived title stays private')).toHaveCount(0);
    const safe = author.locator('strong').filter({ hasText: 'Safe fixture' });
    await expect(safe).toBeVisible();
    await expect(author.locator('[onerror], a[href^="javascript:"]')).toHaveCount(0);
    console.log('PASS Goal preview, archived Idea fallback and sanitized formatting in Chromium');

    const privatePath = appBase + '/messages/' + conversationId;
    await author.goto(privatePath);
    await reader.goto(privatePath);
    await author.getByRole('button', { name: 'Record voice message', exact: true }).click();
    await author.getByRole('button', { name: 'Start recording' }).click();
    await expect(author.getByRole('region', { name: 'Voice recording' })).toContainText('Recording');
    await author.getByRole('button', { name: 'Cancel recording' }).click();
    await expect.poll(() => author.evaluate(() => voiceTracks.every(track => track.readyState === 'ended'))).toBe(true);
    await author.getByRole('button', { name: 'Record voice message', exact: true }).click();
    await author.getByRole('button', { name: 'Start recording' }).click();
    await expect(author.getByRole('button', { name: 'Stop recording' })).toBeVisible();
    await expect.poll(() => author.getByLabel('Recording duration').textContent()).toContain('1 /');
    await author.getByRole('button', { name: 'Stop recording' }).click();
    await expect(author.getByLabel('Preview voice recording')).toBeVisible();
    await author.getByRole('region', { name: 'Voice recording' }).screenshot({ path: join(tmpdir(), 'truehive-6b-private-voice.png') });
    await author.getByRole('button', { name: 'Attach recording' }).click();
    await author.getByRole('button', { name: 'Send voice message' }).click();
    await expect(author.getByLabel('Voice message')).toHaveCount(2);
    await reader.reload();
    await expect(reader.getByLabel('Voice message')).toHaveCount(2);
    const audio = reader.getByLabel('Voice message').last();
    await expect.poll(() => audio.evaluate(node => node.readyState)).toBeGreaterThan(0);
    await audio.evaluate(node => node.play());
    await expect.poll(() => audio.evaluate(node => node.currentTime)).toBeGreaterThan(0);
    await author.getByRole('button', { name: 'Schedule message', exact: true }).click();
    const privateDialog = author.getByRole('dialog', { name: 'Scheduled messages and reminders' });
    await privateDialog.getByRole('textbox', { name: 'Message' }).fill('Private browser schedule');
    await privateDialog.getByRole('button', { name: 'Schedule message' }).click();
    await expect(privateDialog).toContainText('Private browser schedule');
    await privateDialog.screenshot({ path: join(tmpdir(), 'truehive-6b-private-schedule.png') });
    await privateDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(privateDialog).not.toContainText('Private browser schedule');
    console.log('PASS standalone Private Messages browser recording, explicit sending, reload playback and scheduling');
  } finally {
    await browser.close();
  }
}


export async function verifyInteractiveTools({ appBase, apiBase, hiveId, channelId, pollId, user }) {
  const browser = await chromium.launch();
  try {
    const context = await fixtureContext(browser, apiBase, user);
    const page = await context.newPage();
    await page.goto(appBase + '/hive/' + hiveId + '/chat/' + channelId);
    await page.getByRole('button', { name: 'Preview availability poll' }).click();
    const card = page.getByRole('complementary', { name: 'Link preview' });
    const slot = card.getByRole('combobox').first();
    await slot.selectOption('if_needed');
    await expect(slot).toHaveValue('if_needed');
    const canonical = await fetch(apiBase + '/api/hives/' + hiveId + '/tools/find_time/polls/' + pollId, {
      headers: { cookie: user.cookie },
    });
    expect((await canonical.json()).poll.slots[0].viewer_answer).toBe('if_needed');
    await card.screenshot({ path: join(tmpdir(), 'truehive-8-availability-card.png') });
    await page.getByRole('button', { name: 'Add to this message' }).click();
    await page.getByRole('menuitem', { name: 'Icebreaker' }).click();
    const dialog = page.getByRole('dialog', { name: 'Icebreaker prompts' });
    const before = await dialog.locator('p').textContent();
    await dialog.getByRole('button', { name: 'Another prompt' }).click();
    await expect(dialog.locator('p')).not.toHaveText(before);
    await dialog.getByRole('button', { name: 'Add to draft' }).click();
    await expect(page.getByRole('textbox', { name: 'Message input' })).not.toHaveValue('');
    console.log('PASS authenticated Chromium availability voting and explicit icebreaker drafting');
  } finally { await browser.close(); }
}
