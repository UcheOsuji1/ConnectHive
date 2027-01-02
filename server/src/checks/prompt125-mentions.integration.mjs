// Prompt 125 — group mentions, role mentions, #room links, one alert per
// person per message, restricted-room alerts, limits, scheduled mentions.
// Run ONLY against the throwaway local PostgreSQL:
//   node --import ./src/checks/prompt73a-postgres-preload.mjs src/checks/prompt125-mentions.integration.mjs
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { createRequire } from 'node:module';

if (process.env.P71B_ISOLATED !== '1') throw new Error('Run with the isolated PostgreSQL preload.');
process.env.JWT_SECRET = randomBytes(32).toString('hex');
process.env.BILLING_ENABLED = 'off';
const { pool } = await import('../db/index.js');
const { default: hives } = await import('../routes/hives.js');
const { default: messagesRoutes } = await import('../routes/messages.js');
const { default: notifications } = await import('../routes/notifications.js');
const { initSocket } = await import('../realtime/socket.js');
const { runHiveMessageAction } = await import('../jobs/hiveMessageActionsJob.js');
const { announceScheduledMessage, resetMessageRateForChecks } = await import('../controllers/messagesController.js');
const { labelAppears, typedLength } = await import('../lib/chatMentions.js');
const { messageExcerpt } = await import('../lib/messageExcerpt.js');
const clientRequire = createRequire(new URL('../../../client/package.json', import.meta.url));
const { io: connect } = clientRequire('socket.io-client');

const app = express();
app.use(express.json(), cookieParser());
app.use('/api/hives', hives);
app.use('/api/messages', messagesRoutes);
app.use('/api/notifications', notifications);
const server = app.listen(0, '127.0.0.1');
await new Promise(resolve => server.once('listening', resolve));
const base = 'http://127.0.0.1:' + server.address().port;
const io = initSocket(server, [base]);
const sockets = [];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let passed = 0;
const pass = label => { passed += 1; console.log('PASS ' + label); };

