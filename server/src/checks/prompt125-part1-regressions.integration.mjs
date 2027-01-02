// Prompt 125 Part 1 — the bugs that existed before this branch. Uses only the
// request shape origin/main already accepts, so it can be run against the old
// code to show each failure, and against this branch to show the fix.
//   node --import ./src/checks/prompt73a-postgres-preload.mjs src/checks/prompt125-part1-regressions.integration.mjs
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';

if (process.env.P71B_ISOLATED !== '1') throw new Error('Run with the isolated PostgreSQL preload.');
process.env.JWT_SECRET = randomBytes(32).toString('hex');
process.env.BILLING_ENABLED = 'off';
const { pool } = await import('../db/index.js');
const { default: hives } = await import('../routes/hives.js');
const { default: messagesRoutes } = await import('../routes/messages.js');
const { default: notifications } = await import('../routes/notifications.js');
const { initSocket } = await import('../realtime/socket.js');

const app = express();
app.use(express.json(), cookieParser());
app.use('/api/hives', hives);
app.use('/api/messages', messagesRoutes);
app.use('/api/notifications', notifications);
const server = app.listen(0, '127.0.0.1');
await new Promise(resolve => server.once('listening', resolve));
const base = 'http://127.0.0.1:' + server.address().port;
const io = initSocket(server, [base]);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const failures = [];
async function check(label, fn) {
  try { await fn(); console.log('PASS ' + label); }
  catch (error) { failures.push(label); console.log('FAIL ' + label + ' — ' + error.message.split('\n')[0]); }
}

try {
  const people = {};
  for (const [key, name] of [['owner', 'Olive Owner'], ['member', 'Mia Member'], ['designer', 'Dina Designer'], ['outside', 'Ola Outside']]) {
    const { rows: [user] } = await pool.query(
      "INSERT INTO users (email, access_status) VALUES ($1, 'active') RETURNING user_id, token_version", [key + '.p1@example.invalid'],
    );
    await pool.query('INSERT INTO profiles (user_id, full_name) VALUES ($1, $2)', [user.user_id, name]);
    people[key] = { ...user, name };
  }
  const { rows: [hive] } = await pool.query(
    "INSERT INTO hives (creator_user_id, hive_name, hive_code) VALUES ($1, 'Part One', 'P125PRT1') RETURNING hive_id", [people.owner.user_id],
  );
  const hiveId = hive.hive_id;
  for (const key of Object.keys(people)) {
    await pool.query("INSERT INTO hive_members (hive_id, user_id, role, onboarding_status) VALUES ($1, $2, $3, 'completed')",
      [hiveId, people[key].user_id, key === 'owner' ? 'owner' : 'member']);
  }
  const room = async (name, access, members = []) => (await pool.query(
    "INSERT INTO hive_channels (hive_id, name, access_mode, access_member_ids, kind) VALUES ($1, $2, $3, $4, 'room') RETURNING channel_id",
    [hiveId, name, access, members],
  )).rows[0].channel_id;
  const general = await room('general', 'all');
  const secret = await room('secret-plans', 'members', [people.member.user_id, people.designer.user_id]);

  const cookie = key => 'token=' + jwt.sign({ userId: people[key].user_id, tokenVersion: people[key].token_version }, process.env.JWT_SECRET, { expiresIn: '10m' });
  async function http(key, path, body, method = body ? 'POST' : 'GET') {
    const response = await fetch(base + path, { method, headers: { cookie: cookie(key), 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, data: await response.json().catch(() => ({})) };
  }
  const alertsFor = async messageId => {
    await sleep(400);
    return (await pool.query("SELECT user_id, title, body FROM notifications WHERE type = 'mention' AND (link LIKE '%' || $1 OR link LIKE '%' || $2)",
      [messageId, secret])).rows;
  };

  const inSecret = await http('member', `/api/hives/${hiveId}/messages`, {
    channel_id: secret, message_text: 'plans for @Dina Designer and @Ola Outside',
    mentionUserIds: [people.designer.user_id, people.outside.user_id],
  });
  assert.equal(inSecret.status, 201);
  const secretAlerts = await alertsFor(inSecret.data.message_id);

  await check('1. a person mentioned in a restricted room they can see is alerted', async () => {
    assert.ok(secretAlerts.some(a => a.user_id === people.designer.user_id));
  });
  await check('2. someone who cannot see a restricted room cannot be mentioned in it', async () => {
    assert.ok(!inSecret.data.mentions.some(m => m.user_id === people.outside.user_id));
    assert.ok(!secretAlerts.some(a => a.user_id === people.outside.user_id));
  });
  await check('3. a restricted-room alert shows no text and no room name', async () => {
    const alert = secretAlerts.find(a => a.user_id === people.designer.user_id);
    assert.ok(alert, 'no alert to inspect');
    assert.equal(alert.title, 'Mia Member mentioned you in a private room');
    assert.equal(alert.body, null);
  });
  await check('3. the alert leaves list and count once access is removed', async () => {
    await pool.query("INSERT INTO notifications (user_id, type, title, hive_id, link) VALUES ($1, 'mention', 'seeded', $2, $3)",
      [people.designer.user_id, hiveId, `/hive/${hiveId}/chat/${secret}?message=${inSecret.data.message_id}`]);
    await pool.query('UPDATE hive_channels SET access_member_ids = $2 WHERE channel_id = $1', [secret, [people.member.user_id]]);
    const list = await http('designer', '/api/notifications');
    const count = await http('designer', '/api/notifications/unread-count');
    assert.equal(list.data.notifications.filter(n => n.type === 'mention').length, 0, 'still listed');
    assert.equal(count.data.unread_count, 0, 'still counted');
  });
  await check('4. removing and re-adding a mention does not alert again', async () => {
    const sent = await http('owner', `/api/hives/${hiveId}/messages`, { channel_id: general, message_text: 'hi @Mia Member', mentionUserIds: [people.member.user_id] });
    await http('owner', `/api/messages/${sent.data.message_id}`, { message_text: 'hi' }, 'PATCH');
    await http('owner', `/api/messages/${sent.data.message_id}`, { message_text: 'hi @Mia Member', mentionUserIds: [people.member.user_id] }, 'PATCH');
    const rows = (await alertsFor(sent.data.message_id)).filter(a => a.user_id === people.member.user_id);
    assert.equal(rows.length, 1, `${rows.length} alerts`);
  });

  console.log(failures.length ? `\n${failures.length} failing` : '\nall Part 1 regressions pass');
  process.exitCode = failures.length ? 1 : 0;
} finally {
  await io.close();
  await pool.end();
}
