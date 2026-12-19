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

// ── Phase 4: essentials + profile write ─────────────────────────────────
{
  const { readFileSync } = await import('node:fs');
  const { getEssentials, postEssentials } = await import('../controllers/appOnboardingStepsController.js');
  const { suggestInterests, interestLabel } = await import('../lib/appOnboardingEssentials.js');

  const strip = s => s.replace(/^\/\/.*\n/gm, '').trim();
  const serverTax = readFileSync(new URL('../lib/interestTaxonomy.js', import.meta.url), 'utf8');
  const clientTax = readFileSync(new URL('../../../client/src/data/interestTaxonomy.js', import.meta.url), 'utf8');
  check(strip(serverTax) === strip(clientTax), 'server interest taxonomy mirror matches the client copy');

  const s1 = suggestInterests(['friends']);
  check(s1.length === 12 && new Set(s1).size === 12, 'suggestInterests returns 12 distinct chips');
  check(s1[0] === '🍱 Trying new cuisines' && s1[2] === '🎤 Hip-Hop / Rap', 'friends suggestions start round-robin with food then music');
  const s2 = suggestInterests(['friends', 'career']);
  check(s2[2] === '🤖 AI / Machine Learning' && s2[4] === '🎤 Hip-Hop / Rap',
    'friends + career interleaves categories: food, tech, music, ...');
  check(interestLabel('☕ Coffee culture') === 'Coffee culture' && interestLabel('👨‍👩‍👧 Family recipes') === 'Family recipes',
    'interestLabel strips the leading emoji (including ZWJ sequences)');

  await pool.query(`INSERT INTO metros (metro_key, name, state_codes, rank) VALUES
    ('los-angeles', 'Los Angeles', '{CA}', 1), ('new-york', 'New York', '{NY}', 2) ON CONFLICT DO NOTHING`);
  await pool.query(`INSERT INTO metro_places (place_key, display_name, state_code, metro_key, kind) VALUES
    ('long beach|ca', 'Long Beach', 'CA', 'los-angeles', 'city'),
    ('brooklyn|ny', 'Brooklyn', 'NY', 'new-york', 'neighborhood') ON CONFLICT DO NOTHING`);
  await pool.query(`INSERT INTO geocode_cache (query, latitude, longitude, display_name) VALUES
    ('long beach, ca', 33.77, -118.19, 'Long Beach') ON CONFLICT DO NOTHING`);
  await setSetting('open_metros', ['los-angeles']);

  const nina = await seedUser('nina');
  await pool.query(`UPDATE users SET date_of_birth = '1995-06-01' WHERE user_id = $1`, [nina]);
  await pool.query(
    `INSERT INTO profiles (user_id, full_name, profile_photo_url, bio, skills, links, interests, deep_dive_answers)
     VALUES ($1, 'Nina W', 'https://x.invalid/p.jpg', 'Hello there', '["Figma"]'::jsonb,
             '[{"url":"https://nina.invalid"}]'::jsonb, '["🧘 Yoga","🎲 Board Games"]'::jsonb,
             '{"professional":{"title":"Designer","industries":["marketing"],"industriesOther":[]}}'::jsonb)`,
    [nina],
  );
  await pool.query(
    `INSERT INTO site_waitlist (user_id, referral_code, status, place_label, metro_key)
     VALUES ($1, 'NINA1', 'let_in', 'Long Beach, CA', 'los-angeles')`, [nina],
  );
  await call(getJourney, nina);
  await call(putState, nina, { purposes: ['friends', 'career'] });

  const pre = await call(getEssentials, nina);
  check(pre.status === 200 && pre.data.fullName === 'Nina W', 'GET /essentials prefills the name from profiles');
  check(pre.data.area?.placeLabel === 'Long Beach, CA' && pre.data.area.inLaunchArea === true,
    'GET /essentials prefills the waitlist area and marks it in the launch area');
  check(pre.data.needsIndustry === true && pre.data.industry === 'marketing', 'career selected -> needsIndustry, existing industry prefilled');
  check(pre.data.suggestedInterests.length === 12, 'GET /essentials returns 12 suggested interests');

  const goodBody = {
    fullName: '  Nina West  ', place: { placeLabel: 'Long Beach, CA', metroKey: 'los-angeles' }, onlineOnly: false,
    meetPref: 'both', interests: s2.slice(0, 3), industry: 'tech_software',
  };
  const bad = async (patch, field, label) => {
    const r = await call(postEssentials, nina, { ...goodBody, ...patch });
    check(r.status === 400 && r.data.field === field, label);
  };
  await bad({ fullName: '   ' }, 'fullName', 'essentials rejects a blank name');
  await bad({ fullName: 'x'.repeat(81) }, 'fullName', 'essentials rejects a name over 80 characters');
  await bad({ interests: s2.slice(0, 2) }, 'interests', 'essentials rejects fewer than 3 interests');
  await bad({ interests: s2.slice(0, 6) }, 'interests', 'essentials rejects more than 5 interests');
  await bad({ interests: ['Coffee culture', ...s2.slice(0, 2)] }, 'interests', 'essentials rejects an interest that is not an exact taxonomy string');
  await bad({ meetPref: 'sometimes' }, 'meetPref', 'essentials rejects an unknown meet preference');
  await bad({ industry: 'astrology' }, 'industry', 'essentials rejects an unknown industry when career is selected');
  await bad({ place: { placeLabel: 'Brooklyn, NY', metroKey: 'new-york' } }, 'place', 'essentials rejects a place outside the open metros');
  await bad({ place: { placeLabel: 'Long Beach, CA', metroKey: 'new-york' } }, 'place', 'essentials rejects a place whose metro key does not match');

  const ok = await call(postEssentials, nina, goodBody);
  check(ok.status === 200 && ok.data.ok === true && ok.data.profileFinished === true, 'valid essentials save -> profileFinished true');
  const { rows: [p] } = await pool.query('SELECT * FROM profiles WHERE user_id = $1', [nina]);
  check(p.full_name === 'Nina West', 'essentials trims and saves the name');
  check(p.profile_photo_url === 'https://x.invalid/p.jpg' && p.bio === 'Hello there' &&
        JSON.stringify(p.skills) === '["Figma"]' && p.links[0]?.url === 'https://nina.invalid',
    'merge keeps photo, bio, skills and links untouched');
  check(p.age >= 30 && p.age <= 32, 'age is computed from users.date_of_birth');
  check(p.location === 'Long Beach, CA' && Math.abs(p.latitude - 33.77) < 0.01, 'location saved and geocoded (from cache)');
  check(s2.slice(0, 3).every(i => p.interests.includes(i)) && p.interests.includes('🧘 Yoga') && p.interests.includes('🎲 Board Games'),
    'interests = chosen + existing ones outside the suggestion set');
  check(JSON.stringify(p.connection_purposes) === '["social","professional"]', 'purposes map to connection_purposes keys');
  check(p.social_preferences.meetPref === 'hybrid', "meet pref 'both' maps to social_preferences.meetPref 'hybrid'");
  check(JSON.stringify(p.deep_dive_answers.professional.industries) === '["tech_software"]' &&
        p.deep_dive_answers.professional.title === 'Designer',
    'industry stored in deep_dive_answers.professional, other Deep Dive answers kept');
  const { rows: [w] } = await pool.query('SELECT meet_pref FROM site_waitlist WHERE user_id = $1', [nina]);
  check(w.meet_pref === 'both', 'site_waitlist.meet_pref filled in when it was null');

  const online = await call(postEssentials, nina, { ...goodBody, place: { placeLabel: 'Brooklyn, NY', metroKey: 'new-york' }, onlineOnly: true, meetPref: 'online' });
  const { rows: [p2] } = await pool.query('SELECT location, social_preferences FROM profiles WHERE user_id = $1', [nina]);
  check(online.status === 200 && p2.location === 'Long Beach, CA' && p2.social_preferences.meetPref === 'online',
    'online-only skips the place check and keeps the existing location');

  // Explore maps to all six purpose keys; a fresh user with no location gets "Online".
  const omar = await seedUser('omar');
  await pool.query(`UPDATE users SET date_of_birth = '2000-01-01' WHERE user_id = $1`, [omar]);
  await call(getJourney, omar);
  await call(putState, omar, { purposes: ['explore'] });
  const o = await call(postEssentials, omar, { fullName: 'Omar', place: null, onlineOnly: true, meetPref: 'in_person', interests: s1.slice(0, 3), industry: null });
  const { rows: [po] } = await pool.query('SELECT location, connection_purposes, social_preferences FROM profiles WHERE user_id = $1', [omar]);
  check(o.status === 200 && po.location === 'Online', 'online-only user with no prior location gets "Online"');
  check(po.connection_purposes.length === 6, "explore maps to all six connection_purposes keys");
  check(po.social_preferences.meetPref === 'inperson', "meet pref 'in_person' maps to 'inperson'");

  // needs_birthday
  const pia = await seedUser('pia');
  await call(getJourney, pia);
  await call(putState, pia, { purposes: ['travel'] });
  const nb = await call(postEssentials, pia, { fullName: 'Pia', place: null, onlineOnly: true, meetPref: 'both', interests: s1.slice(0, 3), industry: null });
  check(nb.status === 409 && nb.data.code === 'needs_birthday', 'missing date_of_birth -> 409 needs_birthday');

  // Preview writes nothing.
  const admin = await seedUser('admin');
  await pool.query(`UPDATE users SET date_of_birth = '1990-01-01' WHERE user_id = $1`, [admin]);
  await call(getJourney, admin, {}, {}, { preview: '1' });
  await call(putState, admin, { purposes: ['friends'] });
  const pv = await call(postEssentials, admin, { fullName: 'Admin', place: null, onlineOnly: true, meetPref: 'both', interests: s1.slice(0, 3), industry: null });
  const { rows: adminProfile } = await pool.query('SELECT 1 FROM profiles WHERE user_id = $1', [admin]);
  check(pv.status === 200 && pv.data.preview === true && adminProfile.length === 0, 'preview journey: essentials validates but writes no profile');
}

