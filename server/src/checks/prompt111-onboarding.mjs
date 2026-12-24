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
  // Prompt 120: B1 (everyone) follows the first story, then the 'fix' screen;
  // career's second question is N1 now that B1 asks the pain point.
  check(one.filter(s => s.screen === 'question').map(s => s.questionId).join(',') === 'N2,B1,N1',
    '1 purpose: first-choice, then B1, then the second question: N2, B1, N1');
  check(!one.some(s => s.questionId === 'U2'), '1 purpose: U2 is never asked (nothing to disambiguate)');
  check(one.filter(countsTowardQuestionBudget).length <= 7, '1-purpose route stays within the 7-question-screen budget');

  const two = buildRoute({ purposes: ['travel', 'career'], primaryPurpose: 'career' });
  check(two.filter(s => s.screen === 'question').map(s => s.questionId).join(',') === 'N2,B1,T1',
    "2 purposes: the primary's first-choice, B1, then the other's first-choice: N2, B1, T1");
  check(two.filter(countsTowardQuestionBudget).length <= 7, '2-purpose route stays within the 7-question-screen budget');

  const six = buildRoute({ purposes: ['friends', 'career', 'travel', 'projects', 'events', 'passions'], primaryPurpose: 'career' });
  const sixQ = six.filter(s => s.screen === 'question').map(s => s.questionId);
  check(sixQ[0] === 'U2', '6 purposes (3+): route opens with U2 to disambiguate the primary');
  check(sixQ[1] === 'N2', "6 purposes: primary's (career) first-choice question is N2, asked right after U2");
  check(sixQ[2] === 'B1', '6 purposes: B1 comes right after the first story');
  check(sixQ[3] === 'T1', '6 purposes: the next purpose after career in canonical order (travel) gets its first-choice question too');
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

  const strip = s => s.replace(/\r\n/g, '\n').replace(/^\/\/.*\n/gm, '').trim();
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

