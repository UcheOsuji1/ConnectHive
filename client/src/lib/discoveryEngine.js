// TrueHive Discovery Engine — presentation config and request state model for
// the Hive Discovery loading experience. Pure module (no React, no DOM, no
// import.meta) so it can be unit-tested with `node --test`.
//
// Truthfulness rules this file encodes (spec §5–§7):
// - Matching is deterministic scoring (server/src/lib/compatibility.js:
//   scorePurpose + pairwise people fit, blended 60/40). Nothing here says "AI".
// - The six chapters are a matching OVERVIEW, not backend stages: the backend
//   exposes no per-stage events, so no chapter is ever "checked off".
// - Factor lists below name only factors the current scorer really uses for
//   that category. No weights, percentages or counts are shown during a search.

export const CATEGORY_NAMES = {
  social:       'Social Groups',
  professional: 'Professional Networking',
  travel:       'Travel Buddies',
  project:      'Project Collaboration',
  event:        'Event Buddies',
  specialized:  'Specialized Groups',
};

// Headlines from the approved spec (§6). `factors` were checked against
// compatibility.js: PURPOSE_WEIGHTS (category, interests, goals, skills,
// location, cadence, personality), PAIR_WEIGHTS (interests, goals,
// personality, availability, age) and COLLAB_WEIGHTS.professional/project.
// Spec candidates the scorer does NOT use (travel destination/budget/style,
// event type, Specialized commitment) are deliberately left out.
export const CATEGORY_COPY = {
  social: {
    headline: 'Finding people who share your lifestyle…',
    factors: ['Interests', 'Personality', 'Location', 'Meeting rhythm'],
  },
  professional: {
    headline: 'Connecting you with people who share your ambition…',
    factors: ['Industry', 'Career stage', 'Goals', 'Skills'],
    collab: true,
  },
  travel: {
    headline: 'Finding people ready for your next adventure…',
    factors: ['Interests', 'Location', 'Meeting rhythm', 'Availability'],
  },
  project: {
    headline: 'Discovering people who complement your talents…',
    factors: ['Skills & open roles', 'Project type', 'Commitment', 'Work style'],
    collab: true,
  },
  event: {
    headline: 'Finding people to share your next experience with…',
    factors: ['Interests', 'Goals', 'Location', 'Meeting rhythm'],
  },
  specialized: {
    headline: 'Discovering communities built around your passion…',
    factors: ['Interests', 'Goals', 'Meeting rhythm', 'Availability'],
  },
};
const DEFAULT_COPY = {
  headline: 'Searching for your people…',
  factors: ['Interests', 'Goals', 'Location', 'Meeting rhythm'],
};
export function categoryCopy(category) {
  return CATEGORY_COPY[category] ?? DEFAULT_COPY;
}

// Six presentation chapters (spec §5). `detail` is a neutral explanation of
// how matching works — never a claim about what the server is doing now.
export const CHAPTERS = [
  { id: 'profile',       label: 'Profile',       headline: 'Understanding who you are…',
    detail: 'Matching starts from your profile and the answers you just gave.' },
  { id: 'interests',     label: 'Interests',     headline: 'Discovering what connects you…',
    detail: "Your interests and goals are compared with each Hive's tags and values." },
  { id: 'discovery',     label: 'Discovery',     headline: 'Exploring your community…',
    detail: 'Only open, active Hives you can join are considered.' },
  { id: 'compatibility', label: 'Compatibility', headline: 'Finding the right fit…',
    detail: "Each Hive's fit blends how well its purpose matches yours with how you get on with its current members." },
  { id: 'refinement',    label: 'Refinement',    headline: 'Refining your matches…',
    detail: 'Hives are ranked by fit, so the strongest fit comes first.' },
  { id: 'reveal',        label: 'Reveal',        headline: 'Your next circle awaits.',
    detail: 'Your matches are ready.' },
];
export const REVEAL_INDEX = CHAPTERS.length - 1;

