// node --import ./src/checks/prompt71b-isolated.mjs src/checks/prompt112-onboarding.mjs
//
// Prompt 112 — onboarding v2 follow-ups. Isolated PGlite fixture only; no
// production access.
import assert from 'node:assert/strict';

process.env.JWT_SECRET = 'prompt112-fixture-secret-not-for-deployment';
process.env.SITE_ADMIN_EMAILS = 'admin@p112.invalid';

assert.equal(process.env.P71B_ISOLATED, '1', 'Run using the isolated preload; production writes are forbidden.');
const log = console.log;
console.log = (...args) => { if (!String(args[0]).startsWith('[db]')) log(...args); };
let checks = 0;
function check(ok, name) { assert.ok(ok, name); checks++; log(`PASS ${name}`); }

const { pool } = await import('../db/index.js');
const { getJourney, putState } = await import('../controllers/appOnboardingController.js');
const steps = await import('../controllers/appOnboardingStepsController.js');

async function call(handler, userId, body = {}, params = {}, query = {}) {
  let status = 200, data;
  const res = { status(n) { status = n; return this; }, json(value) { data = value; return this; } };
  await handler({ userId, body, params, query }, res);
  return { status, data };
}
async function seedUser(name, { accessStatus = 'active', excludeFromStats = false, email } = {}) {
  const { rows: [u] } = await pool.query(
    `INSERT INTO users (email, password_hash, access_status, exclude_from_stats) VALUES ($1, NULL, $2, $3) RETURNING user_id`,
    [email ?? `${name}@p112.invalid`, accessStatus, excludeFromStats],
  );
  return u.user_id;
}

// ── §1 GET /identity: read-only, purposes fallback ───────────────────────
{
  const ann = await seedUser('ann');
  await pool.query(`INSERT INTO profiles (user_id, full_name, connection_purposes) VALUES ($1, 'Ann', '["professional","travel","nope"]'::jsonb)`, [ann]);
  const none = await call(steps.getIdentity, ann);
  const { rows: [{ n }] } = await pool.query('SELECT COUNT(*)::int AS n FROM app_onboarding_journeys WHERE user_id = $1', [ann]);
  check(none.status === 200 && none.data.identity === null && n === 0,
    'GET /identity without a journey: identity null, and no journey is created');
  check(JSON.stringify(none.data.purposes) === JSON.stringify(['career', 'travel']),
    'purposes fall back to connection_purposes mapped back to purpose ids (unknown keys dropped)');
  await call(getJourney, ann);
  await call(putState, ann, { purposes: ['friends', 'passions'] });
  await pool.query(`UPDATE app_onboarding_journeys SET identity_primary = 'social_connector', identity_secondary = 'passionate_pursuer' WHERE user_id = $1`, [ann]);
  const got = await call(steps.getIdentity, ann);
  check(got.data.identity.primary === 'social_connector' && got.data.identity.secondary === 'passionate_pursuer'
    && JSON.stringify(got.data.purposes) === JSON.stringify(['friends', 'passions']),
    'with a journey: its identity and its purposes');
}

console.log(`\n${checks} checks passed.`);
await pool.end?.();
