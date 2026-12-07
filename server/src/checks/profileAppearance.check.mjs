// check:profile-appearance (Prompt 103) — the 2b/2c validators, isolated.
// SQL is mocked: these are contract tests for validateProfileImageUrl,
// validateProfileQuote and setupProfile's omit-vs-null photo handling, not
// PostgreSQL integration tests. No network, no DATABASE_URL.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

process.env.CLOUDINARY_CLOUD_NAME = 'truehive-test';

const queries = [];
async function query(sql, params = []) {
  queries.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
  if (sql.includes('FROM profiles WHERE user_id')) {
    return { rows: [{ location: null, latitude: null, longitude: null }] };
  }
  if (sql.startsWith('INSERT INTO profiles')) {
    return { rows: [{ profile_id: 'p1', user_id: params[0] }] };
  }
  return { rows: [] };
}
await mock.module(new URL('../db/index.js', import.meta.url).href, { exports: { query, getClient: async () => ({}) } });
await mock.module(new URL('../services/geocode.js', import.meta.url).href, { exports: {
  geocode: async () => ({ latitude: 1, longitude: 1 }), reverseGeocode: async () => ({ label: null } ),
} });

const { validateProfileImageUrl, validateProfileQuote, setupProfile } = await import('../controllers/usersController.js');

function mockRes() {
  return { _status: 200, status(code) { this._status = code; return this; }, json(payload) { this._json = payload; return this; } };
}

test('validateProfileImageUrl', () => {
  const me = 'u-1';
  assert.deepEqual(validateProfileImageUrl(null, me), { value: null });
  assert.deepEqual(validateProfileImageUrl('', me), { value: null });
  assert.ok(validateProfileImageUrl('https://evil.example.com/image/upload/profiles/u-1/x.jpg', me).error, 'foreign host rejected');
  assert.ok(validateProfileImageUrl('https://res.cloudinary.com/truehive-test/image/upload/profiles/someone-else/x.jpg', me).error, "another user's folder rejected");
  assert.ok(validateProfileImageUrl('not a url', me).error, 'garbage rejected');
  const ok = validateProfileImageUrl('https://res.cloudinary.com/truehive-test/image/upload/v123/profiles/u-1/x.jpg', me);
  assert.equal(ok.error, undefined);
  assert.equal(ok.value, 'https://res.cloudinary.com/truehive-test/image/upload/v123/profiles/u-1/x.jpg');
});

test('validateProfileQuote', () => {
  assert.deepEqual(validateProfileQuote(null), { value: null });
  assert.deepEqual(validateProfileQuote('   '), { value: null }, 'empty after trim becomes null');
  assert.deepEqual(validateProfileQuote('  Good people.  '), { value: 'Good people.' });

  const over140 = 'a'.repeat(141);
  const r140 = validateProfileQuote(over140);
  assert.equal(r140.error, 'Quote must be 140 characters or fewer.');

  const exactly140 = 'a'.repeat(140);
  assert.equal(validateProfileQuote(exactly140).error, undefined, '140 exactly is allowed');

  const fiveLines = 'one\ntwo\nthree\nfour\nfive';
  const rLines = validateProfileQuote(fiveLines);
  assert.equal(rLines.error, 'Quote must be 4 lines or fewer.');

  const fourLines = 'one\ntwo\nthree\nfour';
  assert.equal(validateProfileQuote(fourLines).error, undefined, '4 lines exactly is allowed');

  const collapsed = validateProfileQuote('one\n\n\n\n\ntwo');
  assert.equal(collapsed.value, 'one\n\ntwo', '3+ newlines collapse to 2 before the line-count cap applies');
});

await test('setupProfile photo omit-vs-null (SQL builder)', async t => {
  await t.test('key omitted entirely -> CASE flag false, value null, existing photo kept', async () => {
    queries.length = 0;
    const req = { userId: 'u-1', body: { full_name: 'Jordan' } };
    await setupProfile(req, mockRes());
    const insert = queries.find(q => q.sql.startsWith('INSERT INTO profiles'));
    assert.ok(insert, 'ran the upsert');
    assert.equal(insert.params[6], null, 'photoValue param is null when omitted');
    assert.equal(insert.params.at(-1), false, 'photoProvided flag is false when the key is absent');
    assert.ok(insert.sql.includes('CASE WHEN $18 THEN EXCLUDED.profile_photo_url ELSE profiles.profile_photo_url END'));
  });

  await t.test('explicit null -> CASE flag true, value null, photo removed', async () => {
    queries.length = 0;
    const req = { userId: 'u-1', body: { full_name: 'Jordan', profile_photo_url: null } };
    await setupProfile(req, mockRes());
    const insert = queries.find(q => q.sql.startsWith('INSERT INTO profiles'));
    assert.equal(insert.params[6], null);
    assert.equal(insert.params.at(-1), true, 'photoProvided flag is true for an explicit null');
  });

  await t.test('valid string -> CASE flag true, value set', async () => {
    queries.length = 0;
    const url = 'https://res.cloudinary.com/truehive-test/image/upload/profiles/u-1/x.jpg';
    const req = { userId: 'u-1', body: { full_name: 'Jordan', profile_photo_url: url } };
    await setupProfile(req, mockRes());
    const insert = queries.find(q => q.sql.startsWith('INSERT INTO profiles'));
    assert.equal(insert.params[6], url);
    assert.equal(insert.params.at(-1), true);
  });

  await t.test('string from another folder -> 400, no insert', async () => {
    queries.length = 0;
    const url = 'https://res.cloudinary.com/truehive-test/image/upload/profiles/someone-else/x.jpg';
    const req = { userId: 'u-1', body: { profile_photo_url: url } };
    const res = mockRes();
    await setupProfile(req, res);
    assert.equal(res._status, 400);
    assert.equal(queries.some(q => q.sql.startsWith('INSERT INTO profiles')), false);
  });
});

console.log('All profileAppearance checks passed.');
