// Screen 07 (essentials) helpers: interest suggestions, taxonomy validation
// and the onboarding → profile field mappings. Pure functions only.
import { INTEREST_CATS } from './interestTaxonomy.js';
import { CANONICAL_PURPOSE_ORDER, PURPOSES } from './appOnboarding.js';

export const ALL_INTERESTS = new Set(INTEREST_CATS.flatMap(c => c.chips));

const PURPOSE_INTEREST_CATS = {
  friends:  ['food', 'music', 'fitness', 'film', 'gaming', 'art'],
  career:   ['tech', 'art', 'film'],
  travel:   ['travel', 'food', 'fitness'],
  projects: ['tech', 'film', 'art', 'music'],
  events:   ['music', 'sports', 'art', 'film', 'food'],
  passions: ['art', 'gaming', 'fitness', 'fashion', 'music', 'film'],
  explore:  ['food', 'music', 'fitness', 'travel', 'tech', 'art'],
};

const CHIPS_BY_CAT = Object.fromEntries(INTEREST_CATS.map(c => [c.key, c.chips]));

// Purposes' category lists interleaved in canonical purpose order, then chips
// taken round-robin, 2 per category per round, skipping duplicates.
export function suggestInterests(purposes, count = 12) {
  const selected = (purposes ?? []).includes('explore') || !(purposes ?? []).length
    ? ['explore']
    : CANONICAL_PURPOSE_ORDER.filter(p => purposes.includes(p));
  const lists = selected.map(p => PURPOSE_INTEREST_CATS[p]);
  const cats = [];
  const longest = Math.max(...lists.map(l => l.length));
  for (let i = 0; i < longest; i++) {
    for (const list of lists) if (list[i] && !cats.includes(list[i])) cats.push(list[i]);
  }
  const out = [];
  for (let round = 0; out.length < count; round++) {
    let added = false;
    for (const cat of cats) {
      for (const chip of CHIPS_BY_CAT[cat].slice(round * 2, round * 2 + 2)) {
        if (out.length >= count) break;
        if (!out.includes(chip)) { out.push(chip); added = true; }
      }
    }
    if (!added) break;
  }
  return out;
}

// "☕ Coffee culture" → "Coffee culture". The stored value keeps the emoji.
export function interestLabel(chip) {
  return String(chip).replace(/^\S+\s+/, '');
}

export const MEET_PREFS = ['in_person', 'online', 'both'];
export const SOCIAL_MEET_PREF = { in_person: 'inperson', online: 'online', both: 'hybrid' };

const ALL_PURPOSE_KEYS = PURPOSES.filter(p => p.purposeKey).map(p => p.purposeKey);
const PURPOSE_KEY_BY_ID = Object.fromEntries(PURPOSES.filter(p => p.purposeKey).map(p => [p.id, p.purposeKey]));

export function connectionPurposesFor(purposes) {
  if (!purposes?.length || purposes.includes('explore')) return [...ALL_PURPOSE_KEYS];
  return CANONICAL_PURPOSE_ORDER.filter(p => purposes.includes(p)).map(p => PURPOSE_KEY_BY_ID[p]);
}

// Chosen list, plus any existing interests that weren't offered as a
// suggestion this time — so nothing picked earlier elsewhere is lost.
export function mergeInterests(chosen, existing, suggested) {
  const offered = new Set(suggested);
  const out = [...chosen];
  for (const item of existing ?? []) {
    if (typeof item === 'string' && !offered.has(item) && !out.includes(item)) out.push(item);
  }
  return out;
}