// ── Phase 6: ranking extraction, recommendations, saves, drafts, alerts ──
{
  const hc = await import('../controllers/hivesController.js');
  const { getRecommendations, putSavedHives, postDraft, putAlerts } = await import('../controllers/appOnboardingStepsController.js');
  const { buildHiveDraft, draftInterestWord, areaShortFor, sanitizeReasons } = await import('../lib/appOnboardingDiscover.js');
  const { notifyCommunityAlerts, fireCommunityAlerts } = await import('../lib/communityAlerts.js');
  const { query } = await import('../db/index.js');
  const { scorePurpose, aggregatePeopleFit, blendScores, buildReasons } = await import('../lib/compatibility.js');
  const { readRefineFilters, matchesRefine } = await import('../lib/discoveryFilters.js');
  const { excludeSystemClause } = await import('../lib/systemUser.js');
  const { haversineMiles, formatDistance } = await import('../lib/distance.js');
  const { openRolesClause } = await import('../lib/collab.js');
  const { fits, genderVisibleClause } = await import('../lib/genderPolicy.js');
  const { blockedIdsFor } = await import('../lib/blocks.js');
  const { getPairScore } = await import('../lib/pairScoreCache.js');
  const { withPaidOffers } = await import('../lib/paidOffers.js');

  // Frozen copy of getSuggestions as it was before the §6.1 extraction
  // (commit 60ab712), so the shared ranking can be compared against it.
  async function legacyGetSuggestions(userId, body, reqQuery) {
    const { rows: [profile] } = await query('SELECT * FROM profiles WHERE user_id = $1', [userId]);
    if (!profile) return { hives: [] };
    const { rows: candidates } = await query(
      `SELECT h.*, c.category_name,
              COUNT(hm.user_id) FILTER (WHERE hm.membership_status = 'active' AND ${excludeSystemClause('hm')})::int AS member_count
       FROM hives h
       LEFT JOIN categories   c  ON c.category_id = h.category_id
       LEFT JOIN hive_members hm ON hm.hive_id    = h.hive_id
       WHERE h.discoverable = TRUE AND NOT EXISTS(SELECT 1 FROM hive_monetization pm WHERE pm.hive_id=h.hive_id AND pm.state<>'active') AND h.hive_status = 'active'
         AND ${openRolesClause('h')}
         AND ${genderVisibleClause('h', '$1')}
         AND NOT EXISTS (
           SELECT 1 FROM hive_members
           WHERE hive_id = h.hive_id AND user_id = $1 AND membership_status = 'active'
         )
       GROUP BY h.hive_id, c.category_id, c.category_name
       HAVING (h.max_members IS NULL OR
               COUNT(hm.user_id) FILTER (WHERE hm.membership_status = 'active' AND ${excludeSystemClause('hm')}) < h.max_members)`,
      [userId],
    );
    const origin = profile.latitude != null && profile.longitude != null ? { lat: profile.latitude, lng: profile.longitude } : null;
    const maxMiles = profile.max_distance_miles ?? null;
    const withDistance = candidates.map(hive => {
      const inRange = hive.location_type !== 'online' && hive.latitude != null && hive.longitude != null && origin;
      const rawMiles = inRange ? haversineMiles(origin.lat, origin.lng, hive.latitude, hive.longitude) : null;
      return { ...hive, _raw_miles: rawMiles, distance_miles: formatDistance(rawMiles) };
    });
    const distanceFiltered = (!origin || maxMiles == null) ? withDistance
      : withDistance.filter(hive => hive.location_type === 'online' || (hive._raw_miles != null && hive._raw_miles <= maxMiles));
    const projectAnswers = hc.resolveCollabAnswers('project', profile, body);
    const professionalAnswers = hc.resolveCollabAnswers('professional', profile, body);
    const rolesByHive = await hc.loadRolesByHive(distanceFiltered.map(h => h.hive_id));
    const filters = await readRefineFilters(reqQuery);
    const scored = distanceFiltered.filter(hive => matchesRefine(hive, filters))
      .map(hive => {
        const hiveCategoryKey = hc.CATEGORY_KEY_FOR_NAME[hive.category_name] ?? null;
        const hiveRoles = rolesByHive[hive.hive_id] ?? [];
        const openRoles = hiveRoles.filter(r => r.status === 'open' && r.filled < r.slots);
        const collabAnswers = hiveCategoryKey === 'project' ? projectAnswers : hiveCategoryKey === 'professional' ? professionalAnswers : null;
        const { factors, total, details } = scorePurpose(profile, hive, null, { answers: collabAnswers?.answers, seekerSkills: collabAnswers?.seekerSkills, openRoles });
        return { hive, factors, total, details, hiveCategoryKey, hiveRoles };
      })
      .sort((a, b) => b.total - a.total)
      .slice(0, 15);
    const pool2 = [...scored];
    const picks = [];
    while (picks.length < 3 && pool2.length) picks.push(pool2.splice(Math.floor(Math.random() * pool2.length), 1)[0]);
    const blockedIds = await blockedIdsFor(userId);
    const results = [];
    for (const { hive, hiveCategoryKey, hiveRoles } of picks) {
      const { rows: memberProfiles } = await query(
        `SELECT p.* FROM hive_members hm
         JOIN profiles p ON p.user_id = hm.user_id
         JOIN users u ON u.user_id = hm.user_id AND u.account_status = 'active'
         WHERE hm.hive_id = $1 AND hm.membership_status = 'active' AND hm.user_id != $2
           AND hm.user_id != ALL($3) AND NOT u.is_system`,
        [hive.hive_id, userId, blockedIds],
      );
      const openRoles = hiveRoles.filter(r => r.status === 'open' && r.filled < r.slots);
      const collabAnswers = hiveCategoryKey === 'project' ? projectAnswers : hiveCategoryKey === 'professional' ? professionalAnswers : null;
      const { factors, total, details } = scorePurpose(profile, hive, null, { answers: collabAnswers?.answers, seekerSkills: collabAnswers?.seekerSkills, openRoles, memberProfiles });
      const pairResults = [];
      for (const mp of memberProfiles) {
        const { total: t } = await getPairScore(profile, mp);
        pairResults.push({ user_id: mp.user_id, full_name: mp.full_name, pair_score: t });
      }
      pairResults.sort((a, b) => b.pair_score - a.pair_score);
      const peopleFit = aggregatePeopleFit(pairResults.map(p => p.pair_score));
      const matchScore = blendScores(total, peopleFit);
      const reasons = buildReasons(factors, peopleFit, pairResults, details);
      const collab = hc.buildCollabCardData(hiveCategoryKey, hive, hiveRoles, details);
      results.push({
        hive_id: hive.hive_id, hive_name: hive.hive_name, hive_code: hive.hive_code, category_name: hive.category_name,
        description: hive.description, banner_url: hive.banner_url, logo_url: hive.logo_url, tags: hive.tags,
        member_count: Number(hive.member_count), location: hive.location, location_type: hive.location_type,
        distance_miles: hive.distance_miles, match_score: matchScore, reasons, ...(collab ? { collab } : {}),
        is_seed: hive.is_seed, gender_policy: hive.gender_policy, viewer_fits: fits(hive.gender_policy, profile.gender),
      });
    }
    return { hives: await withPaidOffers(results) };
  }

  // Draft name helper
  check(draftInterestWord('☕ Coffee culture') === 'Coffee' && draftInterestWord('🤖 AI / Machine Learning') === 'AI'
    && draftInterestWord('🎲 Board Games') === 'Board Games' && draftInterestWord('🎤 Hip-Hop / Rap') === 'Hip-Hop',
    'draftInterestWord trims emoji, filler words and the part after " / "');
  const d1 = buildHiveDraft({ purposes: ['friends'], primaryPurpose: 'friends', interests: ['☕ Coffee culture', '🎲 Board Games'], areaShort: 'LA' });
  check(d1.name === 'LA Coffee Club' && d1.categoryKey === 'social' && d1.locationType === 'in-person',
    'draft: friends + Coffee culture in LA -> "LA Coffee Club"');
  check(d1.description === 'Social Groups · Coffee culture, Board Games · weekly meetups around LA' && d1.tags.length === 2,
    'draft description: category · tags · weekly meetups around area');
  check(buildHiveDraft({ purposes: ['career'], interests: ['🤖 AI / Machine Learning'], areaShort: 'OC' }).name === 'OC AI Network',
    'draft: career + AI in OC -> "OC AI Network"');
  check(buildHiveDraft({ purposes: ['travel', 'events'], primaryPurpose: 'events', interests: ['🎤 Hip-Hop / Rap'], areaShort: 'Long Beach' }).name === 'Long Beach Hip-Hop Crew',
    'draft: events primary + Hip-Hop in Long Beach -> "Long Beach Hip-Hop Crew"');
  const d4 = buildHiveDraft({ purposes: ['passions'], interests: ['🎲 Board Games', '🧘 Yoga', '🎨 Painting', '📚 Books'], onlineOnly: true });
  check(d4.name === 'Online Board Games Circle' && d4.description.endsWith('online every week') && d4.tags.length === 3 && d4.locationType === 'online',
    'draft: online-only -> "Online … Circle", "online every week", max 3 tags');
  check(buildHiveDraft({ purposes: ['explore'], interests: ['🍣 Sushi'], areaShort: 'LA' }).name === 'LA Sushi Club', 'draft: explore falls back to a Social Club');
  check(areaShortFor({ placeLabel: 'Irvine, CA', metroKey: 'los-angeles' }) === 'OC'
    && areaShortFor({ placeLabel: 'Long Beach', metroKey: 'los-angeles' }) === 'Long Beach'
    && areaShortFor({ placeLabel: 'Santa Monica, CA', metroKey: 'los-angeles' }) === 'LA',
    'areaShort: OC cities -> OC, Long Beach, otherwise LA');
  check(sanitizeReasons(['Strong interest overlap with this Hive', 'Match score 82', '91% fit', 'Schedule compatibility', 'Great location fit']).join('|')
    === 'Strong interest overlap with this Hive|Schedule compatibility|Great location fit', 'reasons: score-like lines dropped, max 3');

  // Fixture: one owner, Hives around Santa Monica, one in Miami, one online.
  await pool.query('ALTER TABLE hives DISABLE TRIGGER billing_hive_creation_limit');
  const owner = await seedUser('howner');
  await pool.query(`INSERT INTO profiles (user_id, full_name, age) VALUES ($1, 'Hive Owner', 30)`, [owner]);
  const catId = async name => (await pool.query('SELECT category_id FROM categories WHERE category_name = $1', [name])).rows[0].category_id;
  const mkHive = async (name, cat, type, { lat = null, lng = null, metro = null, discoverable = true, tags = [] } = {}) => {
    const { rows: [h] } = await pool.query(
      `INSERT INTO hives (creator_user_id, category_id, hive_name, location, location_type, metro_key, latitude, longitude, discoverable, tags, max_members, cadence)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, 20, 'Weekly') RETURNING hive_id`,
      [owner, await catId(cat), name, type === 'online' ? 'Online' : 'Santa Monica, CA', type, metro, lat, lng, discoverable, JSON.stringify(tags)],
    );
    return h.hive_id;
  };
  const hikers = await mkHive('Sunday Hikers', 'Social Groups', 'in-person', { lat: 34.02, lng: -118.49, metro: 'los-angeles', tags: ['Hiking'] });
  const film = await mkHive('Film Club Online', 'Social Groups', 'online', { tags: ['Film'] });
  const product = await mkHive('Product People', 'Professional Networking', 'in-person', { lat: 34.01, lng: -118.48, metro: 'los-angeles' });
  const trips = await mkHive('Weekend Trips', 'Travel Buddies', 'in-person', { lat: 34.03, lng: -118.47, metro: 'los-angeles' });
  const pasadena = await mkHive('Pasadena Socials', 'Social Groups', 'in-person', { lat: 34.15, lng: -118.14, metro: 'los-angeles' });
  const miami = await mkHive('Miami Socials', 'Social Groups', 'in-person', { lat: 25.79, lng: -80.13, metro: 'miami' });
  const hidden = await mkHive('Hidden Hive', 'Social Groups', 'in-person', { lat: 34.02, lng: -118.49, metro: 'los-angeles', discoverable: false });

  const vera = await seedUser('vera');
  await pool.query(
    `INSERT INTO profiles (user_id, full_name, age, location, latitude, longitude, max_distance_miles, interests, connection_purposes)
     VALUES ($1, 'Vera', 28, 'Santa Monica, CA', 34.0195, -118.4912, 10, '["🥾 Hiking","☕ Coffee culture","🎬 Film"]'::jsonb, '["social"]'::jsonb)`,
    [vera],
  );

  // §6.1 equivalence: same Hive set, same fields, same sample.
  const realRandom = Math.random;
  for (const q of [{}, { location: 'Santa Monica, CA' }]) {
    const seq = [0.9, 0.1, 0.5];
    let i = 0; Math.random = () => seq[i++ % seq.length];
    const fresh = await call(hc.getSuggestions, vera, {}, {}, q);
    i = 0;
    const legacy = await legacyGetSuggestions(vera, {}, q);
    Math.random = realRandom;
    check(fresh.status === 200 && fresh.data.hives.length > 0 && JSON.stringify(fresh.data) === JSON.stringify(legacy),
      `rankHivesForUser: getSuggestions output identical to the pre-extraction code (query ${JSON.stringify(q)})`);
  }

  // Recommendations: friends -> social Hives within 10 miles + online.
  await call(getJourney, vera);
  await call(putState, vera, { purposes: ['friends'] });
  const rec = await call(getRecommendations, vera);
  const ids = rec.data.hives.map(h => h.id);
  check(rec.status === 200 && rec.data.mode === 'partial' && ids.length === 2 && ids.includes(hikers) && ids.includes(film),
    'recommendations: saved radius + category -> 2 Hives, mode partial (Pasadena out of radius, Miami out of area)');
  const recJson = JSON.stringify(rec.data);
  check(!/match_score|purpose_score|people_score|"score"/.test(recJson), 'recommendations JSON carries no score fields');
  check(rec.data.hives.every(h => Array.isArray(h.reasons) && h.reasons.length <= 3 && 'viewer_fits' in h && 'member_count' in h),
    'recommendation cards carry display fields and at most 3 reasons');
  check(rec.data.fallback.widen?.count === 2 && rec.data.fallback.widen.areaNames === 'LA, Orange County and Long Beach',
    'fallback.widen counts in-person social Hives across open metros, ignoring the radius');
  check(rec.data.fallback.online?.count === 1, 'fallback.online counts online Hives in the category');
  check(rec.data.fallback.related?.categoryKey === 'professional' && rec.data.fallback.related.count === 1,
    'fallback.related: the other nearby category with the most Hives (ties in canonical order)');
  check(rec.data.fallback.draft?.name === 'LA Hiking Club' && rec.data.freeHiveLimit === 1, 'fallback.draft generated; free Hive limit from PLAN_LIMITS');
  const rec2 = await call(getRecommendations, vera);
  check(JSON.stringify(rec2.data.hives.map(h => h.id)) === JSON.stringify(ids), 'recommendations are deterministic (no sampling)');
  const { rows: [vj] } = await pool.query('SELECT rec_count FROM app_onboarding_journeys WHERE user_id = $1', [vera]);
  check(vj.rec_count === 2, 'rec_count stored on the journey');
  const widened = await call(getRecommendations, vera, {}, {}, { scope: 'widen' });
  check(widened.data.hives.map(h => h.id).sort().join() === [hikers, pasadena].sort().join(), 'scope=widen: radius ignored, open metros only, no online');
  const onlineScope = await call(getRecommendations, vera, {}, {}, { scope: 'online' });
  check(onlineScope.data.hives.length === 1 && onlineScope.data.hives[0].id === film, 'scope=online: online Hives only');

  const walt = await seedUser('walt');
  await pool.query(`INSERT INTO profiles (user_id, full_name, age, location, latitude, longitude, max_distance_miles, interests)
                    VALUES ($1, 'Walt', 30, 'Santa Monica, CA', 34.0195, -118.4912, 10, '["🎲 Board Games"]'::jsonb)`, [walt]);
  await call(getJourney, walt);
  await call(putState, walt, { purposes: ['passions'] });
  const none = await call(getRecommendations, walt);
  check(none.data.mode === 'none' && none.data.hives.length === 0 && !none.data.fallback.widen && !none.data.fallback.online,
    'mode none: zero-count fallback options are omitted');
  check(none.data.fallback.related?.count >= 1 && none.data.fallback.draft?.name === 'LA Board Games Circle', 'mode none still offers related + draft');
  const xena = await seedUser('xena');
  await call(getJourney, xena);
  check((await call(getRecommendations, xena)).status === 409, 'recommendations need a profile with interests (409)');

  // §6.3 saves
  const sv = await call(putSavedHives, vera, { hiveIds: [hikers, film] });
  const { rows: [vs] } = await pool.query('SELECT saved_hive_ids FROM app_onboarding_journeys WHERE user_id = $1', [vera]);
  check(sv.status === 200 && vs.saved_hive_ids.length === 2, 'saved-hives stores the ids on the journey');
  const tooMany = await call(putSavedHives, vera, { hiveIds: Array.from({ length: 11 }, () => hikers) });
  const hiddenSave = await call(putSavedHives, vera, { hiveIds: [hidden] });
  const badId = await call(putSavedHives, vera, { hiveIds: ['not-a-uuid'] });
  check(tooMany.status === 400 && hiddenSave.status === 400 && badId.status === 400,
    'saved-hives rejects >10, non-discoverable Hives and malformed ids');
  const { rows: noJoin } = await pool.query(`SELECT 1 FROM join_requests WHERE user_id = $1`, [vera]);
  check(noJoin.length === 0, 'saving is not a join request');

  // §6.4 drafts
  const dOk = await call(postDraft, vera, { name: 'Santa Monica Hikers', categoryKey: 'social', description: 'Weekend hikes', tags: ['Hiking'], locationType: 'in-person' });
  const dLong = await call(postDraft, vera, { name: 'x'.repeat(61), categoryKey: 'social', tags: [], locationType: 'in-person' });
  const dCat = await call(postDraft, vera, { name: 'Fine', categoryKey: 'nope', tags: [], locationType: 'in-person' });
  const { rows: [vd] } = await pool.query('SELECT hive_draft FROM app_onboarding_journeys WHERE user_id = $1', [vera]);
  check(dOk.status === 200 && vd.hive_draft.name === 'Santa Monica Hikers' && dLong.status === 400 && dCat.status === 400,
    'draft saved to hive_draft; long names and unknown categories rejected');
  const gj = await call(getJourney, vera);
  check(gj.data.hiveDraft?.name === 'Santa Monica Hikers', 'GET /api/app-onboarding returns hiveDraft for the Create Hive prefill');
  check((await call(getRecommendations, vera)).data.fallback.draft.name === 'Santa Monica Hikers', 'a saved draft replaces the suggested one');

  // §6.5 alerts
  const alertRows = async uid => (await pool.query('SELECT category_key, metro_key, online_ok FROM community_alerts WHERE user_id = $1', [uid])).rows;
  const al = await call(putAlerts, vera, { on: true });
  const va = await alertRows(vera);
  check(al.status === 200 && va.length === 1 && va[0].category_key === 'social' && va[0].metro_key === 'los-angeles',
    'alerts on: one alert per category for the person\'s metro');
  await call(putAlerts, vera, { on: true });
  check((await alertRows(vera)).length === 1, 'alerts on twice does not duplicate');
  await call(putAlerts, vera, { on: false });
  const { rows: [voff] } = await pool.query('SELECT alert_opt_in FROM app_onboarding_journeys WHERE user_id = $1', [vera]);
  check((await alertRows(vera)).length === 0 && voff.alert_opt_in === false, 'alerts off deletes them and clears alert_opt_in');

  // Recipients
  const mkAlert = async (uid, cat, metro, onlineOk = true) => pool.query(
    'INSERT INTO community_alerts (user_id, category_key, metro_key, online_ok) VALUES ($1, $2, $3, $4)', [uid, cat, metro, onlineOk]);
  const amy = await seedUser('amy'), bo = await seedUser('bo'), cy = await seedUser('cy'), di = await seedUser('di'), ed = await seedUser('ed');
  await mkAlert(amy, 'social', 'los-angeles');
  await mkAlert(bo, 'social', 'los-angeles');
  await pool.query('INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1, $2)', [bo, owner]);
  await mkAlert(cy, 'social', 'los-angeles');
  await pool.query(`INSERT INTO community_alerts (user_id, category_key, metro_key, notified_at) VALUES ($1, 'travel', 'los-angeles', NOW() - INTERVAL '2 hours')`, [cy]);
  await mkAlert(di, 'travel', 'los-angeles');
  await mkAlert(ed, 'social', null);
  await mkAlert(owner, 'social', 'los-angeles');
  const fresh1 = await mkHive('Brand New Social', 'Social Groups', 'in-person', { lat: 34.02, lng: -118.49, metro: 'los-angeles' });
  const sent1 = await notifyCommunityAlerts(fresh1);
  const notes = async uid => (await pool.query(`SELECT title, body, link FROM notifications WHERE user_id = $1 AND type = 'community_alert'`, [uid])).rows;
  const amyNotes = await notes(amy);
  check(sent1 === 1 && amyNotes.length === 1 && amyNotes[0].link === `/hive/${fresh1}` && amyNotes[0].body === 'Brand New Social'
    && amyNotes[0].title === 'A new Social Hive just opened near you',
    'alert fires for the same category and metro, with the Hive name and link');
  check((await notes(bo)).length === 0, 'alerts respect blocks with the Hive owner');
  check((await notes(cy)).length === 0, 'alerts respect the 24h cap per person');
  check((await notes(owner)).length === 0 && (await notes(di)).length === 0 && (await notes(ed)).length === 0,
    'owner excluded; other categories and online-only alerts skip an in-person Hive');
  check(await notifyCommunityAlerts(fresh1) === 0 && (await notes(amy)).length === 1, 'an alert fires once (re-running notifies nobody)');
  const fresh2 = await mkHive('Online Socials', 'Social Groups', 'online');
  await notifyCommunityAlerts(fresh2);
  check((await notes(ed)).length === 1 && (await notes(amy)).length === 1, 'online Hive notifies online_ok alerts; amy is inside her 24h cap');

  // Never breaks the caller.
  let threwSync = false;
  try { fireCommunityAlerts(fresh2, () => { throw new Error('boom (expected in this check)'); }); } catch { threwSync = true; }
  fireCommunityAlerts(fresh2, async () => { throw new Error('async boom (expected in this check)'); });
  check(!threwSync, 'fireCommunityAlerts swallows a throwing notifier (logged, never thrown)');
  await pool.query('ALTER TABLE community_alerts RENAME TO community_alerts_moved');
  const created = await call(hc.createHive, owner, { name: 'Alerts Broken Hive', location: 'Santa Monica, CA', meetingType: 'in-person', metroKey: 'los-angeles', category: 'social', cadence: 'Weekly', maxMembers: 10 });
  await new Promise(r => setTimeout(r, 300));
  await pool.query('ALTER TABLE community_alerts_moved RENAME TO community_alerts');
  check(created.status === 201, 'createHive still succeeds when the alert step fails');
}

