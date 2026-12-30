import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFile } from 'node:fs/promises';
import { mock, test } from 'node:test';

const fixtureRequire = createRequire(join(tmpdir(), 'truehive-p71b-tools', 'package.json'));
const { PGlite } = await import(pathToFileURL(fixtureRequire.resolve('@electric-sql/pglite')).href);

test('manual unread, exact ordering and actor-only read-state notifications with in-memory PGlite', async () => {
  const db = new PGlite();
  const actor = '00000000-0000-4000-8000-000000000001';
  const other = '00000000-0000-4000-8000-000000000002';
  const room = '00000000-0000-4000-8000-000000000003';
  const hive = '00000000-0000-4000-8000-000000000004';
  const first = '00000000-0000-4000-8000-000000000005';
  const next = '00000000-0000-4000-8000-000000000006';
  const delivered = [];
  await mock.module(new URL('../db/index.js', import.meta.url).href, { exports: { query: db.query.bind(db) } });
  await mock.module(new URL('../lib/hiveChannels.js', import.meta.url).href, { exports: {
    async requireChannelAccess(hiveId, channelId, userId) {
      assert.equal(hiveId, hive); assert.equal(channelId, room);
      assert.ok([actor, other].includes(userId));
    },
  } });
  await mock.module(new URL('../realtime/socket.js', import.meta.url).href, { exports: {
    emitToUser: (...args) => delivered.push(args),
  } });
  try {
    await db.exec(`
      CREATE TABLE hive_channels(channel_id uuid PRIMARY KEY, hive_id uuid);
      CREATE TABLE messages(message_id uuid PRIMARY KEY, channel_id uuid, sender_user_id uuid, sent_at timestamptz, deleted_at timestamptz);
      CREATE TABLE hive_room_reads(user_id uuid, channel_id uuid, last_read_sent_at timestamptz, last_read_message_id uuid,
        unread_anchor_sent_at timestamptz, unread_anchor_message_id uuid, manually_marked_unread boolean, updated_at timestamptz,
        PRIMARY KEY(user_id, channel_id));
      CREATE FUNCTION hive_room_can_access(uuid, uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
      CREATE FUNCTION hive_room_read_boundary(uuid, uuid) RETURNS TABLE(sent_at timestamptz, message_id uuid)
      LANGUAGE sql AS $$ SELECT '2026-12-01 00:00:01Z'::timestamptz, '${first}'::uuid $$;
    `);
    await db.query('INSERT INTO hive_channels VALUES ($1,$2)', [room,hive]);
    await db.query('INSERT INTO messages VALUES ($1,$2,$3,$4,NULL),($5,$2,$3,$6,NULL)',
      [first,room,other,'2026-12-01 00:00:00.123456Z',next,'2026-12-01 00:00:00.123457Z']);
    const reads = await import('../lib/hiveRoomReads.js');
    await reads.markUnreadFromMessage(hive, room, actor, first);
    assert.equal((await reads.getFirstUnread(hive, room, actor)).message_id, first);
    assert.equal((await reads.getUnreadCounts(hive, [room], actor))[room], 2);
    const passive = await reads.advanceRead(hive, room, actor, { messageId: next });
    assert.equal(passive.manually_marked_unread, true);
    assert.equal(delivered.length, 1);
    const resumed = await reads.advanceRead(hive, room, actor, { messageId: next, resume: true, sentAt: '2099-01-01' });
    assert.equal(resumed.manually_marked_unread, false);
    const persisted = await db.query('SELECT (last_read_sent_at AT TIME ZONE \'UTC\')::text AS ts FROM hive_room_reads');
    assert.match(persisted.rows[0].ts, /2026-12-01 00:00:00\.123457/);
    assert.equal((await reads.getUnreadCounts(hive, [room], actor))[room], 0);
    assert.ok(delivered.every(([user,event]) => user === actor && event === 'room_read_state_changed'));
    const socketSource = await readFile(new URL('../realtime/socket.js', import.meta.url), 'utf8');
    assert.match(socketSource, /function emitToUser\(userId, event, payload\)\s*\{\s*io\?\.to\(\x60user:\$\{userId\}\x60\)\.emit\(event, payload\)/);
  } finally { await db.close(); }
});
