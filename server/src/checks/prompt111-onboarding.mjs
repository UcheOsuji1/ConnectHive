// node --import ./src/checks/prompt71b-isolated.mjs src/checks/prompt111-onboarding.mjs
//
// Prompt 111 Phase 0 + Phase 1 — isolated PGlite fixture only; no production
// access. Covers: the app_onboarding_v2 flag matrix (env override / site
// setting / privileged-tester bypass), the onboarding.needed signal
// replacing !hasProfile, DELETE / being tester-only, and the adaptive
// route builder (resolvePrimaryPurpose/buildRoute), including the
// question-budget cap and response pruning on a purpose/U2 change.
import assert from 'node:assert/strict';

process.env.JWT_SECRET = 'prompt111-fixture-secret-not-for-deployment';
process.env.SITE_ADMIN_EMAILS = 'admin@p111.invalid';

assert.equal(process.env.P71B_ISOLATED, '1', 'Run using the isolated preload; production writes are forbidden.');
const log = console.log;
console.log = (...args) => { if (!String(args[0]).startsWith('[db]')) log(...args); };
let checks = 0;
function check(ok, name) { assert.ok(ok, name); checks++; log(`PASS ${name}`); }

const { pool } = await import('../db/index.js');
const { setSetting } = await import('../lib/siteWaitlist.js');
const { isPrivilegedTester, appOnboardingV2For } = await import('../lib/appOnboardingAccess.js');
const { resolvePrimaryPurpose, buildRoute, countsTowardQuestionBudget } = await import('../lib/appOnboardingRoute.js');
const { isKnownScreen, validatePurposes, validateAnswer, questionsForRoute, SCREENS, ROUTED_QUESTION_IDS } = await import('../lib/appOnboarding.js');
const { getJourney, putState, putAnswer, resetJourney } = await import('../controllers/appOnboardingController.js');
const { getMe } = await import('../controllers/authController.js');

async function call(handler, userId, body = {}, params = {}, query = {}) {
  let status = 200, data;
  const res = { status(n) { status = n; return this; }, json(value) { data = value; return this; } };
  await handler({ userId, body, params, query }, res);
  return { status, data };
}

async function seedUser(name, { accessStatus = 'active', excludeFromStats = false } = {}) {
  const { rows: [u] } = await pool.query(
    `INSERT INTO users (email, password_hash, access_status, exclude_from_stats) VALUES ($1, NULL, $2, $3) RETURNING user_id`,
    [`${name}@p111.invalid`, accessStatus, excludeFromStats],
  );
  return u.user_id;
}

async function finishProfile(userId) {
  await pool.query(
    `INSERT INTO profiles (user_id, full_name, age, location, interests, connection_purposes)
     VALUES ($1, 'Test User', 25, 'Austin, TX', '["music"]'::jsonb, '["friends"]'::jsonb)`,
    [userId],
  );
}

// ── §0.1 appOnboardingV2For — setting x tester matrix ───────────────────
{
  const admin = { email: 'admin@p111.invalid', excludeFromStats: false };
  const plusAlias = { email: 'admin+test1@p111.invalid', excludeFromStats: false };
  const excluded = { email: 'excluded@p111.invalid', excludeFromStats: true };
  const normal = { email: 'normal@p111.invalid', excludeFromStats: false };

  check(isPrivilegedTester(admin) === true, 'isPrivilegedTester: site admin is privileged');
  check(isPrivilegedTester(plusAlias) === true, "isPrivilegedTester: admin's +alias is privileged");
  check(isPrivilegedTester(excluded) === true, 'isPrivilegedTester: exclude_from_stats account is privileged');
  check(isPrivilegedTester(normal) === false, 'isPrivilegedTester: an ordinary account is not privileged');

  await setSetting('app_onboarding_v2', 'off');
  for (const [label, user] of [['admin', admin], ['plusAlias', plusAlias], ['excluded', excluded], ['normal', normal]]) {
    check((await appOnboardingV2For(user)) === false, `setting 'off': ${label} -> appOnboardingV2 false (even a tester)`);
  }

  await setSetting('app_onboarding_v2', 'testers');
  check((await appOnboardingV2For(admin)) === true, "setting 'testers': admin -> true");
  check((await appOnboardingV2For(plusAlias)) === true, "setting 'testers': +alias of admin -> true");
  check((await appOnboardingV2For(excluded)) === true, "setting 'testers': exclude_from_stats -> true");
  check((await appOnboardingV2For(normal)) === false, "setting 'testers': normal user -> false");

  await setSetting('app_onboarding_v2', 'everyone');
  for (const [label, user] of [['admin', admin], ['plusAlias', plusAlias], ['excluded', excluded], ['normal', normal]]) {
    check((await appOnboardingV2For(user)) === true, `setting 'everyone': ${label} -> true`);
  }

  await setSetting('app_onboarding_v2', 'off');
  process.env.APP_ONBOARDING_V2 = 'true';
  check((await appOnboardingV2For(normal)) === true, 'APP_ONBOARDING_V2=true env override beats an "off" site setting');
  delete process.env.APP_ONBOARDING_V2;

  await setSetting('app_onboarding_v2', 'testers'); // restore default for the rest of this file
}

