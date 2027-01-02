// Prompt 125 — client rules for mentions and #room links.
//   node --test client/src/lib/chatMentions.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPick, composerToStored, labelAppears, matchesQuery, mentionTrigger, normalisePicks, outgoingMentions,
  picksInText, roomIndex, roomTokensToText, storedToComposer,
} from './chatMentions.js';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const HIDDEN = '33333333-3333-4333-8333-333333333333';
const rooms = roomIndex([
  { channel_id: A, name: 'general', kind: 'room' },
  { channel_id: B, name: 'side room', kind: 'room', access_mode: 'members' },
  { channel_id: HIDDEN, name: 'old', kind: 'room', archived_at: '2026-01-01' },
  { channel_id: '44444444-4444-4444-8444-444444444444', name: 'pair', kind: 'pair' },
]);

test('room index keeps live rooms only', () => {
  assert.deepEqual([...rooms.keys()], [A, B]);
});

test('triggers: @ and # at the start of a word, nearest marker wins', () => {
  assert.deepEqual(mentionTrigger('hi @ev'), { kind: '@', query: 'ev', start: 3 });
  assert.deepEqual(mentionTrigger('@Lead Des'), { kind: '@', query: 'Lead Des', start: 0 });
  assert.equal(mentionTrigger('mail@example')?.kind, undefined, 'not mid-word');
  assert.deepEqual(mentionTrigger('@everyone see #si'), { kind: '#', query: 'si', start: 14 });
  assert.equal(mentionTrigger('# Heading'), null, 'a markdown heading never opens the room menu');
  assert.equal(mentionTrigger('[text #x'), null, 'inside link text');
  assert.equal(mentionTrigger('[x](#si'), null, 'inside a link address');
  assert.equal(mentionTrigger('a  @b'.replace('  ', ' ') + '  c'), null, 'two spaces end the query');
});

test('multi-word filtering', () => {
  assert.ok(matchesQuery('Lead Designer', 'Lead Des'));
  assert.ok(matchesQuery('Lead Designer', 'des'));
  assert.ok(matchesQuery('Lead Designer', 'l d'));
  assert.ok(!matchesQuery('Lead Designer', 'designer lead'));
  assert.ok(!matchesQuery('Mia Member', 'Mia hello'));
});

test('labels: whole word, outside code, case-insensitive', () => {
  assert.ok(labelAppears('hi @Everyone!', 'everyone'));
  assert.ok(!labelAppears('hi @everyoneelse', 'everyone'));
  assert.ok(!labelAppears('use `@everyone`', 'everyone'));
  assert.ok(!labelAppears('```\n@everyone\n```', 'everyone'));
  assert.ok(labelAppears('(@Lead Designer)', 'Lead Designer'));
});

test('stored ↔ composer round trip keeps ids and never stores a name', () => {
  const stored = `see :hive-room-${A}: and :hive-room-${B}: and :hive-room-${HIDDEN}:`;
  const shown = storedToComposer(stored, rooms);
  assert.equal(shown.text, 'see #general and #side room and #unavailable room');
  assert.equal(composerToStored(shown.text, shown.picks), stored, 'unchanged save keeps every token, even an unavailable room');
  const edited = composerToStored('see #general! and #generalist', shown.picks);
  assert.equal(edited, `see :hive-room-${A}:! and #generalist`, 'only whole labels convert');
  assert.deepEqual(picksInText('see #general', shown.picks).map(p => p.id), [A]);
});

test('two different unavailable rooms keep separate labels', () => {
  const C = '55555555-5555-4555-8555-555555555555';
  const shown = storedToComposer(`:hive-room-${HIDDEN}: :hive-room-${C}:`, rooms);
  assert.equal(composerToStored(shown.text, shown.picks), `:hive-room-${HIDDEN}: :hive-room-${C}:`);
});

test('plain text places never show a token', () => {
  assert.equal(roomTokensToText(`a :hive-room-${A}: b :hive-room-${HIDDEN}:`, rooms), 'a #general b #unavailable room');
  assert.equal(roomTokensToText(`:hive-room-${A}:`, undefined), '#unavailable room');
});

test('outgoing mentions follow the text as it stands', () => {
  const picks = normalisePicks({
    people: [{ name: 'Mia Member', id: A }, { name: 'Gone Person', id: B }],
    groups: [{ kind: 'everyone', label: 'everyone' }, { kind: 'role', label: 'Lead Designer', roleId: HIDDEN }, { kind: 'here', label: 'here' }],
  });
  const out = outgoingMentions('hi @Mia Member @everyone and `@here` @Lead Designer', picks);
  assert.deepEqual(out.people, [A]);
  assert.deepEqual(out.groups, [{ kind: 'everyone' }, { kind: 'role', roleId: HIDDEN }]);
});

test('old text-only drafts and malformed picks load safely', () => {
  assert.deepEqual(normalisePicks(undefined), { people: [], groups: [], rooms: [] });
  assert.deepEqual(normalisePicks({ people: [{ name: 1 }], groups: [{ kind: 'nope', label: 'x' }], rooms: [{ label: '#x', id: 'not-a-uuid' }] }),
    { people: [], groups: [], rooms: [] });
});

test('applying a pick replaces the query at the caret', () => {
  const value = 'hi @Mi there';
  const caret = 6;
  const trigger = mentionTrigger(value.slice(0, caret));
  assert.deepEqual(applyPick(value, caret, trigger, '@Mia Member'), { value: 'hi @Mia Member there', caret: 15 });
});
