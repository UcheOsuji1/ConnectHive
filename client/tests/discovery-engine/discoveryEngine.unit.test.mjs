// Unit tests for client/src/lib/discoveryEngine.js — Node's built-in runner,
// no extra dependencies: `node --test client/tests/discovery-engine/`
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHAPTERS, CATEGORY_COPY, CATEGORY_NAMES, searchContextChips, selectedTags, stripLeadingEmoji,
  pacingKind, pacingFor, PACING_MS, chapterAt, revealRemaining, searchReducer, initialSearchState,
  classifyResult, searchSignature,
} from '../../src/lib/discoveryEngine.js';

test('six chapters in the approved order', () => {
  assert.deepEqual(CHAPTERS.map(c => c.id), ['profile', 'interests', 'discovery', 'compatibility', 'refinement', 'reveal']);
  assert.equal(CHAPTERS[5].headline, 'Your next circle awaits.');
});

test('every category has spec headline copy and only real scorer factors', () => {
  const REAL = new Set(['Interests', 'Goals', 'Skills', 'Location', 'Meeting rhythm', 'Personality', 'Availability',
    'Industry', 'Career stage', 'Skills & open roles', 'Project type', 'Commitment', 'Work style']);
  for (const key of Object.keys(CATEGORY_NAMES)) {
    const c = CATEGORY_COPY[key];
    assert.ok(c.headline.endsWith('…'), key);
    for (const f of c.factors) assert.ok(REAL.has(f), `${key}: ${f} is not a scorer factor`);
  }
  assert.equal(CATEGORY_COPY.travel.factors.includes('Budget'), false);
  assert.equal(CATEGORY_COPY.travel.factors.includes('Destination'), false);
});

test('context chips reflect only what the search carries', () => {
  const chips = searchContextChips({ category: 'social', city: 'Los Angeles', maxDistance: 25,
    prefill: { searchMode: 'area', ageBands: ['25–32', 'Any age'], refineFilters: { connection: ['in-person', 'online'] } } });
  assert.deepEqual(chips.map(c => c.label), ['Social Groups', 'Los Angeles', 'Within 25 mi', 'In-person + Online', 'Ages 25–32']);
  const online = searchContextChips({ category: 'travel', city: 'Ignored', maxDistance: 25, prefill: { searchMode: 'online' } });
  assert.deepEqual(online.map(c => c.label), ['Travel Buddies', 'Online only']);
  const bare = searchContextChips({ category: 'event', prefill: {} });
  assert.deepEqual(bare.map(c => c.label), ['Event Buddies']);           // no invented city
  assert.deepEqual(searchContextChips({ category: '', prefill: {} }), []);
});

test('selected tags strip emoji, dedupe and cap', () => {
  assert.equal(stripLeadingEmoji('🍽️ Dining & food runs'), 'Dining & food runs');
  const { tags, more } = selectedTags('social', { types: ['🎮 Game nights', 'Game nights', 'a', 'b', 'c', 'd', 'e', 'f'] });
  assert.deepEqual(tags, ['Game nights', 'a', 'b', 'c', 'd', 'e']);
  assert.equal(more, 1);
  assert.deepEqual(selectedTags('professional', { 'prof-skills': ['🐍 Python'] }, { 'prof-primary-goal': 'Grow my network' }).tags,
    ['Python', 'Grow my network']);
  assert.deepEqual(selectedTags('specialized', {}, {}).tags, []);
  assert.deepEqual(selectedTags('', {}, {}).tags, []);
});

test('pacing: first 10–12s, new category 5–8s, changed 3–5s, repeat 1–3s, reduced 0', () => {
  const sig = searchSignature('social', { chips: {} }, 25);
  assert.equal(pacingKind({ seenBefore: false, last: null, category: 'social', signature: sig }), 'first');
  assert.equal(pacingKind({ seenBefore: true, last: { category: 'travel', signature: 'x' }, category: 'social', signature: sig }), 'newCategory');
  assert.equal(pacingKind({ seenBefore: true, last: { category: 'social', signature: 'old' }, category: 'social', signature: sig }), 'changed');
  assert.equal(pacingKind({ seenBefore: true, last: { category: 'social', signature: sig }, category: 'social', signature: sig }), 'repeat');
  assert.ok(PACING_MS.first >= 10000 && PACING_MS.first <= 12000);
  assert.ok(PACING_MS.newCategory >= 5000 && PACING_MS.newCategory <= 8000);
  assert.ok(PACING_MS.changed >= 3000 && PACING_MS.changed <= 5000);
  assert.ok(PACING_MS.repeat >= 1000 && PACING_MS.repeat <= 3000);
  assert.equal(pacingFor('first', true), 0);
  assert.notEqual(searchSignature('social', { chips: {} }, 25), searchSignature('social', { chips: {} }, 50));
});