// ── Phase 7: plan choice, plan limits on the plan route, summary ─────────
{
  const { getPlan } = await import('../routes/billing.js');
  const { PLAN_LIMITS } = await import('../lib/billingPolicy.js');
  const { getSummary } = await import('../controllers/appOnboardingStepsController.js');
  const pam = await seedUser('pam');
  await pool.query(`INSERT INTO profiles (user_id, full_name, location, interests) VALUES ($1, 'Pam Beesly', 'Irvine, CA', '["☕ Coffee culture"]'::jsonb)`, [pam]);
  await call(getJourney, pam);
  await call(putState, pam, { purposes: ['friends'] });
  const ok = await call(putState, pam, { planChoice: 'free' });
  const bad = await call(putState, pam, { planChoice: 'gold' });
  const { rows: [pj] } = await pool.query('SELECT plan_choice FROM app_onboarding_journeys WHERE user_id = $1', [pam]);
  check(ok.status === 200 && ok.data.planChoice === 'free' && bad.status === 400 && pj.plan_choice === 'free',
    "PUT /state records planChoice ('free' | 'plus_checkout') and rejects anything else");
  await call(putState, pam, { currentScreen: 'discover' });
  const { rows: [pj2] } = await pool.query('SELECT plan_choice FROM app_onboarding_journeys WHERE user_id = $1', [pam]);
  check(pj2.plan_choice === 'free', 'a later PUT /state without planChoice keeps it');
  const plan = await getPlan({ userId: pam });
  check(JSON.stringify(plan.planLimits) === JSON.stringify({ free: PLAN_LIMITS.free, plus: PLAN_LIMITS.plus }),
    'GET /api/billing/plan exposes planLimits straight from PLAN_LIMITS (read-only)');
  const sum = await call(getSummary, pam);
  check(sum.status === 200 && sum.data.firstName === 'Pam' && sum.data.areaShort === 'OC' && sum.data.planChoice === 'free'
    && sum.data.interests[0] === '☕ Coffee culture' && Array.isArray(sum.data.savedHives),
    'GET /summary: first name, area short name, plan choice, interests');
}

