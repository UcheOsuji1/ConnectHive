// node --import ./src/checks/prompt71b-isolated.mjs src/checks/prompt114-onboarding.mjs
//
// Prompt 114 Part 1 — screen 07 never pre-selects the profile's existing
// interests. Isolated PGlite fixture only; no production access.
import assert from 'node:assert/strict';

process.env.JWT_SECRET = 'prompt114-fixture-secret-not-for-deployment';
process.env.SITE_ADMIN_EMAILS = 'admin@p114.invalid';

assert.equal(process.env.P71B_ISOLATED, '1', 'Run using the isolated preload; production writes are forbidden.');
const log = console.log;
console.log = (...args) => { if (!String(args[0]).startsWith('[db]')) log(...args); };
let checks = 0;
function check(ok, name) { assert.ok(ok, name); checks++; log(`PASS ${name}`); }

const { pool } = await import('../db/index.js');
const { setSetting } = await import('../lib/siteWaitlist.js');
const { getJourney, putState } = await import('../controllers/appOnboardingController.js');
const { getEssentials, postEssentials } = await import('../controllers/appOnboardingStepsController.js');
const { suggestInterests } = await import('../lib/appOnboardingEssentials.js');

async function call(handler, userId, body = {}, params = {}, query = {}) {
  let status = 200, data;
  const res = { status(n) { status = n; return this; }, json(value) { data = value; return this; } };
  await handler({ userId, body, params, query }, res);
  return { status, data };
}
async function seedUser(name) {
  const { rows: [u] } = await pool.query(
    `INSERT INTO users (email, password_hash, access_status, date_of_birth) VALUES ($1, NULL, 'active', '1994-04-04') RETURNING user_id`,
    [`${name}@p114.invalid`],
  );
  return u.user_id;
}

await pool.query(`INSERT INTO metros (metro_key, name, state_codes, rank) VALUES ('los-angeles', 'Los Angeles', '{CA}', 1) ON CONFLICT DO NOTHING`);
await setSetting('open_metros', ['los-angeles']);

const picks = suggestInterests(['friends']);

// ── Part 1: an existing profile's interests are never pre-selected ──────
{
  const ruth = await seedUser('ruth');
  // Five valid interests already on the profile — exactly what Uche saw prefilled.
  await pool.query(
    `INSERT INTO profiles (user_id, full_name, interests) VALUES ($1, 'Ruth Q', $2::jsonb)`,
    [ruth, JSON.stringify(picks.slice(0, 5))],
  );
  await call(getJourney, ruth);
  await call(putState, ruth, { purposes: ['friends'] });

  const first = await call(getEssentials, ruth);
  check(first.status === 200 && Array.isArray(first.data.selectedInterests) && first.data.selectedInterests.length === 0,
    'first GET /essentials: a profile with interests still gets selectedInterests []');
  check(first.data.fullName === 'Ruth Q', 'name prefill is unchanged');

  const mine = [picks[6], picks[7], picks[8]];
  const post = await call(postEssentials, ruth, { fullName: 'Ruth Q', place: null, onlineOnly: true, meetPref: 'both', interests: mine, industry: null });
  check(post.status === 200 && !post.data.preview, 'POST /essentials accepts the new picks');

  const back = await call(getEssentials, ruth);
  check(JSON.stringify(back.data.selectedInterests) === JSON.stringify(mine),
    'GET after POST returns exactly this journey\'s picks (Back to screen 07)');

  const { rows: [p] } = await pool.query('SELECT interests FROM profiles WHERE user_id = $1', [ruth]);
  check(picks.slice(0, 5).every(i => p.interests.includes(i)) && mine.every(i => p.interests.includes(i)),
    'profile merge: earlier interests kept alongside the new ones');

  // Back to screen 07, un-tick one of this journey's picks: that one goes.
  const again = [picks[6], picks[7], picks[2]];
  await call(postEssentials, ruth, { fullName: 'Ruth Q', place: null, onlineOnly: true, meetPref: 'both', interests: again, industry: null });
  const { rows: [p2] } = await pool.query('SELECT interests FROM profiles WHERE user_id = $1', [ruth]);
  check(!p2.interests.includes(picks[8]) && again.every(i => p2.interests.includes(i)) && picks.slice(0, 5).every(i => p2.interests.includes(i)),
    'un-ticking a chip picked earlier in this journey removes it; pre-journey interests stay');
  const back2 = await call(getEssentials, ruth);
  check(JSON.stringify(back2.data.selectedInterests) === JSON.stringify(again), 'GET reflects the latest picks');
}

// ── Part 1: preview saves the picks on the journey and nothing else ─────
{
  const admin = await seedUser('admin');
  await pool.query(`INSERT INTO profiles (user_id, full_name, interests) VALUES ($1, 'Admin', $2::jsonb)`, [admin, JSON.stringify(picks.slice(0, 4))]);
  await call(getJourney, admin, {}, {}, { preview: '1' });
  await call(putState, admin, { purposes: ['friends'] });
  const first = await call(getEssentials, admin);
  check(first.data.selectedInterests.length === 0, 'preview: first GET has nothing picked either');
  const mine = [picks[9], picks[10], picks[11]];
  const pv = await call(postEssentials, admin, { fullName: 'Admin', place: null, onlineOnly: true, meetPref: 'both', interests: mine, industry: null });
  check(pv.status === 200 && pv.data.preview === true, 'preview POST still answers { preview: true }');
  const back = await call(getEssentials, admin);
  check(JSON.stringify(back.data.selectedInterests) === JSON.stringify(mine), 'preview: Back shows this journey\'s picks');
  const { rows: [p] } = await pool.query('SELECT interests FROM profiles WHERE user_id = $1', [admin]);
  check(JSON.stringify(p.interests) === JSON.stringify(picks.slice(0, 4)), 'preview: the profile is not written');
}

console.log(`\n${checks} checks passed.`);
await pool.end?.();
