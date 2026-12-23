// node --import ./src/checks/prompt71b-isolated.mjs src/checks/prompt119-card.mjs
//
// Prompt 119: GET /api/app-onboarding/card. The card is built from the
// person's own answers; pain-point answers never reach it; the life-chapter
// answer only reaches the onboarding paragraph, never the profile; no
// identity means no card. Isolated PGlite fixture only; no production access.
import assert from 'node:assert/strict';

process.env.JWT_SECRET = 'prompt119-fixture-secret-not-for-deployment';
process.env.SITE_ADMIN_EMAILS = 'admin@p119.invalid';
process.env.CLIENT_URL = 'https://truehive.app';

assert.equal(process.env.P71B_ISOLATED, '1', 'Run using the isolated preload; production writes are forbidden.');
const log = console.log;
console.log = (...args) => { if (!String(args[0]).startsWith('[db]')) log(...args); };
let checks = 0;
function check(ok, name) { assert.ok(ok, name); checks++; log(`PASS ${name}`); }

const { pool } = await import('../db/index.js');
const { setSetting } = await import('../lib/siteWaitlist.js');
const { getJourney, putState, putAnswer } = await import('../controllers/appOnboardingController.js');
const { postEssentials, postIdentity, putIdentity, getCard } = await import('../controllers/appOnboardingStepsController.js');
const { suggestInterests } = await import('../lib/appOnboardingEssentials.js');
const { buildCard, buildParagraph } = await import('../lib/identityCard.js');

async function call(handler, userId, body = {}, params = {}, query = {}) {
  let status = 200, data;
  const res = { status(n) { status = n; return this; }, json(value) { data = value; return this; } };
  await handler({ userId, body, params, query }, res);
  return { status, data };
}
async function seedUser(name) {
  const { rows: [u] } = await pool.query(
    `INSERT INTO users (email, password_hash, access_status, date_of_birth) VALUES ($1, NULL, 'active', '1994-04-04') RETURNING user_id`,
    [`${name}@p119.invalid`],
  );
  return u.user_id;
}

await pool.query(`INSERT INTO metros (metro_key, name, state_codes, rank) VALUES ('los-angeles', 'Los Angeles', '{CA}', 1) ON CONFLICT DO NOTHING`);
await setSetting('open_metros', ['los-angeles']);

// ── No identity yet: no card, and nothing is created ───────────────────
{
  const nia = await seedUser('nia');
  const none = await call(getCard, nia);
  check(none.status === 200 && none.data.card === null, 'no journey: GET /card answers { card: null }');
  const { rows } = await pool.query('SELECT 1 FROM app_onboarding_journeys WHERE user_id = $1', [nia]);
  check(rows.length === 0, 'GET /card never creates a journey');
  await call(getJourney, nia);
  await call(putState, nia, { purposes: ['friends'] });
  const still = await call(getCard, nia);
  check(still.data.card === null, 'a journey with no revealed identity still has no card');
}

// ── A full journey: the card comes from the answers ────────────────────
const sam = await seedUser('sam');
await call(getJourney, sam);
await call(putState, sam, { purposes: ['friends', 'career', 'travel', 'projects', 'events', 'passions'], currentScreen: 'life_chapter', stepIndex: 2 });
// Six purposes with career first ask U2, N2 and T1 (buildRoute). L1 is on
// screen 03. Pain-point rows are written straight into the table, as if left
// from an earlier route: they must still never reach the card.
const answers = { L1: ['graduated'], U2: 'career', N2: ['mentors', 'ambitious'], T1: 'many' };
for (const [qid, answer] of Object.entries(answers)) {
  const r = await call(putAnswer, sam, { answer }, { questionId: qid });
  assert.equal(r.status, 200, `answer ${qid} saved (${JSON.stringify(r.data)})`);
}
for (const [qid, answer] of Object.entries({ S3: 'starting', N3: 'meaningful', T3: 'budgets', E3: ['limits'] })) {
  await pool.query(
    `INSERT INTO app_onboarding_responses (user_id, question_id, answer, skipped) VALUES ($1, $2, $3::jsonb, FALSE)
     ON CONFLICT (user_id, question_id) DO UPDATE SET answer = EXCLUDED.answer`,
    [sam, qid, JSON.stringify(answer)],
  );
}
const picks = suggestInterests(['passions']).slice(0, 3);
const ess = await call(postEssentials, sam, { fullName: 'Sam Okafor', place: null, onlineOnly: true, meetPref: 'in_person', interests: picks, industry: 'technology' });
if (ess.status !== 200) {
  // Industry keys come from collabVocabulary; retry with the first one if 'technology' is not a key.
  const { PRO_INDUSTRIES } = await import('../lib/collabVocabulary.js');
  const retry = await call(postEssentials, sam, { fullName: 'Sam Okafor', place: null, onlineOnly: true, meetPref: 'in_person', interests: picks, industry: PRO_INDUSTRIES[0].key });
  assert.equal(retry.status, 200, `essentials saved (${JSON.stringify(retry.data)})`);
}
const id = await call(postIdentity, sam);
check(id.status === 200 && id.data.primary === 'multidimensional', 'six purposes reveal The Multidimensional');