// ── Search context chips (spec §6) ───────────────────────────────────────────
const CONN_LABELS = { online: 'Online', 'in-person': 'In-person', hybrid: 'Hybrid' };
const SIZE_LABELS = { small: 'Small groups', medium: 'Medium groups', large: 'Large groups' };
const CADENCE_LABELS = { daily: 'Daily', weekly: 'Weekly', biweekly: 'Biweekly', monthly: 'Monthly', flexible: 'Flexible' };

const strings = v => (Array.isArray(v) ? v : v != null ? [v] : []).filter(x => typeof x === 'string' && x.trim());

/**
 * Chips describing the CURRENT search, built only from what the request
 * actually carries. Missing values are omitted, never guessed.
 * `prefill` is HiveDiscoveryPage's prefillData; `city` its resolved city label.
 */
export function searchContextChips({ category, prefill = {}, city = null, maxDistance }) {
  const chips = [];
  if (CATEGORY_NAMES[category]) chips.push({ key: 'category', label: CATEGORY_NAMES[category] });
  if (prefill.searchMode === 'online') {
    chips.push({ key: 'area', label: 'Online only' });
  } else if (city) {
    chips.push({ key: 'area', label: city });
    if (typeof maxDistance === 'number') chips.push({ key: 'distance', label: `Within ${maxDistance} mi` });
  }
  const conn = strings(prefill.refineFilters?.connection).map(v => CONN_LABELS[v]).filter(Boolean);
  if (conn.length) chips.push({ key: 'connection', label: conn.join(' + ') });
  const size = strings(prefill.refineFilters?.groupSize).map(v => SIZE_LABELS[v]).filter(Boolean);
  if (size.length) chips.push({ key: 'size', label: size.join(' · ') });
  const cadence = strings(prefill.refineFilters?.cadence).map(v => CADENCE_LABELS[v]).filter(Boolean);
  if (cadence.length) chips.push({ key: 'cadence', label: cadence.join(' · ') });
  const ages = strings(prefill.ageBands).filter(b => b !== 'Any age');
  if (ages.length) chips.push({ key: 'ages', label: `Ages ${ages.join(', ')}` });
  return chips;
}

// "🍽️ Dining & food runs" -> "Dining & food runs" (keeps the user's casing).
export function stripLeadingEmoji(s) {
  return String(s).replace(/^[^\p{L}\p{N}]+/u, '').replace(/\s+/g, ' ').trim();
}

// The Deep Dive question ids whose selections describe what the person is
// looking for. For Project/Professional these answers feed the collab scorer
// (normalizeDeepDive); for the other four they are the person's own search
// answers but the scorer reads profile interests instead — the UI labels them
// accordingly (see `answersFeedScoring`).
const TAG_SOURCES = {
  social:       { chips: ['types'] },
  travel:       { chips: ['travel-types'] },
  event:        { chips: ['event-types'] },
  specialized:  { chips: ['spec-types'] },
  project:      { chips: ['proj-types', 'proj-want-roles', 'proj-skills'] },
  professional: { chips: ['prof-skills'], cards: ['prof-primary-goal'] },
};
export function answersFeedScoring(category) {
  return category === 'project' || category === 'professional';
}

export function selectedTags(category, chips = {}, cards = {}, max = 6) {
  const src = TAG_SOURCES[category];
  if (!src) return { tags: [], more: 0 };
  const seen = new Set();
  const all = [];
  for (const id of src.chips ?? []) for (const v of strings(chips[id])) all.push(v);
  for (const id of src.cards ?? []) for (const v of strings(cards[id])) all.push(v);
  const clean = [];
  for (const v of all) {
    const label = stripLeadingEmoji(v);
    const k = label.toLowerCase();
    if (label && !seen.has(k)) { seen.add(k); clean.push(label); }
  }
  return { tags: clean.slice(0, max), more: Math.max(0, clean.length - max) };
}

// ── Presentation pacing (spec §4) ────────────────────────────────────────────
// Optional branded pacing, never a backend delay: the request starts at once
// and "View results now" appears the moment it answers.
export const PACING_MS = { first: 11500, newCategory: 6500, changed: 4000, repeat: 2000, reduced: 0 };
export const SLOW_AFTER_MS = 25000;
export const SEEN_KEY = 'th-discovery-seen';
export const LAST_KEY = 'th-discovery-last';