test('reveal chapter only when results are ready and non-empty; never fake completion', () => {
  const P = 12000;
  assert.deepEqual(chapterAt(0, P, 'searching'), { index: 0, still: false });
  assert.equal(chapterAt(11900, P, 'searching').index, 4);          // capped before reveal
  assert.equal(chapterAt(13000, P, 'searching').still, true);        // honest "still searching"
  assert.equal(chapterAt(13000, P, 'slow').still, true);
  assert.equal(chapterAt(11000, P, 'results_ready').index, 5);
  assert.equal(chapterAt(11000, P, 'empty_ready').index, 4);         // no reveal for empty
  assert.equal(chapterAt(13000, P, 'error').still, false);
});

test('reveal timing never blocks: bounded, zero when pacing is off', () => {
  assert.equal(revealRemaining({ phase: 'results_ready', elapsed: 3000, pacingMs: 12000 }), 9000);
  assert.equal(revealRemaining({ phase: 'results_ready', elapsed: 20000, pacingMs: 12000 }), 1400);
  assert.ok(revealRemaining({ phase: 'empty_ready', elapsed: 1000, pacingMs: 12000 }) <= 1600);
  assert.equal(revealRemaining({ phase: 'results_ready', elapsed: 0, pacingMs: 0 }), 0);
  assert.equal(revealRemaining({ phase: 'error', elapsed: 0, pacingMs: 12000 }), 0);
});

test('classifyResult never turns an error into an empty search', () => {
  assert.equal(classifyResult({ hives: [], waitingCount: 0, error: true }), 'error');
  assert.equal(classifyResult(null), 'error');
  assert.equal(classifyResult({ hives: [], waitingCount: 2 }), 'empty_ready');
  assert.equal(classifyResult({ hives: [{}], waitingCount: 0 }), 'results_ready');
  assert.equal(classifyResult({ hives: [], needsProfile: true }), 'needs_profile');
});

test('reducer: stale responses, cancellation and slow state', () => {
  let s = searchReducer(initialSearchState, { type: 'start', requestId: 1, now: 0 });
  s = searchReducer(s, { type: 'start', requestId: 2, now: 5 });               // newer search
  const stale = searchReducer(s, { type: 'response', requestId: 1, result: { hives: [{}] }, now: 6 });
  assert.equal(stale, s);                                                       // ignored
  s = searchReducer(s, { type: 'slow', requestId: 2 });
  assert.equal(s.phase, 'slow');
  const done = searchReducer(s, { type: 'response', requestId: 2, result: { hives: [{ id: 'a' }] }, now: 9 });
  assert.equal(done.phase, 'results_ready');
  assert.deepEqual(done.result.hives, [{ id: 'a' }]);                           // payload untouched
  // a second response for the same id cannot overwrite the first
  assert.equal(searchReducer(done, { type: 'response', requestId: 2, result: { hives: [] }, now: 10 }), done);
  const cancelled = searchReducer(searchReducer(initialSearchState, { type: 'start', requestId: 3, now: 0 }), { type: 'cancel' });
  assert.equal(cancelled.phase, 'cancelled');
  assert.equal(searchReducer(cancelled, { type: 'response', requestId: 3, result: { hives: [{}] }, now: 1 }), cancelled);
  const err = searchReducer(searchReducer(initialSearchState, { type: 'start', requestId: 4, now: 0 }),
    { type: 'response', requestId: 4, result: { hives: [], error: true, errorMessage: 'Set your gender (private) to see these Hives.' }, now: 1 });
  assert.equal(err.phase, 'error');
  assert.equal(err.error, 'Set your gender (private) to see these Hives.');
});