// ── §0.2 onboarding.needed — replaces !hasProfile ───────────────────────
{
  const george = await seedUser('george');
  {
    const r = await call(getMe, george);
    check(r.data.user.appOnboardingV2 === false, "needed-case setup: george has no tester bypass under 'testers'");
  }

  process.env.APP_ONBOARDING_V2 = 'true'; // isolate the needed-signal tests from the tester matrix above
  {
    const r = await call(getMe, george);
    check(r.data.user.appOnboardingV2 === true && r.data.user.onboarding.needed === true,
      'flag on, active user, no journey, profile unfinished -> onboarding.needed true');
    check(r.data.user.onboarding.status === 'none', 'no journey row yet -> onboarding.status is "none"');
  }

  await finishProfile(george);
  {
    const r = await call(getMe, george);
    check(r.data.user.profileFinished === true && r.data.user.onboarding.needed === false,
      'a finished profile flips onboarding.needed to false even with the flag on');
  }

  const hank = await seedUser('hank', { accessStatus: 'waiting' });
  {
    const r = await call(getMe, hank);
    check(r.data.user.onboarding.needed === false, 'a waitlisted (access_status=waiting) user never needs onboarding, flag or not');
  }

  const iris = await seedUser('iris');
  await call(getJourney, iris);
  await pool.query(`UPDATE app_onboarding_journeys SET status = 'completed' WHERE user_id = $1`, [iris]);
  {
    const r = await call(getMe, iris);
    check(r.data.user.onboarding.status === 'completed' && r.data.user.onboarding.needed === false,
      'a journey already marked completed -> needed false even with an unfinished profile');
  }

  delete process.env.APP_ONBOARDING_V2;
}

// ── §0.4 DELETE / — tester/admin only, 403 (not 404) otherwise ──────────
{
  // resetJourney's gate is isPrivilegedTester alone, independent of the
  // app_onboarding_v2 site setting (see appOnboardingController.js) — no
  // setSetting needed here.
  const jill = await seedUser('jill');
  await call(getJourney, jill);
  {
    const r = await call(resetJourney, jill);
    check(r.status === 403, 'resetJourney 403s a non-tester, non-admin user');
    const { rows } = await pool.query('SELECT 1 FROM app_onboarding_journeys WHERE user_id = $1', [jill]);
    check(rows.length === 1, "jill's journey row survives her own failed reset attempt");
  }

  const kim = await seedUser('kim', { excludeFromStats: true });
  await call(getJourney, kim);
  await call(putAnswer, kim, { answer: ['career'] }, { questionId: 'L1' });
  {
    const r = await call(resetJourney, kim);
    check(r.status === 200 && r.data.ok === true, 'resetJourney succeeds for an exclude_from_stats tester account');
    const counts = await pool.query(
      'SELECT (SELECT COUNT(*) FROM app_onboarding_journeys WHERE user_id = $1) AS j, (SELECT COUNT(*) FROM app_onboarding_responses WHERE user_id = $1) AS r',
      [kim],
    );
    check(Number(counts.rows[0].j) === 0 && Number(counts.rows[0].r) === 0, 'resetJourney deletes both the journey row and its responses');
  }
}

