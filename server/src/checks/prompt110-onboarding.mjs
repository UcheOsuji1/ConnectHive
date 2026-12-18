// node --import ./src/checks/prompt71b-isolated.mjs src/checks/prompt110-onboarding.mjs
//
// Prompt 110 — app onboarding v2 foundation. Isolated PGlite fixture only;
// no production access. The /api/auth/me "flag on for everyone" case is
// exercised in a separate child process (spawned below) because
// authController.js reads APP_ONBOARDING_V2 into a module-level constant at
// import time, same convention as its existing isProd/CLIENT_URL constants
// — correct for a real server process (env is set once at boot) but it
// means one process can't toggle the flag mid-run, so that one assertion
// gets its own process instead of a mid-test env mutation that wouldn't
// take effect.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';

process.env.JWT_SECRET = 'prompt110-fixture-secret-not-for-deployment';

assert.equal(process.env.P71B_ISOLATED, '1', 'Run using the isolated preload; production writes are forbidden.');
const log = console.log;
console.log = (...args) => { if (!String(args[0]).startsWith('[db]')) log(...args); };
let checks = 0;
function check(ok, name) { assert.ok(ok, name); checks++; log(`PASS ${name}`); }

const { pool } = await import('../db/index.js');
const { getJourney, putState, putAnswer, completeHandoff } = await import('../controllers/appOnboardingController.js');
const { getMe } = await import('../controllers/authController.js');
const { requireAccess } = await import('../middleware/access.js');

async function call(handler, userId, body = {}, params = {}) {
  let status = 200, data;
  const res = { status(n) { status = n; return this; }, json(value) { data = value; return this; } };
  await handler({ userId, body, params }, res);
  return { status, data };
}

async function seedUser(name, { waiting = false } = {}) {
  const { rows: [u] } = await pool.query(
    `INSERT INTO users (email, password_hash, access_status) VALUES ($1, NULL, $2) RETURNING user_id`,
    [`${name}@p110.invalid`, waiting ? 'waiting' : 'active'],
  );
  return u.user_id;
}

// ── GET / creates the journey row once; resumed flips once past welcome ──
const alice = await seedUser('alice');
{
  const r1 = await call(getJourney, alice);
  check(r1.status === 200, 'GET / creates the journey row');
  check(r1.data.currentScreen === 'welcome' && r1.data.resumed === false, 'fresh journey starts at welcome, not resumed');

  const r2 = await call(getJourney, alice);
  check(r2.data.resumed === false, 'second GET still not resumed — still on welcome');

  await call(putState, alice, { currentScreen: 'purpose' });
  const r3 = await call(getJourney, alice);
  check(r3.data.resumed === true, 'resumed flips true once current_screen has moved past welcome');
}

// ── PUT /state validation ─────────────────────────────────────────────
const bob = await seedUser('bob');
await call(getJourney, bob);
{
  const r = await call(putState, bob, { currentScreen: 'not_a_real_screen' });
  check(r.status === 400, 'putState rejects an unknown screen id');
}
{
  const r = await call(putState, bob, { purposes: ['not_a_real_purpose'] });
  check(r.status === 400, 'putState rejects an unknown purpose id');
}
{
  const r = await call(putState, bob, { purposes: ['friends', 'explore'] });
  check(r.status === 400, "putState rejects 'explore' combined with other purposes");
}
{
  const r = await call(putState, bob, { purposes: ['friends', 'career', 'travel', 'projects', 'events', 'passions', 'explore'] });
  check(r.status === 400, 'putState rejects more than 6 purposes (7 sent, counting explore)');
}
{
  const r = await call(putState, bob, { purposes: ['friends', 'career'] });
  check(r.status === 200 && r.data.purposes.length === 2, 'putState accepts a valid purpose set');
}

// ── PUT /answers/:questionId ───────────────────────────────────────────
const carol = await seedUser('carol');
await call(getJourney, carol);
{
  const r = await call(putAnswer, carol, { answer: ['not_a_real_option'] }, { questionId: 'L1' });
  check(r.status === 400, 'putAnswer rejects an unknown option id for L1');
}
{
  const r = await call(putAnswer, carol, { skipped: true }, { questionId: 'L1' });
  check(r.status === 200 && r.data.skipped === true && r.data.answer === null, 'a skip stores skipped=true, answer=NULL');
  const { rows } = await pool.query('SELECT answer, skipped FROM app_onboarding_responses WHERE user_id = $1 AND question_id = $2', [carol, 'L1']);
  check(rows[0].skipped === true && rows[0].answer === null, 'skip persisted to app_onboarding_responses exactly as NULL/true');
}
{
  const r = await call(putAnswer, carol, { answer: ['graduated', 'career'] }, { questionId: 'L1' });
  check(r.status === 200 && r.data.skipped === false, 'answering after a skip clears skipped and stores the real answer');
}
{
  const r = await call(putAnswer, carol, { answer: ['career'] }, { questionId: 'NOPE' });
  check(r.status === 400, 'putAnswer rejects an unknown question id');
}