// ── Phase 9: completion, homepage module ─────────────────────────────────
{
  const { postComplete, getHome, postHomeDismiss } = await import('../controllers/appOnboardingStepsController.js');
  const nia = await seedUser('nia', { excludeFromStats: true }); // tester: v2 on under 'testers'
  await pool.query(`INSERT INTO profiles (user_id, full_name, location, interests) VALUES ($1, 'Nia Long', 'Irvine, CA', '["☕ Coffee culture"]'::jsonb)`, [nia]);
  await call(getJourney, nia);
  await call(putState, nia, { purposes: ['career'] });

  const active = await call(getHome, nia);
  check(active.status === 200 && active.data.show === true && active.data.journey.status === 'active'
    && active.data.journey.minutesLeft >= 1 && active.data.journey.journeyId,
    'GET /home: active journey shows the module with minutes left');

  const first = await call(postComplete, nia);
  const { rows: [j1] } = await pool.query('SELECT status, completed_at, current_screen FROM app_onboarding_journeys WHERE user_id = $1', [nia]);
  await pool.query('SELECT pg_sleep(0.02)');
  const second = await call(postComplete, nia);
  const { rows: [j2] } = await pool.query('SELECT completed_at FROM app_onboarding_journeys WHERE user_id = $1', [nia]);
  check(first.status === 200 && j1.status === 'completed' && j1.current_screen === 'welcome_final'
    && second.status === 200 && String(j1.completed_at) === String(j2.completed_at) && first.data.durationMs >= 0,
    'POST /complete marks the journey completed and is idempotent (completed_at kept)');
  const none = await seedUser('nobody');
  check((await call(postComplete, none)).status === 404, 'POST /complete without a journey is 404');

  const keys = d => Object.fromEntries(d.checklist.map(i => [i.key, i.done]));
  let home = await call(getHome, nia);
  let k = keys(home.data);
  check(home.data.show === true && k.personalize === true && k.photo === false && k.bio === false && k.skills === false
    && k.explore === false && k.join === false && k.introduce === false,
    'checklist after completion: only "personalize" done; skills shown for career');

  await pool.query('ALTER TABLE hives DISABLE TRIGGER billing_hive_creation_limit');
  const owner9 = await seedUser('owner9');
  const { rows: [cat] } = await pool.query(`SELECT category_id FROM categories WHERE category_name = 'Social Groups'`);
  const { rows: [h9] } = await pool.query(
    `INSERT INTO hives (creator_user_id, category_id, hive_name, location, location_type, discoverable, max_members, cadence)
     VALUES ($1, $2, 'Irvine Coffee', 'Irvine, CA', 'in-person', TRUE, 20, 'Weekly') RETURNING hive_id`, [owner9, cat.category_id]);
  await pool.query(`UPDATE app_onboarding_journeys SET saved_hive_ids = $2::jsonb WHERE user_id = $1`, [nia, JSON.stringify([h9.hive_id])]);
  await pool.query(`UPDATE profiles SET profile_photo_url = 'https://x.invalid/p.png', bio = 'Hi', skills = '["Design"]'::jsonb WHERE user_id = $1`, [nia]);
  await pool.query(`INSERT INTO join_requests (hive_id, user_id) VALUES ($1, $2)`, [h9.hive_id, nia]);
  await pool.query(`INSERT INTO hive_posts (hive_id, author_user_id, post_type, headline, body, visibility) VALUES (NULL, $1, 'update', '', 'Hello', 'personal')`, [nia]);
  home = await call(getHome, nia);
  k = keys(home.data);
  check(k.photo && k.bio && k.skills && k.explore && k.introduce && k.join === false,
    'checklist flips from real data: photo, bio, skills, a pending request, a post');
  check(home.data.savedHives.length === 1 && home.data.savedHives[0].joinState === 'requested'
    && home.data.savedHives[0].name === 'Irvine Coffee' && !('total' in home.data.savedHives[0]),
    'saved Hives carry display fields and the pending join state');

  await pool.query(`UPDATE join_requests SET status = 'accepted' WHERE user_id = $1`, [nia]);
  await pool.query(`INSERT INTO hive_members (hive_id, user_id, role) VALUES ($1, $2, 'member')`, [h9.hive_id, nia]);
  home = await call(getHome, nia);
  check(home.data.show === false, 'all items done after completion -> module hidden');
  await pool.query(`DELETE FROM hive_members WHERE user_id = $1`, [nia]);
  home = await call(getHome, nia);
  check(home.data.show === true && keys(home.data).join === false, 'checklist is recomputed each load, never stored');

  await pool.query(`UPDATE app_onboarding_journeys SET completed_at = NOW() - INTERVAL '31 days' WHERE user_id = $1`, [nia]);
  check((await call(getHome, nia)).data.show === false, 'completed more than 30 days ago -> hidden');
  await pool.query(`UPDATE app_onboarding_journeys SET completed_at = NOW() WHERE user_id = $1`, [nia]);
  const dis = await call(postHomeDismiss, nia);
  check(dis.status === 200 && (await call(getHome, nia)).data.show === false, 'POST /home/dismiss hides the module');

  const plain = await seedUser('plain9');
  await call(getJourney, plain);
  check((await call(getHome, plain)).data.show === false, 'GET /home: v2 off for a normal account under "testers" -> hidden');
}

