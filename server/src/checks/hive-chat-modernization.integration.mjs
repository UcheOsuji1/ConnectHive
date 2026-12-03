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
const { initSocket } = await import('../realtime/socket.js');
const clientRequire = createRequire(new URL('../../../client/package.json', import.meta.url));
const { io: connect } = clientRequire('socket.io-client');
const app = express();
app.use(express.json(), cookieParser());
app.use('/api/hives', hives);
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
    return { status: response.status, data: await response.json() };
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
  function receive(socket, event) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(event + ' was not delivered')), 3000);
      socket.once(event, value => { clearTimeout(timer); resolve(value); });
    });
  }
  const typing = receive(admin, 'typing_update');
  owner.emit('typing_start', room);
  assert.equal((await typing).channel_id, pair.channel_id);
  const incoming = receive(admin, 'receive_message');
  assert.equal((await call('owner', '/messages', { channel_id: pair.channel_id, message_text: 'Private fixture' })).status, 201);
  assert.equal((await incoming).message_text, 'Private fixture');
  assert.equal(leaked, false);
  console.log('PASS realtime pair-room typing and messages are delivered only to permitted sockets');
} finally {
  clients.forEach(client => client.disconnect());
  await io.close();
  await pool.end();
}
