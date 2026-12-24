// Prompt 119: the TrueHive card (screen 08, screen 11 and the own profile).
//
// Front: a personal brand card built from the person's own picks. Back: the
// art for their type (client/public/onboarding/cards/<id>.jpg). This module
// only turns stored answers into display text; it never writes anything.
//
// Privacy rules (Prompt 111 §1.6, Appendix A):
// - Pain-point answers (`private: true` in QUESTIONS: S3, N3, T3, E3) are
//   never used here, not even in the paragraph. B1 (Prompt 120) is the one
//   exception: one line about it closes the paragraph, only when
//   `includeBlocker` is true, which the controller sets for screen 08 alone.
//   It never reaches the front, the rows or any other field.
// - L1 (life chapter) is promised "never shown on your profile". It is used
//   only when `includeLifeChapter` is true, which the controller sets for the
//   onboarding screen alone.
// - The front never carries the life chapter or a pain point. The area is a
//   separate field so a shared image can leave it off.
import { IDENTITIES } from './appOnboardingIdentity.js';
import { CANONICAL_PURPOSE_ORDER } from './appOnboarding.js';
import { paragraphLine } from './blockerCopy.js';

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
export const CARD_NUMBER = Object.fromEntries(IDENTITIES.map((i, n) => [i.id, n + 1]));
export function cardNumeral(id) {
  const n = CARD_NUMBER[id];
  return n ? ROMAN[n - 1] : null;
}

// Scored identity → the purpose (side) it measures.
const SIDE_OF = {
  social_connector: 'friends', ambitious_networker: 'career', adventurer: 'travel',
  visionary: 'projects', experience_seeker: 'events', passionate_pursuer: 'passions',
};
const SIDE_LABEL = { friends: 'Friends', career: 'Career', travel: 'Travel', projects: 'Projects', events: 'Events', passions: 'Passions' };