try {
  // ── Fixture ───────────────────────────────────────────────────────────────
  const people = {};
  async function person(key, name) {
    const { rows: [user] } = await pool.query(
      "INSERT INTO users (email, access_status) VALUES ($1, 'active') RETURNING user_id, token_version", [key + '@example.invalid'],
    );
    await pool.query('INSERT INTO profiles (user_id, full_name) VALUES ($1, $2)', [user.user_id, name]);
    people[key] = { ...user, name };
    return user;
  }
  for (const [key, name] of [['owner', 'Olive Owner'], ['admin', 'Adam Admin'], ['member', 'Mia Member'], ['designer', 'Dina Designer'],
    ['quiet', 'Quinn Quiet'], ['roomMuted', 'Rory Roommute'], ['hiveOff', 'Hal Hiveoff'], ['blocker', 'Bea Blocker'],
    ['mentionsOnly', 'Moe Mentionsonly'], ['threadMuted', 'Tess Threadmute'], ['ghost', 'Gus Ghost'], ['offline', 'Ola Offline'],
    ['outsider', 'Otto Outsider'], ['otherOwner', 'Ona Otherhive']]) await person(key, name);
  const { rows: [hive] } = await pool.query(
    "INSERT INTO hives (creator_user_id, hive_name, hive_code) VALUES ($1, 'Mentions Fixture', 'P125MENT') RETURNING hive_id", [people.owner.user_id],
  );
  const hiveId = hive.hive_id;
  const { rows: [otherHive] } = await pool.query(
    "INSERT INTO hives (creator_user_id, hive_name, hive_code) VALUES ($1, 'Other Hive', 'P125OTHR') RETURNING hive_id", [people.otherOwner.user_id],
  );
  const { rows: [designRole] } = await pool.query(
    "INSERT INTO hive_roles (hive_id, title, slots) VALUES ($1, 'Lead Designer', 5) RETURNING role_id", [hiveId],
  );
  const { rows: [reservedRole] } = await pool.query(
    "INSERT INTO hive_roles (hive_id, title, slots) VALUES ($1, 'Everyone', 5) RETURNING role_id", [hiveId],
  );
  const { rows: [foreignRole] } = await pool.query(
    "INSERT INTO hive_roles (hive_id, title, slots) VALUES ($1, 'Lead Designer', 5) RETURNING role_id", [otherHive.hive_id],
  );
  const memberKeys = ['owner', 'admin', 'member', 'designer', 'quiet', 'roomMuted', 'hiveOff', 'blocker', 'mentionsOnly', 'threadMuted', 'ghost', 'offline'];
  for (const key of memberKeys) {
    const role = key === 'owner' ? 'owner' : key === 'admin' ? 'admin' : 'member';
    await pool.query(
      "INSERT INTO hive_members (hive_id, user_id, role, onboarding_status, collab_role_id) VALUES ($1, $2, $3, 'completed', $4)",
      [hiveId, people[key].user_id, role, key === 'designer' ? designRole.role_id : null],
    );
  }
  await pool.query("INSERT INTO hive_members (hive_id, user_id, role, onboarding_status) VALUES ($1, $2, 'owner', 'completed')", [otherHive.hive_id, people.otherOwner.user_id]);
  const room = async (name, extra = {}) => (await pool.query(
    `INSERT INTO hive_channels (hive_id, name, access_mode, access_member_ids, kind) VALUES ($1, $2, $3, $4, $5) RETURNING channel_id`,
    [extra.hive ?? hiveId, name, extra.access ?? 'all', extra.members ?? [], extra.kind ?? 'room'],
  )).rows[0].channel_id;
  const general = await room('general');
  const secret = await room('secret-plans', { access: 'members', members: [people.member.user_id, people.designer.user_id] });
  const other = await room('side-room');
  const foreignRoom = await room('foreign', { hive: otherHive.hive_id });
  const pair = await room('p125-pair', { kind: 'pair' });
  await pool.query('INSERT INTO hive_channel_members (channel_id, user_id) VALUES ($1,$2),($1,$3)', [pair, people.owner.user_id, people.member.user_id]);

  // Settings each fixture person represents.
  await pool.query("UPDATE users SET message_notifications = 'muted' WHERE user_id = $1", [people.quiet.user_id]);
  await pool.query("INSERT INTO hive_room_message_prefs (channel_id, user_id, mode) VALUES ($1, $2, 'muted'), ($1, $3, 'mentions')",
    [general, people.roomMuted.user_id, people.mentionsOnly.user_id]);
  await pool.query('INSERT INTO hive_notification_prefs (hive_id, user_id, mentions) VALUES ($1, $2, FALSE)', [hiveId, people.hiveOff.user_id]);
  await pool.query('INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)', [people.blocker.user_id, people.owner.user_id]);

  const cookie = key => 'token=' + jwt.sign({ userId: people[key].user_id, tokenVersion: people[key].token_version }, process.env.JWT_SECRET, { expiresIn: '10m' });
  async function http(key, path, body, method = body ? 'POST' : 'GET') {
    resetMessageRateForChecks();
    const response = await fetch(base + path, {
      method, headers: { cookie: cookie(key), 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, data: await response.json().catch(() => ({})), headers: response.headers };
  }
  const send = (key, body) => http(key, `/api/hives/${hiveId}/messages`, { channel_id: general, ...body });
  const edit = (key, id, body) => http(key, `/api/messages/${id}`, body, 'PATCH');
  async function alertsFor(messageId) {
    // Alerts go out after the response; wait for them to settle.
    let last = -1;
    for (let i = 0; i < 40; i++) {
      const { rows } = await pool.query("SELECT user_id, title, body, link FROM notifications WHERE type = 'mention' AND link LIKE '%' || $1", [messageId]);
      if (rows.length === last) return rows;
      last = rows.length;
      await sleep(60);
    }
    throw new Error('alerts never settled');
  }
  const idsOf = rows => new Set(rows.map(r => r.user_id));
  const key = id => Object.keys(people).find(k => people[k].user_id === id);
  const reset = () => pool.query('TRUNCATE message_group_mentions, notifications');

  async function openSocket(who, { status } = {}) {
    const client = connect(base, { transports: ['websocket'], reconnection: false, extraHeaders: { cookie: cookie(who) } });
    sockets.push(client);
    const received = [];
    client.onAny((event, payload) => received.push(JSON.stringify([event, payload])));
    await new Promise((resolve, reject) => { client.once('connect', resolve); client.once('connect_error', reject); });
    if (status) await client.timeout(2000).emitWithAck('set_status', { status });
    await client.timeout(2000).emitWithAck('join_hive_room', { hiveId });
    return { client, received };
  }

  // ── 1. Who may use which mention (including direct requests) ─────────────
  const everyone = [{ kind: 'everyone' }];
  assert.equal((await send('member', { message_text: 'hi @everyone', groupMentions: everyone })).status, 403);
  assert.equal((await send('member', { message_text: 'hi @here', groupMentions: [{ kind: 'here' }] })).status, 403);
  assert.equal((await send('outsider', { message_text: 'hi @everyone', groupMentions: everyone })).status, 403);
  assert.equal((await send('outsider', { message_text: 'hi @Admins', groupMentions: [{ kind: 'admins' }] })).status, 403);
  const { rows: [{ count: afterDenied }] } = await pool.query('SELECT COUNT(*)::int AS count FROM messages WHERE hive_id = $1', [hiveId]);
  assert.equal(afterDenied, 0, 'a denied group mention sends nothing');
  const ownerEveryone = await send('owner', { message_text: 'Kickoff @everyone', groupMentions: everyone });
  assert.equal(ownerEveryone.status, 201);
  assert.deepEqual(ownerEveryone.data.group_mentions.map(g => g.kind), ['everyone']);
  assert.equal((await send('admin', { message_text: 'Check @here', groupMentions: [{ kind: 'here' }] })).status, 201);
  assert.equal((await send('member', { message_text: 'Help @Admins please', groupMentions: [{ kind: 'admins' }] })).status, 201);
  assert.equal((await send('member', { message_text: 'Ping @Lead Designer', groupMentions: [{ kind: 'role', roleId: designRole.role_id }] })).status, 201);
  assert.equal((await send('member', { message_text: 'x @Everyone', groupMentions: [{ kind: 'role', roleId: reservedRole.role_id }] })).status, 403,
    'a role titled like a reserved word is not a role mention');
  assert.equal((await send('member', { message_text: 'x', groupMentions: [{ kind: 'nope' }] })).status, 400);
  assert.equal((await http('member', `/api/hives/${hiveId}/messages`, { channel_id: pair, message_text: '@Admins', groupMentions: [{ kind: 'admins' }] })).status, 403,
    'no group mentions in pair chats');
  pass('owner/admin/member/outsider permissions, direct requests, reserved role titles and pair chats');
  await reset();

  // ── 2. Lookalikes, code and forged ids ────────────────────────────────────
  const plain = await send('owner', { message_text: 'I said @everyone out loud' });
  assert.equal(plain.data.group_mentions.length, 0);
  assert.equal((await alertsFor(plain.data.message_id)).length, 0, 'typed @everyone without choosing it is plain text');
  const inCode = await send('owner', { message_text: 'use `@everyone` like this', groupMentions: everyone });
  assert.equal(inCode.status, 201);
  assert.equal(inCode.data.group_mentions.length, 0, 'a label inside code is not a mention');
  assert.equal((await alertsFor(inCode.data.message_id)).length, 0);
  const partial = await send('owner', { message_text: 'email @everyoneelse', groupMentions: everyone });
  assert.equal(partial.data.group_mentions.length, 0, 'a label must be a whole word');
  assert.equal((await send('member', { message_text: '@Lead Designer', groupMentions: [{ kind: 'role', roleId: foreignRole.role_id }] })).status, 403,
    'a role from another Hive is refused');
  assert.equal(labelAppears('```\n@everyone\n```', 'everyone'), false);
  assert.equal(labelAppears('(@Lead Designer)', 'Lead Designer'), true);
  pass('plain-text lookalikes, labels inside code, partial words and a forged role id');
  await reset();

  // ── 3 + 5. Settings, blocks, mentions-only, overlap ──────────────────────
  const root = await send('member', { message_text: 'thread root' });
  assert.equal(root.status, 201, JSON.stringify(root.data));
  await pool.query("INSERT INTO hive_thread_message_prefs (message_id, user_id, mode) VALUES ($1, $2, 'muted')", [root.data.message_id, people.threadMuted.user_id]);
  const overlap = await send('owner', {
    message_text: '@everyone and @Lead Designer and @Dina Designer', reply_to_message_id: root.data.message_id,
    groupMentions: [{ kind: 'everyone' }, { kind: 'role', roleId: designRole.role_id }], mentionUserIds: [people.designer.user_id],
  });
  assert.equal(overlap.status, 201);
  const overlapAlerts = await alertsFor(overlap.data.message_id);
  const alerted = idsOf(overlapAlerts);
  assert.equal(overlapAlerts.length, alerted.size, 'exactly one alert per person');
  for (const skipped of ['quiet', 'roomMuted', 'hiveOff', 'blocker', 'threadMuted', 'owner']) assert.ok(!alerted.has(people[skipped].user_id), skipped + ' must not be alerted');
  for (const reached of ['admin', 'member', 'designer', 'mentionsOnly', 'ghost', 'offline']) assert.ok(alerted.has(people[reached].user_id), reached + ' must be alerted');
  const designerAlert = overlapAlerts.find(r => r.user_id === people.designer.user_id);
  assert.equal(designerAlert.title, 'Olive Owner mentioned you in general', 'the most specific mention wins');
  assert.equal(overlapAlerts.find(r => r.user_id === people.admin.user_id).title, 'Olive Owner mentioned everyone in general');
  assert.ok(overlapAlerts.every(r => r.link === `/hive/${hiveId}/chat/${general}?message=${overlap.data.message_id}`));
  // Nobody alerted by the mention also gets a thread-reply alert.
  await sleep(200);
  const { rows: replyAlerts } = await pool.query("SELECT user_id FROM notifications WHERE type = 'message_reply'");
  assert.ok(replyAlerts.every(r => !alerted.has(r.user_id)));
  const roleOnly = await send('admin', { message_text: 'hey @Lead Designer', groupMentions: [{ kind: 'role', roleId: designRole.role_id }] });
  assert.equal((await alertsFor(roleOnly.data.message_id))[0].title, 'Adam Admin mentioned Lead Designer in general');
  pass('account/room/thread mutes, Hive mentions off, blocks, mentions-only room setting, one alert each with the most specific title');
  await reset();

  // ── 4. @here: online, offline, disconnected, invisible ───────────────────
  const onlineMember = await openSocket('member');
  const onlineDesigner = await openSocket('designer');
  const invisible = await openSocket('ghost', { status: 'invisible' });
  const gone = await openSocket('offline');
  gone.client.disconnect();
  await sleep(150);
  const options = await http('admin', `/api/hives/${hiveId}/channels/${general}/mention-options`);
  assert.equal(options.status, 200);
  assert.equal(options.data.groups.find(g => g.kind === 'here').count, 2, '@here counts only people visibly online');
  const here = await send('admin', { message_text: 'quick one @here', groupMentions: [{ kind: 'here' }] });
  const hereAlerts = idsOf(await alertsFor(here.data.message_id));
  assert.deepEqual([...hereAlerts].map(key).sort(), ['designer', 'member']);
  const ghostId = people.ghost.user_id;
  const hereOptions = JSON.stringify(options.data.groups);
  assert.ok(!hereOptions.includes(ghostId) && !JSON.stringify(here.data).includes(ghostId), 'the invisible person never appears in a response');
  const socketTraffic = [...onlineMember.received, ...onlineDesigner.received].filter(line => !line.startsWith('["presence_update"'));
  assert.equal(socketTraffic.filter(line => line.includes(ghostId)).length, 0, 'the invisible person never appears in socket messages');
  assert.ok([...onlineMember.received].filter(l => l.startsWith('["presence_update"')).every(l => !l.includes(ghostId)));
  // includes_me: only an alerted person sees @here as "me".
  const asMember = (await http('member', `/api/hives/${hiveId}/messages?channel_id=${general}`)).data.messages.find(m => m.message_id === here.data.message_id);
  const asGhost = (await http('ghost', `/api/hives/${hiveId}/messages?channel_id=${general}`)).data.messages.find(m => m.message_id === here.data.message_id);
  assert.equal(asMember.group_mentions[0].includes_me, true);
  assert.equal(asGhost.group_mentions[0].includes_me, false);
  invisible.client.disconnect(); onlineMember.client.disconnect(); onlineDesigner.client.disconnect();
  pass('@here reaches online people only; invisible and offline people are left out and never named');
  await reset();

  // ── 6. Editing ────────────────────────────────────────────────────────────
  const original = await send('owner', { message_text: 'hello @Mia Member', mentionUserIds: [people.member.user_id] });
  assert.equal((await alertsFor(original.data.message_id)).length, 1);
  await edit('owner', original.data.message_id, { message_text: 'hello @Mia Member', mentionUserIds: [people.member.user_id] });
  assert.equal((await alertsFor(original.data.message_id)).length, 1, 'an unchanged save alerts nobody');
  await edit('owner', original.data.message_id, { message_text: 'hello' });
  await edit('owner', original.data.message_id, { message_text: 'hello @Mia Member', mentionUserIds: [people.member.user_id] });
  assert.equal((await alertsFor(original.data.message_id)).length, 1, 'removed and re-added: no second alert');
  await edit('owner', original.data.message_id, { message_text: 'hello @Mia Member @Adam Admin', mentionUserIds: [people.member.user_id, people.admin.user_id] });
  assert.deepEqual([...idsOf(await alertsFor(original.data.message_id))].map(key).sort(), ['admin', 'member'], 'an added mention alerts once');
  const groupEdit = await send('owner', { message_text: 'plain start' });
  const { rows: [{ count: usesBefore }] } = await pool.query('SELECT COUNT(*)::int AS count FROM message_group_mentions');
  await edit('owner', groupEdit.data.message_id, { message_text: 'now @Admins', groupMentions: [{ kind: 'admins' }] });
  await edit('owner', groupEdit.data.message_id, { message_text: 'now @Admins', groupMentions: [{ kind: 'admins' }] });
  const { rows: [{ count: usesAfter }] } = await pool.query('SELECT COUNT(*)::int AS count FROM message_group_mentions');
  assert.equal(usesAfter - usesBefore, 1, 'an unchanged save uses nothing');
  assert.equal((await alertsFor(groupEdit.data.message_id)).length, 1, 'the admin is alerted once');
  // Losing admin doesn't block fixing a typo in an old @everyone message,
  // but a new @everyone by edit is refused.
  const adminAll = await send('admin', { message_text: 'meetnig @everyone', groupMentions: everyone });
  await pool.query("UPDATE hive_members SET role = 'member' WHERE hive_id = $1 AND user_id = $2", [hiveId, people.admin.user_id]);
  const typoFix = await edit('admin', adminAll.data.message_id, { message_text: 'meeting @everyone', groupMentions: everyone });
  assert.equal(typoFix.status, 200, JSON.stringify(typoFix.data));
  assert.deepEqual(typoFix.data.group_mentions.map(g => g.kind), ['everyone']);
  const plainAdmin = await send('admin', { message_text: 'plain' });
  assert.equal((await edit('admin', plainAdmin.data.message_id, { message_text: 'plain @everyone', groupMentions: everyone })).status, 403);
  await pool.query("UPDATE hive_members SET role = 'admin' WHERE hive_id = $1 AND user_id = $2", [hiveId, people.admin.user_id]);
  // A message from before this release: personal mention rows, no claim rows.
  const { rows: [legacy] } = await pool.query(
    "INSERT INTO messages (hive_id, channel_id, sender_user_id, message_text, sent_at) VALUES ($1, $2, $3, 'old @Mia Member', NOW() - INTERVAL '30 days') RETURNING message_id",
    [hiveId, general, people.owner.user_id],
  );
  await pool.query('INSERT INTO message_mentions (message_id, user_id) VALUES ($1, $2)', [legacy.message_id, people.member.user_id]);
  const legacyEdit = await edit('owner', legacy.message_id, { message_text: 'old @Mia Member @Adam Admin', mentionUserIds: [people.member.user_id, people.admin.user_id] });
  assert.equal(legacyEdit.status, 200, JSON.stringify(legacyEdit.data));
  assert.deepEqual([...idsOf(await alertsFor(legacy.message_id))].map(key), ['admin'], 'an old message never re-alerts its original mentions');
  pass('editing: unchanged save, added, removed and re-added, group mention added by edit, message from before this release');
  await reset();

  // ── 7. Restricted rooms ──────────────────────────────────────────────────
  const inSecret = await http('member', `/api/hives/${hiveId}/messages`, {
    channel_id: secret, message_text: 'plans for @Dina Designer and @Adam Admin and @Olive Owner @Ola Offline',
    mentionUserIds: [people.designer.user_id, people.admin.user_id, people.owner.user_id, people.offline.user_id],
  });
  assert.equal(inSecret.status, 201);
  assert.deepEqual(inSecret.data.mentions.map(m => key(m.user_id)).sort(), ['admin', 'designer', 'owner'],
    'someone who cannot see the room cannot be mentioned in it');
  const secretAlerts = await alertsFor(inSecret.data.message_id);
  assert.deepEqual([...idsOf(secretAlerts)].map(key).sort(), ['admin', 'designer', 'owner']);
  for (const alert of secretAlerts) {
    assert.equal(alert.title, 'Mia Member mentioned you in a private room');
    assert.equal(alert.body, null, 'no message text');
    assert.ok(!alert.title.includes('secret'), 'no room name');
  }
  const count = async who => (await http(who, '/api/notifications/unread-count')).data.unread_count;
  const listed = async who => (await http(who, '/api/notifications')).data;
  assert.equal(await count('designer'), 1);
  assert.equal((await listed('designer')).notifications.length, 1);
  await pool.query('UPDATE hive_channels SET access_member_ids = $2 WHERE channel_id = $1', [secret, [people.member.user_id]]);
  assert.equal(await count('designer'), 0, 'gone from the count after access is removed');
  const afterRemoval = await listed('designer');
  assert.equal(afterRemoval.notifications.length, 0, 'gone from the list after access is removed');
  assert.equal(afterRemoval.unread_count, 0, 'list and count agree');
  // An older mention link without ?message= keeps working while access lasts.
  await pool.query("INSERT INTO notifications (user_id, type, title, hive_id, link) VALUES ($1, 'mention', 'old', $2, $3)",
    [people.admin.user_id, hiveId, `/hive/${hiveId}/chat/${general}`]);
  assert.equal((await listed('admin')).notifications.filter(n => n.title === 'old').length, 1);
  await pool.query("INSERT INTO notifications (user_id, type, title, hive_id, link) VALUES ($1, 'mention', 'malformed', $2, $3)",
    [people.admin.user_id, hiveId, `/hive/${hiveId}/chat/--------------------------------------?message=zzzz`]);
  assert.equal((await http('admin', '/api/notifications')).status, 200, 'a malformed link never breaks the list');
  pass('restricted rooms: right people alerted, no text or room name, gone from list and count after access is removed');
  await reset();

  // ── 8. Limits ─────────────────────────────────────────────────────────────
  for (let i = 0; i < 2; i++) assert.equal((await send('owner', { message_text: 'round @everyone', groupMentions: everyone })).status, 201);
  const race = await Promise.all([0, 1, 2].map(() => send('owner', { message_text: 'race @everyone', groupMentions: everyone })));
  assert.deepEqual(race.map(r => r.status).sort(), [201, 429, 429], 'two requests at once cannot both take the last use');
  const limited = race.find(r => r.status === 429);
  assert.match(limited.data.error, /Try again in \d+ min/);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  const lastOk = race.find(r => r.status === 201);
  assert.equal((await http('owner', `/api/messages/${lastOk.data.message_id}`, null, 'DELETE')).status, 200);
  assert.equal((await send('owner', { message_text: 'again @everyone', groupMentions: everyone })).status, 429, 'deleting does not give the use back');
  const toEditOut = (await pool.query("SELECT message_id FROM messages WHERE message_text = 'round @everyone' LIMIT 1")).rows[0].message_id;
  await edit('owner', toEditOut, { message_text: 'round' });
  assert.equal((await send('owner', { message_text: 'again @everyone', groupMentions: everyone })).status, 429, 'editing it out does not give the use back');
  const { rows: [{ count: raceMessages }] } = await pool.query("SELECT COUNT(*)::int AS count FROM messages WHERE message_text IN ('race @everyone', 'again @everyone')");
  assert.equal(raceMessages, 1, 'a limited message is not sent');
  for (let i = 0; i < 5; i++) assert.equal((await send('member', { message_text: `ask ${i} @Admins`, groupMentions: [{ kind: 'admins' }] })).status, 201);
  assert.equal((await send('member', { message_text: 'ask 6 @Admins', groupMentions: [{ kind: 'admins' }] })).status, 429);
  assert.equal((await send('member', { message_text: 'no mention is still fine' })).status, 201);
  pass('limits: per sender and room, concurrent last use, delete and edit do not refund, limited message not sent');
  await reset();
  await pool.query('TRUNCATE message_group_mentions');

  // ── 9. Scheduled messages ────────────────────────────────────────────────
  const schedule = (who, body) => http(who, `/api/hives/${hiveId}/channels/${general}/message-actions`, {
    kind: 'schedule', due_at: new Date(Date.now() + 5000).toISOString(), ...body,
  });
  const due = id => pool.query("UPDATE hive_message_actions SET due_at = NOW() - INTERVAL '1 second' WHERE action_id = $1", [id]);
  const sentFor = async id => (await pool.query('SELECT published_message_id, state FROM hive_message_actions WHERE action_id = $1', [id])).rows[0];
  const publishedMessage = async id => (await pool.query(
    "SELECT message_id FROM messages WHERE sender_user_id = $1 AND message_text = $2 ORDER BY sent_at DESC LIMIT 1", id,
  )).rows[0]?.message_id;
  const okSchedule = await schedule('admin', { message_text: 'later @everyone and @Mia Member', groupMentions: everyone, mentionUserIds: [people.member.user_id] });
  assert.equal(okSchedule.status, 201);
  assert.deepEqual(okSchedule.data.mention_picks, { people: [people.member.user_id], groups: [{ kind: 'everyone' }] });
  await due(okSchedule.data.action_id);
  // Fail the first delivery inside its transaction, then let the retry run.
  // A sequence survives the rollback, so only the first attempt fails.
  await pool.query('CREATE SEQUENCE p125_fail_seq');
  await pool.query(`CREATE OR REPLACE FUNCTION p125_fail_once() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF nextval('p125_fail_seq') = 1 THEN RAISE EXCEPTION 'simulated failure'; END IF; RETURN NEW; END $$`);
  await pool.query('CREATE TRIGGER p125_fail_once AFTER INSERT ON message_group_mentions FOR EACH ROW EXECUTE FUNCTION p125_fail_once()');
  await assert.rejects(runHiveMessageAction(), /simulated failure/);
  await pool.query("UPDATE hive_message_actions SET retry_at = NOW() WHERE action_id = $1", [okSchedule.data.action_id]);
  assert.equal(await runHiveMessageAction(), true);
  await pool.query('DROP TRIGGER p125_fail_once ON message_group_mentions');
  const scheduledId = await publishedMessage([people.admin.user_id, 'later @everyone and @Mia Member']);
  const scheduledAlerts = await alertsFor(scheduledId);
  assert.equal(scheduledAlerts.length, idsOf(scheduledAlerts).size);
  assert.equal(scheduledAlerts.find(a => a.user_id === people.member.user_id).title, 'Adam Admin mentioned you in general');
  // A repeated announce for the same message alerts nobody twice.
  await announceScheduledMessage({ hive_id: hiveId, channel_id: general, user_id: people.admin.user_id, channelKind: 'room',
    message_text: 'later @everyone and @Mia Member', message_format: 'plain',
    mentionPlan: { people: [{ user_id: people.member.user_id }], groups: [{ kind: 'everyone', label: 'everyone' }] } }, scheduledId);
  assert.equal((await alertsFor(scheduledId)).length, scheduledAlerts.length, 'a retry never alerts twice');
  assert.equal((await pool.query('SELECT COUNT(*)::int AS c FROM messages WHERE message_text = $1', ['later @everyone and @Mia Member'])).rows[0].c, 1);

  const lostPermission = await schedule('admin', { message_text: 'demoted @everyone', groupMentions: everyone });
  await pool.query("UPDATE hive_members SET role = 'member' WHERE hive_id = $1 AND user_id = $2", [hiveId, people.admin.user_id]);
  await due(lostPermission.data.action_id);
  assert.equal(await runHiveMessageAction(), true);
  const demotedId = await publishedMessage([people.admin.user_id, 'demoted @everyone']);
  assert.ok(demotedId, 'sent without the group mention');
  assert.equal((await alertsFor(demotedId)).length, 0);
  assert.equal((await pool.query('SELECT COUNT(*)::int AS c FROM message_group_mentions WHERE message_id = $1', [demotedId])).rows[0].c, 0);
  await pool.query("UPDATE hive_members SET role = 'admin' WHERE hive_id = $1 AND user_id = $2", [hiveId, people.admin.user_id]);

  const lostAccess = await http('member', `/api/hives/${hiveId}/channels/${secret}/message-actions`, {
    kind: 'schedule', due_at: new Date(Date.now() + 5000).toISOString(), message_text: 'secret @Adam Admin', mentionUserIds: [people.admin.user_id],
  });
  assert.equal(lostAccess.status, 201);
  await pool.query('UPDATE hive_channels SET access_member_ids = $2 WHERE channel_id = $1', [secret, []]);
  await due(lostAccess.data.action_id);
  assert.equal(await runHiveMessageAction(), true);
  assert.equal((await sentFor(lostAccess.data.action_id)).state, 'failed', 'a sender who lost access sends nothing');
  assert.equal((await pool.query("SELECT COUNT(*)::int AS c FROM notifications WHERE type = 'mention' AND user_id = $1", [people.admin.user_id])).rows[0].c, 0);

  for (let i = 0; i < 3; i++) await send('owner', { message_text: `fill ${i} @everyone`, groupMentions: everyone });
  const overLimit = await schedule('owner', { message_text: 'over @everyone', groupMentions: everyone });
  await due(overLimit.data.action_id);
  assert.equal(await runHiveMessageAction(), true);
  const overId = await publishedMessage([people.owner.user_id, 'over @everyone']);
  assert.ok(overId, 'over the limit: sent anyway');
  assert.equal((await pool.query('SELECT COUNT(*)::int AS c FROM message_group_mentions WHERE message_id = $1', [overId])).rows[0].c, 0, 'without the group mention');
  // Editing the scheduled text keeps its mentions in step.
  const editable = await schedule('admin', { message_text: 'draft @Mia Member', mentionUserIds: [people.member.user_id] });
  await http('admin', `/api/hives/${hiveId}/channels/${general}/message-actions/${editable.data.action_id}`,
    { due_at: new Date(Date.now() + 5000).toISOString(), message_text: 'draft without names' }, 'PATCH');
  await due(editable.data.action_id);
  assert.equal(await runHiveMessageAction(), true);
  const editedId = await publishedMessage([people.admin.user_id, 'draft without names']);
  assert.equal((await alertsFor(editedId)).length, 0, 'a name edited out of the scheduled text is not alerted');
  pass('scheduled: success, lost permission, lost access, over the limit, text edited, and a job retry that alerts once');
  await reset();
  await pool.query('TRUNCATE message_group_mentions');

  // ── 10. #room links ───────────────────────────────────────────────────────
  const token = id => `:hive-room-${id}:`;
  assert.equal((await send('member', { message_text: `see ${token(other)}` })).status, 201);
  const hiddenRoom = await send('admin', { message_text: `see ${token(secret)}` });
  const missingRoom = await send('admin', { message_text: `see ${token('00000000-0000-4000-8000-000000000000')}` });
  const foreign = await send('admin', { message_text: `see ${token(foreignRoom)}` });
  const pairLink = await send('owner', { message_text: `see ${token(pair)}` });
  assert.equal(hiddenRoom.status, 201, 'staff can see restricted rooms');
  for (const response of [missingRoom, foreign, pairLink]) assert.equal(response.status, 400);
  const memberHidden = await send('offline', { message_text: `see ${token(secret)}` });
  assert.equal(memberHidden.status, 400);
  assert.equal(memberHidden.data.error, missingRoom.data.error, 'hidden and missing rooms get the same answer');
  await pool.query('UPDATE hive_channels SET archived_at = NOW() WHERE channel_id = $1', [other]);
  const withLink = (await pool.query('SELECT message_id FROM messages WHERE message_text = $1', [`see ${token(other)}`])).rows[0].message_id;
  assert.equal((await send('member', { message_text: `again ${token(other)}` })).status, 400, 'an archived room cannot be linked');
  assert.equal((await edit('member', withLink, { message_text: `see ${token(other)} (edited)` })).status, 200, 'an existing link does not block an edit');
  await pool.query('UPDATE hive_channels SET archived_at = NULL, name = $2 WHERE channel_id = $1', [other, 'renamed-room']);
  assert.equal((await send('member', { message_text: `back ${token(other)}` })).status, 201, 'a restored room can be linked again');
  const longText = 'x'.repeat(1990) + ' ' + token(general);
  assert.ok(longText.length > 2000 && typedLength(longText) <= 2000);
  assert.equal((await send('member', { message_text: longText })).status, 201, 'tokens never cause a surprise length failure');
  assert.equal((await send('member', { message_text: Array.from({ length: 21 }, () => token(general)).join(' ') })).status, 400);
  // No raw token in server-built text.
  const search = await http('member', `/api/hives/${hiveId}/messages/search?q=back`);
  assert.ok(search.data.results.length && search.data.results.every(r => !r.snippet.includes(':hive-room-')));
  assert.equal(messageExcerpt(`hi ${token(general)} :hive-emoji-${general}:`, 'plain'), 'hi #room [Hive emoji]');
  const reply = await send('member', { message_text: 'reply', reply_to_message_id: withLink });
  assert.ok(!reply.data.reply_to.snippet.includes(':hive-room-'));
  const linked = await send('admin', { message_text: `${token(general)} @Mia Member`, mentionUserIds: [people.member.user_id] });
  assert.ok((await alertsFor(linked.data.message_id)).every(a => a.body === '#room @Mia Member'));
  await pool.query('UPDATE messages SET pinned_at = NOW(), pinned_by = $2 WHERE message_id = $1', [withLink, people.owner.user_id]);
  const pins = await http('member', `/api/hives/${hiveId}/channels/${general}/pins`);
  assert.ok(JSON.stringify(pins.data).includes('#room') && !JSON.stringify(pins.data).includes(':hive-room-'));
  const rail = await http('member', `/api/hives/${hiveId}/channels/${general}/rail`);
  assert.ok(!JSON.stringify(rail.data).includes(':hive-room-'));
  await pool.query('DELETE FROM hive_channels WHERE channel_id = $1', [other]);
  assert.equal((await send('member', { message_text: `gone ${token(other)}` })).status, 400, 'a deleted room cannot be linked');
  pass('#room links: access, other Hive, pair, archive, restore, rename, delete, length and no raw token in server text');
  await reset();

  // ── 12. Existing behaviour ───────────────────────────────────────────────
  const personal = await http('owner', `/api/hives/${hiveId}/messages`, { channel_id: pair, message_text: 'pair @Mia Member', mentionUserIds: [people.member.user_id, people.admin.user_id] });
  assert.equal(personal.status, 201);
  assert.deepEqual(personal.data.mentions.map(m => key(m.user_id)), ['member'], 'pair chats keep their rule');
  assert.equal((await alertsFor(personal.data.message_id))[0].title, 'Olive Owner mentioned you in a private chat');
  const emoji = await send('member', { message_text: 'plain message with no mentions' });
  assert.equal(emoji.status, 201);
  assert.equal((await http('member', `/api/hives/${hiveId}/messages/search?q=plain message`)).data.results.length >= 1, true);
  assert.equal((await http('member', `/api/hives/${hiveId}/channels/unread-counts`)).status, 200);
  const memberOptions = await http('member', `/api/hives/${hiveId}/channels/${general}/mention-options`);
  assert.deepEqual(memberOptions.data.groups.map(g => g.kind), ['admins', 'role'], 'members are offered Admins and roles only');
  assert.ok(!memberOptions.data.groups.some(g => g.label === 'Everyone'), 'a reserved role title is not offered');
  const secretOptions = await http('member', `/api/hives/${hiveId}/channels/${secret}/mention-options`);
  assert.equal(secretOptions.status, 404, 'no options for a room you cannot see');
  assert.equal((await http('outsider', `/api/hives/${hiveId}/channels/${general}/mention-options`)).status, 403);
  pass('existing behaviour: personal mentions, pair chats, search, unread count; options only for what you may use');

  // ── 14. A 500-member Hive ────────────────────────────────────────────────
  await person('bigOwner', 'Bex Bigowner');
  const { rows: [big] } = await pool.query("INSERT INTO hives (creator_user_id, hive_name, hive_code) VALUES ($1, 'Big', 'P125BIG1') RETURNING hive_id", [people.bigOwner.user_id]);
  await pool.query("INSERT INTO hive_members (hive_id, user_id, role, onboarding_status) VALUES ($1, $2, 'owner', 'completed')", [big.hive_id, people.bigOwner.user_id]);
  await pool.query(`WITH u AS (INSERT INTO users (email, access_status) SELECT 'big' || g || '@example.invalid', 'active' FROM generate_series(1, 499) g RETURNING user_id)
    INSERT INTO hive_members (hive_id, user_id, role, onboarding_status) SELECT $1, user_id, 'member', 'completed' FROM u`, [big.hive_id]);
  const bigRoom = await room('big-general', { hive: big.hive_id });
  let queries = 0;
  const realQuery = pool.query.bind(pool);
  pool.query = (...args) => { queries += 1; return realQuery(...args); };
  const started = performance.now();
  const bigSend = await http('bigOwner', `/api/hives/${big.hive_id}/messages`, { channel_id: bigRoom, message_text: 'all hands @everyone', groupMentions: everyone });
  const responseMs = performance.now() - started;
  const queriesAtResponse = queries;
  let delivered = 0;
  for (let i = 0; i < 200 && delivered < 499; i++) {
    await sleep(100);
    delivered = (await realQuery("SELECT COUNT(*)::int AS c FROM notifications WHERE link LIKE '%' || $1", [bigSend.data.message_id])).rows[0].c;
  }
  const totalMs = performance.now() - started;
  pool.query = realQuery;
  assert.equal(bigSend.status, 201);
  assert.equal(delivered, 499);
  console.log(`PERF 500-member Hive @everyone: response ${responseMs.toFixed(0)} ms, ${queriesAtResponse} pool queries before the response; ` +
    `all 499 alerts in ${totalMs.toFixed(0)} ms, ${queries} pool queries in total (grouped alerts use their own transaction client).`);
  pass('500-member Hive: one alert each, sent after the response');

  console.log(`\nprompt125-mentions: ${passed} groups passed`);
} finally {
  sockets.forEach(client => client.disconnect());
  await io.close();
  await pool.end();
}
