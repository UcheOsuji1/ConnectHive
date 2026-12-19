// node src/checks/prompt111-stories.mjs
//
// Pure-function check for selectStory (Prompt 111 Phase 2) — no browser, no
// server, no PGlite: stories.js and its onboardingData.js dependency are
// plain ESM with no DOM/React import, so Node runs them directly.
import assert from 'node:assert/strict';
import { selectStory, STORIES } from '../pages/onboarding/stories.js';
import { planCopy, annualSavings, DEFAULT_PLAN_LIMITS } from '../lib/planCopy.js';
import { interestLabel } from '../pages/onboarding/labels.js';

let checks = 0;
function check(ok, name) { assert.ok(ok, name); checks++; console.log(`PASS ${name}`); }

function responsesFor(questionId, answer) { return { [questionId]: { answer, skipped: false } }; }

// ── primary slot: trigger match per category ────────────────────────────
check(selectStory({ slot: 'primary', primaryPurpose: 'friends', responses: responsesFor('S1', 'some') }).id === 'social.circles',
  'friends S1=some -> social.circles');
check(selectStory({ slot: 'primary', primaryPurpose: 'friends', responses: responsesFor('S1', 'few') }).id === 'social.circles',
  'friends S1=few -> social.circles');
check(selectStory({ slot: 'primary', primaryPurpose: 'friends', responses: responsesFor('S1', 'most') }).id === 'social.hangout',
  'friends S1=most -> social.hangout');
check(selectStory({ slot: 'primary', primaryPurpose: 'friends', responses: responsesFor('S1', 'new') }).id === 'social.begin',
  'friends S1=new -> social.begin');
check(selectStory({ slot: 'primary', primaryPurpose: 'friends', responses: {} }).id === 'social.begin',
  'friends with S1 skipped -> the friends default (social.begin)');

check(selectStory({ slot: 'primary', primaryPurpose: 'travel', responses: responsesFor('T1', 'many') }).id === 'travel.bucket',
  'travel T1=many -> travel.bucket');
check(selectStory({ slot: 'primary', primaryPurpose: 'travel', responses: responsesFor('T1', 'solo') }).id === 'travel.solo',
  'travel T1=solo -> travel.solo (also the travel default)');
check(selectStory({ slot: 'primary', primaryPurpose: 'travel', responses: {} }).id === 'travel.solo',
  'travel with T1 skipped -> the travel default (travel.solo)');

check(selectStory({ slot: 'primary', primaryPurpose: 'projects', responses: responsesFor('P1', 'not_yet') }).id === 'projects.who',
  'projects P1=not_yet -> projects.who');
check(selectStory({ slot: 'primary', primaryPurpose: 'projects', responses: responsesFor('P1', 'now') }).id === 'projects.teammates',
  'projects P1=now -> projects.teammates (also the projects default)');

check(selectStory({ slot: 'primary', primaryPurpose: 'events', responses: responsesFor('E1', 'many') }).id === 'events.tour',
  'events E1=many -> events.tour');
check(selectStory({ slot: 'primary', primaryPurpose: 'events', responses: responsesFor('E1', 'never') }).id === 'events.together',
  'events E1=never -> events.together (also the events default)');

check(selectStory({ slot: 'primary', primaryPurpose: 'passions', responses: responsesFor('X1', 'happy') }).id === 'passions.grow',
  'passions X1=happy -> passions.grow');
check(selectStory({ slot: 'primary', primaryPurpose: 'passions', responses: responsesFor('X1', 'definitely') }).id === 'passions.community',
  'passions X1=definitely -> passions.community (also the passions default)');

// career.conversation is both the only trigger match (any N2 option) and
// the category default, with the body varying by the first chosen option.
{
  const mentors = selectStory({ slot: 'primary', primaryPurpose: 'career', responses: responsesFor('N2', ['mentors', 'skills']) });
  check(mentors.id === 'career.conversation', 'career N2 answered -> career.conversation');
  check(mentors.body === 'Find people a few steps ahead of you who are glad to help.',
    "career.conversation's body follows the FIRST chosen N2 option (mentors), not later ones");
  const skipped = selectStory({ slot: 'primary', primaryPurpose: 'career', responses: {} });
  check(skipped.id === 'career.conversation', 'career with N2 skipped still resolves to the career default');
}

// ── statistics: never outside preview, only once, preview prefers it ────
check(selectStory({ slot: 'primary', primaryPurpose: 'friends', responses: {}, preview: false }).format !== 'statistic',
  'friends never gets the statistic format outside preview');
{
  const previewed = selectStory({ slot: 'primary', primaryPurpose: 'friends', responses: {}, preview: true });
  check(previewed.id === 'social.stat' && previewed.verified === false,
    'friends in preview surfaces the (unverified) statistic first, so it can actually be reviewed');
  const again = selectStory({ slot: 'primary', primaryPurpose: 'friends', responses: {}, preview: true, shown: ['social.stat'] });
  check(again.id !== 'social.stat', 'once the statistic has been shown this journey, it is never shown a second time');
}
check(STORIES['social.stat'].verified === false && STORIES['career.stat'].verified === false,
  'every statistic story ships marked verified:false (decision 9)');