const onb = await call(getCard, sam, {}, {}, { context: 'onboarding' });
const card = onb.data.card;
check(onb.status === 200 && card && card.numeral === 'IX' && card.number === 9, 'the card is No. IX for The Multidimensional');
check(card.firstName === 'Sam', 'the front uses the first name only');
check(card.art === '/onboarding/cards/multidimensional.jpg', 'the back points at the type’s art');
const row = key => card.rows.find(r => r.key === key);
check(row('lookingFor')?.items[0] === 'Mentors' && row('lookingFor').items.includes('Ambitious people'), 'Looking for leads with the career picks, because career comes first');
check(row('upFor')?.items.join('|') === 'Live events|New adventures|Shared passions', 'Up for falls back to the purposes when E2 and T2 were never asked');
check(row('meets')?.items[0] === 'In person', 'Meets comes from screen 07');
check(row('into')?.items.length === 3, 'Into lists the three interests picked on 07');
check(card.area === null, 'online-only members have no area on the card');
check(card.sides.length === 6 && card.sides.some(s => s.top) && card.sides.every(s => s.value > 0 && s.value <= 1), 'six sides are scaled to the strongest');
check(card.qr && card.qr.size >= 21 && card.qr.bits.length === card.qr.size * card.qr.size, 'the invite QR is a full module grid');
check(/^https:\/\/truehive\.app\/join\//.test(card.inviteLink), 'the QR points at the person’s own invite link');

const p = card.paragraph;
check(p.startsWith('You picked all six parts of TrueHive, and right now your career comes first.'), 'the paragraph opens with the purposes and the U2 answer');
check(p.includes('You’ve just graduated'), 'onboarding: the life-chapter answer reaches the paragraph');
check(p.includes('find mentors and meet ambitious people'), 'the career answer is described');
check(p.includes('You’d rather meet people in person.'), 'the meeting preference is described');
check(p.includes('You’ve put off trips because nobody could come.'), 'the travel answer (T1) is described');
check(!p.includes('—'), 'no dashes in the paragraph');

// Private pain points never appear anywhere on the card.
const everything = JSON.stringify(card).toLowerCase();
for (const phrase of ['starting conversations', 'meaningful relationships', 'budget', 'time or budget']) {
  check(!everything.includes(phrase), `pain point "${phrase}" never reaches the card`);
}

const prof = await call(getCard, sam);
check(prof.status === 200 && !prof.data.card.paragraph.includes('graduated'), 'profile: the life-chapter answer never reaches the paragraph');
check(!JSON.stringify(prof.data.card).includes('graduated'), 'profile: the life-chapter answer appears nowhere on the card');

// A person's own pick replaces the computed type on the card.
await call(putIdentity, sam, { primary: 'adventurer', secondary: null });
const changed = await call(getCard, sam);
check(changed.data.card.primary === 'adventurer' && changed.data.card.numeral === 'III' && changed.data.card.secondary === null, '"Change it" changes the card');

// ── Pure builder edge cases ────────────────────────────────────────────
{
  const r = { E2: { answer: ['sports', 'concerts'] }, T2: { answer: ['cities'] } };
  const c = buildCard({ identity: { primary: 'experience_seeker' }, purposes: ['events', 'travel'], responses: r, interests: [], scores: {} });
  check(c.rows.find(x => x.key === 'upFor').items.join('|') === 'Sports nights|Concerts|New cities', 'Up for uses the events and travel picks when they exist');
}
check(buildCard({ identity: { primary: 'nope' } }) === null, 'an unknown identity builds no card');
const explorer = buildCard({ identity: { primary: 'explorer' }, purposes: ['explore'], responses: {}, interests: [], scores: {} });
check(explorer.sides.length === 0 && explorer.rows[0].items[0] === 'Room to explore', 'explorers get no six sides and a gentle Looking for');
check(buildParagraph({ purposes: [] }) === 'You’re here to explore, and that’s a fine place to start.', 'an empty journey still reads as a sentence');
check(buildParagraph({ purposes: ['friends'], responses: { L1: { answer: ['moved'] } } }).includes('moved') === false, 'L1 stays out unless asked for');

await pool.end?.();
log(`\n${checks} checks passed.`);
