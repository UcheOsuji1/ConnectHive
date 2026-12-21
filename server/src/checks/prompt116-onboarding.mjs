// node --import ./src/checks/prompt71b-isolated.mjs src/checks/prompt116-onboarding.mjs
//
// Prompt 116 Part 1 — story_by_step: the story frozen for each story step is
// saved through PUT /state, returned by GET, validated, and dropped when the
// purposes (and so the route's step indexes) change. Isolated PGlite fixture
// only; no production access.
import assert from 'node:assert/strict';

process.env.JWT_SECRET = 'prompt116-fixture-secret-not-for-deployment';
process.env.SITE_ADMIN_EMAILS = 'admin@p116.invalid';

assert.equal(process.env.P71B_ISOLATED, '1', 'Run using the isolated preload; production writes are forbidden.');
const log = console.log;
console.log = (...args) => { if (!String(args[0]).startsWith('[db]')) log(...args); };
let checks = 0;
function check(ok, name) { assert.ok(ok, name); checks++; log(`PASS ${name}`); }

const { pool } = await import('../db/index.js');
const { getJourney, putState } = await import('../controllers/appOnboardingController.js');

async function call(handler, userId, body = {}, query = {}) {
  let status = 200, data;
  const res = { status(n) { status = n; return this; }, json(value) { data = value; return this; } };
  await handler({ userId, body, params: {}, query }, res);
  return { status, data };
}
const { rows: [u] } = await pool.query(
  `INSERT INTO users (email, password_hash, access_status, date_of_birth) VALUES ('sam@p116.invalid', NULL, 'active', '1994-04-04') RETURNING user_id`,
);
const sam = u.user_id;

const fresh = await call(getJourney, sam);
check(fresh.status === 200 && JSON.stringify(fresh.data.storyByStep) === '{}', 'a new journey starts with storyByStep {}');

await call(putState, sam, { purposes: ['friends', 'career'], currentScreen: 'life_chapter', stepIndex: 2 });
const saved = await call(putState, sam, { currentScreen: 'story', stepIndex: 4, storyByStep: { 4: 'social.circles' } });
check(saved.status === 200 && saved.data.storyByStep['4'] === 'social.circles', 'PUT /state saves storyByStep and echoes it');

const marked = await call(putState, sam, { storiesShown: ['social.circles'] });
check(marked.data.storyByStep['4'] === 'social.circles', 'a PUT without storyByStep leaves it untouched');

const resumed = await call(getJourney, sam);
check(resumed.data.storyByStep['4'] === 'social.circles', 'GET returns it, so resume and a second pass show the same story');

for (const bad of [['social.circles'], { four: 'social.circles' }, { 4: 7 }, { 4: '' }, 'social.circles']) {
  const r = await call(putState, sam, { storyByStep: bad });
  check(r.status === 400, `rejects storyByStep ${JSON.stringify(bad)}`);
}

const same = await call(putState, sam, { purposes: ['career', 'friends'] });
check(same.data.storyByStep['4'] === 'social.circles', 'the same purposes in another order keep the frozen story');

const changed = await call(putState, sam, { purposes: ['friends', 'travel'] });
check(changed.status === 200 && JSON.stringify(changed.data.storyByStep) === '{}', 'changing the purposes clears every frozen story');

await pool.end?.();
log(`\n${checks} checks passed.`);
