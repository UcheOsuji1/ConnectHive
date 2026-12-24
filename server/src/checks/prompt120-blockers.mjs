// node --import ./src/checks/prompt71b-isolated.mjs src/checks/prompt120-blockers.mjs
//
// Prompt 120: "What usually gets in the way?" (B1) for everyone, the 'fix'
// screen after it, and where the answer goes: one line in the screen 08
// paragraph (onboarding only), screen 09's order and reasons, a homepage tip
// and per-option counts on the founder dashboard. B1 is private: it never
// reaches the card front, the profile card, a share, or anyone else.
// Isolated PGlite fixture only; no production access.
import assert from 'node:assert/strict';

process.env.JWT_SECRET = 'prompt120-fixture-secret-not-for-deployment';
process.env.SITE_ADMIN_EMAILS = 'admin@p120.invalid';
process.env.CLIENT_URL = 'https://truehive.app';
process.env.APP_ONBOARDING_V2 = 'true';

assert.equal(process.env.P71B_ISOLATED, '1', 'Run using the isolated preload; production writes are forbidden.');
const log = console.log;
console.log = (...args) => { if (!String(args[0]).startsWith('[db]')) log(...args); };
let checks = 0;
function check(ok, name) { assert.ok(ok, name); checks++; log(`PASS ${name}`); }

const { pool } = await import('../db/index.js');
const { setSetting } = await import('../lib/siteWaitlist.js');
const { QUESTIONS, ROUTED_QUESTION_IDS, CANONICAL_PURPOSE_ORDER, validateAnswer, isKnownScreen } = await import('../lib/appOnboarding.js');
const { buildRoute, countsTowardQuestionBudget } = await import('../lib/appOnboardingRoute.js');
const clientRoute = await import('../../../client/src/pages/onboarding/route.js');
const { getJourney, putState, putAnswer } = await import('../controllers/appOnboardingController.js');
const { postEssentials, postIdentity, getCard, getRecommendations, getHome } = await import('../controllers/appOnboardingStepsController.js');
const { suggestInterests } = await import('../lib/appOnboardingEssentials.js');
const { buildParagraph } = await import('../lib/identityCard.js');
const { blockerFit, loadBlockerSignals, blockersFrom, paragraphLine, homeTip } = await import('../lib/blockers.js');
const { computeOnboardingStats } = await import('../lib/onboardingStats.js');

async function call(handler, userId, body = {}, params = {}, query = {}) {
  let status = 200, data;
  const res = { status(n) { status = n; return this; }, json(value) { data = value; return this; } };
  await handler({ userId, body, params, query }, res);
  return { status, data };
}
async function seedUser(name) {
  const { rows: [u] } = await pool.query(
    `INSERT INTO users (email, password_hash, access_status, date_of_birth) VALUES ($1, NULL, 'active', '1994-04-04') RETURNING user_id`,
    [`${name}@p120.invalid`],
  );
  return u.user_id;
}

await pool.query(`INSERT INTO metros (metro_key, name, state_codes, rank) VALUES ('los-angeles', 'Los Angeles', '{CA}', 1) ON CONFLICT DO NOTHING`);
await setSetting('open_metros', ['los-angeles']);

