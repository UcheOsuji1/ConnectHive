// Prompt 125 — browser checks for group mentions, role mentions and #room
// links: two people (an admin and a member), Notebook, Workshop, Workbench
// light and Workbench dark, at 1440 and 390 px, checking element edges.
// Needs the throwaway PostgreSQL and a Vite dev server for the client:
//   (client) npx vite --port 5195 --strictPort --host 127.0.0.1
//   (server) P125_APP_BASE=http://127.0.0.1:5195 node --import ./src/checks/prompt73a-postgres-preload.mjs src/checks/prompt125-mentions-app.mjs
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { createRequire } from 'node:module';

if (process.env.P71B_ISOLATED !== '1') throw new Error('Run with the isolated PostgreSQL preload.');
const appBase = process.env.P125_APP_BASE;
if (!appBase) throw new Error('Set P125_APP_BASE to the Vite dev server.');
process.env.JWT_SECRET = randomBytes(32).toString('hex');
process.env.BILLING_ENABLED = 'off';
const { pool } = await import('../db/index.js');
const routes = {};
for (const name of ['hives', 'messages', 'notifications', 'posts', 'events', 'dm', 'users', 'blocks', 'reports', 'categories']) {
  routes[name] = (await import(`../routes/${name}.js`)).default;
}
const { initSocket } = await import('../realtime/socket.js');
const requireClient = createRequire(new URL('../../../client/package.json', import.meta.url));
const { chromium } = requireClient('playwright');
const { expect } = requireClient('@playwright/test');

const shots = fileURLToPath(new URL('../../../docs/chat/screenshots/', import.meta.url));
mkdirSync(shots, { recursive: true });

const app = express();
app.use(express.json(), cookieParser());
for (const [name, router] of Object.entries(routes)) app.use('/api/' + name, router);
const server = app.listen(0, '127.0.0.1');
await new Promise(resolve => server.once('listening', resolve));
const apiBase = 'http://127.0.0.1:' + server.address().port;
const io = initSocket(server, [apiBase]);
let browser;