export function searchSignature(category, prefill = {}, maxDistance) {
  const { chips, cards, textValues, searchMetroKey, searchMode, ageBands, refineFilters, genderPref } = prefill;
  return JSON.stringify([category, chips, cards, textValues, searchMetroKey, searchMode, ageBands,
    { ...(refineFilters ?? {}), maxDistance }, genderPref]);
}

/** kind: 'first' | 'newCategory' | 'changed' | 'repeat' */
export function pacingKind({ seenBefore, last, category, signature }) {
  if (!seenBefore) return 'first';
  if (!last || last.category !== category) return 'newCategory';
  if (last.signature !== signature) return 'changed';
  return 'repeat';
}

export function pacingFor(kind, reducedMotion) {
  return reducedMotion ? PACING_MS.reduced : PACING_MS[kind] ?? PACING_MS.repeat;
}

/**
 * Which chapter to show at `elapsed` ms, given the backend `phase`.
 * Chapters 0–4 share the first five sixths of the pacing window; the reveal
 * chapter (5) is reached only once results are ready AND non-empty.
 * Returns { index, still } — `still` means the window ran out and the search
 * is honestly still running (indeterminate, never a fake 100%).
 */
export function chapterAt(elapsed, pacingMs, phase) {
  const step = Math.max(1, pacingMs) / CHAPTERS.length;
  const raw = Math.floor(Math.max(0, elapsed) / step);
  if (phase === 'results_ready') return { index: Math.min(raw, REVEAL_INDEX), still: false };
  const searching = phase === 'searching' || phase === 'slow';
  return { index: Math.min(raw, REVEAL_INDEX - 1), still: searching && elapsed >= pacingMs };
}

/**
 * How long after `readyAt` the branded reveal may still play before the
 * engine hands off to the existing result page. 0 = hand off now.
 */
export function revealRemaining({ phase, elapsed, pacingMs }) {
  if (pacingMs <= 0) return 0;
  const step = pacingMs / CHAPTERS.length;
  if (phase === 'results_ready') {
    // Play through to the end of the window; if the search ran past it, give
    // the reveal chapter one beat of its own (never more than ~1.4s).
    return elapsed < pacingMs ? pacingMs - elapsed : Math.min(1400, step);
  }
  if (phase === 'empty_ready') return Math.min(1600, Math.max(0, pacingMs - elapsed));
  return 0;
}

// ── Request state model (spec §8) ────────────────────────────────────────────
// idle → searching (→ slow) → results_ready | empty_ready | needs_profile | error
// cancelled is terminal for its request. Every response carries the id of the
// request it answers; anything for another id is stale and ignored.
export const initialSearchState = { phase: 'idle', requestId: 0, result: null, error: null, startedAt: 0, readyAt: 0 };

export function classifyResult(result) {
  if (!result || result.error) return 'error';
  if (result.needsProfile) return 'needs_profile';
  return Array.isArray(result.hives) && result.hives.length > 0 ? 'results_ready' : 'empty_ready';
}

export function searchReducer(state, action) {
  switch (action.type) {
    case 'start':
      return { phase: 'searching', requestId: action.requestId, result: null, error: null, startedAt: action.now, readyAt: 0 };
    case 'slow':
      return action.requestId === state.requestId && state.phase === 'searching' ? { ...state, phase: 'slow' } : state;
    case 'response': {
      if (action.requestId !== state.requestId) return state;
      if (state.phase !== 'searching' && state.phase !== 'slow') return state;
      const phase = classifyResult(action.result);
      return phase === 'error'
        ? { ...state, phase, error: action.result?.errorMessage ?? null, result: null, readyAt: action.now }
        : { ...state, phase, result: action.result, readyAt: action.now };
    }
    case 'cancel':
      return state.phase === 'searching' || state.phase === 'slow' || state.phase === 'error'
        ? { ...state, phase: 'cancelled' } : state;
    default:
      return state;
  }
}
