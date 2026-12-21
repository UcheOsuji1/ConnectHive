import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mock, test } from 'node:test';
import express from 'express';
import cookieParser from 'cookie-parser';

const tempRequire = createRequire(join(tmpdir(), 'truehive-p71b-tools', 'package.json'));
const { PGlite } = await import(pathToFileURL(tempRequire.resolve('@electric-sql/pglite')).href);
const clientRequire = createRequire(new URL('../../../client/package.json', import.meta.url));
const { chromium } = clientRequire('playwright');

test('authenticated browsers share their own read events and never another user\'s', async () => {
  const fixture = new PGlite();
  process.env.JWT_SECRET = randomBytes(48).toString('hex');
  process.env.NODE_ENV = 'test';
  process.env.BILLING_ENABLED = 'off';
  const guarded = [];
  const useFixture = async (path, exports) => {
    guarded.push(await mock.module(new URL(path, import.meta.url).href, { exports }));
  };
  class ForbiddenDriver { constructor() { throw Error('Network PostgreSQL is unavailable in this fixture'); } }
  guarded.push(await mock.module('pg', { exports: { default: { Pool: ForbiddenDriver, Client: ForbiddenDriver } } }));
  const query = fixture.query.bind(fixture);
  await useFixture('../db/index.js', { query, getClient() { throw Error('Only fixture queries are allowed'); } });
  await useFixture('../lib/activity.js', { touchLastActive() {}, touchActiveDay() {} });
  await useFixture('../lib/billingRuntime.js', { ensureDatabaseNamespace() { throw Error('Billing disabled'); } });
  await useFixture('../lib/billingStore.js', { expireEntitlements: async () => {} });
  await useFixture('../lib/hiveLiveRevocation.js', { runHiveLiveRevocationJob: async () => {} });
  await useFixture('../controllers/dmController.js', { relayTyping: async () => {} });
  let browser, io, listener;
  try {
    const { createAccountSession, setAccountSession } = await import('../lib/accountSessions.js');
    const { requireAuth } = await import('../middleware/auth.js');
    const { initSocket, getIO } = await import('../realtime/socket.js');
    const { advanceRoomRead, getRoomUnreadCounts, markChannelUnread } = await import('../controllers/unreadController.js');
    const [actor, other, hive, room, message] = Array.from({length: 5}, () => randomUUID());
    await fixture.exec(`
      CREATE TABLE users(user_id uuid PRIMARY KEY, token_version integer DEFAULT 1, account_status text DEFAULT 'active',
        access_status text DEFAULT 'active', presence_status text DEFAULT 'online');
      CREATE TABLE profiles(user_id uuid, full_name text);
      CREATE TABLE account_sessions(session_id uuid PRIMARY KEY, user_id uuid, device text, expires_at timestamptz,
        reauthenticated_at timestamptz, last_active timestamptz DEFAULT now(), token_version integer);
      CREATE TABLE hives(hive_id uuid PRIMARY KEY, hive_status text DEFAULT 'active');
      CREATE TABLE hive_members(hive_id uuid, user_id uuid, role text DEFAULT 'member',
        membership_status text DEFAULT 'active', onboarding_status text DEFAULT 'completed', onboarding_screen text);
      CREATE TABLE hive_monetization(hive_id uuid);
      CREATE TABLE billing_subscriptions(hive_id uuid, user_id uuid, access_until timestamptz, access_revoked boolean);
      CREATE TABLE hive_channels(channel_id uuid PRIMARY KEY, hive_id uuid, kind text DEFAULT 'room',
        channel_type text DEFAULT 'text', created_for text, archived_at timestamptz, staff_posts_only boolean,
        attachments_disabled boolean, access_mode text DEFAULT 'all');
      CREATE TABLE messages(message_id uuid PRIMARY KEY, channel_id uuid, sender_user_id uuid, sent_at timestamptz, deleted_at timestamptz);
      CREATE TABLE hive_room_reads(user_id uuid, channel_id uuid, last_read_sent_at timestamptz,
        last_read_message_id uuid, unread_anchor_sent_at timestamptz, unread_anchor_message_id uuid,
        manually_marked_unread boolean, updated_at timestamptz, PRIMARY KEY(user_id, channel_id));
      CREATE FUNCTION hive_room_can_access(room uuid, viewer uuid) RETURNS boolean LANGUAGE sql AS $$
        SELECT EXISTS (SELECT 1 FROM hive_channels c JOIN hive_members hm USING (hive_id)
          WHERE c.channel_id = room AND hm.user_id = viewer AND hm.membership_status = 'active')
      $$;
      CREATE FUNCTION hive_room_read_boundary(uuid, uuid) RETURNS TABLE(sent_at timestamptz, message_id uuid)
        LANGUAGE sql AS $$ SELECT null::timestamptz, null::uuid $$;
    `);
    await query('INSERT INTO users(user_id) VALUES ($1),($2)', [actor, other]);
    await query('INSERT INTO hives(hive_id) VALUES ($1)', [hive]);
    await query('INSERT INTO hive_members(hive_id,user_id) VALUES ($1,$2),($1,$3)', [hive, actor, other]);
    await query('INSERT INTO hive_channels(channel_id,hive_id) VALUES ($1,$2)', [room,hive]);
    await query('INSERT INTO messages VALUES ($1,$2,$3,now(),NULL)', [message,room,other]);
    const tokens = new Map();
    for (const [label, user] of [['actor-a', actor], ['actor-b', actor], ['other', other]]) {
      tokens.set(label, await createAccountSession({query}, user, 1, label));
    }
    assert.equal(new Set([...tokens.values()].map(session => session.sid)).size, 3);

    const app = express();
    app.use(cookieParser(), express.json());
    app.get('/fixture/:label', (req, res) => {
      const session = tokens.get(req.params.label);
      if (!session) return res.sendStatus(404);
      setAccountSession(res, session);
      res.type('html').send(`<!doctype html><output id="unread"></output><script src="/socket.io/socket.io.js"></script>
        <script>
        const channel = ${JSON.stringify(room)}, hive = ${JSON.stringify(hive)};
        const root = '/api/hives/' + hive + '/channels';
        window.events = [];
        const refresh = async () => {
          const response = await fetch(root + '/unread-counts?channelIds=' + channel);
          if (!response.ok) throw Error('read-count authentication failed');
          document.querySelector('#unread').textContent = (await response.json()).counts[channel] ?? 'unavailable';
        };
        const socket = io({transports:['websocket']});
        socket.on('fixture_delivery_canary', () => { window.canary = true; });
        socket.on('room_read_state_changed', async payload => { events.push(payload); await refresh(); });
        socket.on('connect_error', error => { window.fixtureError = error.message; });
        window.addEventListener('error', event => { window.fixtureError = event.message; });
        socket.on('connect', () => socket.emit('join_hive_room', {hiveId:hive}, reply => {
          if (!reply?.ok) { window.fixtureError = JSON.stringify(reply); return; }
          socket.emit('join_channel', {hiveId:hive,channelId:channel}, async joined => {
            if (!joined?.ok) { window.fixtureError = JSON.stringify(joined); return; }
            try { await refresh(); window.ready = true; } catch (error) { window.fixtureError = error.message; }
          });
        }));
        window.advance = () => fetch(root + '/' + channel + '/read', {method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({messageId:${JSON.stringify(message)},resume:true})}).then(response => response.status);
        window.mark = () => fetch(root + '/' + channel + '/mark-unread', {method:'POST'}).then(response => response.status);
        </script>`);
    });
    app.get('/api/hives/:id/channels/unread-counts', requireAuth, getRoomUnreadCounts);
    app.post('/api/hives/:id/channels/:channelId/read', requireAuth, advanceRoomRead);
    app.post('/api/hives/:id/channels/:channelId/mark-unread', requireAuth, markChannelUnread);
    listener = createServer(app);
    const origins = [];
    initSocket(listener, origins);
    io = getIO();
    await new Promise((resolve, reject) => listener.once('error', reject).listen(0, '127.0.0.1', resolve));
    const origin = 'http://127.0.0.1:' + listener.address().port;
    origins.push(origin);
    browser = await chromium.launch();
    const pages = [];
    for (const label of tokens.keys()) {
      const context = await browser.newContext({ serviceWorkers: 'block' });
      await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      await context.routeWebSocket('**/*', socket => {
        if (socket.url().startsWith(origin.replace('http:', 'ws:') + '/socket.io/')) socket.connectToServer();
        else socket.close();
      });
      const page = await context.newPage();
      await page.goto(origin + '/fixture/' + label);
      await page.waitForFunction(() => window.ready === true || window.fixtureError, { }, { timeout: 5000 });
      assert.equal(await page.evaluate(() => window.fixtureError), undefined, label);
      pages.push(page);
    }
    const [a, b, third] = pages;
    assert.equal(io.sockets.adapter.rooms.get('hive:' + hive).size, 3);
    assert.equal(io.sockets.adapter.rooms.get('hive:' + hive + ':ch:' + room).size, 3);
    assert.equal(io.sockets.adapter.rooms.get('user:' + actor).size, 2);
    assert.equal(await b.locator('#unread').textContent(), '1');
    assert.equal(await a.evaluate(() => window.advance()), 200);
    await b.waitForFunction(() => document.querySelector('#unread').textContent === '0' && window.events.length === 1);
    assert.equal(await a.evaluate(() => window.mark()), 200);
    await b.waitForFunction(() => document.querySelector('#unread').textContent === '1' && window.events.length === 2);
    await a.waitForFunction(() => window.events.length === 2);
    for (const page of [a, b]) {
      assert.deepEqual(await page.evaluate(() => window.events.map(item => item.user_id)), [actor, actor]);
    }
    // Positive canary on the same connection after both events bounds the negative check.
    io.to('user:' + other).emit('fixture_delivery_canary');
    await third.waitForFunction(() => window.canary === true);
    assert.deepEqual(await third.evaluate(() => window.events), []);
  } finally {
    await browser?.close();
    if (io) await new Promise(resolve => io.close(resolve));
    else if (listener?.listening) await new Promise(resolve => listener.close(resolve));
    await fixture.close();
    for (const dependency of guarded.reverse()) dependency.restore();
  }
});
