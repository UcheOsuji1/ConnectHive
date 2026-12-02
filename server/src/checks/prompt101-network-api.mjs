// node --import ./src/checks/prompt71b-isolated.mjs src/checks/prompt101-network-api.mjs
//
// Prompt 101 Part 2: GET /api/users/me/network returns { connections, recent
// } only — no followers/following/new_connections — and recent is the
// newest 4 connections (no 30-day window), newest first.
import assert from 'node:assert/strict';
import { pool } from '../db/index.js';
import { getMyNetwork } from '../controllers/usersController.js';

assert.equal(process.env.P71B_ISOLATED, '1', 'Run using the isolated preload; production writes are forbidden.');
const log = console.log;
console.log = (...args) => { if (!String(args[0]).startsWith('[db]')) log(...args); };
let checks = 0;
function check(ok, name) { assert.ok(ok, name); checks++; log(`PASS ${name}`); }

async function call(handler, userId, body = {}, params = {}, query = {}) {
  let status = 200, data;
  const res = { status(n) { status = n; return this; }, json(value) { data = value; return this; } };
  await handler({ userId, body, params, query }, res);
  return { status, data };
}
async function seedUser(name, headline) {
  const { rows: [u] } = await pool.query('INSERT INTO users (email, password_hash) VALUES ($1, NULL) RETURNING user_id', [`${name}@p101net.invalid`]);
  await pool.query('INSERT INTO profiles (user_id, full_name, age, headline) VALUES ($1, $2, 25, $3)', [u.user_id, name, headline ?? null]);
  return u.user_id;
}
async function connect(a, b) {
  // clock_timestamp(), not NOW() (transaction-start time), so each connection
  // made inside this one process actually gets a distinct created_at to sort by.
  await pool.query(
    `INSERT INTO user_connections (user_a, user_b, created_at) VALUES (LEAST($1::uuid,$2::uuid), GREATEST($1::uuid,$2::uuid), clock_timestamp())
     ON CONFLICT DO NOTHING`,
    [a, b],
  );
}

const viewer = await seedUser('viewer');

{
  const r = await call(getMyNetwork, viewer);
  check(r.status === 200, 'empty network loads');
  check(r.data.connections === 0, 'zero connections reported');
  check(Array.isArray(r.data.recent) && r.data.recent.length === 0, 'empty recent list');
  check(!('followers' in r.data) && !('following' in r.data) && !('new_connections' in r.data),
    'followers/following/new_connections are not in the response');
}

const names = ['first', 'second', 'third', 'fourth', 'fifth'];
const ids = [];
for (const n of names) {
  const id = await seedUser(n, `${n} headline`);
  await connect(viewer, id);
  ids.push(id);
}

{
  const r = await call(getMyNetwork, viewer);
  check(r.data.connections === 5, 'connection count reflects all 5, not just the capped recent list');
  check(r.data.recent.length === 4, 'recent is capped at 4');
  check(r.data.recent[0].full_name === 'fifth' && r.data.recent[3].full_name === 'second', 'recent is newest first');
  check('headline' in r.data.recent[0] && r.data.recent[0].headline === 'fifth headline', 'recent rows carry headline');
}

console.log(`\n${checks} checks passed.`);