// ── Phase 5: identity (Appendix D) ──────────────────────────────────────
{
  const { computeIdentity } = await import('../lib/appOnboardingIdentity.js');
  const { postIdentity, putIdentity } = await import('../controllers/appOnboardingStepsController.js');
  const ans = answer => ({ answer, skipped: false });

  const c1 = computeIdentity({ purposes: ['friends', 'career'] });
  check(c1.primary === 'social_connector' && c1.secondary === 'ambitious_networker',
    'Appendix D case 1: friends + career -> Social Connector / Ambitious Networker');
  const c2 = computeIdentity({ purposes: ['projects'], responses: { P2: ans(['startup']) }, interests: ['🚀 Startups'] });
  check(c2.primary === 'visionary' && c2.secondary === null && c2.scores.visionary === 10,
    'Appendix D case 2: projects + P2 startup + Startups interest -> Visionary, no secondary');
  const c3 = computeIdentity({ purposes: ['friends', 'career', 'travel', 'events'] });
  check(c3.primary === 'multidimensional' && c3.secondary === 'social_connector',
    'Appendix D case 3: four purposes -> Multidimensional / Social Connector (tie-break)');
  const c4 = computeIdentity({ purposes: ['explore'], responses: { S1: ans('new') } });
  check(c4.primary === 'explorer' && c4.secondary === null, 'Appendix D case 4: explore -> Explorer, no secondary');
  const c5 = computeIdentity({ purposes: ['friends', 'career'], responses: { N2: ans(['mentors']) } });
  check(c5.primary === 'ambitious_networker' && c5.scores.ambitious_networker === 7 && c5.secondary === 'social_connector',
    'Appendix D case 5: N2 mentors -> Ambitious Networker (7) over Social Connector (5)');
  const c6 = computeIdentity({ purposes: ['travel'], responses: { T2: ans(['beach']) }, lifeChapter: ['moved'] });
  check(c6.primary === 'adventurer' && c6.secondary === null && c6.scores.social_connector === 1,
    'secondary needs a score of at least 3 (moved gives Social Connector only 1)');
  const c7 = computeIdentity({ purposes: ['friends'], responses: { S1: ans('new') }, lifeChapter: ['business'], hasDraft: true });
  check(c7.scores.social_connector === 6 && c7.scores.visionary === 2 && c7.scores.community_builder === 1,
    'S1 new +1, L1 business +2 visionary, a saved draft +1 community builder');
  const c8 = computeIdentity({ purposes: ['career'], responses: { N2: { answer: ['mentors'], skipped: true } } });
  check(c8.scores.ambitious_networker === 5, 'a skipped answer scores nothing');

  const ivy = await seedUser('ivy');
  await call(getJourney, ivy);
  await call(putState, ivy, { purposes: ['friends', 'career'] });
  await pool.query(`INSERT INTO profiles (user_id, full_name, interests) VALUES ($1, 'Ivy', '["☕ Coffee culture","🎲 Board Games","🧘 Yoga","🎨 Painting"]'::jsonb)`, [ivy]);
  const r1 = await call(postIdentity, ivy);
  const { rows: [j1] } = await pool.query('SELECT identity_primary, identity_secondary, identity_overridden FROM app_onboarding_journeys WHERE user_id = $1', [ivy]);
  check(r1.status === 200 && r1.data.primary === 'social_connector' && j1.identity_secondary === 'ambitious_networker' && j1.identity_overridden === false,
    'POST /identity computes and stores the identity');
  check(r1.data.interests.length === 3 && r1.data.interests[0] === '☕ Coffee culture', 'POST /identity returns up to 3 interests');

  const bad1 = await call(putIdentity, ivy, { primary: 'wizard', secondary: null });
  const bad2 = await call(putIdentity, ivy, { primary: 'adventurer', secondary: 'adventurer' });
  const bad3 = await call(putIdentity, ivy, { primary: 'adventurer', secondary: 'nope' });
  check(bad1.status === 400 && bad2.status === 400 && bad3.status === 400, 'PUT /identity rejects unknown ids and secondary = primary');
  const ok = await call(putIdentity, ivy, { primary: 'adventurer', secondary: null });
  check(ok.status === 200 && ok.data.overridden === true, 'PUT /identity saves the person\'s own choice');
  await call(putState, ivy, { purposes: ['friends', 'career', 'projects'] });
  const r2 = await call(postIdentity, ivy);
  check(r2.data.primary === 'adventurer' && r2.data.secondary === null && r2.data.overridden === true,
    'an overridden identity is never rescored');
  const noJourney = await call(putIdentity, await seedUser('nojourney'), { primary: 'adventurer' });
  check(noJourney.status === 404, 'PUT /identity with no journey -> 404');
}

console.log(`\n${checks} checks passed.`);
