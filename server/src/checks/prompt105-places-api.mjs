// check:prompt105-places-api — Prompt 105 Part B/Verify, isolated.
//
// Safety note: this deliberately does NOT boot the server (not even under a
// preload) and never imports the real server/src/db/index.js. Every query
// is mocked via node:test's mock.module BEFORE anything downstream is
// imported, the same pattern profileAppearance.check.mjs already uses — no
// real database driver is ever constructed, so there is nothing for a stray
// env var to redirect to a live connection.
//
// Scope: (1) getMetroPlaces/getMetros controller behavior — trimming, the
// empty/1-char short-circuit, the 60-char cap, Cache-Control, response
// shape. (2) requireAccess/requireConsent middleware behavior directly, for
// signed-out / waiting / let-in users, independent of mount order.
//
// NOT covered here, and not safe to cover without a real server process:
// that server/src/index.js actually mounts /api/metros ahead of those two
// middlewares at runtime. That's a static, read-the-file fact (confirmed in
// the Part A report) — this check only proves the pieces behave correctly
// in isolation, not that Express wires them in the claimed order.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { POLICY_VERSION } from '../lib/policy.js';

process.env.JWT_SECRET = 'test-secret';

const queries = [];
async function query(sql, params = []) {
  queries.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
  if (sql.includes('FROM metro_places') || sql.includes('candidates')) {
    if (String(params[0]).startsWith('carso')) {
      return { rows: [{ display_name: 'Carson', state_code: 'CA', metro_key: 'los-angeles', metro_name: 'Los Angeles area', kind: 'city' }] };
    }
    return { rows: [] };
  }
  if (sql.includes('FROM metros')) {
    return { rows: [{ metro_key: 'los-angeles', name: 'Los Angeles area', lat: 34.05, lng: -118.24, principalCities: [] }] };
  }
  if (sql.includes('SELECT access_status FROM users')) {
    const userId = params[0];
    if (userId === 'waiting-user') return { rows: [{ access_status: 'waiting' }] };
    if (userId === 'active-user') return { rows: [{ access_status: 'active' }] };
    return { rows: [] };
  }
  if (sql.includes('SELECT date_of_birth, terms_policy_version')) {
    return { rows: [{ date_of_birth: '2000-01-01', terms_policy_version: POLICY_VERSION }] };
  }
  return { rows: [] };
}
await mock.module(new URL('../db/index.js', import.meta.url).href, { exports: { query, getClient: async () => ({}) } });

const { getMetros, getMetroPlaces } = await import('../controllers/metrosController.js');
const { requireAccess } = await import('../middleware/access.js');
const { requireConsent } = await import('../middleware/consent.js');

function mockRes() {
  return {
    _status: 200, _headers: {},
    status(code) { this._status = code; return this; },
    json(payload) { this._json = payload; return this; },
    set(k, v) { this._headers[k] = v; return this; },
  };
}
function cookieFor(userId) { return jwt.sign({ userId }, process.env.JWT_SECRET); }

test('getMetroPlaces: empty and 1-char queries short-circuit to [] with no query run', async () => {
  queries.length = 0;
  for (const q of ['', '   ', 'a']) {
    const res = mockRes();
    await getMetroPlaces({ query: { q } }, res);
    assert.deepEqual(res._json, [], `q=${JSON.stringify(q)} should return []`);
  }
  assert.equal(queries.length, 0, 'no query should run for empty/1-char input');
});

test('getMetroPlaces: "Carso" returns Carson with Cache-Control set', async () => {
  queries.length = 0;
  const res = mockRes();
  await getMetroPlaces({ query: { q: 'Carso' } }, res);
  assert.equal(res._json.length, 1);
  assert.equal(res._json[0].display_name, 'Carson');
  assert.equal(res._headers['Cache-Control'], 'public, max-age=3600');
  assert.equal(queries.length, 1);
});

test('getMetroPlaces: caps q at 60 characters before querying', async () => {
  queries.length = 0;
  const long = 'c'.repeat(100);
  const res = mockRes();
  await getMetroPlaces({ query: { q: long } }, res);
  assert.equal(queries[0].params[0].length, 60 + 1, 'normalized/prefixed param derives from a 60-char input'); // 60 chars + '%' from the LIKE pattern
});

test('getMetros returns metros with daily Cache-Control', async () => {
  const res = mockRes();
  await getMetros({}, res);
  assert.equal(res._headers['Cache-Control'], 'public, max-age=86400');
  assert.ok(Array.isArray(res._json));
});

test('requireAccess: signed-out (no cookie) passes through', async () => {
  let called = false;
  await requireAccess({ path: '/metros/places', cookies: {} }, mockRes(), () => { called = true; });
  assert.ok(called, 'no-cookie request should call next()');
});

test('requireAccess: waiting user is 403d on a non-exempt path', async () => {
  const res = mockRes();
  let called = false;
  await requireAccess(
    { path: '/users/profile/setup', cookies: { token: cookieFor('waiting-user') } },
    res, () => { called = true; },
  );
  assert.equal(called, false);
  assert.equal(res._status, 403);
  assert.equal(res._json.code, 'waitlisted');
});

test('requireAccess: a waiting user still gets 403 waitlisted on every other /api/* route (spot check)', async () => {
  for (const path of ['/hives/abc123', '/users/def456', '/posts/1', '/messages/1', '/notifications']) {
    const res = mockRes();
    let called = false;
    await requireAccess({ path, cookies: { token: cookieFor('waiting-user') } }, res, () => { called = true; });
    assert.equal(called, false, `${path} should not call next()`);
    assert.equal(res._status, 403, `${path} should 403`);
    assert.equal(res._json.code, 'waitlisted', `${path} should report 'waitlisted'`);
  }
});

test('requireAccess: let-in (active) user passes through', async () => {
  let called = false;
  await requireAccess(
    { path: '/users/profile/setup', cookies: { token: cookieFor('active-user') } },
    mockRes(), () => { called = true; },
  );
  assert.ok(called);
});

test('requireConsent: signed-out and valid-consent users both pass through', async () => {
  let called = false;
  await requireConsent({ cookies: {} }, mockRes(), () => { called = true; });
  assert.ok(called, 'no-cookie passes through');
  called = false;
  await requireConsent({ cookies: { token: cookieFor('active-user') } }, mockRes(), () => { called = true; });
  assert.ok(called, 'consented user passes through');
});

console.log('\nAll prompt105-places-api checks passed.');
console.log('NOT independently verified here (requires a real server process, out of scope under the session\'s DB-safety override): that index.js actually mounts /api/metros ahead of requireConsent/requireAccess at runtime. Confirmed instead by direct code reading in the Part A report.');
