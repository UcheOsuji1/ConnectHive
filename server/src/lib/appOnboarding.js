/**
 * Prompt 110 — app onboarding v2 registry. The server is the source of
 * truth for every screen id, purpose id and question/option id; the client
 * never invents one, so a stale client build can't write ids the server
 * doesn't recognize.
 *
 * Purpose ids map onto the existing PURPOSE_CARDS keys ProfileSetupPage.jsx
 * already sends as `connection_purposes` (confirmed against that file —
 * social/professional/travel/project/events/specialized). 'explore' has no
 * connection_purposes equivalent: it's exclusive, cleared automatically by
 * putState below rather than ever reaching a profile.
 */

export const PURPOSES = [
  { id: 'friends',  label: 'Meaningful friendships',        category: 'Social Groups',             purposeKey: 'social' },
  { id: 'career',   label: 'Career opportunities',          category: 'Professional Networking',   purposeKey: 'professional' },
  { id: 'travel',   label: 'New adventures',                category: 'Travel Buddies',            purposeKey: 'travel' },
  { id: 'projects', label: 'People to build with',          category: 'Project Collaboration',     purposeKey: 'project' },
  { id: 'events',   label: 'Exciting experiences',          category: 'Event Buddies',              purposeKey: 'events' },
  { id: 'passions', label: 'People who share my passions',  category: 'Specialized Groups',         purposeKey: 'specialized' },
  { id: 'explore',  label: "I'm just exploring",            category: null,                         purposeKey: null },
];
const PURPOSE_IDS = new Set(PURPOSES.map(p => p.id));
const MAX_PURPOSES = 6;

export const QUESTIONS = {
  L1: {
    multi: true,
    optional: true,
    options: [
      { id: 'studying',  label: 'Currently studying' },
      { id: 'graduated', label: 'Recently graduated' },
      { id: 'career',    label: 'Building my career' },
      { id: 'moved',     label: 'Recently moved somewhere new' },
      { id: 'business',  label: 'Starting a business or project' },
      { id: 'chapter',   label: 'Going through a new chapter in life' },
      { id: 'more',      label: 'Looking to experience more of life' },
      { id: 'else',      label: 'Something else' },
    ],
  },
};

// Screens for this prompt only. Parts 111–113 append to this list; keep the
// shape (an ordered array of ids) stable so the client's progress bar
// doesn't need to special-case which part shipped it.
export const SCREENS = ['welcome', 'purpose', 'life_chapter', 'handoff'];
const SCREEN_IDS = new Set(SCREENS);

export function isKnownScreen(id) {
  return SCREEN_IDS.has(id);
}

export function validatePurposes(purposes) {
  if (!Array.isArray(purposes)) return 'purposes must be an array';
  if (purposes.length > MAX_PURPOSES) return `purposes: at most ${MAX_PURPOSES} allowed`;
  for (const p of purposes) if (!PURPOSE_IDS.has(p)) return `purposes: unknown id "${p}"`;
  if (purposes.includes('explore') && purposes.length > 1) return "purposes: 'explore' cannot be combined with other purposes";
  return null;
}

export function validateAnswer(questionId, answer) {
  const q = QUESTIONS[questionId];
  if (!q) return `unknown question "${questionId}"`;
  if (answer == null) return null; // a skip — validated separately by the caller
  if (q.multi) {
    if (!Array.isArray(answer)) return `${questionId}: answer must be an array`;
    const ids = new Set(q.options.map(o => o.id));
    for (const a of answer) if (!ids.has(a)) return `${questionId}: unknown option "${a}"`;
  }
  return null;
}

// Which questions apply to a given purpose set. L1 (life chapter) is
// universal in part 1 — every purpose set asks it. Parts 111–112 add
// purpose-scoped questions; this stays the single place that decides, so
// putState's "prune responses for questions that no longer apply" logic
// never has to duplicate the mapping.
export function questionsForPurposes(_purposes) {
  return ['L1'];
}
