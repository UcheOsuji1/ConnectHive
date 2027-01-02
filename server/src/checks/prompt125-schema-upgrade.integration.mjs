// Prompt 125 — the database change applied over today's main with existing
// data, then applied a second time. Builds its own private schema from the
// old ref's SQL files (default origin/main, or P125_OLD_REF).
//   node --import ./src/checks/prompt73a-postgres-preload.mjs src/checks/prompt125-schema-upgrade.integration.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

if (process.env.P71B_ISOLATED !== '1') throw new Error('Run with the isolated PostgreSQL preload.');
const { pool } = await import('../db/index.js');
const oldRef = process.env.P125_OLD_REF || 'origin/main';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const oldFile = path => git('show', `${oldRef}:server/src/db/${path}`);
const oldMigrations = git('ls-tree', '--name-only', `${oldRef}:server/src/db/migrations/`).split('\n').filter(n => n.endsWith('.sql')).sort();
const newSchema = await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8');

const schema = `p125up_${randomUUID().replaceAll('-', '')}`;
const client = await pool.connect();
try {
  await client.query(`CREATE SCHEMA ${schema}`);
  await client.query(`SET search_path = ${schema}, public`);
  // 1. Today's main, exactly as production has it.
  await client.query(oldFile('schema.sql'));
  await client.query(oldFile('billing.sql'));
  for (const name of oldMigrations) await client.query(oldFile(`migrations/${name}`));

  // 2. Existing data written by the old code.
  const { rows: [owner] } = await client.query("INSERT INTO users (email, access_status) VALUES ('up-owner@example.invalid', 'active') RETURNING user_id");
  const { rows: [member] } = await client.query("INSERT INTO users (email, access_status) VALUES ('up-member@example.invalid', 'active') RETURNING user_id");
  const { rows: [hive] } = await client.query("INSERT INTO hives (creator_user_id, hive_name, hive_code) VALUES ($1, 'Upgrade', 'P125UPGR') RETURNING hive_id", [owner.user_id]);
  const { rows: [channel] } = await client.query("INSERT INTO hive_channels (hive_id, name) VALUES ($1, 'general') RETURNING channel_id", [hive.hive_id]);
  const { rows: [message] } = await client.query(
    'INSERT INTO messages (hive_id, channel_id, sender_user_id, message_text) VALUES ($1, $2, $3, $4) RETURNING message_id',
    [hive.hive_id, channel.channel_id, owner.user_id, 'hello @Mia'],
  );
  await client.query('INSERT INTO message_mentions (message_id, user_id) VALUES ($1, $2)', [message.message_id, member.user_id]);
  const { rows: [action] } = await client.query(
    `INSERT INTO hive_message_actions (user_id, hive_id, channel_id, kind, message_text, due_at)
     VALUES ($1, $2, $3, 'schedule', $4, NOW() + INTERVAL '1 day') RETURNING action_id`,
    [owner.user_id, hive.hive_id, channel.channel_id, 'x'.repeat(2000)],
  );

  // 3. The new schema, twice.
  await client.query(newSchema);
  await client.query(newSchema);

  const columns = async table => (await client.query(
    'SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2', [schema, table],
  )).rows.map(r => r.column_name).sort();
  assert.deepEqual(await columns('message_group_mentions'),
    ['channel_id', 'created_at', 'created_by', 'kind', 'label', 'mention_key', 'message_id', 'removed_at', 'role_id']);
  assert.deepEqual(await columns('message_mention_alerts'), ['created_at', 'message_id', 'user_id']);
  assert.ok((await columns('hive_message_actions')).includes('mention_picks'));
  const { rows: checks } = await client.query(
    `SELECT conname FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
      WHERE n.nspname = $1 AND conrelid = 'hive_message_actions'::regclass AND contype = 'c' AND pg_get_constraintdef(c.oid) ILIKE '%length(message_text)%'`, [schema],
  );
  assert.deepEqual(checks.map(r => r.conname), ['hive_message_actions_text_length'], 'exactly one text-length check after two runs');

  // Existing data survives untouched; no backfill ran.
  assert.equal((await client.query('SELECT COUNT(*)::int AS c FROM message_mentions WHERE message_id = $1', [message.message_id])).rows[0].c, 1);
  assert.equal((await client.query('SELECT COUNT(*)::int AS c FROM message_mention_alerts')).rows[0].c, 0, 'no one-time backfill');
  assert.equal((await client.query('SELECT mention_picks FROM hive_message_actions WHERE action_id = $1', [action.action_id])).rows[0].mention_picks, null);

  // Old code's writes still work against the new tables (no new NOT NULL column without a default).
  await client.query(
    'INSERT INTO hive_message_actions (user_id, hive_id, channel_id, kind, message_text, due_at) VALUES ($1, $2, $3, $4, $5, NOW())',
    [owner.user_id, hive.hive_id, channel.channel_id, 'schedule', 'old code insert'],
  );
  await client.query('UPDATE messages SET message_text = $2 WHERE message_id = $1', [message.message_id, 'edited by old code']);
  await client.query('DELETE FROM messages WHERE message_id = $1', [message.message_id]);
  // Rows in the new tables follow their message when old code deletes it.
  const { rows: [second] } = await client.query(
    'INSERT INTO messages (hive_id, channel_id, sender_user_id, message_text) VALUES ($1, $2, $3, $4) RETURNING message_id',
    [hive.hive_id, channel.channel_id, owner.user_id, 'hi @everyone'],
  );
  await client.query(
    "INSERT INTO message_group_mentions (message_id, channel_id, kind, mention_key, label, created_by) VALUES ($1, $2, 'everyone', 'everyone', 'everyone', $3)",
    [second.message_id, channel.channel_id, owner.user_id],
  );
  await client.query('INSERT INTO message_mention_alerts (message_id, user_id) VALUES ($1, $2)', [second.message_id, member.user_id]);
  await client.query('DELETE FROM messages WHERE message_id = $1', [second.message_id]);
  assert.equal((await client.query('SELECT (SELECT COUNT(*) FROM message_group_mentions) + (SELECT COUNT(*) FROM message_mention_alerts) AS c')).rows[0].c, '0');
  console.log(`PASS schema upgrade from ${oldRef} with existing data, applied twice; old writes still work; no backfill`);
} finally {
  await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`).catch(() => {});
  client.release();
  await pool.end();
}