// ── The route: every purpose set asks B1 right after the first story ───
{
  check(isKnownScreen('fix'), "'fix' is a known screen");
  check(ROUTED_QUESTION_IDS.has('B1') && !ROUTED_QUESTION_IDS.has('S3') && !ROUTED_QUESTION_IDS.has('N3'),
    'B1 is routed; S3 and N3 are no longer routed (B1 asks the pain point now)');
  const sets = [['explore']];
  for (let mask = 1; mask < 64; mask++) sets.push(CANONICAL_PURPOSE_ORDER.filter((_, i) => mask & (1 << i)));
  let allHave = true, allAfterStory = true, allBudget = true, allMirror = true, allRouted = true, maxQ = 0;
  for (const purposes of sets) {
    for (const primary of purposes.includes('explore') ? [null] : purposes) {
      const route = buildRoute({ purposes, primaryPurpose: primary });
      const i = route.findIndex(s => s.questionId === 'B1');
      if (i < 0 || route.filter(s => s.questionId === 'B1').length !== 1) allHave = false;
      const firstStory = route.findIndex(s => s.screen === 'story');
      if (i !== firstStory + 1 || route[i + 1]?.screen !== 'fix') allAfterStory = false;
      const q = route.filter(countsTowardQuestionBudget).length;
      maxQ = Math.max(maxQ, q);
      if (q > 7) allBudget = false;
      if (JSON.stringify(route) !== JSON.stringify(clientRoute.buildRoute({ purposes, primaryPurpose: primary }))) allMirror = false;
      for (const s of route) if (s.screen === 'question' && !ROUTED_QUESTION_IDS.has(s.questionId)) allRouted = false;
    }
  }
  check(allHave, `all ${sets.length} purpose sets (every primary) ask B1 exactly once`);
  check(allAfterStory, "B1 always comes right after the first story, and 'fix' right after B1");
  check(allBudget, `every route stays within 7 question screens (the most is ${maxQ})`);
  check(allMirror, 'the client route mirror builds exactly the same route for every set');
  check(allRouted, 'every question a route asks is a routed id');
  const friends = buildRoute({ purposes: ['friends'], primaryPurpose: 'friends' }).filter(s => s.screen === 'question').map(s => s.questionId);
  check(friends.join(',') === 'S1,B1,S2', 'Friends alone: S1, B1, S2 (S3 no longer asked)');
}

// ── Validation: two picks at most, "Nothing really" alone, industry needs career ──
{
  const f = { purposes: ['friends'] };
  check(validateAnswer('B1', ['like', 'time'], f) === null, 'two picks are accepted');
  check(typeof validateAnswer('B1', ['like', 'time', 'flake'], f) === 'string', 'three picks are rejected');
  check(typeof validateAnswer('B1', ['none', 'like'], f) === 'string', '"Nothing really" cannot be combined');
  check(validateAnswer('B1', ['none'], f) === null, '"Nothing really" alone is accepted');
  check(typeof validateAnswer('B1', ['like', 'like'], f) === 'string', 'the same option twice is rejected');
  check(typeof validateAnswer('B1', ['industry'], f) === 'string', 'industry is rejected without the career purpose');
  check(validateAnswer('B1', ['industry'], { purposes: ['friends', 'career'] }) === null, 'industry is accepted with career');
  check(QUESTIONS.B1.private === true, 'B1 is marked private');
}

// ── The API: answers saved through the real route ──────────────────────
const ada = await seedUser('ada');
await call(getJourney, ada);
await call(putState, ada, { purposes: ['friends'], currentScreen: 'life_chapter', stepIndex: 2 });
{
  const bad = await call(putAnswer, ada, { answer: ['industry'] }, { questionId: 'B1' });
  check(bad.status === 400, 'PUT B1 industry for a friends-only member: 400');
  const three = await call(putAnswer, ada, { answer: ['like', 'time', 'where'] }, { questionId: 'B1' });
  check(three.status === 400, 'PUT B1 with three picks: 400');
  const ok = await call(putAnswer, ada, { answer: ['starting', 'time'] }, { questionId: 'B1' });
  check(ok.status === 200, 'PUT B1 with two picks: 200');
  const s3 = await call(putAnswer, ada, { answer: 'starting' }, { questionId: 'S3' });
  check(s3.status === 400, 'S3 is no longer in a friends route');
}

// A journey still on a route stored before this change keeps it: no step
// moves under someone mid-flow.
{
  const old = await seedUser('old');
  await call(getJourney, old);
  await call(putState, old, { purposes: ['friends'] });
  const legacy = [{ screen: 'welcome' }, { screen: 'purpose' }, { screen: 'life_chapter' },
    { screen: 'question', questionId: 'S1' }, { screen: 'story', slot: 'primary' }, { screen: 'question', questionId: 'S3' },
    { screen: 'demo' }, { screen: 'essentials' }, { screen: 'universe' }, { screen: 'discover' }, { screen: 'membership' },
    { screen: 'share' }, { screen: 'welcome_final' }];
  await pool.query('UPDATE app_onboarding_journeys SET route = $2::jsonb, step_index = 4 WHERE user_id = $1', [old, JSON.stringify(legacy)]);
  const moved = await call(putState, old, { currentScreen: 'question', stepIndex: 5 });
  // jsonb reorders object keys, so compare step by step.
  const same = (x, y) => x.length === y.length && x.every((s, i) => s.screen === y[i].screen && s.questionId === y[i].questionId && s.slot === y[i].slot);
  check(moved.status === 200 && same(moved.data.route, legacy), 'an in-flight journey keeps its stored route');
  const s3 = await call(putAnswer, old, { answer: 'time' }, { questionId: 'S3' });
  check(s3.status === 200, 'and can still answer the S3 its stored route asks');
}