// ── never repeat an already-shown story ──────────────────────────────────
check(selectStory({ slot: 'primary', primaryPurpose: 'friends', responses: responsesFor('S1', 'most'), shown: ['social.hangout'] }).id !== 'social.hangout',
  "a story already in `shown` is never returned again");

// ── explore slot: life-chapter aware ─────────────────────────────────────
check(selectStory({ slot: 'explore', purposes: ['explore'], lifeChapter: [] }).id === 'explore.many',
  'explore with no life-chapter answer -> explore.many');
check(selectStory({ slot: 'explore', purposes: ['explore'], lifeChapter: ['graduated'] }).id === 'explore.chapter',
  'explore with a life-chapter answer -> explore.chapter');
check(selectStory({ slot: 'explore', purposes: ['explore'], lifeChapter: ['graduated'] }).because.value === 'recently graduated',
  'explore.chapter\'s because-chip quotes the first life-chapter answer label, lower-cased');

// ── insight slot: n-circles headline, friends+career special case ───────
{
  const two = selectStory({ slot: 'insight', purposes: ['friends', 'career'] });
  check(two.headlineGoldPhrase === 'two circles', '2 purposes -> "two circles"');
  check(two.body.includes('social Hive for weekends and a professional one'),
    'friends + career specifically get the social/professional body variant');
  const three = selectStory({ slot: 'insight', purposes: ['friends', 'travel', 'events'] });
  check(three.headlineGoldPhrase === 'three circles' && !three.body.includes('social Hive for weekends'),
    '3 purposes without career -> "three circles" and the generic body');
  const six = selectStory({ slot: 'insight', purposes: ['friends', 'career', 'travel', 'projects', 'events', 'passions'] });
  check(six.headlineGoldPhrase === 'six circles', '6 purposes -> "six circles"');
}

// ── because-chip omitted when the story has none, or the answer is missing ─
check(selectStory({ slot: 'primary', primaryPurpose: 'travel', responses: responsesFor('T1', 'solo') }).because === null,
  'travel.solo has no because-chip in Appendix B, and selectStory never invents one');
check(selectStory({ slot: 'primary', primaryPurpose: 'friends', responses: {} }).because === null,
  'the because-chip is omitted when the triggering question was never answered (default fallback)');

// ── Phase 7: planCopy reproduces SubscriptionsPage's previous strings ────
{
  const flat = perks => perks.map(p => `${p.strong ?? ''}${p.text}`);
  const c = planCopy(DEFAULT_PLAN_LIMITS);
  check(JSON.stringify(flat(c.free.perks)) === JSON.stringify([
    'Create 1 active Hive', 'Join up to 5 free Hives',
    'AI matching, chat, plans and every Hive tool', 'Join paid Hives (priced by each owner)',
  ]), 'planCopy: Free perks match the old Subscriptions card word for word');
  check(JSON.stringify(flat(c.plus.perks)) === JSON.stringify([
    'Everything in Free', 'Create up to 3 active Hives', 'Join unlimited free Hives',
    'Run paid Hives: keep 90% of every membership, minus card processing', 'Plus badge on your profile and Hives',
  ]), 'planCopy: Plus perks match the old Subscriptions card word for word');
  check(c.free.tagline === 'Find your people and start your first Hive.' && c.plus.tagline === 'More Hives, unlimited joining, and paid memberships.'
    && c.free.name === 'Member' && c.plus.name === 'Organizer', 'planCopy: names and taglines unchanged');
  check(c.free.perks[0].strong === 'Create 1' && c.free.perks[0].text === ' active Hive', 'planCopy: bold part and trailing text split as before');
  check(flat(planCopy({ free: { ownedHives: 2, freeHiveJoins: 8 }, plus: { ownedHives: 5, freeHiveJoins: null } }).free.perks)[0] === 'Create 2 active Hives',
    'planCopy follows the server limits');
  const a = annualSavings({ month: 999, year: 9999 }, { floor: true });
  const r = annualSavings({ month: 999, year: 9999 });
  check(a.percent === 16 && r.percent === 17 && a.savingsLabel === '$19.89' && a.perMonthLabel === '$8.33',
    'annualSavings: onboarding floors the percentage, Subscriptions keeps its rounding');
  check(interestLabel('☕ Coffee culture') === 'Coffee culture' && interestLabel('Hiking trips') === 'Hiking trips',
    'interestLabel strips a leading emoji only');
}

console.log(`\n${checks} checks passed.`);