// ── complete-handoff ────────────────────────────────────────────────────
{
  const r = await call(completeHandoff, carol);
  check(r.status === 200 && r.data.next === '/profile-setup?from=onboarding', 'complete-handoff returns the profile-setup handoff path');
  const { rows } = await pool.query('SELECT current_screen, status FROM app_onboarding_journeys WHERE user_id = $1', [carol]);
  check(rows[0].current_screen === 'handoff' && rows[0].status === 'active', 'complete-handoff sets current_screen=handoff but leaves status active (part 112 completes it)');
}

// ── a waitlisted account gets 403 on every route (via requireAccess) ────
// Mounted as app.use('/api/app-onboarding', ...) after app.use('/api',
// requireAccess) in index.js — Express strips the '/api' prefix before
// requireAccess runs, same comment as in access.js itself.
const dave = await seedUser('dave', { waiting: true });
{
  const token = jwt.sign({ userId: dave }, process.env.JWT_SECRET);
  for (const path of ['/app-onboarding', '/app-onboarding/state', '/app-onboarding/answers/L1', '/app-onboarding/complete-handoff', '/app-onboarding/prefill']) {
    let status = 200, data;
    const res = { status(n) { status = n; return this; }, json(v) { data = v; return this; } };
    let nextCalled = false;
    await requireAccess({ path, cookies: { token } }, res, () => { nextCalled = true; });
    check(status === 403 && data?.code === 'waitlisted' && !nextCalled, `requireAccess 403s a waitlisted user for ${path}`);
  }
}

// ── one user can't read or write another user's journey ────────────────
{
  const r = await call(getJourney, bob);
  check(r.data.purposes.length === 2 && r.data.purposes.includes('friends'), "bob's own GET / still returns only bob's purposes");
  const carolJourney = await call(getJourney, carol);
  check(!carolJourney.data.purposes.includes('friends') || carol === bob, "carol's journey never echoes bob's purposes (separate rows)");
  const { rows } = await pool.query('SELECT user_id FROM app_onboarding_journeys WHERE user_id = ANY($1)', [[bob, carol]]);
  check(rows.length === 2, 'bob and carol each have their own distinct journey row, not a shared one');
}

// ── deleting the user removes both rows (ON DELETE CASCADE) ─────────────
{
  const erin = await seedUser('erin');
  await call(getJourney, erin);
  await call(putAnswer, erin, { answer: ['career'] }, { questionId: 'L1' });
  let counts = await pool.query(
    'SELECT (SELECT COUNT(*) FROM app_onboarding_journeys WHERE user_id = $1) AS j, (SELECT COUNT(*) FROM app_onboarding_responses WHERE user_id = $1) AS r',
    [erin],
  );
  check(Number(counts.rows[0].j) === 1 && Number(counts.rows[0].r) === 1, 'erin has one journey row and one response row before deletion');
  await pool.query('DELETE FROM users WHERE user_id = $1', [erin]);
  counts = await pool.query(
    'SELECT (SELECT COUNT(*) FROM app_onboarding_journeys WHERE user_id = $1) AS j, (SELECT COUNT(*) FROM app_onboarding_responses WHERE user_id = $1) AS r',
    [erin],
  );
  check(Number(counts.rows[0].j) === 0 && Number(counts.rows[0].r) === 0, 'deleting the user cascades to both app_onboarding_journeys and app_onboarding_responses');
}

// ── /api/auth/me — appOnboardingV2 flag, default (unset) env ────────────
// Default env here has no APP_ONBOARDING_V2 set and no SITE_ADMIN_EMAILS
// set yet — set SITE_ADMIN_EMAILS now, before the first call into
// authController (siteAdminEmails() caches its env read on first use).
process.env.SITE_ADMIN_EMAILS = 'admin@p110.invalid';
const normalUser = await seedUser('frank');
const { rows: [adminRow] } = await pool.query(
  `INSERT INTO users (email, password_hash) VALUES ('admin@p110.invalid', NULL) RETURNING user_id`,
);
const adminUser = adminRow.user_id;
{
  const r = await call(getMe, normalUser);
  check(r.data.user.appOnboardingV2 === false, 'flag OFF + normal user -> appOnboardingV2 is false');
}
{
  const r = await call(getMe, adminUser);
  check(r.data.user.appOnboardingV2 === true, 'flag OFF + site admin -> appOnboardingV2 is true regardless (SITE_ADMIN_EMAILS)');
}

// ── /api/auth/me — appOnboardingV2 flag, APP_ONBOARDING_V2=true ─────────
// Separate process: see the file banner for why.
{
  const script = fileURLToPath(new URL('./prompt110-onboarding-flag-on.mjs', import.meta.url));
  const out = execFileSync(process.execPath, [script], {
    env: { ...process.env, APP_ONBOARDING_V2: 'true' },
    encoding: 'utf8',
  });
  log(out.trim());
  check(out.includes('FLAG_ON_OK'), 'flag ON (APP_ONBOARDING_V2=true) + a normal, non-admin user -> appOnboardingV2 is true (child process)');
}

console.log(`\n${checks} checks passed.`);
