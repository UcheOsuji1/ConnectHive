import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import sharp from 'sharp';
import { createRequire } from 'node:module';
import { join } from 'node:path';

if (process.env.P71B_ISOLATED !== '1') throw new Error('Run with the isolated PostgreSQL preload.');
process.env.JWT_SECRET = randomBytes(32).toString('hex');
process.env.BILLING_ENABLED = 'off';
const { pool } = await import('../db/index.js');
const { default: hives } = await import('../routes/hives.js');
const { default: notifications } = await import('../routes/notifications.js');
const { default: posts } = await import('../routes/posts.js');
const { default: events } = await import('../routes/events.js');
const { default: dm } = await import('../routes/dm.js');
const { default: users } = await import('../routes/users.js');
const { initSocket } = await import('../realtime/socket.js');
const clientRequire = createRequire(new URL('../../../client/package.json', import.meta.url));
const { io: connect } = clientRequire('socket.io-client');
const app = express();
app.use(express.json(), cookieParser());
app.use('/api/hives', hives);
app.use('/api/dm', dm);
app.use('/api/posts', posts);
app.use('/api/events', events);
app.use('/api/notifications', notifications);
app.use('/api/users', users);
const server = app.listen(0, '127.0.0.1');
await new Promise(resolve => server.once('listening', resolve));
const base = 'http://127.0.0.1:' + server.address().port;
const io = initSocket(server, [base]);
const clients = [];
try {
  const people = {};
  for (const role of ['owner', 'admin', 'member', 'outsider']) {
    const { rows: [user] } = await pool.query('INSERT INTO users (email) VALUES ($1) RETURNING user_id, token_version', [role + '@example.invalid']);
    people[role] = user;
  }
  const { rows: [hive] } = await pool.query("INSERT INTO hives (creator_user_id, hive_name, hive_code) VALUES ($1, 'Fixture', 'FIXTURE') RETURNING hive_id", [people.owner.user_id]);
  const id = hive.hive_id;
  for (const role of ['owner', 'admin', 'member']) {
    await pool.query("INSERT INTO hive_members (hive_id, user_id, role, onboarding_status) VALUES ($1, $2, $3, 'completed')", [id, people[role].user_id, role]);
  }
  const { rows: [announcements] } = await pool.query(
    "INSERT INTO hive_channels (hive_id, name, channel_type) VALUES ($1, 'Announcements', 'announcement') RETURNING channel_id", [id],
  );
  const { rows: [pair] } = await pool.query(
    "INSERT INTO hive_channels (hive_id, name, kind, created_for) VALUES ($1, 'fixture-pair', 'pair', 'coffee_chat') RETURNING channel_id", [id],
  );
  await pool.query('INSERT INTO hive_channel_members (channel_id,user_id) VALUES ($1,$2),($1,$3)', [pair.channel_id, people.owner.user_id, people.admin.user_id]);
  function cookie(role) {
    const user = people[role];
    const token = jwt.sign({ userId: user.user_id, tokenVersion: user.token_version }, process.env.JWT_SECRET, { expiresIn: '5m' });
    return 'token=' + token;
  }
  async function call(role, path, body, method = body ? 'POST' : 'GET') {
    const response = await fetch(base + '/api/hives/' + id + path, {
      method, headers: { cookie: cookie(role), 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json();
    if (data.reservationId && path.endsWith('/live-dev-token') && !body?.keepReservation) {
      await fetch(base + '/api/hives/' + id + path.replace(/live-dev-token$/, 'live-release'), {
        method: 'POST', headers: { cookie: cookie(role), 'content-type': 'application/json' },
        body: JSON.stringify({ reservationId: data.reservationId }),
      });
    }
    return { status: response.status, data };
  }
  const message = { channel_id: announcements.channel_id, message_text: 'Fixture announcement' };
  assert.equal((await call('member', '/messages', message)).status, 403);
  assert.equal((await call('outsider', '/messages', message)).status, 403);
  assert.equal((await call('admin', '/messages', message)).status, 201);
  assert.equal((await call('owner', '/messages', message)).status, 201);
  const read = await call('member', '/messages?channel_id=' + announcements.channel_id);
  assert.equal(read.status, 200);
  assert.equal(read.data.messages.length, 2);
  assert.equal((await call('member', '/polls', { channelId: announcements.channel_id, question: 'Where?', options: ['A', 'B'] })).status, 403);
  assert.equal((await call('member', '/messages?channel_id=' + pair.channel_id)).status, 404);
  assert.equal((await call('admin', '/messages?channel_id=' + pair.channel_id)).status, 200);
  console.log('PASS announcement post and poll authorization, member reads, outsider denial, and private pair isolation');
  assert.equal((await call('member', '', { chat_background: 'noir' }, 'PATCH')).status, 403);
  assert.equal((await call('owner', '', { chat_background: 'arbitrary CSS' }, 'PATCH')).status, 400);
  assert.equal((await call('owner', '', { chat_background: 'noir' }, 'PATCH')).status, 200);
  assert.equal((await call('member', '')).data.hive.chat_background, 'noir');
  assert.equal((await call('admin', '', { chat_background: 'classic' }, 'PATCH')).status, 200);
  assert.equal((await call('member', '')).data.hive.chat_background, 'classic');
  console.log('PASS shared chat appearance validation, persistence, authorization and reset');

  async function openSocket(role) {
    const client = connect(base, { transports: ['websocket'], reconnection: false, extraHeaders: { cookie: cookie(role) } });
    clients.push(client);
    await new Promise((resolve, reject) => {
      client.once('connect', resolve);
      client.once('connect_error', reject);
    });
    return client;
  }
  const [owner, admin, member] = await Promise.all(['owner', 'admin', 'member'].map(openSocket));
  const room = { hiveId: id, channelId: pair.channel_id };
  for (const socket of [owner, admin, member]) {
    await socket.timeout(2000).emitWithAck('join_hive_room', { hiveId: id });
  }
  assert.equal((await owner.timeout(2000).emitWithAck('join_channel', room)).ok, true);
  assert.equal((await admin.timeout(2000).emitWithAck('join_channel', room)).ok, true);
  assert.equal((await member.timeout(2000).emitWithAck('join_channel', room)).ok, undefined);
  let leaked = false;
  member.on('typing_update', () => { leaked = true; });
  member.on('receive_message', () => { leaked = true; });
  function receive(socket, event, match = () => true) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        socket.off(event, listener);
        reject(new Error(event + ' was not delivered'));
      }, 3000);
      function listener(value) {
        if (!match(value)) return;
        clearTimeout(timer);
        socket.off(event, listener);
        resolve(value);
      }
      socket.on(event, listener);
    });
  }
  const appearance = { accent: '#235b64', opacity: 40, blur: 3, position: 'top', scale: 160, pattern: 'honeycomb', banner: 'Welcome!' };
  assert.equal((await call('member', '', { chat_appearance: appearance }, 'PATCH')).status, 403);
  for (const invalid of [{ opacity: 101 }, { blur: -1 }, { accent: ['#235b64'] }, { wallpaper: 'external' }]) {
    assert.equal((await call('owner', '', { chat_appearance: invalid }, 'PATCH')).status, 400);
  }
  const appearanceEvent = receive(member, 'hive_chat_background_updated');
  assert.equal((await call('admin', '', { chat_appearance: appearance }, 'PATCH')).status, 200);
  assert.deepEqual((await appearanceEvent).chat_appearance, appearance);
  assert.deepEqual((await call('member', '')).data.hive.chat_appearance, appearance);
  const { rows: [secondHive] } = await pool.query(
    "INSERT INTO hives (creator_user_id, hive_name, hive_code) VALUES ($1, 'Other Fixture', 'FIXTURE2') RETURNING hive_id, chat_appearance",
    [people.outsider.user_id],
  );
  await pool.query("INSERT INTO hive_members (hive_id, user_id, role, onboarding_status) VALUES ($1, $2, 'owner', 'completed')",
    [secondHive.hive_id, people.outsider.user_id]);
  assert.deepEqual(secondHive.chat_appearance, {});
  assert.equal((await call('owner', '', { chat_appearance: {} }, 'PATCH')).status, 200);
  assert.deepEqual((await call('member', '')).data.hive.chat_appearance, {});
  console.log('PASS appearance controls are validated, persisted, scoped per Hive and broadcast to members');

  function wallpaperRequest(role, method = 'GET', body, type = 'image/png', hiveId = id) {
    return fetch(base + '/api/hives/' + hiveId + '/chat-wallpaper', {
      method, headers: { cookie: cookie(role), 'content-type': type }, body,
    });
  }
  const makeImage = background => sharp({ create: { width: 8, height: 8, channels: 3, background } }).png().toBuffer();
  const png = await makeImage('#3a6171');
  assert.equal((await wallpaperRequest('member', 'PUT', png)).status, 403);
  assert.equal((await wallpaperRequest('owner', 'PUT', png, 'image/svg+xml')).status, 415);
  assert.equal((await wallpaperRequest('owner', 'PUT', png, 'image/jpeg')).status, 415);
  assert.equal((await wallpaperRequest('owner', 'PUT', Buffer.from('invalid PNG'))).status, 400);
  assert.equal((await wallpaperRequest('owner', 'PUT', Buffer.alloc(2 * 1024 * 1024 + 1))).status, 413);
  const wallpaperUpdated = receive(member, 'hive_chat_wallpaper_updated');
  assert.equal((await wallpaperRequest('owner', 'PUT', png)).status, 204);
  assert.equal((await wallpaperUpdated).hive_id, id);
  const wallpaperResponse = await wallpaperRequest('member');
  assert.equal(wallpaperResponse.status, 200);
  assert.equal(wallpaperResponse.headers.get('cache-control'), 'private, no-store');
  assert.equal(wallpaperResponse.headers.get('content-type'), 'image/webp');
  const firstWallpaper = Buffer.from(await wallpaperResponse.arrayBuffer());
  assert.equal((await sharp(firstWallpaper).metadata()).format, 'webp');
  assert.equal((await wallpaperRequest('outsider')).status, 403);
  assert.equal((await wallpaperRequest('owner', 'GET', undefined, undefined, secondHive.hive_id)).status, 403);
  assert.equal((await wallpaperRequest('outsider', 'GET', undefined, undefined, secondHive.hive_id)).status, 204);
  assert.equal((await wallpaperRequest('admin', 'PUT', await makeImage('#b36758'))).status, 204);
  assert.notDeepEqual(Buffer.from(await (await wallpaperRequest('member')).arrayBuffer()), firstWallpaper);
  assert.equal((await wallpaperRequest('member', 'DELETE')).status, 403);
  assert.equal((await wallpaperRequest('admin', 'DELETE')).status, 204);
  assert.equal((await wallpaperRequest('member')).status, 204);
  assert.equal((await wallpaperRequest('owner', 'PUT', png)).status, 204);
  assert.equal((await call('owner', '', {
    chat_background: 'classic', chat_appearance: {}, remove_chat_wallpaper: true,
  }, 'PATCH')).status, 200);
  assert.equal((await wallpaperRequest('member')).status, 204);
  console.log('PASS wallpaper decode, size and type limits, private delivery, replacement, removal and Hive isolation');
  const typing = receive(admin, 'typing_update');
  owner.emit('typing_start', room);
  assert.equal((await typing).channel_id, pair.channel_id);
  const incoming = receive(admin, 'receive_message');
  const privateMessage = await call('owner', '/messages', { channel_id: pair.channel_id, message_text: 'Private fixture' });
  assert.equal(privateMessage.status, 201);
  assert.equal((await incoming).message_text, 'Private fixture');
  assert.equal(leaked, false);
  console.log('PASS realtime pair-room typing and messages are delivered only to permitted sockets');

  const livePath = channel => '/channels/' + channel.channel_id + '/live-dev-token';
  process.env.HIVE_LIVE_DEV = '0';
  assert.equal((await call('owner', livePath(pair), {})).status, 404);
  process.env.HIVE_LIVE_DEV = '1';
  process.env.LIVEKIT_URL = 'ws://127.0.0.1:7880';
  process.env.LIVEKIT_API_KEY = 'devkey';
  process.env.LIVEKIT_API_SECRET = 'secret';
  assert.equal((await call('outsider', livePath(announcements), {})).status, 403);
  assert.equal((await call('member', livePath(pair), {})).status, 404);
  const listener = await call('member', livePath(announcements), {});
  assert.equal(listener.status, 200);
  const listenerClaims = jwt.verify(listener.data.token, process.env.LIVEKIT_API_SECRET, {
    algorithms: ['HS256'], issuer: 'devkey', subject: people.member.user_id,
  });
  assert.equal(listenerClaims.video.canPublish, false);
  assert.equal(listenerClaims.video.canPublishData, false);
  assert.equal(listenerClaims.video.room, 'hive-' + id + '-' + announcements.channel_id);
  const caller = await call('admin', livePath(pair), {});
  assert.equal(caller.status, 200);
  const callerClaims = jwt.verify(caller.data.token, process.env.LIVEKIT_API_SECRET, { algorithms: ['HS256'] });
  assert.equal(callerClaims.video.canPublish, true);
  assert.equal(callerClaims.exp - callerClaims.iat, 60);
  if (process.env.HIVE_RTC_SMOKE_SDK_DIR) {
    const { verifyLoopbackMedia } = await import('./hive-live-loopback.mjs');
    const sdkRequire = createRequire(join(process.env.HIVE_RTC_SMOKE_SDK_DIR, 'package.json'));
    const { RoomServiceClient } = sdkRequire('livekit-server-sdk');
    process.env.LIVEKIT_API_KEY = 'devkey';
    process.env.LIVEKIT_API_SECRET = 'secret';
    const publisher = await call('admin', livePath(announcements), {});
    const viewer = await call('member', livePath(announcements), {});
    assert.equal(publisher.status, 200);
    assert.equal(viewer.status, 200);
    const service = new RoomServiceClient('http://127.0.0.1:7880', 'devkey', 'secret');
    await verifyLoopbackMedia([publisher.data, viewer.data], () =>
      service.removeParticipant(listenerClaims.video.room, people.admin.user_id));
    console.log('PASS authenticated TrueHive grants connect to LiveKit and the server removes a connected publisher');
  }
  process.env.HIVE_LIVE_DEV = '0';
  console.log('PASS local media tokens use membership, private-room and posting rules with short room grants');

  const publicMessage = read.data.messages[0].message_id;
  assert.equal((await call('member', '/messages/search?q=Private')).data.results.length, 0);
  assert.equal((await call('admin', '/messages/search?q=Private')).data.results.length, 1);
  assert.equal((await call('member', '/messages/search?q=Private&room=' + pair.channel_id)).status, 404);
  assert.equal((await call('member', '/messages/search?q=announcement')).data.results.length, 2);
  assert.equal((await call('outsider', '/messages/search?q=announcement')).status, 403);
  const savedPath = '/messages/' + publicMessage + '/bookmark';
  assert.equal((await call('member', savedPath, {}, 'PUT')).status, 200);
  assert.equal((await call('member', savedPath, {}, 'PUT')).status, 200);
  assert.equal((await call('member', '/messages/search?saved=true')).data.results.length, 1);
  assert.equal((await call('admin', '/messages/search?saved=true')).data.results.length, 0);
  assert.equal((await call('member', '/messages/' + privateMessage.data.message_id + '/bookmark', {}, 'PUT')).status, 404);
  assert.equal((await call('member', '/messages?channel_id=' + announcements.channel_id + '&around=' + publicMessage)).data.messages.at(-1).message_id, publicMessage);
  const reply = await call('admin', '/messages', {
    channel_id: announcements.channel_id, reply_to_message_id: publicMessage, message_text: 'Thread reply fixture',
  });
  assert.equal(reply.status, 201);
  assert.equal((await call('member', '/messages?channel_id=' + announcements.channel_id + '&thread=' + publicMessage)).data.messages[0].message_id, reply.data.message_id);
  assert.equal((await call('member', '/messages?channel_id=' + announcements.channel_id + '&thread=' + privateMessage.data.message_id)).status, 404);
  assert.equal((await call('member', savedPath, undefined, 'DELETE')).status, 200);
  assert.equal((await call('member', '/messages/search?saved=true')).data.results.length, 0);
  console.log('PASS search and message links enforce room access, and bookmarks are private and idempotent');

  const roomPath = '/channels/' + announcements.channel_id;
  assert.equal((await call('member', roomPath, { room_section: 'Updates' }, 'PATCH')).status, 403);
  assert.equal((await call('owner', '/channels/' + pair.channel_id, { room_section: 'Private' }, 'PATCH')).status, 404);
  assert.equal((await call('owner', roomPath, { background_preset: 'arbitrary' }, 'PATCH')).status, 400);
  assert.equal((await call('owner', roomPath, { room_section: 'Updates', background_preset: 'noir', icon: '📌' }, 'PATCH')).status, 200);
  const listed = (await call('member', '/channels')).data.channels.find(room => room.channel_id === announcements.channel_id);
  assert.deepEqual([listed.room_section, listed.background_preset], ['Updates', 'noir']);
  assert.ok(!(await call('owner', '/channels/reorder', { order: [pair.channel_id, announcements.channel_id] })).data.channels.some(room => room.channel_id === pair.channel_id));
  console.log('PASS room organization and appearance preserve administrator and pair access boundaries');

  const { rows: [general] } = await pool.query(
    "INSERT INTO hive_channels (hive_id, name, is_default) VALUES ($1, 'general', TRUE) RETURNING channel_id", [id],
  );
  const generalPath = '/channels/' + general.channel_id;
  const existingMessage = await call('member', '/messages', { message_text: 'Before posting policy' });
  assert.equal(existingMessage.status, 201);
  assert.equal((await call('member', generalPath, { staff_posts_only: true }, 'PATCH')).status, 403);
  assert.equal((await call('owner', generalPath, { staff_posts_only: 'true' }, 'PATCH')).status, 400);
  const updatedPolicy = receive(member, 'room_posting_policy_updated');
  assert.equal((await call('admin', generalPath, {
    staff_posts_only: true, attachments_disabled: true,
  }, 'PATCH')).status, 200);
  assert.deepEqual(await updatedPolicy, {
    hive_id: id, channel_id: general.channel_id, staff_posts_only: true, attachments_disabled: true,
  });
  assert.equal((await call('member', '/messages', { message_text: 'Read-only room' })).status, 403);
  assert.equal((await call('member', '/messages/' + existingMessage.data.message_id, { message_text: 'Edited' }, 'PATCH')).status, 403);
  assert.equal((await call('member', '/polls', { channelId: general.channel_id, question: 'Where?', options: ['A', 'B'] })).status, 403);
  assert.equal((await call('member', '/messages?channel_id=' + general.channel_id)).status, 200);
  assert.equal((await call('owner', '/messages/upload-signature', { channel_id: general.channel_id })).status, 403);
  assert.equal((await call('member', '/messages/upload-signature', { channel_id: pair.channel_id })).status, 404);
  const uploadCloud = process.env.CLOUDINARY_CLOUD_NAME;
  process.env.CLOUDINARY_CLOUD_NAME = 'fixture-cloud';
  assert.equal((await call('owner', '/messages', { attachments: [{
    resource_type: 'image', url: 'https://res.cloudinary.com/fixture-cloud/image/upload/fixture.png',
  }] })).status, 403);
  if (uploadCloud === undefined) delete process.env.CLOUDINARY_CLOUD_NAME;
  else process.env.CLOUDINARY_CLOUD_NAME = uploadCloud;
  assert.equal((await call('owner', generalPath, { staff_posts_only: false }, 'PATCH')).status, 200);
  assert.equal((await call('member', '/messages', { message_text: 'Posting reopened' })).status, 201);
  console.log('PASS room posting and attachment policies update live and apply to default room sends, edits, polls and uploads');

  const draft = { title: 'Conversation Plan fixture', planType: 'meeting',
    startsAt: new Date(Date.now() + 86400_000).toISOString(), visibility: 'hive',
    sourceMessageId: publicMessage };
  assert.equal((await call('member', '/plans', draft)).status, 403);
  assert.equal((await call('owner', '/plans', { ...draft, sourceMessageId: privateMessage.data.message_id })).status, 404);
  const created = await call('owner', '/plans', draft);
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const detail = '/plans/' + created.data.plan.post_id;
  assert.equal((await call('member', detail)).data.plan.chat_source.message_id, publicMessage);
  assert.equal((await call('outsider', detail)).status, 403);
  await pool.query("UPDATE messages SET hidden_at = NOW() WHERE message_id = $1", [publicMessage]);
  assert.equal((await call('member', detail)).data.plan.chat_source, null);
  console.log('PASS conversation-to-Plan persists an authorized source and hides it after moderation');
  const { rows: [unselected] } = await pool.query(
    "INSERT INTO users (email) VALUES ('unselected@example.invalid') RETURNING user_id, token_version",
  );
  people.unselected = unselected;
  await pool.query("INSERT INTO hive_members (hive_id,user_id,role,onboarding_status) VALUES ($1,$2,'member','completed')",
    [id, unselected.user_id]);
  const createRestricted = (name, access) => call('admin', '/channels', { name, ...access });
  const selected = { access_mode: 'members', access_member_ids: [people.member.user_id] };
  assert.equal((await call('owner', '/channels/' + general.channel_id, selected, 'PATCH')).status, 400);
  assert.equal((await call('owner', roomPath, selected, 'PATCH')).status, 409);
  const { rows: [separatePair] } = await pool.query(
    "INSERT INTO hive_channels (hive_id,name,kind,created_for) VALUES ($1,'separate-pair','pair','coffee_chat') RETURNING channel_id",
    [id],
  );
  await pool.query('INSERT INTO hive_channel_members (channel_id,user_id) VALUES ($1,$2),($1,$3)',
    [separatePair.channel_id, people.member.user_id, unselected.user_id]);
  assert.equal((await call('owner', '/messages?channel_id=' + separatePair.channel_id)).status, 404);
  assert.equal((await call('admin', '/messages?channel_id=' + separatePair.channel_id)).status, 404);
  assert.equal((await call('member', '/messages?channel_id=' + separatePair.channel_id)).status, 200);
  assert.equal((await call('member', '/channels', { name: 'Denied', ...selected })).status, 403);
  assert.equal((await createRestricted('Outside Hive', {
    ...selected, access_member_ids: [people.outsider.user_id],
  })).status, 400);
  assert.equal((await call('admin', '/members/' + unselected.user_id + '/role', { role: 'admin' }, 'PATCH')).status, 403);
  const restricted = await createRestricted('Selected Room', selected);
  assert.equal(restricted.status, 201, JSON.stringify(restricted.data));
  const roomId = restricted.data.channel_id;
  const path = '/channels/' + roomId;
  const inRestricted = role => call(role, '/messages?channel_id=' + roomId);
  assert.equal((await inRestricted('member')).status, 200);
  assert.equal((await inRestricted('unselected')).status, 404);
  assert.equal((await inRestricted('outsider')).status, 403);
  assert.ok(!(await call('unselected', '/channels')).data.channels.some(row => row.channel_id === roomId));
  const posted = await call('member', '/messages', {
    channel_id: roomId, message_text: 'Restricted fixture marker https://example.invalid/room-marker',
  });
  assert.equal(posted.status, 201);
  const bookmarked = '/messages/' + posted.data.message_id + '/bookmark';
  assert.equal((await call('member', bookmarked, {}, 'PUT')).status, 200);
  assert.equal((await call('unselected', bookmarked, {}, 'PUT')).status, 404);
  assert.equal((await call('unselected', '/messages/search?q=Restricted')).data.results.length, 0);
  assert.equal((await call('unselected', '/messages?channel_id=' + roomId + '&thread=' + posted.data.message_id)).status, 404);
  assert.equal((await call('unselected', path + '/rail')).status, 404);
  assert.equal((await call('unselected', path + '/pins')).status, 404);
  for (const surface of ['/home', '/media?kind=links', '/media?kind=photos']) {
    const response = await call('unselected', surface);
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.ok(!JSON.stringify(response.data).includes(roomId));
    assert.ok(!JSON.stringify(response.data).includes('room-marker'));
  }
  assert.equal((await call('member', '/messages/upload-signature', { channel_id: roomId })).status, 403);
  const restrictedPoll = await call('member', '/polls', { channelId: roomId, question: 'Restricted poll?', options: ['One', 'Two'] });
  assert.equal(restrictedPoll.status, 201);
  assert.equal((await call('unselected', '/polls/' + restrictedPoll.data.poll.poll_id + '/voters')).status, 404);
  const memberRoom = { hiveId: id, channelId: roomId };
  const unselectedSocket = await openSocket('unselected');
  assert.equal((await unselectedSocket.timeout(2000).emitWithAck('join_channel', memberRoom)).ok, undefined);
  assert.equal((await member.timeout(2000).emitWithAck('join_channel', memberRoom)).ok, true);
  const revokedRoom = receive(member, 'room_access_revoked');
  assert.equal((await call('member', path, { access_mode: 'staff' }, 'PATCH')).status, 403);
  assert.equal((await call('admin', path, { access_mode: 'staff' }, 'PATCH')).status, 200);
  assert.equal((await revokedRoom).channel_id, roomId);
  assert.equal((await inRestricted('member')).status, 404);
  assert.equal((await call('member', '/messages/search?saved=true')).data.results.length, 0);
  assert.equal((await member.timeout(2000).emitWithAck('join_channel', memberRoom)).ok, undefined);
  assert.equal((await call('admin', path, selected, 'PATCH')).status, 200);
  assert.equal((await inRestricted('member')).status, 200);
  assert.equal((await member.timeout(2000).emitWithAck('join_channel', memberRoom)).ok, true);
  assert.equal((await call('member', '/messages/search?saved=true')).data.results.length, 1);
  console.log('PASS selected room policy protects direct reads, listings, search, bookmarks, threads, rails, polls and active sockets');

  const { rows: [role] } = await pool.query(
    "INSERT INTO hive_roles (hive_id,title,slots) VALUES ($1,'Coordinator',4) RETURNING role_id", [id],
  );
  const rolePath = '/members/' + people.member.user_id + '/collab-role';
  assert.equal((await call('owner', rolePath, { role_id: role.role_id }, 'PATCH')).status, 200);
  const roleRoom = await createRestricted('Role Room', { access_mode: 'roles', access_role_ids: [role.role_id] });
  assert.equal(roleRoom.status, 201);
  const roleRoomId = roleRoom.data.channel_id;
  const roleChannel = { hiveId: id, channelId: roleRoomId };
  assert.equal((await member.timeout(2000).emitWithAck('join_channel', roleChannel)).ok, true);
  assert.equal((await call('unselected', '/messages?channel_id=' + roleRoomId)).status, 404);
  const revokeRole = async () => {
    const revoked = receive(member, 'room_access_revoked');
    assert.equal((await call('owner', rolePath, { role_id: null }, 'PATCH')).status, 200);
    assert.equal((await revoked).channel_id, roleRoomId);
    assert.equal((await call('member', '/messages?channel_id=' + roleRoomId)).status, 404);
    assert.equal((await member.timeout(2000).emitWithAck('join_channel', roleChannel)).ok, undefined);
  };
  await revokeRole();
  assert.equal((await member.timeout(2000).emitWithAck('join_channel', memberRoom)).ok, true);
  assert.equal((await call('owner', rolePath, { role_id: role.role_id }, 'PATCH')).status, 200);
  assert.equal((await member.timeout(2000).emitWithAck('join_channel', roleChannel)).ok, true);
  console.log('PASS role reassignment revokes only the affected room and restoration reauthorizes it');
  if (process.env.HIVE_RTC_SMOKE_SDK_DIR) {
    const { verifyLoopbackMedia } = await import('./hive-live-loopback.mjs');
    process.env.HIVE_LIVE_DEV = '1';
    process.env.LIVEKIT_URL = 'ws://127.0.0.1:7880';
    process.env.LIVEKIT_API_KEY = 'devkey';
    process.env.LIVEKIT_API_SECRET = 'secret';
    const memberRtcPath = livePath({ channel_id: roomId });
    const memberGrants = await Promise.all([call('member', memberRtcPath, {}), call('owner', memberRtcPath, {})]);
    assert.ok(memberGrants.every(grant => grant.status === 200));
    await verifyLoopbackMedia(memberGrants.map(grant => grant.data), async () => {
      const revoked = receive(member, 'room_access_revoked');
      assert.equal((await call('admin', path, { access_mode: 'staff' }, 'PATCH')).status, 200);
      assert.equal((await revoked).channel_id, roomId);
      assert.equal((await call('member', memberRtcPath, {})).status, 404);
    });
    assert.equal((await call('admin', path, selected, 'PATCH')).status, 200);
    assert.equal((await call('member', memberRtcPath, {})).status, 200);
    console.log('PASS active member-restricted media is removed on policy change and fresh grants work after restoration');
    const rtcPath = livePath({ channel_id: roleRoomId });
    assert.equal((await call('unselected', rtcPath, {})).status, 404);
    const [publisher, subscriber] = await Promise.all([
      call('member', rtcPath, {}), call('owner', rtcPath, {}),
    ]);
    assert.equal(publisher.status, 200);
    assert.equal(subscriber.status, 200);
    await verifyLoopbackMedia([publisher.data, subscriber.data], async () => {
      await revokeRole();
      assert.equal((await call('member', rtcPath, {})).status, 404);
    });
    assert.equal((await call('owner', rolePath, { role_id: role.role_id }, 'PATCH')).status, 200);
    assert.equal((await call('member', rtcPath, {})).status, 200);
    process.env.HIVE_LIVE_DEV = '0';
    console.log('PASS active role-restricted media is removed on role loss and fresh credentials resume after restoration');
  }
  const previousNodeEnv = process.env.NODE_ENV;
  const rtcSettings = ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'];
  const previousRtc = rtcSettings.map(key => process.env[key]);
  process.env.NODE_ENV = 'production';
  process.env.HIVE_LIVE_DEV = '1';
  rtcSettings.forEach(key => { delete process.env[key]; });
  assert.equal((await call('owner', livePath(general), {})).status, 404);
  assert.equal((await call('owner', '/live-room-activity')).status, 404);
  assert.equal((await fetch(base + '/api/dm/calls', { headers: { cookie: cookie('owner') } })).status, 404);
  assert.equal((await call('owner', '/messages?channel_id=' + general.channel_id)).status, 200);
  const privateRoom = await createRestricted('Private Images', selected);
  const imagesPath = '/api/hives/' + id + '/channels/' + privateRoom.data.channel_id + '/private-images';
  const pngBytes = await sharp({ create: { width: 3, height: 3, channels: 3, background: 'gold' } }).png().toBuffer();
  const upload = (roleName, body, type = 'image/png') => fetch(base + imagesPath, {
    method: 'PUT', headers: { cookie: cookie(roleName), 'content-type': type }, body,
  });
  assert.equal((await upload('unselected', pngBytes)).status, 404);
  assert.equal((await upload('outsider', pngBytes)).status, 403);
  assert.equal((await upload('member', pngBytes, 'image/jpeg')).status, 415);
  assert.equal((await upload('member', pngBytes, 'image/svg+xml')).status, 415);
  assert.equal((await upload('member', Buffer.alloc(2 * 1024 * 1024 + 1))).status, 413);
  const uploaded = await upload('member', pngBytes);
  assert.equal(uploaded.status, 201, await uploaded.clone().text());
  const attachment = await uploaded.json();
  const imagePath = imagesPath + '/' + attachment.private_image_id;
  const image = (roleName, path = imagePath) => fetch(base + path, { headers: { cookie: cookie(roleName) } });
  assert.equal((await image('member')).status, 404);
  const fixt = await call('member', '/messages', { channel_id: privateRoom.data.channel_id, attachments: [attachment] });
  assert.equal(fixt.status, 201, JSON.stringify(fixt.data));
  const opened = await image('member');
  assert.equal(opened.status, 200);
  assert.equal(opened.headers.get('cache-control'), 'private, no-store');
  assert.equal(opened.headers.get('content-type'), 'image/webp');
  assert.equal(opened.headers.get('x-content-type-options'), 'nosniff');
  assert.match((await image('member', imagePath + '?download=1')).headers.get('content-disposition'), /^attachment/);
  assert.equal((await image('unselected')).status, 404);
  assert.equal((await image('outsider')).status, 403);
  assert.equal((await image('outsider', imagePath.replace(id, secondHive.hive_id))).status, 404);
  assert.equal((await call('member', '/messages', { channel_id: privateRoom.data.channel_id, attachments: [attachment] })).status, 409);
  assert.equal((await call('owner', '/channels/' + privateRoom.data.channel_id, { access_mode: 'all' }, 'PATCH')).status, 409);
  assert.equal((await call('owner', '/channels/' + privateRoom.data.channel_id, { access_mode: 'staff' }, 'PATCH')).status, 200);
  assert.equal((await image('member')).status, 404);
  assert.equal((await image('owner')).status, 200);
  const privateImageMessage = (await call('owner', '/messages?channel_id=' + privateRoom.data.channel_id)).data.messages[0];
  assert.equal(privateImageMessage.attachments[0].url, imagePath);
  assert.equal((await call('owner', '/messages/' + privateImageMessage.message_id, undefined, 'DELETE')).status, 200);
  assert.equal((await image('owner')).status, 404);
  console.log('PASS private image upload, decode, quota-size, message binding, download, ACL, and deletion');
  const wave = Buffer.alloc(16044);
  wave.write('RIFF', 0); wave.writeUInt32LE(wave.length - 8, 4); wave.write('WAVEfmt ', 8);
  wave.writeUInt32LE(16, 16); wave.writeUInt16LE(1, 20); wave.writeUInt16LE(1, 22);
  wave.writeUInt32LE(8000, 24); wave.writeUInt32LE(16000, 28); wave.writeUInt16LE(2, 32);
  wave.writeUInt16LE(16, 34); wave.write('data', 36); wave.writeUInt32LE(wave.length - 44, 40);
  for (const [bytes, mime] of [[Buffer.from('a,b\n1,2\n'), 'text/csv'], [Buffer.from('Text document'), 'text/plain'], [wave, 'audio/wav']]) {
    const staged = await upload('owner', bytes, mime);
    assert.equal(staged.status, 201, await staged.clone().text());
    const reference = await staged.json();
    const sent = await call('owner', '/messages', { channel_id: privateRoom.data.channel_id, attachments: [reference] });
    assert.equal(sent.status, 201);
    const path = imagesPath + '/' + reference.private_image_id;
    const ranged = await fetch(base + path, { headers: { cookie: cookie('owner'), Range: 'bytes=0-3' } });
    assert.equal(ranged.status, mime === 'audio/wav' ? 206 : 200);
    if (mime === 'audio/wav') {
      assert.equal(ranged.headers.get('content-range'), 'bytes 0-3/' + wave.length);
      assert.equal(await ranged.text(), 'RIFF');
    } else assert.match(ranged.headers.get('content-disposition'), /^attachment/);
    assert.equal((await image('member', path)).status, 404);
  }
  assert.equal((await upload('owner', pngBytes, 'audio/wav')).status, 400);
  assert.equal((await upload('owner', Buffer.from('invalid'), 'application/zip')).status, 415);
  console.log('PASS private TXT, CSV and WAV delivery, authenticated ranges and unsupported file rejection');
  for (const type of ['jpeg', 'webp']) {
    const encoded = await sharp(pngBytes).toFormat(type).toBuffer();
    const staged = await upload('owner', encoded, 'image/' + type);
    assert.equal(staged.status, 201);
    const reference = await staged.json();
    assert.equal((await call('owner', '/messages', { channel_id: privateRoom.data.channel_id, attachments: [reference] })).status, 201);
    const delivered = await image('owner', imagesPath + '/' + reference.private_image_id);
    assert.equal(delivered.headers.get('content-type'), 'image/webp');
  }
  console.log('PASS production RTC disabled with no credentials while Chat and protected JPEG, PNG, WebP, TXT, CSV and WAV work');

  const { setTimeout: waitForMessageRateWindow } = await import('node:timers/promises');
  await waitForMessageRateWindow(10_100);
  assert.equal((await call('owner', generalPath, { attachments_disabled: false }, 'PATCH')).status, 200);
  const recorded = Buffer.from(wave);
  recorded.writeUInt32LE(16000, 24);
  recorded.writeUInt32LE(32000, 28);
  for (const [channelId, reader, deniedReader] of [[general.channel_id, 'member', 'outsider'], [pair.channel_id, 'admin', 'member']]) {
    const root = '/api/hives/' + id + '/channels/' + channelId + '/private-images';
    const staged = await fetch(base + root + '?recording=1', {
      method: 'PUT', headers: { cookie: cookie('owner'), 'content-type': 'audio/wav' }, body: recorded,
    });
    assert.equal(staged.status, 201, await staged.clone().text());
    const attachment = await staged.json();
    const sent = await call('owner', '/messages', { channel_id: channelId, attachments: [attachment] });
    assert.equal(sent.status, 201, JSON.stringify(sent.data));
    assert.equal(sent.data.attachments[0].file_name, 'Voice message.wav');
    assert.equal((await image(reader, root + '/' + attachment.private_image_id)).status, 200);
    assert.ok([403,404].includes((await image(deniedReader, root + '/' + attachment.private_image_id)).status));
  }
  console.log('PASS protected recordings in Hive-wide and private pair rooms with RTC absent');

  const actionsPath = '/channels/' + general.channel_id + '/message-actions';
  const prefsPath = '/channels/' + general.channel_id + '/message-preferences';
  const due = new Date(Date.now() + 180000).toISOString();
  const { runHiveMessageAction } = await import('../jobs/hiveMessageActionsJob.js');
  const forceDue = actionId => pool.query(
    "UPDATE hive_message_actions SET due_at = NOW() - INTERVAL '1 second' WHERE action_id = $1", [actionId],
  );
  const scheduled = await call('owner', actionsPath, { kind: 'schedule', due_at: due, message_text: '**Scheduled fixture**', message_format: 'markdown' });
  assert.equal(scheduled.status, 201, JSON.stringify(scheduled.data));
  assert.equal((await call('member', actionsPath)).data.actions.length, 0);
  const actionId = scheduled.data.action_id;
  assert.equal((await call('owner', actionsPath + '/' + actionId, { due_at: due, message_text: '**Edited scheduled fixture**' }, 'PATCH')).status, 200);
  assert.equal(await runHiveMessageAction(), false);
  await forceDue(actionId);
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const { fileURLToPath } = await import('node:url');
  const worker = () => promisify(execFile)(process.execPath, ['--input-type=module', '-e', `
    import { runHiveMessageAction } from './jobs/hiveMessageActionsJob.js';
    import { pool } from './db/index.js';
    try { await runHiveMessageAction(); } finally { await pool.end(); }
  `], {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    env: { ...process.env, NODE_ENV: 'test', HIVE_LIVE_DEV: '0', PGOPTIONS: pool.options.options }, timeout: 10_000,
  });
  await Promise.all([worker(), worker()]);
  const { rows: [delivery] } = await pool.query(
    "SELECT count(*)::int AS total, max(message_format) AS format FROM messages WHERE message_text = '**Edited scheduled fixture**'",
  );
  assert.deepEqual(delivery, { total: 1, format: 'markdown' });
  assert.equal((await call('owner', actionsPath + '/' + actionId, undefined, 'DELETE')).status, 404);
  const cancel = await call('owner', actionsPath, { kind: 'schedule', due_at: due, message_text: 'Never deliver' });
  assert.equal((await call('owner', actionsPath + '/' + cancel.data.action_id, undefined, 'DELETE')).status, 200);
  await forceDue(cancel.data.action_id);
  assert.equal(await runHiveMessageAction(), false);

  const queuedRoom = await call('owner', '/channels', { name: 'Queued fixture' });
  const queuedPath = '/channels/' + queuedRoom.data.channel_id;
  const queued = await call('member', queuedPath + '/message-actions', { kind: 'schedule', due_at: due, message_text: 'No longer authorized' });
  assert.equal(queued.status, 201, JSON.stringify(queued.data));
  assert.equal((await call('owner', queuedPath, { access_mode: 'staff' }, 'PATCH')).status, 200);
  await forceDue(queued.data.action_id);
  assert.equal(await runHiveMessageAction(), true);
  assert.equal((await call('member', queuedPath + '/message-actions')).data.actions[0].state, 'failed');
  console.log('PASS scheduled message edits, cancellation, worker restart, duplicate prevention and delivery-time ACL');

  const ping = await call('owner', '/messages', { channel_id: general.channel_id, message_text: 'Reminder fixture' });
  assert.equal(ping.status, 201, JSON.stringify(ping.data));
  const reminder = await call('member', actionsPath, { kind: 'reminder', due_at: due, source_message_id: ping.data.message_id });
  assert.equal(reminder.status, 201, JSON.stringify(reminder.data));
  assert.ok(!(await call('owner', actionsPath)).data.actions.some(item => item.action_id === reminder.data.action_id));
  await forceDue(reminder.data.action_id);
  assert.equal(await runHiveMessageAction(), true);
  const notes = await pool.query("SELECT user_id, link FROM notifications WHERE type = 'message_reminder'");
  assert.deepEqual(notes.rows, [{ user_id: people.member.user_id, link: '/hive/' + id + '/chat/' + general.channel_id + '?message=' + ping.data.message_id }]);
  assert.equal((await call('member', prefsPath, { mode: 'muted', replies: false, reminders: false }, 'PUT')).status, 200);
  assert.deepEqual((await call('member', prefsPath)).data, { mode: 'muted', replies: false, reminders: false });
  const quiet = await call('member', actionsPath, { kind: 'reminder', due_at: due, source_message_id: ping.data.message_id });
  await forceDue(quiet.data.action_id);
  assert.equal(await runHiveMessageAction(), true);
  assert.equal((await pool.query("SELECT 1 FROM notifications WHERE type = 'message_reminder'")).rowCount, 1);
  assert.equal((await call('member', prefsPath, { mode: 'muted', replies: false, reminders: true }, 'PUT')).status, 200);
  const unavailable = await call('member', actionsPath, { kind: 'reminder', due_at: due, source_message_id: ping.data.message_id });
  assert.equal(unavailable.status, 201);
  assert.equal((await call('owner', '/messages/' + ping.data.message_id, undefined, 'DELETE')).status, 200);
  await forceDue(unavailable.data.action_id);
  assert.equal(await runHiveMessageAction(), true);
  const { rows: [withdrawn] } = await pool.query(
    "SELECT title, link, body FROM notifications WHERE type = 'message_reminder' ORDER BY created_at DESC LIMIT 1",
  );
  assert.deepEqual(withdrawn, { title: 'A message you saved a reminder for is unavailable', link: null, body: null });
  console.log('PASS private reminder notification and persistent room preference suppression');

  function direct(role, path, body, method = body ? 'POST' : 'GET') {
    const binary = Buffer.isBuffer(body);
    return fetch(base + '/api/dm' + path, {
      method, headers: { cookie: cookie(role), 'Content-Type': binary ? 'audio/wav' : 'application/json' },
      body: binary ? body : body ? JSON.stringify(body) : undefined,
    });
  }
  const firstDm = await direct('member', '/messages', { toUserId: people.owner.user_id, body: 'Private test thread' });
  assert.equal(firstDm.status, 201, await firstDm.clone().text());
  const conversationId = (await firstDm.json()).conversation_id;
  const dmPath = '/conversations/' + conversationId;
  const incomingRecording = new Promise(resolve => owner.once('dm_message', resolve));
  const recordingUpload = await direct('member', dmPath + '/recordings', recorded);
  assert.equal(recordingUpload.status, 201, await recordingUpload.clone().text());
  const dmRecording = (await recordingUpload.json()).message;
  assert.equal((await incomingRecording).message.recording_id, dmRecording.recording_id);
  const voicePath = dmPath + '/recordings/' + dmRecording.recording_id;
  assert.equal((await direct('owner', voicePath)).status, 200);
  assert.equal((await direct('admin', voicePath)).status, 404);
  assert.ok((await (await direct('owner', dmPath + '/messages')).json()).messages.some(
    item => item.recording_id === dmRecording.recording_id,
  ));
  assert.equal((await direct('member', dmPath + '/recordings', Buffer.from('invalid WAV'))).status, 400);
  const dmActions = dmPath + '/message-actions';
  const dmScheduled = await direct('member', dmActions, { kind: 'schedule', due_at: due, message_text: 'Private schedule' });
  assert.equal(dmScheduled.status, 201, await dmScheduled.clone().text());
  const dmActionId = (await dmScheduled.json()).action_id;
  assert.equal((await direct('member', dmActions + '/' + dmActionId, { due_at: due, message_text: 'Edited private schedule' }, 'PATCH')).status, 200);
  assert.deepEqual((await (await direct('owner', dmActions)).json()).actions, []);
  await forceDue(dmActionId);
  await Promise.all([worker(), worker()]);
  assert.equal((await pool.query("SELECT 1 FROM dm_messages WHERE body = 'Edited private schedule'")).rowCount, 1);
  const blockedSchedule = await (await direct('member', dmActions, { kind: 'schedule', due_at: due, message_text: 'Blocked private schedule' })).json();
  await pool.query('INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1,$2)', [people.owner.user_id, people.member.user_id]);
  try {
    await forceDue(blockedSchedule.action_id);
    await runHiveMessageAction();
    assert.equal((await direct('owner', voicePath)).status, 404);
    assert.equal((await pool.query("SELECT 1 FROM dm_messages WHERE body = 'Blocked private schedule'")).rowCount, 0);
    assert.equal((await pool.query('SELECT state FROM hive_message_actions WHERE action_id = $1', [blockedSchedule.action_id])).rows[0].state, 'failed');
  } finally {
    await pool.query('DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2', [people.owner.user_id, people.member.user_id]);
  }
  console.log('PASS standalone Private Messages WAV authorization and durable scheduling with block revalidation');

  const privatePath = '/api/hives/' + id + '/channels/' + general.channel_id + '/private-images';
  async function stagedRecording() {
    const response = await fetch(base + privatePath + '?recording=1', {
      method: 'PUT', headers: { cookie: cookie('owner'), 'content-type': 'audio/wav' }, body: recorded,
    });
    assert.equal(response.status, 201, await response.clone().text());
    return (await response.json()).private_image_id;
  }
  const stagedId = await stagedRecording();
  const withAttachment = await call('owner', actionsPath, { kind: 'schedule', due_at: due, attachment_ids: [stagedId] });
  assert.equal(withAttachment.status, 201, JSON.stringify(withAttachment.data));
  const mediaPath = privatePath + '/' + stagedId;
  assert.equal((await image('member', mediaPath)).status, 404);
  await forceDue(withAttachment.data.action_id);
  await Promise.all([worker(), worker()]);
  assert.equal((await image('member', mediaPath)).status, 200);
  assert.equal((await pool.query('SELECT 1 FROM message_attachments WHERE private_image_id = $1', [stagedId])).rowCount, 1);
  const canceledId = await stagedRecording();
  const pendingAttachment = await call('owner', actionsPath, { kind: 'schedule', due_at: due, attachment_ids: [canceledId] });
  assert.equal(pendingAttachment.status, 201);
  assert.equal((await call('owner', actionsPath + '/' + pendingAttachment.data.action_id, undefined, 'DELETE')).status, 200);
  assert.equal((await pool.query('SELECT 1 FROM hive_private_images WHERE image_id = $1', [canceledId])).rowCount, 0);
  console.log('PASS scheduled protected attachment remains private until atomic delivery and cancellation deletes pending bytes');

  const deniedFile = await stagedRecording();
  const deniedAttachment = await call('owner', actionsPath, { kind: 'schedule', due_at: due, attachment_ids: [deniedFile] });
  assert.equal(deniedAttachment.status, 201);
  assert.equal((await call('owner', generalPath, { attachments_disabled: true }, 'PATCH')).status, 200);
  await forceDue(deniedAttachment.data.action_id);
  assert.equal(await runHiveMessageAction(), true);
  assert.equal((await pool.query('SELECT state FROM hive_message_actions WHERE action_id = $1', [deniedAttachment.data.action_id])).rows[0].state, 'failed');
  assert.equal((await pool.query('SELECT 1 FROM hive_private_images WHERE image_id = $1', [deniedFile])).rowCount, 0);
  assert.equal((await call('owner', generalPath, { attachments_disabled: false }, 'PATCH')).status, 200);
  console.log('PASS revoking attachment permissions prevents scheduled publication and frees pending bytes');

  if (process.env.HIVE_MESSAGING_APP_BASE) {
    const { verifyMessagingApp } = await import('./hive-messaging-app.mjs');
    await pool.query('UPDATE hive_members SET welcome_seen_at = NOW() WHERE hive_id = $1', [id]);
    await pool.query("INSERT INTO hive_tools (hive_id, tool_key, enabled) VALUES ($1,'goals',true),($1,'ideas',true) ON CONFLICT (hive_id, tool_key) DO UPDATE SET enabled = true", [id]);
    const { rows: [goal] } = await pool.query(
      `INSERT INTO hive_goals (hive_id, title, metric, target, period_start, period_end, created_by)
       VALUES ($1,'Shared fixture goal','manual',10,CURRENT_DATE,CURRENT_DATE + 5,$2) RETURNING goal_id`, [id, people.admin.user_id],
    );
    const { rows: [idea] } = await pool.query(
      `INSERT INTO hive_ideas (hive_id, title, kind, created_by, archived_at)
       VALUES ($1,'Archived title stays private','other',$2,NOW()) RETURNING idea_id`, [id, people.admin.user_id],
    );
    for (const message_text of [
      '/hive/' + id + '/tools/goals#' + goal.goal_id,
      '/hive/' + id + '/tools/ideas#' + idea.idea_id,
    ]) {
      assert.equal((await call('admin', '/messages', { channel_id: general.channel_id, message_text })).status, 201);
    }
    const unsafe = await call('admin', '/messages', {
      channel_id: general.channel_id, message_format: 'markdown',
      message_text: '**Safe fixture** <img src=x onerror=alert(1)> [bad link](javascript:alert(1))',
    });
    assert.equal(unsafe.status, 201);
    await verifyMessagingApp({
      appBase: process.env.HIVE_MESSAGING_APP_BASE, apiBase: base, hiveId: id,
      conversationId, channelId: general.channel_id, postId: created.data.plan.post_id, otherHiveId: secondHive.hive_id,
      users: ['owner','member'].map(role => ({ role, id: people[role].user_id, cookie: cookie(role) })),
    });
  }

  const eraseRecording = await direct('member', '/messages/' + dmRecording.message_id, undefined, 'DELETE');
  assert.equal(eraseRecording.status, 200);
  assert.equal((await direct('owner', voicePath)).status, 404);
  assert.equal((await pool.query('SELECT 1 FROM hive_private_images WHERE image_id = $1', [dmRecording.recording_id])).rowCount, 0);
  assert.ok((await (await direct('owner', dmPath + '/messages')).json()).messages.some(
    item => item.message_id === dmRecording.message_id && item.deleted,
  ));
  console.log('PASS deleting a standalone recording revokes playback, frees its storage and preserves the tombstone');

  const threadRoot = await call('admin', '/messages', { channel_id: general.channel_id, message_text: 'Thread preferences fixture' });
  assert.equal(threadRoot.status, 201);
  const threadPath = '/channels/' + general.channel_id + '/messages/' + threadRoot.data.message_id + '/thread-preferences';
  assert.equal((await call('member', prefsPath, { mode: 'all', replies: false, reminders: true }, 'PUT')).status, 200);
  assert.equal((await call('member', threadPath, { mode: 'followed' }, 'PUT')).data.mode, 'followed');
  assert.equal((await call('owner', threadPath)).data.mode, 'default');
  await call('admin', '/messages', { channel_id: general.channel_id, message_text: 'Notifies follower', reply_to_message_id: threadRoot.data.message_id });
  const readReplyNotifications = () => pool.query(
    "SELECT 1 FROM notifications WHERE type = 'message_reply' AND user_id = $1", [people.member.user_id],
  );
  for (let attempt = 0; attempt < 30 && (await readReplyNotifications()).rowCount === 0; attempt++) {
    await waitForMessageRateWindow(30);
  }
  assert.equal((await readReplyNotifications()).rowCount, 1);
  const settings = base + '/api/notifications/message-preferences';
  const update = { message_notifications: 'muted', dm_badge_notifications: false, message_reminders: false };
  const settingsHeaders = { cookie: cookie('member'), 'Content-Type': 'application/json' };
  const saved = await fetch(settings, { method: 'PUT', headers: settingsHeaders, body: JSON.stringify(update) });
  assert.deepEqual(await saved.json(), update);
  assert.deepEqual(await (await fetch(settings, { headers: settingsHeaders })).json(), update);
  await call('admin', '/messages', { channel_id: general.channel_id, message_text: 'Global mute suppresses follow', reply_to_message_id: threadRoot.data.message_id });
  await waitForMessageRateWindow(250);
  assert.equal((await readReplyNotifications()).rowCount, 1);
  assert.equal((await call('member', threadPath, { mode: 'muted' }, 'PUT')).data.mode, 'muted');
  assert.equal((await call('member', threadPath, { mode: 'default' }, 'PUT')).data.mode, 'default');
  assert.equal((await call('member', '/messages?channel_id=' + general.channel_id)).status, 200);
  assert.equal((await call('admin', '/messages/' + threadRoot.data.message_id, undefined, 'DELETE')).status, 200);
  const bell = await fetch(base + '/api/notifications', { headers: settingsHeaders });
  assert.equal(bell.status, 200);
  assert.ok(!(await bell.json()).notifications.some(item => item.type === 'message_reply'));
  assert.equal((await call('member', threadPath)).status, 404);
  console.log('PASS private thread-follow preference, reply delivery, global mute precedence and deleted source privacy');

  const customizationRoom = await call('owner', '/channels', { name: 'Customization fixture' });
  assert.equal(customizationRoom.status, 201);
  const customRoom = customizationRoom.data.channel_id;
  const customPath = '/channels/' + customRoom;
  const options = { preset: 'noir', accent: '#a98242', opacity: 55, blur: 6, position: 'top', scale: 130 };
  const binary = (role, path, mime = 'image/png', data = pngBytes, method = 'PUT', hive = id) => fetch(
    base + '/api/hives/' + hive + path, {
      method, body: data, headers: { cookie: cookie(role), 'Content-Type': mime },
    },
  );
  assert.deepEqual((await call('member', customPath + '/appearance')).data, { settings: {}, wallpaper: false, legacy_preset: null });
  assert.equal((await call('member', customPath + '/appearance', { settings: options }, 'PATCH')).status, 403);
  assert.equal((await call('admin', customPath + '/appearance', { settings: { accent: 'url(example.invalid)' } }, 'PATCH')).status, 400);
  await member.timeout(2000).emitWithAck('join_channel', { hiveId: id, channelId: customRoom });
  const appearanceBroadcast = receive(member, 'hive_room_appearance_updated');
  assert.equal((await binary('admin', customPath + '/appearance')).status, 204);
  assert.equal((await appearanceBroadcast).channel_id, customRoom);
  assert.equal((await fetch(base + '/api/hives/' + id + customPath + '/appearance', {
    method: 'PATCH', headers: { cookie: cookie('owner'), 'Content-Type': 'application/json' }, body: JSON.stringify({ settings: options }),
  })).status, 204);
  assert.deepEqual((await call('member', customPath + '/appearance')).data.settings, options);
  assert.equal((await image('member', '/api/hives/' + id + customPath + '/appearance?image=1')).status, 200);
  assert.equal((await call('owner', customPath, { access_mode: 'staff' }, 'PATCH')).status, 200);
  assert.equal((await image('member', '/api/hives/' + id + customPath + '/appearance?image=1')).status, 404);
  assert.equal((await image('admin', '/api/hives/' + id + customPath + '/appearance?image=1')).status, 200);
  const reset = await fetch(base + '/api/hives/' + id + customPath + '/appearance', { method: 'DELETE', headers: { cookie: cookie('owner') } });
  assert.equal(reset.status, 204);
  assert.deepEqual((await call('admin', customPath + '/appearance')).data.settings, {});
  assert.equal((await image('admin', '/api/hives/' + id + customPath + '/appearance?image=1')).status, 204);
  assert.equal((await call('owner', customPath, { access_mode: 'all' }, 'PATCH')).status, 200);
  console.log('PASS room appearance inheritance, owner/admin writes, wallpaper revocation and reset');

  const assetsPath = '/chat-assets';
  const emojiQuery = assetsPath + '?kind=emoji&name=gold_bee';
  assert.equal((await binary('member', emojiQuery, 'image/png', pngBytes, 'POST')).status, 403);
  assert.equal((await binary('admin', emojiQuery, 'image/jpeg', pngBytes, 'POST')).status, 415);
  const createdEmoji = await binary('admin', emojiQuery, 'image/png', pngBytes, 'POST');
  assert.equal(createdEmoji.status, 201, await createdEmoji.clone().text());
  const emojiAsset = await createdEmoji.json();
  const createdSticker = await binary('admin', assetsPath + '?kind=sticker&name=gold_hive', 'image/png', pngBytes, 'POST');
  assert.equal(createdSticker.status, 201, await createdSticker.clone().text());
  const stickerAsset = await createdSticker.json();
  assert.equal((await call('member', assetsPath)).data.assets.length, 2);
  assert.equal((await image('outsider', '/api/hives/' + id + assetsPath + '/' + emojiAsset.asset_id)).status, 403);
  assert.equal((await image('outsider', '/api/hives/' + secondHive.hive_id + assetsPath + '/' + emojiAsset.asset_id)).status, 404);
  const emoji = ':hive-emoji-' + emojiAsset.asset_id + ':';
  const sticker = ':hive-sticker-' + stickerAsset.asset_id + ':';
  const unknown = ':hive-emoji-00000000-0000-4000-8000-000000000001:';
  const wrong = await call('member', '/messages', { channel_id: customRoom, message_text: unknown });
  assert.equal(wrong.status, 400, JSON.stringify(wrong.data));
  const customMessage = await call('member', '/messages', {
    channel_id: customRoom, message_text: '**Hive ' + emoji + '** ' + sticker, message_format: 'markdown',
  });
  assert.equal(customMessage.status, 201, JSON.stringify(customMessage.data));
  const foundSticker = await call('member', '/messages/search?channel_id=' + customRoom + '&q=gold_hive');
  assert.equal(foundSticker.status, 200, JSON.stringify(foundSticker.data));
  assert.ok(foundSticker.data.results.some(result => result.message_id === customMessage.data.message_id && result.snippet.includes('[Hive sticker]')));
  const reactPath = '/messages/' + customMessage.data.message_id + '/reactions';
  assert.equal((await call('admin', reactPath, { emoji })).status, 200);
  assert.equal((await call('admin', reactPath, { emoji: unknown })).status, 400);

  if (process.env.HIVE_MESSAGING_APP_BASE) {
    const { verifyCustomizationApp } = await import('./hive-customization-app.mjs');
    await verifyCustomizationApp({
      appBase: process.env.HIVE_MESSAGING_APP_BASE, apiBase: base, hiveId: id, roomId: customRoom, pngBytes,
      users: ['owner', 'member'].map(role => ({ role, id: people[role].user_id, cookie: cookie(role) })),
    });
  }
  const emojiPath = assetsPath + '/' + emojiAsset.asset_id;
  assert.equal((await call('member', emojiPath, { name: 'unauthorized' }, 'PATCH')).status, 403);
  assert.equal((await call('admin', emojiPath, { name: 'gold_renamed', enabled: false }, 'PATCH')).status, 200);
  assert.equal((await image('member', '/api/hives/' + id + emojiPath)).status, 404);
  assert.equal((await binary('admin', emojiPath)).status, 200);
  assert.equal((await call('admin', emojiPath, undefined, 'DELETE')).status, 200);
  assert.equal((await image('admin', '/api/hives/' + id + emojiPath + '?manage=1')).status, 404);
  const preserved = (await call('member', '/messages?channel_id=' + customRoom)).data.messages.find(item => item.message_id === customMessage.data.message_id);
  assert.ok(preserved.message_text.includes(emoji));
  assert.ok(preserved.reactions.some(reaction => reaction.emoji === emoji));
  assert.equal((await call('owner', customPath, { attachments_disabled: true }, 'PATCH')).status, 200);
  assert.equal((await call('member', '/messages', { channel_id: customRoom, message_text: sticker })).status, 403);
  console.log('PASS custom emoji and sticker access, posting, reaction and historical lifecycle');

  await pool.query(
    `INSERT INTO hive_tools (hive_id, tool_key, enabled)
     SELECT $1, tool, true FROM unnest(ARRAY['goals','ideas','find_time','signups','split_costs']) tool
     ON CONFLICT (hive_id, tool_key) DO UPDATE SET enabled = true`, [id],
  );
  async function shareFixture(path) {
    const { rows: [message] } = await pool.query(
      `INSERT INTO messages (hive_id, channel_id, sender_user_id, message_text)
       VALUES ($1,$2,$3,$4) RETURNING message_id`, [id, customRoom, people.owner.user_id, path],
    );
    return '/messages/' + message.message_id + '/resource?path=' + encodeURIComponent(path);
  }
  const planId = created.data.plan.post_id;
  const planResource = await shareFixture('/hive/' + id + '/events/' + planId);
  const rsvpEvent = receive(admin, 'plan_rsvp_updated', update => update.post_id === planId);
  assert.equal((await call('member', planResource, { action: 'rsvp', value: 'going' })).status, 200);
  assert.ok((await rsvpEvent).going_count >= 1);
  assert.equal((await call('member', detail)).data.plan.viewer_rsvp, 'going');
  const eventResponse = await fetch(base + '/api/events/' + planId + '/rsvp', {
    method: 'POST', headers: { cookie: cookie('member'), 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'maybe' }),
  });
  assert.equal(eventResponse.status, 200);
  assert.equal((await call('member', planResource)).data.card.mine, 'maybe');
  assert.equal((await call('outsider', planResource, { action: 'rsvp', value: 'going' })).status, 404);
  assert.equal((await call('member', planResource.replace(encodeURIComponent(planId), '00000000-0000-4000-8000-000000000001'))).status, 404);
  console.log('PASS Chat and canonical Plan RSVP stay consistent with a conversation authorization gate');

  const pollRoot = '/tools/find_time/polls';
  const pollResult = await call('owner', pollRoot, { title: 'Availability fixture', channelId: customRoom,
    durationMinutes: 45, slots: [new Date(Date.now() + 86400000).toISOString(), new Date(Date.now() + 172800000).toISOString()],
  });
  assert.equal(pollResult.status, 201, JSON.stringify(pollResult.data));
  const poll = pollResult.data.poll;
  const pollResource = await shareFixture('/hive/' + id + '/tools/find_time/' + poll.poll_id);
  const slotId = poll.slots[0].slot_id;
  assert.equal((await call('member', pollResource, { action: 'answer', value: 'works', slotId })).status, 200);
  assert.equal((await call('member', pollRoot + '/' + poll.poll_id)).data.poll.slots[0].viewer_answer, 'works');
  if (process.env.HIVE_MESSAGING_APP_BASE) {
    const { verifyInteractiveTools } = await import('./hive-messaging-app.mjs');
    await verifyInteractiveTools({
      appBase: process.env.HIVE_MESSAGING_APP_BASE, apiBase: base, hiveId: id, channelId: customRoom,
      pollId: poll.poll_id, user: { role: 'admin', id: people.admin.user_id, cookie: cookie('admin') },
    });
  }
  assert.equal((await call('owner', pollRoot + '/' + poll.poll_id + '/close', {})).status, 200);
  assert.equal((await call('member', pollResource, { action: 'answer', value: 'cant', slotId })).status, 409);
  console.log('PASS availability shared card writes the canonical vote and rejects closed polls');

  const signupRoot = '/tools/signups/lists';
  const signup = await call('owner', signupRoot, { title: 'Last slot fixture', items: [{ label: 'Greeter', slots: 1 }] });
  assert.equal(signup.status, 201, JSON.stringify(signup.data));
  const listId = signup.data.list.list_id;
  const signupResource = await shareFixture('/hive/' + id + '/tools/signups/' + listId);
  const signupSlot = (await call('member', signupResource)).data.card.slots[0].id;
  const claims = await Promise.all(['admin', 'member'].map(role =>
    call(role, signupResource, { action: 'claim', slotId: signupSlot })));
  assert.deepEqual(claims.map(result => result.status).sort(), [200, 400]);
  assert.equal((await call('member', signupRoot + '/' + listId)).data.items[0].claimed_slots, 1);
  console.log('PASS competing Chat sign-up claims preserve canonical capacity');

  const challenge = await call('owner', '/tools/goals/goals', {
    title: 'Shared challenge', metric: 'manual', target: 5, periodStart: new Date().toISOString().slice(0,10),
    periodEnd: new Date(Date.now() + 86400000 * 10).toISOString().slice(0,10), isChallenge: true,
  });
  assert.equal(challenge.status, 201, JSON.stringify(challenge.data));
  const goalId = challenge.data.goal.goal_id;
  const challengeResource = await shareFixture('/hive/' + id + '/tools/goals#' + goalId);
  assert.equal((await call('member', challengeResource, { action: 'join' })).status, 200);
  assert.equal((await call('member', challengeResource, { action: 'join' })).status, 200);
  assert.equal((await call('member', challengeResource)).data.card.participants, 1);
  assert.equal((await call('member', challengeResource, { action: 'progress', value: 3 })).status, 403);
  assert.equal((await call('owner', challengeResource, { action: 'progress', value: 3 })).status, 200);
  assert.equal((await call('member', challengeResource)).data.card.progress, 60);
  assert.equal((await call('member', challengeResource, { action: 'leave' })).status, 200);
  assert.equal((await call('member', challengeResource)).data.card.participants, 0);
  console.log('PASS voluntary Challenge participation, aggregate progress and role restrictions');

  const { rows: [group] } = await pool.query(
    "INSERT INTO hive_cost_groups (hive_id, created_by, title) VALUES ($1,$2,'Fixture costs') RETURNING group_id",
    [id, people.owner.user_id],
  );
  const { rows: [expense] } = await pool.query(
    `INSERT INTO hive_expenses (group_id, paid_by, amount_cents, description, split_mode, created_by)
     VALUES ($1,$2,4200,'Fixture expense','equal',$2) RETURNING expense_id`, [group.group_id, people.owner.user_id],
  );
  await pool.query('INSERT INTO hive_expense_shares VALUES ($1,$2,2100),($1,$3,2100)',
    [expense.expense_id, people.member.user_id, people.owner.user_id]);
  const costResource = await shareFixture('/hive/' + id + '/tools/split_costs/' + group.group_id + '#' + expense.expense_id);
  const expenseCard = await call('member', costResource);
  assert.equal(expenseCard.status, 200, JSON.stringify(expenseCard.data));
  assert.equal(expenseCard.data.card.amount, 4200);
  assert.equal(expenseCard.data.card.personalShare, 2100);
  assert.equal(expenseCard.data.card.personalBalance, -2100);
  assert.equal(expenseCard.data.card.transfers, undefined);
  assert.equal((await call('outsider', costResource)).status, 404);
  console.log('PASS expense cards expose only authorized totals and the viewing member share');

  const memory = await fetch(base + '/api/posts', {
    method: 'POST', headers: { cookie: cookie('owner'), 'Content-Type': 'application/json' },
    body: JSON.stringify({ hiveId: id, postType: 'memory', headline: 'Hive memory fixture', memoryDate: '2026-01-01',
      memoryPlanId: planId, visibility: 'public', mediaUrl: '/api/private-media/fixture' }),
  });
  assert.equal(memory.status, 201, await memory.clone().text());
  const memoryPost = (await memory.json()).post;
  assert.equal(memoryPost.visibility, 'hive');
  assert.equal(memoryPost.media_url, null);
  assert.equal(memoryPost.memory_plan_id, planId);
  const memories = await call('member', '/posts?kind=memory');
  assert.ok(memories.data.posts.some(post => post.post_id === memoryPost.post_id));
  assert.equal((await call('outsider', '/posts?kind=memory')).status, 403);
  console.log('PASS Hive-only Memory reuses Posts and rejects unscoped media');

  const dmBase = '/conversations/' + conversationId;
  const history = await (await direct('member', dmBase + '/messages')).json();
  const sourceDm = history.messages.find(item => item.body && !item.deleted);
  assert.ok(sourceDm);
  const dmReplyResponse = await direct('member', dmBase + '/messages', {
    body: '**Private full-history fixture**', message_format: 'markdown', reply_to_id: sourceDm.message_id,
  });
  assert.equal(dmReplyResponse.status, 201, await dmReplyResponse.clone().text());
  const privateReply = (await dmReplyResponse.json()).message;
  assert.equal(privateReply.reply_to_id, sourceDm.message_id);
  assert.ok(privateReply.reply_excerpt);
  const mark = dmBase + '/messages/' + privateReply.message_id + '/marks/';
  assert.equal((await direct('member', mark + 'saved', {}, 'PUT')).status, 200);
  assert.equal((await direct('owner', mark + 'reaction', { emoji: '👍' }, 'PUT')).status, 200);
  const found = await (await direct('member', dmBase + '/message-results?q=full-history')).json();
  assert.equal(found.results[0].excerpt, 'Private full-history fixture');
  assert.equal((await (await direct('owner', dmBase + '/message-results?saved=1')).json()).results.length, 0);
  assert.equal((await direct('admin', dmBase + '/message-results?q=full-history')).status, 404);
  assert.equal((await direct('admin', mark + 'reaction', { emoji: '👍' }, 'PUT')).status, 404);
  console.log('PASS private replies, reactions, bookmarks and full-history search are conversation-scoped');

  const pendingUpload = await direct('member', dmBase + '/recordings?pending=1', recorded);
  assert.equal(pendingUpload.status, 201, await pendingUpload.clone().text());
  const pendingId = (await pendingUpload.json()).private_image_id;
  const recordingPath = dmBase + '/recordings/' + pendingId;
  assert.equal((await direct('owner', recordingPath)).status, 404);
  const pendingJob = await direct('member', dmBase + '/message-actions', {
    kind: 'schedule', due_at: due, attachment_ids: [pendingId],
  });
  assert.equal(pendingJob.status, 201, await pendingJob.clone().text());
  await forceDue((await pendingJob.json()).action_id);
  await Promise.all([worker(), worker()]);
  assert.equal((await direct('owner', recordingPath)).status, 200);
  assert.equal((await pool.query('SELECT 1 FROM dm_messages WHERE recording_id = $1', [pendingId])).rowCount, 1);
  async function setupPrivateWavJob() {
    const upload = await direct('member', dmBase + '/recordings?pending=1', recorded);
    assert.equal(upload.status, 201);
    const fileId = (await upload.json()).private_image_id;
    const request = await direct('member', dmBase + '/message-actions', {
      kind: 'schedule', due_at: due, attachment_ids: [fileId],
    });
    assert.equal(request.status, 201);
    return { fileId, actionId: (await request.json()).action_id };
  }
  const canceledWav = await setupPrivateWavJob();
  assert.equal((await direct('member', dmBase + '/message-actions/' + canceledWav.actionId, undefined, 'DELETE')).status, 200);
  assert.equal((await pool.query('SELECT 1 FROM hive_private_images WHERE image_id = $1', [canceledWav.fileId])).rowCount, 0);
  const blockedWav = await setupPrivateWavJob();
  await pool.query('INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1,$2)', [people.owner.user_id, people.member.user_id]);
  try {
    await forceDue(blockedWav.actionId);
    await runHiveMessageAction();
    assert.equal((await pool.query('SELECT 1 FROM hive_private_images WHERE image_id = $1', [blockedWav.fileId])).rowCount, 0);
    assert.equal((await pool.query('SELECT state FROM hive_message_actions WHERE action_id = $1', [blockedWav.actionId])).rows[0].state, 'failed');
  } finally {
    await pool.query('DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2', [people.owner.user_id, people.member.user_id]);
  }
  console.log('PASS scheduled private WAV gated until single delivery and cleaned up on cancellation and blocks');

  if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = previousNodeEnv;
  rtcSettings.forEach((key, i) => {
    if (previousRtc[i] !== undefined) process.env[key] = previousRtc[i];
  });
  process.env.HIVE_LIVE_DEV = '0';

  if (process.env.HIVE_LIVE_APP_BASE) {
    const { verifyDedicatedLiveRooms, verifyDirectCallApp, verifyHiveLiveApp, verifyHiveMembershipLifecycle } = await import('./hive-live-app.mjs');
    process.env.HIVE_LIVE_DEV = '1';
    process.env.LIVEKIT_URL = 'ws://127.0.0.1:7880';
    process.env.LIVEKIT_API_KEY = 'devkey';
    process.env.LIVEKIT_API_SECRET = 'secret';
    const { mediaService, runDirectCallCleanup, runHiveLiveRevocationJob } = await import('../lib/hiveLiveRevocation.js');
    await pool.query("UPDATE hive_members SET welcome_seen_at = NOW() WHERE hive_id = $1", [id]);
    await pool.query("INSERT INTO profiles (user_id, full_name) VALUES ($1, 'Fixture Owner'), ($2, 'Fixture Member'), ($3, 'Fixture Guest')",
      [people.owner.user_id, people.member.user_id, people.unselected.user_id]);
    const activity = '/live-room-activity';
    const staff = await call('admin', '/channels', { name: 'Staff Voice', channel_type: 'voice', access_mode: 'staff' });
    assert.equal(staff.status, 201, JSON.stringify(staff.data));
    const roleVideo = await call('owner', '/channels', {
      name: 'Role Video', channel_type: 'video', access_mode: 'roles', access_role_ids: [role.role_id],
    });
    assert.equal(roleVideo.status, 201, JSON.stringify(roleVideo.data));
    const memberVoice = await call('owner', '/channels', {
      name: 'Member Voice', channel_type: 'voice', access_mode: 'members', access_member_ids: [people.member.user_id],
    });
    assert.equal(memberVoice.status, 201, JSON.stringify(memberVoice.data));
    const concurrent = await Promise.all([
      call('member', livePath(memberVoice.data), { keepReservation: true }),
      call('member', livePath(memberVoice.data), { keepReservation: true }),
      call('owner', livePath(memberVoice.data), { keepReservation: true }),
    ]);
    assert.deepEqual(concurrent.slice(0, 2).map(item => item.status).sort(), [200, 409]);
    assert.equal(concurrent[2].status, 200);
    for (const [roleName, entry] of [['member', concurrent.slice(0, 2).find(item => item.status === 200)], ['owner', concurrent[2]]]) {
      const released = await fetch(base + '/api/hives/' + id + '/channels/' + memberVoice.data.channel_id + '/live-release', {
        method: 'POST', headers: { cookie: cookie(roleName), 'content-type': 'application/json' },
        body: JSON.stringify({ reservationId: entry.data.reservationId }),
      });
      assert.equal(released.status, 204);
    }
    console.log('PASS simultaneous dedicated join reservation blocks a duplicate user and admits another user');
    assert.equal((await call('unselected', livePath(memberVoice.data), {})).status, 404);
    const restrictedChannel = { hiveId: id, channelId: memberVoice.data.channel_id };
    assert.equal((await unselectedSocket.timeout(2000).emitWithAck('join_channel', restrictedChannel)).ok, undefined);
    assert.equal((await member.timeout(2000).emitWithAck('join_channel', restrictedChannel)).ok, true);
    const crossHive = await fetch(base + '/api/hives/' + secondHive.hive_id + livePath(memberVoice.data), {
      method: 'POST', headers: { cookie: cookie('outsider'), 'content-type': 'application/json' }, body: '{}',
    });
    assert.equal(crossHive.status, 404);
    assert.equal((await call('unselected', '/channels/' + memberVoice.data.channel_id + '/live-access')).status, 404);
    assert.equal((await call('member', livePath(staff.data), {})).status, 404);
    assert.equal((await call('unselected', livePath(roleVideo.data), {})).status, 404);
    assert.equal((await call('outsider', activity)).status, 403);
    assert.ok(Object.hasOwn((await call('member', activity)).data.rooms, roleVideo.data.channel_id));
    assert.ok(!Object.hasOwn((await call('member', activity)).data.rooms, staff.data.channel_id));
    await verifyDedicatedLiveRooms({
      appBase: process.env.HIVE_LIVE_APP_BASE, apiBase: base, hiveId: id,
      privateImageFixture: { channelId: privateRoom.data.channel_id, bytes: pngBytes, wave },
      users: ['owner', 'member', 'unselected'].map(role => ({ role, id: people[role].user_id, cookie: cookie(role) })),
      async verifyVoice(channelId) {
        const rooms = (await call('owner', '/channels')).data.channels;
        const room = rooms.find(item => item.channel_id === channelId);
        assert.deepEqual([room.description, room.icon, room.room_section], ['Open audio conversation', '\u{1f399}', 'Collaboration']);
        assert.equal((await call('member', '/channels/' + channelId, { name: 'Denied' }, 'PATCH')).status, 403);
        const reordered = await call('owner', '/channels/reorder', { order: [channelId, general.channel_id] });
        assert.equal(reordered.data.channels.find(item => item.channel_id === channelId).position, 0);
        const voiceGrant = await call('member', livePath(room), {});
        assert.equal(voiceGrant.status, 200, JSON.stringify(voiceGrant.data));
        assert.deepEqual(jwt.decode(voiceGrant.data.token).video.canPublishSources, ['microphone']);
        assert.equal((await fetch(base + '/api/hives/' + id + '/channels/' + channelId + '/live-release', {
          method: 'POST', headers: { cookie: cookie('member'), 'content-type': 'application/json' },
          body: JSON.stringify({ reservationId: voiceGrant.data.reservationId }),
        })).status, 204);
      },
      async verifyModeration(channelId) {
        const participant = await mediaService().getParticipant('hive-' + id + '-' + channelId, people.member.user_id);
        assert.equal(participant.permission.canPublish, false);
        assert.equal(participant.tracks.length, 0);
        const { rows } = await pool.query(
          `SELECT action, completed_at FROM hive_live_moderation WHERE channel_id = $1 AND target_id = $2`,
          [channelId, people.member.user_id],
        );
        assert.equal(rows.length, 4);
        assert.ok(rows.every(action => action.completed_at));
        console.log('PASS owner UI mute and server-enforced microphone, camera and screen restrictions');
      },
      async verifyRemoved(channelId) {
        assert.equal((await call('unselected', livePath({ channel_id: channelId }), {})).status, 403);
        assert.ok(!Object.hasOwn((await call('unselected', activity)).data.rooms, channelId));
        assert.equal((await call('unselected', '/messages?channel_id=' + general.channel_id)).status, 200);
      },
      async revokeVideo(channelId, disconnected) {
        const info = { hiveId: id, channelId };
        assert.equal((await call('member', '/channels/' + channelId + '/live-moderation', {
          targetId: people.owner.user_id, action: 'remove',
        })).status, 403);
        const path = '/channels/' + channelId;
        assert.equal((await member.timeout(2000).emitWithAck('join_channel', info)).ok, true);
        const revoked = receive(member, 'room_access_revoked', value => value.channel_id === channelId);
        assert.equal((await call('owner', path, { access_mode: 'roles', access_role_ids: [role.role_id] }, 'PATCH')).status, 200);
        assert.equal((await call('owner', rolePath, { role_id: null }, 'PATCH')).status, 200);
        assert.equal((await revoked).channel_id, channelId);
        await runHiveLiveRevocationJob(id, people.member.user_id);
        await disconnected(1);
        assert.equal((await call('member', livePath({ channel_id: channelId }), {})).status, 404);
        assert.ok(!Object.hasOwn((await call('member', activity)).data.rooms, channelId));
        assert.ok(!(await call('member', '/channels')).data.channels.some(item => item.channel_id === channelId));
        assert.equal((await member.timeout(2000).emitWithAck('join_channel', { hiveId: id, channelId: general.channel_id })).ok, true);
        assert.equal((await owner.timeout(2000).emitWithAck('join_channel', info)).ok, true);
        const archived = receive(owner, 'room_access_revoked');
        assert.equal((await call('owner', path, undefined, 'DELETE')).status, 200);
        assert.equal((await archived).channel_id, channelId);
        await runHiveLiveRevocationJob(id, people.owner.user_id);
        await disconnected(0);
        assert.equal((await call('owner', livePath({ channel_id: channelId }), {})).status, 404);
        assert.equal((await call('owner', path + '/restore', {})).status, 200);
      },
    });
    const { rows: [conversation] } = await pool.query(
      `INSERT INTO dm_conversations (user_a,user_b)
       VALUES (LEAST($1::uuid,$2::uuid), GREATEST($1::uuid,$2::uuid)) RETURNING conversation_id`,
      [people.owner.user_id, people.member.user_id],
    );
    const conversationId = conversation.conversation_id;
    await pool.query('INSERT INTO dm_members (conversation_id,user_id) VALUES ($1,$2),($1,$3)',
      [conversationId, people.owner.user_id, people.member.user_id]);
    await pool.query("UPDATE hive_members SET welcome_seen_at = NOW() WHERE hive_id = $1", [id]);
    const dmCall = async (role, path, body, method = 'POST') => {
      const response = await fetch(base + '/api/dm/' + path, {
        method, headers: { cookie: cookie(role), 'content-type': 'application/json' }, body: JSON.stringify(body),
      });
      return { status: response.status, data: await response.json() };
    };
    const dial = 'conversations/' + conversationId + '/calls';
    assert.equal((await dmCall('outsider', dial, { kind: 'video' })).status, 404);
    await verifyDirectCallApp({
      appBase: process.env.HIVE_LIVE_APP_BASE, apiBase: base, hiveId: id, conversationId, channelId: general.channel_id,
      async checkHosted() {
        const { rows: [session] } = await pool.query(
          'SELECT session_id FROM hive_live_group_sessions WHERE channel_id = $1 AND ended_at IS NULL', [general.channel_id],
        );
        const endpoint = '/channels/' + general.channel_id + '/live-groups/' + session.session_id;
        assert.equal((await call('member', endpoint, { action: 'end' }, 'PATCH')).status, 403);
        const channel = { channel_id: general.channel_id };
        const joining = await Promise.all([
          call('admin', livePath(channel), { hosted: true, keepReservation: true }),
          call('admin', livePath(channel), { hosted: true, keepReservation: true }),
          call('unselected', livePath(channel), { hosted: true, keepReservation: true }),
        ]);
        assert.deepEqual(joining.slice(0, 2).map(result => result.status).sort(), [200, 409]);
        assert.equal(joining[2].status, 200);
        for (const [roleName, result] of [['admin', joining.slice(0, 2).find(item => item.status === 200)], ['unselected', joining[2]]]) {
          assert.equal(result.data.hostedGroup.id, session.session_id);
          assert.equal(result.data.hostedGroup.hostId, people.owner.user_id);
          const release = await fetch(base + '/api/hives/' + id + livePath(channel).replace(/live-dev-token$/, 'live-release'), {
            method: 'POST', headers: { cookie: cookie(roleName), 'content-type': 'application/json' },
            body: JSON.stringify({ reservationId: result.data.reservationId }),
          });
          assert.equal(release.status, 204);
        }
        console.log('PASS concurrent temporary group grants share one host and generation and reject a duplicate user');
        return {
          async beforeEnd() {
            assert.equal((await call('owner', endpoint, { action: 'end' }, 'PATCH')).status, 403);
            process.env.LIVEKIT_API_SECRET = 'fixture-invalid-secret';
          },
          async verifyEnd() {
            const { setTimeout: wait } = await import('node:timers/promises');
            let state;
            for (let i = 0; i < 30; i++) {
              ({ rows: [state] } = await pool.query(
                'SELECT ended_at, cleanup_attempts FROM hive_live_group_sessions WHERE session_id = $1', [session.session_id],
              ));
              if (state.cleanup_attempts) break;
              await wait(100);
            }
            assert.ok(state.ended_at && state.cleanup_attempts === 1);
            process.env.LIVEKIT_API_SECRET = 'secret';
            await pool.query('UPDATE hive_live_group_sessions SET cleanup_due_at = NOW() WHERE session_id = $1', [session.session_id]);
            const { execFile } = await import('node:child_process');
            const { fileURLToPath } = await import('node:url');
            const { promisify } = await import('node:util');
            await promisify(execFile)(process.execPath, ['--input-type=module', '-e', `
              import assert from 'node:assert/strict';
              import { runHostedGroupMaintenance } from './lib/hiveLiveGroups.js';
              import { mediaService } from './lib/hiveLiveRevocation.js';
              import { pool } from './db/index.js';
              try { assert.equal(await runHostedGroupMaintenance(mediaService(), process.argv[1]), true); }
              finally { await pool.end(); }
            `, session.session_id], {
              cwd: fileURLToPath(new URL('../', import.meta.url)),
              env: { ...process.env, PGOPTIONS: pool.options.options }, timeout: 10_000,
            });
            console.log('PASS hosted termination resumes from PostgreSQL in a fresh worker process');
            assert.equal((await call('owner', endpoint)).status, 404);
            assert.equal((await call('owner', '/messages?channel_id=' + general.channel_id)).status, 200);
          },
          restoreProvider() { process.env.LIVEKIT_API_SECRET = 'secret'; },
        };
      },
      users: ['owner','member'].map(role => ({ role, id: people[role].user_id, cookie: cookie(role) })),
    });
    const { rows: [closedCall] } = await pool.query(
      `UPDATE dm_call_invitations SET cleanup_due_at = NOW()
        WHERE call_id = (SELECT call_id FROM dm_call_invitations WHERE group_channel_id IS NULL
          AND status = 'ended' ORDER BY ended_at DESC LIMIT 1) RETURNING call_id`,
    );
    process.env.LIVEKIT_API_SECRET = 'fixture-invalid-secret';
    try {
      assert.equal(await runDirectCallCleanup(closedCall.call_id), true);
    } finally {
      process.env.LIVEKIT_API_SECRET = 'secret';
    }
    const { rows: [pendingCleanup] } = await pool.query(
      'UPDATE dm_call_invitations SET cleanup_due_at = NOW() WHERE call_id = $1 RETURNING status, cleanup_attempts', [closedCall.call_id],
    );
    assert.deepEqual(pendingCleanup, { status: 'ended', cleanup_attempts: 1 });
    const { execFile } = await import('node:child_process');
    const { fileURLToPath } = await import('node:url');
    const { promisify } = await import('node:util');
    await promisify(execFile)(process.execPath, ['--input-type=module', '-e', `
      import assert from 'node:assert/strict';
      import { runDirectCallCleanup } from './lib/hiveLiveRevocation.js';
      import { pool } from './db/index.js';
      try { assert.equal(await runDirectCallCleanup(process.argv[1]), true); }
      finally { await pool.end(); }
    `, closedCall.call_id], {
      cwd: fileURLToPath(new URL('../', import.meta.url)),
      env: { ...process.env, PGOPTIONS: pool.options.options }, timeout: 10_000,
    });
    const { rows: [recoveredCleanup] } = await pool.query(
      'SELECT status, cleanup_attempts FROM dm_call_invitations WHERE call_id = $1', [closedCall.call_id],
    );
    assert.deepEqual(recoveredCleanup, { status: 'ended', cleanup_attempts: 0 });
    console.log('PASS direct-call cleanup records provider failure and resumes in a fresh worker process');
    const { rows: [admissionCall] } = await pool.query(
      `INSERT INTO dm_call_invitations (conversation_id, hive_id, caller_id, recipient_id, media_kind, status, accepted_at)
       VALUES ($1, $2, $3, $4, 'video', 'accepted', NOW()) RETURNING call_id`,
      [conversationId, id, people.owner.user_id, people.member.user_id],
    );
    const tokenPath = 'calls/' + admissionCall.call_id + '/token';
    const sameDirect = await Promise.all([dmCall('owner', tokenPath, {}), dmCall('owner', tokenPath, {}), dmCall('member', tokenPath, {})]);
    assert.deepEqual(sameDirect.slice(0, 2).map(item => item.status).sort(), [200, 409]);
    assert.equal(sameDirect[2].status, 200);
    for (const [roleName, item] of [['owner', sameDirect.slice(0, 2).find(result => result.status === 200)], ['member', sameDirect[2]]]) {
      const response = await fetch(base + item.data.releasePath, {
        method: 'POST', headers: { cookie: cookie(roleName), 'content-type': 'application/json' },
        body: JSON.stringify({ reservationId: item.data.reservationId }),
      });
      assert.equal(response.status, 204);
    }
    assert.equal((await dmCall('owner', 'calls/' + admissionCall.call_id, { action: 'end' }, 'PATCH')).status, 200);
    console.log('PASS concurrent direct grants admit both participants and reject the duplicate request');
    const notification = receive(member, 'direct_call_changed');
    const invitation = await dmCall('owner', dial, { kind: 'voice' });
    assert.equal(invitation.status, 201);
    await notification;
    const invitationPath = 'calls/' + invitation.data.call.call_id;
    assert.equal((await dmCall('owner', dial, { kind: 'voice' })).data.call.call_id, invitation.data.call.call_id);
    assert.equal((await dmCall('outsider', invitationPath, { action: 'accept' }, 'PATCH')).status, 404);
    assert.equal((await dmCall('member', invitationPath + '/token', {})).status, 404);
    await pool.query("UPDATE dm_call_invitations SET expires_at = NOW() - INTERVAL '1 second' WHERE call_id = $1",
      [invitation.data.call.call_id]);
    assert.equal((await dmCall('member', invitationPath, { action: 'accept' }, 'PATCH')).status, 409);
    assert.equal((await dmCall('member', 'calls', undefined, 'GET')).data.calls[0].status, 'missed');
    const raceInvite = await dmCall('owner', dial, { kind: 'video' });
    assert.equal(raceInvite.status, 201);
    const racePath = 'calls/' + raceInvite.data.call.call_id;
    await pool.query('INSERT INTO user_blocks (blocker_id,blocked_id) VALUES ($1,$2)', [people.member.user_id, people.owner.user_id]);
    assert.equal((await dmCall('member', racePath, { action: 'accept' }, 'PATCH')).status, 404);
    await pool.query('DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2', [people.member.user_id, people.owner.user_id]);
    const outcomes = await Promise.all([
      dmCall('member', racePath, { action: 'accept' }, 'PATCH'),
      dmCall('member', racePath, { action: 'accept' }, 'PATCH'),
      dmCall('owner', racePath, { action: 'cancel' }, 'PATCH'),
    ]);
    assert.deepEqual(outcomes.map(result => result.status).sort(), [200, 409, 409]);
    if (outcomes.some(result => result.data.call?.status === 'accepted')) {
      assert.equal((await dmCall('member', racePath, { action: 'end' }, 'PATCH')).status, 200);
    }
    await pool.query('INSERT INTO user_blocks (blocker_id,blocked_id) VALUES ($1,$2)', [people.member.user_id, people.owner.user_id]);
    assert.equal((await dmCall('member', dial, { kind: 'voice' })).status, 404);
    assert.equal((await dmCall('owner', dial, { kind: 'voice' })).status, 429);
    console.log('PASS invitation socket event, duplicates, ownership, action races, token authorization, expiry, missed status, blocking and rate limits');
    await verifyHiveLiveApp({
      appBase: process.env.HIVE_LIVE_APP_BASE, apiBase: base, hiveId: id, channelId: general.channel_id,
      users: ['owner', 'admin'].map(role => ({ role, id: people[role].user_id, cookie: cookie(role) })),
      async evict() {
        const { groupMediaRoom, runHostedGroupMaintenance } = await import('../lib/hiveLiveGroups.js');
        const { rows: [currentGroup] } = await pool.query(
          'SELECT session_id FROM hive_live_group_sessions WHERE channel_id = $1 AND ended_at IS NULL', [general.channel_id],
        );
        const { rows: [retiredGroup] } = await pool.query(
          `UPDATE hive_live_group_sessions SET cleanup_due_at = NOW()
            WHERE session_id = (SELECT session_id FROM hive_live_group_sessions
              WHERE channel_id = $1 AND ended_at IS NOT NULL ORDER BY ended_at DESC LIMIT 1)
            RETURNING session_id`, [general.channel_id],
        );
        assert.notEqual(currentGroup.session_id, retiredGroup.session_id);
        assert.equal(await runHostedGroupMaintenance(mediaService(), retiredGroup.session_id), true);
        const currentRoom = groupMediaRoom(id, general.channel_id, currentGroup.session_id);
        assert.ok(await mediaService().getParticipant(currentRoom, people.owner.user_id));
        assert.ok(await mediaService().getParticipant(currentRoom, people.admin.user_id));
        console.log('PASS obsolete hosted cleanup leaves both replacement participants connected');
        const { execFile } = await import('node:child_process');
        const { setTimeout: wait } = await import('node:timers/promises');
        const { fileURLToPath } = await import('node:url');
        const { promisify } = await import('node:util');
        const channel = { hiveId: id, channelId: general.channel_id };
        assert.equal((await admin.timeout(2000).emitWithAck('join_channel', channel)).ok, true);
        const revoked = receive(admin, 'hive_access_revoked');
        process.env.LIVEKIT_API_SECRET = 'fixture-invalid-secret';
        try {
          assert.equal((await call('owner', '/members/' + people.admin.user_id, undefined, 'DELETE')).status, 200);
          assert.equal((await revoked).hive_id, id);
          let attempts = 0;
          for (let i = 0; i < 40 && attempts === 0; i++) {
            const { rows } = await pool.query(
              'SELECT attempts FROM hive_live_revocations WHERE hive_id = $1 AND user_id = $2',
              [id, people.admin.user_id],
            );
            attempts = rows[0]?.attempts ?? 0;
            if (attempts === 0) await wait(100);
          }
          assert.equal(attempts, 1);
        } finally {
          process.env.LIVEKIT_API_SECRET = 'secret';
        }
        await wait(2100);
        await promisify(execFile)(process.execPath, ['--input-type=module', '-e', `
          import assert from 'node:assert/strict';
          import { runHiveLiveRevocationJob } from './lib/hiveLiveRevocation.js';
          import { pool } from './db/index.js';
          try { assert.equal(await runHiveLiveRevocationJob(...process.argv.slice(1)), true); }
          finally { await pool.end(); }
        `, id, people.admin.user_id], {
          cwd: fileURLToPath(new URL('../', import.meta.url)),
          env: { ...process.env, PGOPTIONS: pool.options.options },
          timeout: 10_000,
        });
        console.log('PASS failed media removal persists and a fresh worker process retries it');
        assert.equal((await admin.timeout(2000).emitWithAck('join_channel', channel)).ok, undefined);
      },
      async verifyDenied() { return (await call('admin', livePath(general), {})).status; },
    });
    const fixtureHiveId = secondHive.hive_id;
    await pool.query(
      `INSERT INTO hive_members (hive_id, user_id, role, onboarding_status, welcome_seen_at)
        VALUES ($1, $2, 'member', 'completed', NOW()), ($1, $3, 'member', 'completed', NOW())`,
      [fixtureHiveId, people.member.user_id, people.unselected.user_id],
    );
    await pool.query('UPDATE hive_members SET welcome_seen_at = NOW() WHERE hive_id = $1', [fixtureHiveId]);
    const lifecycleCall = (roleName, path, method, body) =>
      fetch(base + '/api/hives/' + fixtureHiveId + path, {
        method, headers: { cookie: cookie(roleName), 'content-type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
    const created = await lifecycleCall('outsider', '/channels', 'POST', { name: 'Lifecycle Voice', channel_type: 'voice' });
    assert.equal(created.status, 201);
    const lifecycleRoom = await created.json();
    const joinPayload = { hiveId: fixtureHiveId, channelId: lifecycleRoom.channel_id };
    const lifecycleRoles = ['outsider', 'member', 'unselected'];
    const lifecycleSockets = await Promise.all(lifecycleRoles.map(openSocket));
    for (const socket of lifecycleSockets) {
      assert.equal((await socket.timeout(2000).emitWithAck('join_hive_room', { hiveId: fixtureHiveId })).ok, true);
      assert.equal((await socket.timeout(2000).emitWithAck('join_channel', joinPayload)).ok, true);
    }
    await verifyHiveMembershipLifecycle({
      appBase: process.env.HIVE_LIVE_APP_BASE, apiBase: base, hiveId: fixtureHiveId,
      channelId: lifecycleRoom.channel_id,
      users: lifecycleRoles.map(role => ({ role, id: people[role].user_id, cookie: cookie(role) })),
      async leave() {
        const revoked = receive(lifecycleSockets[1], 'hive_access_revoked');
        assert.equal((await lifecycleCall('member', '/leave', 'POST', {})).status, 200);
        assert.equal((await revoked).hive_id, fixtureHiveId);
        await runHiveLiveRevocationJob(fixtureHiveId, people.member.user_id);
        assert.equal((await lifecycleCall('member', livePath(lifecycleRoom), 'POST', {})).status, 403);
        assert.equal((await lifecycleSockets[1].timeout(2000).emitWithAck('join_channel', joinPayload)).ok, undefined);
        assert.equal((await call('member', '/messages?channel_id=' + general.channel_id)).status, 200);
      },
      async removeHive() {
        const revoked = receive(lifecycleSockets[2], 'hive_access_revoked');
        assert.equal((await lifecycleCall('outsider', '', 'DELETE', { confirmName: 'Other Fixture' })).status, 200);
        assert.equal((await revoked).hive_id, fixtureHiveId);
        await runHiveLiveRevocationJob(fixtureHiveId, people.unselected.user_id);
        await runHiveLiveRevocationJob(fixtureHiveId, people.outsider.user_id);
        assert.equal((await lifecycleCall('unselected', livePath(lifecycleRoom), 'POST', {})).status, 404);
        assert.equal((await lifecycleSockets[2].timeout(2000).emitWithAck('join_channel', joinPayload)).ok, undefined);
        assert.equal((await lifecycleSockets[2].timeout(2000).emitWithAck('join_hive_room', { hiveId: fixtureHiveId })).ok,
          undefined);
      },
    });

  }
} finally {
  clients.forEach(client => client.disconnect());
  await io.close();
  await pool.end();
}