// ── §1.2 buildRoute / resolvePrimaryPurpose — pure functions ────────────
{
  check(resolvePrimaryPurpose(['explore']) === null, "resolvePrimaryPurpose: 'explore' alone has no primary purpose");
  check(resolvePrimaryPurpose([]) === null, 'resolvePrimaryPurpose: an empty selection has no primary purpose');
  check(resolvePrimaryPurpose(['career']) === 'career', '1 purpose: primary is that purpose');
  check(resolvePrimaryPurpose(['travel', 'career']) === 'career', '2 purposes: primary is the canonical-first one regardless of input order');
  check(resolvePrimaryPurpose(['friends', 'career', 'travel'], 'travel') === 'travel', '3+ purposes: an answered U2 (among the selected) wins');
  check(resolvePrimaryPurpose(['friends', 'career', 'travel'], 'passions') === 'friends',
    "3+ purposes: a U2 answer outside the selection falls back to canonical-first");
  check(resolvePrimaryPurpose(['friends', 'career', 'travel'], null) === 'friends', '3+ purposes: a skipped U2 falls back to canonical-first');

  const explore = buildRoute({ purposes: ['explore'], primaryPurpose: null });
  check(explore.some(s => s.screen === 'story' && s.slot === 'explore'), "'explore' route includes the explore story slot");
  check(explore.filter(countsTowardQuestionBudget).length <= 7, "'explore' route stays within the 7-question-screen budget");

  const one = buildRoute({ purposes: ['career'], primaryPurpose: 'career' });
  check(one.filter(s => s.screen === 'question').map(s => s.questionId).join(',') === 'N2,N3',
    '1 purpose: asks exactly that category\'s first-choice then second question, N2 then N3');
  check(!one.some(s => s.questionId === 'U2'), '1 purpose: U2 is never asked (nothing to disambiguate)');
  check(one.filter(countsTowardQuestionBudget).length <= 7, '1-purpose route stays within the 7-question-screen budget');

  const two = buildRoute({ purposes: ['travel', 'career'], primaryPurpose: 'career' });
  check(two.filter(s => s.screen === 'question').map(s => s.questionId).join(',') === 'N2,T1',
    "2 purposes: asks the primary's first-choice then the other's first-choice, N2 then T1");
  check(two.filter(countsTowardQuestionBudget).length <= 7, '2-purpose route stays within the 7-question-screen budget');

  const six = buildRoute({ purposes: ['friends', 'career', 'travel', 'projects', 'events', 'passions'], primaryPurpose: 'career' });
  const sixQ = six.filter(s => s.screen === 'question').map(s => s.questionId);
  check(sixQ[0] === 'U2', '6 purposes (3+): route opens with U2 to disambiguate the primary');
  check(sixQ[1] === 'N2', "6 purposes: primary's (career) first-choice question is N2, asked right after U2");
  check(sixQ[2] === 'T1', '6 purposes: the next purpose after career in canonical order (travel) gets its first-choice question too');
  check(six.filter(countsTowardQuestionBudget).length <= 7, '6-purpose route stays within the 7-question-screen budget');

  for (const step of [...one, ...two, ...six]) {
    if (step.screen === 'question') check(ROUTED_QUESTION_IDS.has(step.questionId), `${step.questionId} is a routed question id`);
  }
}

// ── §1.1 isKnownScreen / validatePurposes over the full v1 screen set ────
{
  for (const screen of SCREENS) check(isKnownScreen(screen), `isKnownScreen recognizes v1 screen "${screen}"`);
  check(!isKnownScreen('handoff'), "the removed 'handoff' screen is no longer known");
  check(validatePurposes(['friends', 'career', 'travel', 'projects', 'events', 'passions']) === null, 'validatePurposes accepts exactly 6 (the max)');
  check(typeof validatePurposes(['friends', 'career', 'travel', 'projects', 'events', 'passions', 'explore']) === 'string',
    '7 purposes (6 + explore) is rejected');
}