function answerOf(responses, qid) {
  const r = responses?.[qid];
  if (!r || r.skipped || r.answer == null) return null;
  return r.answer;
}
function asList(answer) {
  if (answer == null) return [];
  return Array.isArray(answer) ? answer : [answer];
}
export function joinAnd(items) {
  const list = items.filter(Boolean);
  if (list.length <= 1) return list[0] ?? '';
  if (list.length === 2) return `${list[0]} and ${list[1]}`;
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}
function cap(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

// "☕ Coffee culture" → "Coffee culture" (same rule as the client's labels.js).
export function interestLabel(chip) {
  const s = String(chip ?? '');
  return /^[^\p{L}\p{N}\s]+\s+/u.test(s) ? s.replace(/^[^\p{L}\p{N}\s]+\s+/u, '') : s;
}
// Lower-case a plain label for use mid-sentence ("Coffee culture" →
// "coffee culture"), but leave anything with inner capitals or symbols
// ("AI / Machine Learning", "K-pop") as written.
function inSentence(label) {
  return /^[A-Z][a-z]+(?: [a-z]+)*$/.test(label) ? label.toLowerCase() : label;
}

// ── Front: short labels ────────────────────────────────────────────────

const N2_SHORT = {
  opportunities: 'Career opportunities', industry: 'People in my industry', mentors: 'Mentors',
  business: 'Business partners', ambitious: 'Ambitious people', skills: 'People to learn from',
};
const P2_SHORT = {
  startup: 'A startup team', software: 'A team to build software with', film: 'Creative collaborators',
  music: 'People to make music with', content: 'Content partners', school: 'Study partners',
  undiscovered: 'People to build with',
};
const X2_SHORT = {
  fitness: 'Training partners', music_arts: 'Fellow musicians and artists', gaming: 'People to game with',
  creative: 'Fellow creatives', study: 'Study partners', entrepreneurship: 'Fellow founders',
  growth: 'People who want to grow', else: 'People who share my passions',
};
const E2_SHORT = {
  concerts: 'Concerts', sports: 'Sports nights', nightlife: 'Nights out', networking: 'Networking events',
  conventions: 'Conventions', cultural: 'Cultural events', local: 'Local activities',
};
const T2_SHORT = {
  international: 'Trips abroad', road_trips: 'Road trips', beach: 'Beach trips', outdoor: 'Outdoor adventures',
  cities: 'New cities', luxury: 'Luxury travel', weekend: 'Weekend trips',
};
const MEET_LABEL = { inperson: 'In person', online: 'Online', hybrid: 'In person or online' };

function orderedPurposes(purposes, primaryPurpose) {
  const picked = CANONICAL_PURPOSE_ORDER.filter(p => purposes.includes(p));
  if (primaryPurpose && picked.includes(primaryPurpose)) {
    return [primaryPurpose, ...picked.filter(p => p !== primaryPurpose)];
  }
  return picked;
}

function lookingFor(purposes, primaryPurpose, responses) {
  const out = [];
  const push = s => { if (s && !out.includes(s)) out.push(s); };
  const order = orderedPurposes(purposes, primaryPurpose);
  if (!order.length) return ['Room to explore'];
  for (const p of order) {
    if (p === 'friends') push(answerOf(responses, 'S1') === 'new' ? 'A new circle' : 'Close friends');
    if (p === 'career') {
      const picks = asList(answerOf(responses, 'N2')).map(k => N2_SHORT[k]).filter(Boolean);
      if (picks.length) picks.slice(0, 2).forEach(push); else push('A stronger network');
    }
    if (p === 'travel') push('Travel buddies');
    if (p === 'projects') {
      const first = asList(answerOf(responses, 'P2')).map(k => P2_SHORT[k]).find(Boolean);
      push(first ?? 'People to build with');
    }
    if (p === 'events') push('Event buddies');
    if (p === 'passions') {
      const first = asList(answerOf(responses, 'X2')).map(k => X2_SHORT[k]).find(Boolean);
      push(first ?? 'People who share my passions');
    }
  }
  return out.slice(0, 3);
}

// Most routes ask only two to four questions, so the events and travel picks
// are often missing: the purposes the person chose fill the rest.
const PURPOSE_UP_FOR = { events: 'Live events', travel: 'New adventures', passions: 'Shared passions', projects: 'Side projects' };
function upFor(purposes, responses) {
  const e = asList(answerOf(responses, 'E2')).map(k => E2_SHORT[k]).filter(Boolean);
  const t = asList(answerOf(responses, 'T2')).map(k => T2_SHORT[k]).filter(Boolean);
  const out = [...e.slice(0, 2), ...t.slice(0, 1)];
  for (const s of [...e.slice(2), ...t.slice(1)]) { if (out.length >= 3) break; out.push(s); }
  for (const p of ['events', 'travel', 'passions', 'projects']) {
    if (out.length >= 3) break;
    if (!purposes.includes(p)) continue;
    if (p === 'events' && e.length) continue;
    if (p === 'travel' && t.length) continue;
    out.push(PURPOSE_UP_FOR[p]);
  }
  return out.slice(0, 3);
}

// ── Paragraph ──────────────────────────────────────────────────────────

const PURPOSE_NOUN = {
  friends: 'friendship', career: 'your career', travel: 'travel', projects: 'building things',
  events: 'events', passions: 'your passions',
};
const PRIMARY_FIRST = {
  friends: 'friendship comes first', career: 'your career comes first', travel: 'travel comes first',
  projects: 'building something comes first', events: 'getting out to more events comes first',
  passions: 'your passions come first',
};
const L1_PHRASE = [
  ['graduated', 'You’ve just graduated'], ['studying', 'You’re studying right now'],
  ['moved', 'You’ve just moved somewhere new'], ['business', 'You’re starting a business or project'],
  ['career', 'You’re building your career'], ['chapter', 'You’re in a new chapter of life'],
  ['more', 'You want to experience more of life'],
];
const N2_VERB = {
  opportunities: 'find career opportunities', industry: 'meet people in your industry', mentors: 'find mentors',
  business: 'build business relationships', ambitious: 'meet ambitious people', skills: 'learn new skills',
};
const N1_PHRASE = {
  very: 'you’re happy with your network and open to more', somewhat: 'your network is a good start',
  expand: 'you want to grow your network', starting: 'you’re just starting to build your network',
};
const S1_SENTENCE = {
  most: 'Your friends share most of your interests, and you’d like more people like them.',
  some: 'Your friends share some of your interests but not all of them, so you want a circle for each side of you.',
  few: 'Your friends share very few of your interests, so you want people who get the rest of you.',
  new: 'You’re building a new circle from the ground up.',
};
const S2_SENTENCE = {
  yes: 'Your friendships already fit who you’re becoming, and you’re open to more.',
  some: 'Some of your friendships fit who you’re becoming, and you want more that do.',
  apart: 'You’ve grown apart from some friends, so you want people who fit who you are now.',
  new: 'You’re looking for new connections.',
  unsure: 'You’re still working out which friendships fit who you’re becoming.',
};
const P2_NOUN = {
  startup: 'a startup', software: 'software', film: 'a film or creative project', music: 'music',
  content: 'content or a personal brand', school: 'a school or research project',
};
const P1_SENTENCE = {
  now: 'You have an idea right now and need people to build it with.',
  many: 'You’ve had ideas stall for lack of the right people.',
  few: 'An idea or two has stalled for lack of the right people.',
  not_yet: 'You’re open to building something with the right people.',
};
const E2_NOUN = {
  concerts: 'concerts', sports: 'sports nights', nightlife: 'nights out',
  networking: 'networking events', conventions: 'conventions', cultural: 'cultural events', local: 'local activities',
};
const E1_SENTENCE = {
  many: 'You’ve missed events because nobody could go with you.',
  occasionally: 'Now and then you miss an event because nobody can go.',
};
const T2_NOUN = {
  international: 'trips abroad', road_trips: 'road trips', beach: 'beach trips', outdoor: 'outdoor adventures',
  cities: 'new cities to explore', luxury: 'luxury travel', weekend: 'weekend adventures close to home',
};
const T1_SENTENCE = {
  many: 'You’ve put off trips because nobody could come.',
  few: 'A trip or two has fallen through for want of company.',
  solo: 'You often travel solo, and you’re open to company.',
};
const X2_NOUN = {
  fitness: 'fitness', music_arts: 'music and arts', gaming: 'gaming', creative: 'creative',
  study: 'study', entrepreneurship: 'founder', growth: 'personal growth',
};
const X1_SENTENCE = {
  definitely: 'There’s a passion you want more people to share.',
  several: 'You have several passions you want to share.',
  discovering: 'You’re discovering new interests.',
};
const MEET_SENTENCE = {
  inperson: 'You’d rather meet people in person.',
  online: 'You’d rather meet people online.',
  hybrid: 'You’re happy to meet people in person or online.',
};

function purposeSentence(purposes, primaryPurpose) {
  const picked = CANONICAL_PURPOSE_ORDER.filter(p => purposes.includes(p));
  if (!picked.length) return 'You’re here to explore, and that’s a fine place to start.';
  const lead = picked.length === 6
    ? 'You picked all six parts of TrueHive'
    : picked.length === 1
      ? `You came to TrueHive for ${PURPOSE_NOUN[picked[0]]}`
      : `You picked ${joinAnd(picked.map(p => PURPOSE_NOUN[p]))}`;
  if (picked.length > 1 && primaryPurpose && picked.includes(primaryPurpose)) {
    return `${lead}, and right now ${PRIMARY_FIRST[primaryPurpose]}.`;
  }
  return `${lead}.`;
}

function careerClause(responses) {
  const verbs = asList(answerOf(responses, 'N2')).map(k => N2_VERB[k]).filter(Boolean);
  if (verbs.length) return `you want a network that helps you ${joinAnd(verbs.slice(0, 3))}`;
  const n1 = answerOf(responses, 'N1');
  return N1_PHRASE[n1] ?? null;
}

export function buildParagraph({ purposes = [], primaryPurpose = null, responses = {}, interests = [], meetPref = null, includeLifeChapter = false, includeBlocker = false }) {
  const out = [purposeSentence(purposes, primaryPurpose)];
  const has = p => purposes.includes(p);

  const chapter = includeLifeChapter ? asList(answerOf(responses, 'L1')) : [];
  const l1 = L1_PHRASE.find(([id]) => chapter.includes(id))?.[1] ?? null;
  const career = has('career') ? careerClause(responses) : null;
  if (l1 && career) out.push(`${l1}, and ${career}.`);
  else if (l1) out.push(`${l1}.`);
  else if (career) out.push(`${cap(career)}.`);

  if (has('friends')) {
    const s1 = S1_SENTENCE[answerOf(responses, 'S1')];
    const s2 = S2_SENTENCE[answerOf(responses, 'S2')];
    if (s1 || s2) out.push(s1 ?? s2);
  }
  if (has('projects')) {
    const p2 = asList(answerOf(responses, 'P2'));
    const nouns = p2.map(k => P2_NOUN[k]).filter(Boolean);
    if (nouns.length) out.push(`You want to build ${joinAnd(nouns.slice(0, 2))} with the right people.`);
    else if (p2.includes('undiscovered')) out.push('You want to build something with the right people, even if you haven’t found it yet.');
    else if (P1_SENTENCE[answerOf(responses, 'P1')]) out.push(P1_SENTENCE[answerOf(responses, 'P1')]);
  }
  if (has('events')) {
    const nouns = asList(answerOf(responses, 'E2')).map(k => E2_NOUN[k]).filter(Boolean);
    if (nouns.length) out.push(`You’d say yes to more ${joinAnd(nouns.slice(0, 3))}.`);
    else if (E1_SENTENCE[answerOf(responses, 'E1')]) out.push(E1_SENTENCE[answerOf(responses, 'E1')]);
  }
  if (has('travel')) {
    const nouns = asList(answerOf(responses, 'T2')).map(k => T2_NOUN[k]).filter(Boolean);
    if (nouns.length) out.push(`You want more ${joinAnd(nouns.slice(0, 3))}.`);
    else if (T1_SENTENCE[answerOf(responses, 'T1')]) out.push(T1_SENTENCE[answerOf(responses, 'T1')]);
  }
  if (has('passions')) {
    const nouns = asList(answerOf(responses, 'X2')).map(k => X2_NOUN[k]).filter(Boolean);
    if (nouns.length) out.push(`You’d love a ${joinAnd(nouns.slice(0, 2))} community.`);
    else if (X1_SENTENCE[answerOf(responses, 'X1')]) out.push(X1_SENTENCE[answerOf(responses, 'X1')]);
  }

  const labels = interests.map(interestLabel).filter(Boolean).slice(0, 3);
  if (labels.length) out.push(`You’re into ${joinAnd(labels.map(inSentence))}.`);
  if (MEET_SENTENCE[meetPref]) out.push(MEET_SENTENCE[meetPref]);
  const blocker = includeBlocker ? paragraphLine(responses) : null;
  if (blocker) out.push(blocker);
  return out.join(' ');
}

// ── Six sides ──────────────────────────────────────────────────────────

export function buildSides(scores, purposes = []) {
  const picked = purposes.filter(p => CANONICAL_PURPOSE_ORDER.includes(p));
  if (!picked.length || !scores) return [];
  const raw = CANONICAL_PURPOSE_ORDER.map(side => {
    const id = Object.keys(SIDE_OF).find(k => SIDE_OF[k] === side);
    return { id: side, label: SIDE_LABEL[side], score: Math.max(0, Number(scores[id] ?? 0)) };
  });
  const max = Math.max(...raw.map(s => s.score));
  if (max <= 0) return [];
  return raw.map(s => ({ id: s.id, label: s.label, value: Math.round((s.score / max) * 100) / 100, top: s.score === max }));
}

// ── Whole card ─────────────────────────────────────────────────────────

export function buildCard({
  identity, purposes = [], primaryPurpose = null, responses = {}, interests = [],
  meetPref = null, areaShort = null, firstName = '', scores = null, includeLifeChapter = false, includeBlocker = false,
}) {
  if (!identity?.primary || !CARD_NUMBER[identity.primary]) return null;
  const interestLabels = interests.map(interestLabel).filter(Boolean).slice(0, 3);
  const rows = [];
  const lf = lookingFor(purposes.filter(p => p !== 'explore'), primaryPurpose, responses);
  if (lf.length) rows.push({ key: 'lookingFor', label: 'Looking for', items: lf });
  if (interestLabels.length) rows.push({ key: 'into', label: 'Into', items: interestLabels });
  const up = upFor(purposes, responses);
  if (up.length) rows.push({ key: 'upFor', label: 'Up for', items: up });
  if (MEET_LABEL[meetPref]) rows.push({ key: 'meets', label: 'Meets', items: [MEET_LABEL[meetPref]] });

  return {
    primary: identity.primary,
    secondary: identity.secondary ?? null,
    number: CARD_NUMBER[identity.primary],
    numeral: cardNumeral(identity.primary),
    firstName: String(firstName ?? '').trim(),
    rows,
    area: areaShort ? `${areaShort} area` : null,
    interests: interestLabels,
    paragraph: buildParagraph({ purposes, primaryPurpose, responses, interests, meetPref, includeLifeChapter, includeBlocker }),
    sides: buildSides(scores, purposes),
    art: `/onboarding/cards/${identity.primary}.jpg`,
  };
}
