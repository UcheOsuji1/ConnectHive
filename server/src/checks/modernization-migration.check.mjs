import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
const url = new URL(process.env.STAGING_DATABASE_URL);
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/truehive_73a_staging');
const client = new pg.Client({ connectionString: url.href });
await client.connect();
try {
  await client.query('BEGIN');
  const schema = 'modernization_upgrade_' + randomUUID().replaceAll('-', '');
  await client.query('CREATE SCHEMA ' + schema);
  await client.query('SET LOCAL search_path = ' + schema + ',public');
  const old = execFileSync('git', ['show', 'origin/main:server/src/db/schema.sql'], { encoding: 'utf8', maxBuffer: 5_000_000 });
  await client.query(old);
  const { rows: [person] } = await client.query("INSERT INTO users (email) VALUES ('retained@example.invalid') RETURNING user_id");
  const { rows: [hive] } = await client.query("INSERT INTO hives (creator_user_id,hive_name,hive_code) VALUES ($1,'Retained','UPGRADE') RETURNING hive_id", [person.user_id]);
  await client.query("INSERT INTO hive_posts(hive_id, author_user_id, headline, body) VALUES ($1,$2,'Retained post','Historical body')", [hive.hive_id, person.user_id]);
  const next = readFileSync('src/db/schema.sql', 'utf8');
  await client.query(next);
  await client.query("INSERT INTO hive_posts(hive_id,author_user_id,headline,post_type,memory_date) VALUES ($1,$2,'Retained memory','memory','2026-01-01')", [hive.hive_id,person.user_id]);
  await client.query(next);
  const { rows } = await client.query("SELECT headline,body,post_type FROM hive_posts WHERE hive_id=$1 ORDER BY headline", [hive.hive_id]);
  assert.deepEqual(rows, [
    { headline: 'Retained memory', body: null, post_type: 'memory' },
    { headline: 'Retained post', body: 'Historical body', post_type: 'update' },
  ]);
  const structures = await client.query("SELECT to_regclass('dm_saved_messages') AS dm, to_regclass('hive_message_actions') AS jobs");
  assert.ok(structures.rows[0].dm && structures.rows[0].jobs);
  console.log('PASS current-main structural upgrade, historical row preservation, and schema reapplication with Memory data');
} finally {
  await client.query('ROLLBACK');
  await client.end();
}