// ── §1.1 validateAnswer — dynamic U2 options, exclusive-option rejection ─
{
  check(validateAnswer('U2', 'career', { purposes: ['friends', 'career', 'travel'] }) === null, 'U2 accepts an answer among the selected purposes');
  check(typeof validateAnswer('U2', 'passions', { purposes: ['friends', 'career', 'travel'] }) === 'string',
    'U2 rejects an answer outside the selected purposes');
  check(typeof validateAnswer('U2', 'explore', { purposes: ['friends', 'career', 'explore'] }) === 'string',
    "U2 never accepts 'explore' itself as an answer, even if somehow selected");

  check(validateAnswer('E3', ['none']) === null, "E3's exclusive option alone is accepted");
  check(typeof validateAnswer('E3', ['none', 'busy']) === 'string', "E3's exclusive option combined with another is rejected");
  check(validateAnswer('E3', ['busy', 'tastes']) === null, 'E3 accepts multiple non-exclusive options together');
}

// ── PUT /state and /answers — route recompute, pruning, out-of-route ────
{
  const liam = await seedUser('liam');
  await call(getJourney, liam);

  // 6 purposes -> U2 is in the route; answer it, confirm the route recomputes immediately.
  await call(putState, liam, { purposes: ['friends', 'career', 'travel', 'projects', 'events', 'passions'] });
  {
    const r = await call(putAnswer, liam, { answer: 'travel' }, { questionId: 'U2' });
    check(r.status === 200, 'putAnswer accepts U2 for a 6-purpose route');
    const { rows } = await pool.query('SELECT primary_purpose, route FROM app_onboarding_journeys WHERE user_id = $1', [liam]);
    check(rows[0].primary_purpose === 'travel', "answering U2 re-resolves primary_purpose to the U2 answer immediately, without a separate PUT /state");
    const questionIds = rows[0].route.filter(s => s.screen === 'question').map(s => s.questionId);
    check(questionIds[1] === 'T1', "the recomputed route's first-choice question now matches the new primary (travel -> T1)");
  }

  // Answer T1 (now in-route), then answer N2 which the new (travel-primary) route no longer carries -> rejected.
  await call(putAnswer, liam, { answer: 'many' }, { questionId: 'T1' });
  {
    const r = await call(putAnswer, liam, { answer: ['opportunities'] }, { questionId: 'N2' });
    check(r.status === 400, 'putAnswer rejects a question not in the current route (N2, after U2 moved the primary away from career)');
  }

  // Narrow to a single purpose -> route shrinks, stale T1 response gets pruned.
  await call(putState, liam, { purposes: ['career'] });
  {
    const { rows } = await pool.query('SELECT question_id FROM app_onboarding_responses WHERE user_id = $1', [liam]);
    const ids = rows.map(r => r.question_id).sort();
    check(!ids.includes('T1') && !ids.includes('U2'), 'narrowing to 1 purpose prunes the now-irrelevant T1 and U2 answers');
  }
  {
    const r = await call(putAnswer, liam, { answer: 'many' }, { questionId: 'T1' });
    check(r.status === 400, 'T1 is rejected outright once the route no longer includes it');
  }
  {
    const r = await call(putAnswer, liam, { answer: 'most' }, { questionId: 'S1' });
    check(r.status === 400, "S1 (friends' first-choice) is rejected too -- the route is now career-only");
  }
  {
    const r = await call(putAnswer, liam, { answer: ['not_a_real_option'] }, { questionId: 'N2' });
    check(r.status === 400 && r.data.error.includes('unknown option'), 'N2 (multi) still validates its own option ids against its fixed list');
  }
  {
    const r = await call(putAnswer, liam, { answer: ['skills'] }, { questionId: 'N2' });
    check(r.status === 200, 'N2 accepts a valid option once given a real option id');
  }

  // stepIndex bounds-checking against the server-recomputed route length.
  {
    const { rows } = await pool.query('SELECT route FROM app_onboarding_journeys WHERE user_id = $1', [liam]);
    const len = rows[0].route.length;
    const r1 = await call(putState, liam, { stepIndex: len });
    check(r1.status === 400, 'stepIndex at the route length (one past the end) is rejected');
    const r2 = await call(putState, liam, { stepIndex: len - 1 });
    check(r2.status === 200, 'stepIndex at the last valid position is accepted');
  }
}

console.log(`\n${checks} checks passed.`);