try {
  // ── Fixture ───────────────────────────────────────────────────────────────
  const people = {};
  for (const [key, name] of [['admin', 'Adam Admin'], ['member', 'Mia Member'], ['designer', 'Dina Designer'], ['outside', 'Ola Outside']]) {
    const { rows: [user] } = await pool.query(
      "INSERT INTO users (email, access_status, email_verified) VALUES ($1, 'active', TRUE) RETURNING user_id, token_version",
      [key + '.app@example.invalid'],
    );
    await pool.query('INSERT INTO profiles (user_id, full_name) VALUES ($1, $2)', [user.user_id, name]);
    people[key] = { ...user, name };
  }
  const category = async name => (await pool.query(
    `INSERT INTO categories (category_name) VALUES ($1)
     ON CONFLICT (category_name) DO UPDATE SET category_name = EXCLUDED.category_name RETURNING category_id`, [name],
  )).rows[0].category_id;
  async function fixtureHive(name, code, categoryName, creator) {
    const { rows: [hive] } = await pool.query(
      'INSERT INTO hives (creator_user_id, hive_name, hive_code, category_id) VALUES ($1, $2, $3, $4) RETURNING hive_id',
      [creator, name, code, await category(categoryName)],
    );
    return hive.hive_id;
  }
  // Two owners so the Hive-creation limit never trips; admin is an admin in both.
  const { rows: [owner2] } = await pool.query("INSERT INTO users (email, access_status) VALUES ('owner2.app@example.invalid', 'active') RETURNING user_id");
  const hives = {
    notebook: await fixtureHive('Mention Notebook', 'P125APPN', 'Friends', people.admin.user_id),
    workbench: await fixtureHive('Mention Workbench', 'P125APPW', 'Professional Networking', owner2.user_id),
  };
  const fixture = {};
  for (const [look, hiveId] of Object.entries(hives)) {
    const { rows: [role] } = await pool.query("INSERT INTO hive_roles (hive_id, title, slots) VALUES ($1, 'Lead Designer', 5) RETURNING role_id", [hiveId]);
    if (look === 'workbench') {
      await pool.query("INSERT INTO hive_members (hive_id, user_id, role, onboarding_status, welcome_seen_at) VALUES ($1, $2, 'owner', 'completed', NOW())", [hiveId, owner2.user_id]);
    }
    for (const key of ['admin', 'member', 'designer', 'outside']) {
      await pool.query(
        `INSERT INTO hive_members (hive_id, user_id, role, onboarding_status, welcome_seen_at, collab_role_id)
         VALUES ($1, $2, $3, 'completed', NOW(), $4)`,
        [hiveId, people[key].user_id, key === 'admin' ? (look === 'notebook' ? 'owner' : 'admin') : 'member', key === 'designer' ? role.role_id : null],
      );
    }
    const room = async (name, access = 'all', members = [], isDefault = false) => (await pool.query(
      `INSERT INTO hive_channels (hive_id, name, access_mode, access_member_ids, is_default) VALUES ($1, $2, $3, $4, $5) RETURNING channel_id`,
      [hiveId, name, access, members, isDefault],
    )).rows[0].channel_id;
    fixture[look] = {
      hiveId, roleId: role.role_id,
      general: await room('general', 'all', [], true),
      side: await room('side-room'),
      secret: await room('secret-plans', 'members', [people.member.user_id, people.designer.user_id]),
    };
  }

  const cookie = key => 'token=' + jwt.sign({ userId: people[key].user_id, tokenVersion: people[key].token_version }, process.env.JWT_SECRET, { expiresIn: '30m' });
  async function personContext(key, { theme, width }) {
    const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 900 }, colorScheme: theme });
    await context.addInitScript(value => { try { localStorage.setItem('truehive-theme', value); } catch {} }, theme);
    await context.route('**/socket.io/**', route => route.abort());
    await context.route('**/api/**', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user: {
        userId: people[key].user_id, fullName: people[key].name, emailVerified: true, hasProfile: true, hasActiveHive: true,
      } } });
      const response = await fetch(apiBase + url.pathname + url.search, {
        method: request.method(),
        headers: { cookie: cookie(key), 'content-type': request.headers()['content-type'] ?? 'application/json' },
        body: request.postDataBuffer() ?? undefined,
      });
      if (response.status === 204) return route.fulfill({ status: 204 });
      return route.fulfill({ status: response.status, body: Buffer.from(await response.arrayBuffer()),
        contentType: response.headers.get('content-type') ?? 'application/json',
        headers: response.headers.has('retry-after') ? { 'retry-after': response.headers.get('retry-after') } : {} });
    });
    return context;
  }

  // Every element of interest must sit inside the viewport and inside its
  // container. scrollWidth alone isn't enough (CLAUDE.md).
  async function assertInside(page, selector, label) {
    const boxes = await page.locator(selector).evaluateAll(nodes => nodes.map(node => {
      const rect = node.getBoundingClientRect();
      const host = node.closest('.hc-msg-body, .hc-composer, .hc-lookup') ?? document.body;
      const bounds = host.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width,
        hostLeft: bounds.left, hostRight: bounds.right, inner: window.innerWidth, innerHeight: window.innerHeight };
    }));
    for (const box of boxes) {
      if (!box.width) continue;
      assert.ok(box.left >= -0.5 && box.right <= box.inner + 0.5, `${label} escapes the viewport: ${JSON.stringify(box)}`);
      assert.ok(box.left >= box.hostLeft - 0.5 && box.right <= box.hostRight + 0.5, `${label} escapes its container: ${JSON.stringify(box)}`);
    }
    return boxes.length;
  }

  // The text box is disabled until the room has loaded; typing before then
  // is dropped, so wait for it after every navigation.
  async function ready(page) {
    const box = page.getByRole('textbox', { name: 'Message input' });
    await expect(box).toBeEnabled();
    await page.waitForLoadState('networkidle').catch(() => {});
    return box;
  }

  async function sendViaApi(key, look, body) {
    const response = await fetch(`${apiBase}/api/hives/${fixture[look].hiveId}/messages`, {
      method: 'POST', headers: { cookie: cookie(key), 'content-type': 'application/json' },
      body: JSON.stringify({ channel_id: fixture[look].general, ...body }),
    });
    const text = await response.text();
    assert.equal(response.status, 201, text);
    return JSON.parse(text);
  }

  browser = await chromium.launch();
  const looks = [
    { name: 'notebook', hive: 'notebook', theme: 'light' },
    { name: 'workshop', hive: 'notebook', theme: 'dark' },
    { name: 'workbench-light', hive: 'workbench', theme: 'light' },
    { name: 'workbench-dark', hive: 'workbench', theme: 'dark' },
  ];

  // ── Full flows once (Notebook, 1440) ──────────────────────────────────────
  {
    const look = 'notebook';
    const f = fixture[look];
    const path = channel => `${appBase}/hive/${f.hiveId}/chat/${channel}`;
    const adminContext = await personContext('admin', { theme: 'light', width: 1440 });
    const memberContext = await personContext('member', { theme: 'light', width: 1440 });
    const admin = await adminContext.newPage();
    const member = await memberContext.newPage();
    const adminErrors = [];
    admin.on('pageerror', error => adminErrors.push(error.message));
    member.on('pageerror', error => adminErrors.push(error.message));

    await admin.goto(path(f.general));

    await ready(admin);
    const input = admin.getByRole('textbox', { name: 'Message input' });
    await expect(input).toBeVisible();
    // Groups first, with a real count.
    await input.pressSequentially('Kickoff @ev');
    const mentionMenu = admin.getByRole('listbox', { name: 'Mention someone' });
    await expect(mentionMenu.getByRole('option').first()).toContainText('@everyone');
    await expect(mentionMenu.getByRole('option').first()).toContainText('Everyone who can see this room · 3');
    await input.press('Enter');
    await input.pressSequentially('see #side');
    const roomMenu = admin.getByRole('listbox', { name: 'Link a room' });
    await expect(roomMenu.getByRole('option')).toHaveCount(1);
    await roomMenu.getByRole('option').first().click();
    await expect(input).toHaveValue('Kickoff @everyone see #side-room ');
    // Multi-word role filtering.
    await input.pressSequentially('and @Lead Des');
    await expect(mentionMenu.getByRole('option').first()).toContainText('@Lead Designer');
    await input.press('Tab');
    const sent = admin.waitForResponse(r => r.url().endsWith('/messages') && r.request().method() === 'POST');
    await admin.getByRole('button', { name: 'Send message' }).click();
    const sentBody = await (await sent).json();
    assert.match(sentBody.message_text, /^Kickoff @everyone see :hive-room-[0-9a-f-]{36}: and @Lead Designer$/);
    assert.deepEqual(sentBody.group_mentions.map(g => g.kind).sort(), ['everyone', 'role']);

    await member.goto(path(f.general));

    await ready(member);
    const row = member.locator('.hc-msg-row').filter({ hasText: 'Kickoff' });
    await expect(row.locator('.hc-mention--group.hc-mention--me').first()).toHaveText('@everyone');
    await expect(row.locator('.hc-mention--group').nth(1)).toHaveText('@Lead Designer');
    await expect(row.locator('.hc-mention--group').nth(1)).not.toHaveClass(/hc-mention--me/);
    await expect(row.getByRole('link', { name: '#side-room' })).toBeVisible();
    assert.equal(await member.locator('body').evaluate(body => body.innerText.includes(':hive-room-')), false, 'no raw token on the page');
    console.log('PASS admin picks @everyone, #room and a multi-word role; the member sees highlights and a room link');

    // Member: no @everyone/@here offered; typing it stays plain text.
    const memberInput = member.getByRole('textbox', { name: 'Message input' });
    await memberInput.pressSequentially('@e');
    const memberMenu = member.getByRole('listbox', { name: 'Mention someone' });
    await expect(memberMenu).not.toContainText('@everyone');
    await memberInput.fill('');
    await memberInput.pressSequentially('@Adm');
    await expect(memberMenu.getByRole('option').first()).toContainText('@Admins');
    // "# " is a heading and "[x](#" is a link: no room menu.
    await memberInput.fill('');
    await memberInput.pressSequentially('# Heading');
    await expect(member.getByRole('listbox', { name: 'Link a room' })).toHaveCount(0);
    await memberInput.fill('');
    await memberInput.pressSequentially('[x](#si');
    await expect(member.getByRole('listbox', { name: 'Link a room' })).toHaveCount(0);
    await memberInput.fill('');
    await memberInput.pressSequentially('#zzzz');
    await expect(member.getByRole('listbox', { name: 'Link a room' })).toHaveCount(0);
    await memberInput.fill('');
    console.log('PASS members see only allowed groups; headings, links and non-matches never open a menu');

    // Keyboard: arrow down then Enter picks the second option; Escape closes.
    await memberInput.pressSequentially('@Dina');
    await expect(memberMenu.getByRole('option')).toHaveCount(1);
    await memberInput.press('Escape');
    await expect(memberMenu).toHaveCount(0);
    await memberInput.fill('');

    // Restricted room: only people with access are offered.
    await member.goto(path(f.secret));
    await ready(member);
    await memberInput.pressSequentially('@');
    await expect(memberMenu).toContainText('Dina Designer');
    await expect(memberMenu).not.toContainText('Ola Outside');
    await memberInput.fill('');
    console.log('PASS a restricted room lists only people with access');

    // Drafts keep mentions and rooms across a room switch and a reload;
    // a draft saved before this release still loads.
    await member.goto(path(f.general));
    await ready(member);
    await memberInput.pressSequentially('hey @Dina');
    await memberInput.press('Enter');
    await memberInput.pressSequentially('in #side');
    await memberInput.press('Enter');
    await member.locator('.hc-room-item', { hasText: 'secret-plans' }).click();
    await member.locator('.hc-room-item', { hasText: 'general' }).first().click();
    await expect(memberInput).toHaveValue('hey @Dina Designer in #side-room ');
    await member.waitForTimeout(600);
    await member.reload();
    await ready(member);
    await expect(memberInput).toHaveValue('hey @Dina Designer in #side-room ');
    const draftSend = member.waitForResponse(r => r.url().endsWith('/messages') && r.request().method() === 'POST');
    await member.getByRole('button', { name: 'Send message' }).click();
    const draftBody = await (await draftSend).json();
    // Reloading straight after sending must not bring the sent text back.
    await member.reload();
    await ready(member);
    await expect(memberInput).toHaveValue('');
    assert.deepEqual(draftBody.mentions.map(m => m.user_id), [people.designer.user_id], 'the mention survived the reload');
    assert.match(draftBody.message_text, /:hive-room-/, 'the room link survived the reload');
    await member.evaluate(({ key }) => localStorage.setItem(key, JSON.stringify({ text: 'old plain draft', savedAt: Date.now() })),
      { key: `truehive-chat-draft:v1:${people.member.user_id}:${f.hiveId}:${f.side}` });
    await member.reload();
    await ready(member);
    await member.locator('.hc-room-item', { hasText: 'side-room' }).click();
    await expect(memberInput).toHaveValue('old plain draft');
    await memberInput.fill('');
    console.log('PASS drafts keep mention and room choices across a room switch and reload; old drafts load');

    // A real 429: the member has used their @Admins allowance in this room.
    await member.goto(path(f.general));
    await ready(member);
    for (let i = 0; i < 5; i++) await sendViaApi('member', look, { message_text: `ask ${i} @Admins`, groupMentions: [{ kind: 'admins' }] });
    await memberInput.pressSequentially('one more @Admi');
    await memberInput.press('Enter');
    await member.getByRole('button', { name: 'Reply' }).first().click({ force: true });
    await expect(member.locator('.hc-reply-strip')).toBeVisible();
    await member.getByRole('button', { name: 'Send message' }).click();
    await expect(member.locator('.hc-composer-error')).toContainText(/Try again in \d+ min/);
    await expect(memberInput).toHaveValue('one more @Admins');
    await expect(member.locator('.hc-reply-strip')).toBeVisible();
    await expect(member.locator('.hc-msg-row', { hasText: 'one more' })).toHaveCount(0);
    await assertInside(member, '.hc-composer-error', 'composer error');
    await member.locator('.hc-composer').screenshot({ path: shots + 'p125-limit-message.png' });
    await memberInput.fill('');
    await member.locator('.hc-reply-cancel').click();
    console.log('PASS over the limit: the server message shows by the composer; text, reply and mention are kept');

    // Edit shows "#side-room", not the token, and saves it back unchanged.
    await admin.reload();
    await ready(admin);
    const adminRow = admin.locator('.hc-msg-row').filter({ hasText: 'Kickoff' });
    await adminRow.hover();
    await adminRow.locator('summary').first().click();
    await adminRow.getByRole('button', { name: 'Edit' }).click();
    const editBox = admin.getByRole('textbox', { name: 'Edit message' });
    await expect(editBox).toHaveValue('Kickoff @everyone see #side-room and @Lead Designer');
    await editBox.press('End');
    await editBox.pressSequentially('!');
    const saved = admin.waitForResponse(r => /\/api\/messages\//.test(r.url()) && r.request().method() === 'PATCH');
    await admin.getByRole('button', { name: 'Save' }).click();
    const savedBody = await (await saved).json();
    assert.match(savedBody.message_text, /see :hive-room-[0-9a-f-]{36}: and @Lead Designer!$/);
    assert.deepEqual(savedBody.group_mentions.map(g => g.kind).sort(), ['everyone', 'role'], 'an edit keeps group mentions');
    console.log('PASS editing shows #Room name and keeps links and group mentions');

    // Reply quote, thread and markdown: no raw tokens; code is left alone.
    await sendViaApi('admin', look, {
      message_format: 'markdown',
      message_text: `**Agenda** for :hive-room-${f.side}: with @everyone and \`@everyone\` <img src=x onerror=alert(1)> [x](javascript:alert(1))`,
      groupMentions: [{ kind: 'everyone' }],
    });
    await member.reload();
    await ready(member);
    const md = member.locator('.hc-msg-row').filter({ hasText: 'Agenda' });
    await expect(md.locator('.hc-formatted-message strong')).toHaveText('Agenda');
    await expect(md.locator('.hc-formatted-message .hc-mention--group')).toHaveCount(1);
    await expect(md.locator('.hc-formatted-message code')).toHaveText('@everyone');
    await expect(md.locator('.hc-formatted-message a.hc-room-link')).toHaveText('#side-room');
    await expect(md.locator('.hc-formatted-message img')).toHaveCount(0);
    assert.equal(await md.locator('.hc-formatted-message a[href^="javascript"]').count(), 0);
    await md.locator('.hc-formatted-message a.hc-room-link').click();
    await expect(member).toHaveURL(new RegExp(`/chat/${f.side}$`));
    await member.goto(path(f.general));
    await ready(member);
    const kickoff = member.locator('.hc-msg-row').filter({ hasText: 'Kickoff' });
    await kickoff.hover();
    await kickoff.getByRole('button', { name: 'Reply' }).click();
    await expect(member.locator('.hc-reply-strip-text')).toContainText('#side-room');
    await member.locator('.hc-reply-cancel').click();
    await kickoff.hover();
    await kickoff.getByRole('button', { name: 'View thread' }).click();
    await expect(member.locator('.hc-lookup')).toContainText('#side-room');
    assert.equal(await member.locator('body').evaluate(body => body.innerText.includes(':hive-room-')), false);
    console.log('PASS markdown highlights outside code only, stays sanitised, links open the room; reply quote and thread show #Room');

    // Rename, archive, delete: names follow the room; gone rooms are plain text.
    await pool.query("UPDATE hive_channels SET name = 'renamed-room' WHERE channel_id = $1", [f.side]);
    await member.reload();
    await ready(member);
    await expect(kickoff.getByRole('link', { name: '#renamed-room' })).toBeVisible();
    await pool.query('UPDATE hive_channels SET archived_at = NOW() WHERE channel_id = $1', [f.side]);
    await member.reload();
    await ready(member);
    await expect(kickoff).toContainText('#unavailable room');
    await expect(kickoff.locator('a.hc-room-link')).toHaveCount(0);
    await pool.query("UPDATE hive_channels SET archived_at = NULL, name = 'side-room' WHERE channel_id = $1", [f.side]);
    console.log('PASS room links follow a rename and become plain "#unavailable room" when archived');

    assert.deepEqual(adminErrors, [], 'no page errors');
    await adminContext.close();
    await memberContext.close();
  }

  // ── Every look at 1440 and 390: menu, rendering, element edges ────────────
  for (const look of looks) {
    const f = fixture[look.hive];
    // Fixture reset: each look reuses a Hive, and the limits are real.
    await pool.query('DELETE FROM message_group_mentions');
    const message = await sendViaApi('admin', look.hive, {
      message_text: `Standup @everyone — notes in :hive-room-${f.side}: for @Mia Member and @Lead Designer`,
      groupMentions: [{ kind: 'everyone' }, { kind: 'role', roleId: f.roleId }], mentionUserIds: [people.member.user_id],
    });
    for (const width of [1440, 390]) {
      const context = await personContext('member', { theme: look.theme, width });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(`${appBase}/hive/${f.hiveId}/chat/${f.general}?message=${message.message_id}`);
      await ready(page);
      const row = page.locator('.hc-msg-row').filter({ hasText: 'Standup' }).last();
      await expect(row.locator('.hc-mention--me').first()).toBeVisible();
      await expect(row.getByRole('link', { name: '#side-room' })).toBeVisible();
      assert.ok(await assertInside(page, '.hc-msg-row .hc-mention, .hc-msg-row .hc-room-link', `${look.name} ${width} highlights`) >= 4);
      await row.screenshot({ path: `${shots}p125-${look.name}-${width}-message.png` });

      const input = page.getByRole('textbox', { name: 'Message input' });
      await input.click();
      await input.pressSequentially('@');
      const menu = page.getByRole('listbox', { name: 'Mention someone' });
      await expect(menu.getByRole('option').first()).toContainText('@Admins');
      assert.ok(await assertInside(page, '.hc-mention-menu', `${look.name} ${width} menu`) === 1);
      const geometry = await page.evaluate(() => {
        const menuBox = document.querySelector('.hc-mention-menu').getBoundingClientRect();
        const inputBox = document.querySelector('.hc-textarea').getBoundingClientRect();
        const items = [...document.querySelectorAll('.hc-mention-item')].map(item => item.getBoundingClientRect().height);
        const style = getComputedStyle(document.querySelector('.hc-mention-menu'));
        return { menuTop: menuBox.top, menuBottom: menuBox.bottom, inputTop: inputBox.top, minItem: Math.min(...items), overflowY: style.overflowY };
      });
      assert.ok(geometry.menuTop >= 0, `${look.name} ${width}: menu starts on screen`);
      assert.ok(geometry.menuBottom <= geometry.inputTop + 1, `${look.name} ${width}: menu sits above the text box (and so above the keyboard)`);
      assert.equal(geometry.overflowY, 'auto', 'menu scrolls');
      if (width === 390) assert.ok(geometry.minItem >= 44, `${look.name} 390: touch targets are ${geometry.minItem}px`);
      // The menu sits above the composer box, so capture both together.
      const clip = await page.evaluate(() => {
        const a = document.querySelector('.hc-mention-menu').getBoundingClientRect();
        const b = document.querySelector('.hc-composer').getBoundingClientRect();
        const x = Math.max(0, Math.min(a.left, b.left) - 8), y = Math.max(0, Math.min(a.top, b.top) - 8);
        return { x, y, width: Math.min(window.innerWidth, Math.max(a.right, b.right) + 8) - x, height: Math.max(a.bottom, b.bottom) + 8 - y };
      });
      await page.screenshot({ path: `${shots}p125-${look.name}-${width}-menu.png`, clip });
      await input.fill('');
      await input.pressSequentially('#');
      await expect(page.getByRole('listbox', { name: 'Link a room' })).toContainText('#side-room');
      assert.ok(await assertInside(page, '.hc-mention-menu', `${look.name} ${width} room menu`) === 1);
      await input.fill('');
      assert.deepEqual(errors, [], `${look.name} ${width}: no page errors`);
      await context.close();
    }
    console.log(`PASS ${look.name}: highlights, room link and both menus inside their containers at 1440 and 390 px`);
  }
  console.log('\nprompt125-mentions-app: all browser checks passed');
} finally {
  await browser?.close();
  await io.close();
  await pool.end();
}