// ── Screen 08: one line in the onboarding paragraph, nowhere else ──────
await call(putAnswer, ada, { answer: 'new' }, { questionId: 'S1' });
await call(putAnswer, ada, { answer: ['graduated'] }, { questionId: 'L1' });
{
  const picks = suggestInterests(['friends']).slice(0, 3);
  const ess = await call(postEssentials, ada, { fullName: 'Ada Lovelace', place: null, onlineOnly: true, meetPref: 'in_person', interests: picks });
  assert.equal(ess.status, 200, `essentials saved (${JSON.stringify(ess.data)})`);
  const id = await call(postIdentity, ada);
  assert.equal(id.status, 200);

  const line = 'You said starting the conversation is the hard part';
  const onb = await call(getCard, ada, {}, {}, { context: 'onboarding' });
  check(onb.data.card.paragraph.includes(line), 'onboarding: the paragraph says the first pick back');
  check(!onb.data.card.paragraph.includes('finding time'), 'only the first pick is said back');
  check(!onb.data.card.paragraph.includes('—'), 'no dashes in the paragraph');
  const front = JSON.stringify({ ...onb.data.card, paragraph: undefined }).toLowerCase();
  check(!front.includes('conversation') && !front.includes('hard part'), 'onboarding: nothing about B1 on the front, rows or any other field');

  const prof = await call(getCard, ada);
  const profJson = JSON.stringify(prof.data.card).toLowerCase();
  const leaks = j => j.includes('hard part') || j.includes('starting the conversation') || j.includes('finding time');
  check(prof.status === 200 && !leaks(profJson), 'profile and share: B1 appears nowhere on the card');

  // Prove the detector above catches a leak: the same paragraph built with
  // the private line switched on is flagged.
  const forced = buildParagraph({ purposes: ['friends'], responses: { B1: { answer: ['starting'], skipped: false } }, includeBlocker: true });
  check(leaks(forced.toLowerCase()), 'the leak detector flags the line when it is switched on (proof the check can fail)');

  check(paragraphLine({ B1: { answer: ['none'], skipped: false } }) === null, '"Nothing really" adds no line');
  check(paragraphLine({ B1: { answer: null, skipped: true } }) === null, 'a skip adds no line');
  check(blockersFrom({ B1: { answer: ['nearby', 'like'], skipped: false } }).join(',') === 'nearby,like', 'picks keep their order');
}