// ── Phase 10: founder-dashboard switch (site admin only) ─────────────────
{
  const { requireSiteAdmin } = await import('../lib/siteAdmin.js');
  const { getOnboardingAdmin, putOnboardingSettings } = await import('../controllers/adminOnboardingController.js');
  const { getSetting } = await import('../lib/siteWaitlist.js');
  const { rows: [adm] } = await pool.query(
    `INSERT INTO users (email, password_hash, access_status) VALUES ('admin@p111.invalid', NULL, 'active')
     ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email RETURNING user_id`);
  const joe = await seedUser('joe10');
  const tester = await seedUser('tester10', { excludeFromStats: true });
  async function guarded(handler, userId, body = {}) {
    let status = 200, data, passed = false;
    const res = { status(n) { status = n; return this; }, json(v) { data = v; return this; } };
    const req = { userId, body, params: {}, query: {} };
    await requireSiteAdmin(req, res, () => { passed = true; });
    if (passed) await handler(req, res);
    return { status, data };
  }
  check((await guarded(getOnboardingAdmin, joe)).status === 404 && (await guarded(getOnboardingAdmin, tester)).status === 404,
    'GET /api/admin/onboarding: 404 for a normal account and for a non-admin tester');
  check((await guarded(putOnboardingSettings, joe, { mode: 'everyone' })).status === 404 && (await getSetting('app_onboarding_v2')) === 'testers',
    'PUT /api/admin/onboarding/settings: 404 for non-admins and the setting is unchanged');
  const got = await guarded(getOnboardingAdmin, adm.user_id);
  check(got.status === 200 && got.data.mode === 'testers' && got.data.envOverride === false, 'site admin reads the switch');
  const bad = await guarded(putOnboardingSettings, adm.user_id, { mode: 'all' });
  const ok = await guarded(putOnboardingSettings, adm.user_id, { mode: 'everyone' });
  check(bad.status === 400 && ok.status === 200 && ok.data.mode === 'everyone' && (await getSetting('app_onboarding_v2')) === 'everyone',
    'site admin flips the switch; an unknown mode is rejected');
  check(await appOnboardingV2For({ email: 'joe10@p111.invalid', excludeFromStats: false }) === true, '"everyone" turns v2 on for a normal account');
  await guarded(putOnboardingSettings, adm.user_id, { mode: 'testers' });
  check(await appOnboardingV2For({ email: 'joe10@p111.invalid', excludeFromStats: false }) === false, 'back to "testers" turns it off again');
}

console.log(`\n${checks} checks passed.`);