// ── Screen 09: order and reasons from real Hive data ───────────────────
{
  await pool.query('ALTER TABLE hives DISABLE TRIGGER billing_hive_creation_limit');
  const owner = await seedUser('howner');
  await pool.query(`INSERT INTO profiles (user_id, full_name, age) VALUES ($1, 'Hive Owner', 30)`, [owner]);
  const { rows: [cat] } = await pool.query(`SELECT category_id FROM categories WHERE category_name = 'Social Groups'`);
  const mk = async (name, lat, lng) => (await pool.query(
    `INSERT INTO hives (creator_user_id, category_id, hive_name, location, location_type, metro_key, latitude, longitude, discoverable, tags, max_members, cadence)
     VALUES ($1, $2, $3, 'Santa Monica, CA', 'in-person', 'los-angeles', $4, $5, TRUE, '["Hiking"]'::jsonb, 20, 'Weekly') RETURNING hive_id`,
    [owner, cat.category_id, name, lat, lng],
  )).rows[0].hive_id;
  const a = await mk('Twin A', 34.02, -118.49);
  const b = await mk('Twin B', 34.02, -118.49);
  const [first, second] = [a, b].sort();

  const ben = await seedUser('ben');
  await pool.query(
    `INSERT INTO profiles (user_id, full_name, age, location, latitude, longitude, max_distance_miles, interests, connection_purposes)
     VALUES ($1, 'Ben', 29, 'Santa Monica, CA', 34.0195, -118.4912, 10, '["🥾 Hiking","☕ Coffee culture"]'::jsonb, '["social"]'::jsonb)`,
    [ben],
  );
  await call(getJourney, ben);
  await call(putState, ben, { purposes: ['friends'] });

  const before = await call(getRecommendations, ben);
  const ids0 = before.data.hives.map(h => h.id);
  check(ids0[0] === first, 'no B1 answer: identical Hives fall back to the stable id order');

  // A plan coming up, on the Hive that sorts second.
  await pool.query(
    `INSERT INTO hive_posts (hive_id, author_user_id, post_type, headline, body, event_at, event_location)
     VALUES ($1, $2, 'event', 'Saturday hike', '', NOW() + INTERVAL '3 days', 'Temescal Canyon')`,
    [second, owner],
  );
  await call(putAnswer, ben, { answer: ['starting'] }, { questionId: 'B1' });
  const after = await call(getRecommendations, ben);
  check(after.data.hives[0].id === second, 'B1 "starting": the Hive with a plan coming up moves first');
  check(after.data.hives[0].reasons[0] === 'Has a plan coming up you can say yes to', 'and says why, first, in plain words');
  check(!after.data.hives.find(h => h.id === first).reasons.some(r => /plan coming up/.test(r)), 'the Hive with no plan gets no plan reason');

  await call(putAnswer, ben, { answer: ['like'] }, { questionId: 'B1' });
  const liked = await call(getRecommendations, ben);
  check(liked.data.hives.every(h => h.reasons[0] === 'You both love Hiking'), 'B1 "like": the shared interest is named, from the Hive’s real tags');

  await call(putAnswer, ben, { answer: ['nearby'] }, { questionId: 'B1' });
  const near = await call(getRecommendations, ben);
  check(near.data.hives.every(h => /^Meets (less than a mile|[\d.]+ miles?) from you$/.test(h.reasons[0])), 'B1 "nearby": the distance is the first reason');

  const all = JSON.stringify([after.data, liked.data, near.data]).toLowerCase();
  check(!/you said|hard part|b1|get in the way|nearby/.test(all.replace(/"meets[^"]*"/g, '')), 'screen 09 never states the answer itself');

  // Signals are real data only: a cancelled or past plan doesn't count.
  await pool.query(`UPDATE hive_posts SET cancelled_at = NOW() WHERE hive_id = $1`, [second]);
  const sig = await loadBlockerSignals([first, second], ['starting']);
  check(!sig.plans.has(second), 'a cancelled plan is not a plan coming up');
  const fit = blockerFit({ hive: { hive_id: first, location_type: 'online', tags: [] }, factors: {} }, ['starting', 'nearby'], sig, {});
  check(fit.bonus === 0 && fit.reason === null, 'no data, no nudge and no reason');
}

// ── Homepage: a first-week tip once onboarding is done ─────────────────
{
  const active = await call(getHome, ada);
  check(active.data.show === true && active.data.tip == null, 'still onboarding: no tip yet');
  await pool.query(`UPDATE app_onboarding_journeys SET status = 'completed', completed_at = NOW() WHERE user_id = $1`, [ada]);
  const done = await call(getHome, ada);
  check(done.data.tip?.blocker === 'starting' && /I’m in/.test(done.data.tip.text), 'completed: the tip is for the first pick');
  check(!/—/.test(done.data.tip.text), 'no dashes in the tip');
  check(homeTip({ B1: { answer: ['none'], skipped: false } }) === null, '"Nothing really": no tip');
}

// ── Founder dashboard: counts only, fewer than 5 hidden ────────────────
{
  for (let i = 0; i < 5; i++) {
    const u = await seedUser(`stat${i}`);
    await pool.query(`INSERT INTO app_onboarding_journeys (user_id, purposes) VALUES ($1, '["friends"]'::jsonb)`, [u]);
    await pool.query(`INSERT INTO app_onboarding_responses (user_id, question_id, answer, skipped) VALUES ($1, 'B1', '["time"]'::jsonb, FALSE)`, [u]);
  }
  const st = await computeOnboardingStats();
  const row = id => st.blockers.find(x => x.id === id);
  check(row('time').count === 6, '"Finding time" is counted across members (5 here plus Ada)');
  check(row('starting').count === null, 'an option picked by fewer than 5 shows as fewer than 5');
  check(st.blockers.every(x => Object.keys(x).sort().join(',') === 'count,id,label'), 'only id, label and a count leave the stats: no member ids');
}

log(`\n${checks} checks passed.`);
await pool.end?.();
