// Prompt 111 Appendix D — deterministic identity scoring. A creative summary,
// not a psychometric result: editable by the person and never gates access.

export const IDENTITIES = [
  { id: 'social_connector',    name: 'The Social Connector',    phrase: 'real friendships' },
  { id: 'ambitious_networker', name: 'The Ambitious Networker', phrase: 'a network that moves your career forward' },
  { id: 'adventurer',          name: 'The Adventurer',          phrase: 'people to explore the world with' },
  { id: 'visionary',           name: 'The Visionary',           phrase: 'teammates to build something real' },
  { id: 'experience_seeker',   name: 'The Experience Seeker',   phrase: 'company for the moments worth showing up for' },
  { id: 'passionate_pursuer',  name: 'The Passionate Pursuer',  phrase: 'people who love what you love' },
  { id: 'community_builder',   name: 'The Community Builder',   phrase: 'a community you help shape' },
  { id: 'explorer',            name: 'The Explorer',            phrase: 'room to discover what fits' },
  { id: 'multidimensional',    name: 'The Multidimensional',    phrase: 'circles for every part of your life' },
];
export const IDENTITY_IDS = new Set(IDENTITIES.map(i => i.id));

// Tie-break order for primary/secondary.
const SCORED_ORDER = [
  'social_connector', 'ambitious_networker', 'adventurer', 'visionary',
  'experience_seeker', 'passionate_pursuer', 'community_builder',
];

const PURPOSE_IDENTITY = {
  friends: 'social_connector', career: 'ambitious_networker', travel: 'adventurer',
  projects: 'visionary', events: 'experience_seeker', passions: 'passionate_pursuer',
};

const STARTUPS_INTEREST = '🚀 Startups';

function answerOf(responses, qid) {
  const r = responses?.[qid];
  if (!r || r.skipped || r.answer == null) return null;
  return r.answer;
}
function includesOpt(answer, opt) {
  return Array.isArray(answer) ? answer.includes(opt) : answer === opt;
}
function hasAny(answer) {
  return Array.isArray(answer) ? answer.length > 0 : answer != null;
}

export function computeIdentity({ purposes = [], responses = {}, interests = [], lifeChapter = [], hasDraft = false } = {}) {
  const scores = Object.fromEntries(SCORED_ORDER.map(id => [id, 0]));
  const selected = purposes.filter(p => PURPOSE_IDENTITY[p]);

  for (const p of selected) scores[PURPOSE_IDENTITY[p]] += 5;

  const p1 = answerOf(responses, 'P1');
  const p2 = answerOf(responses, 'P2');
  const n2 = answerOf(responses, 'N2');
  const s1 = answerOf(responses, 'S1');
  const x3 = answerOf(responses, 'X3');
  const chapter = Array.isArray(lifeChapter) ? lifeChapter : [];

  if (includesOpt(p2, 'startup')) scores.visionary += 3;
  if ((interests ?? []).includes(STARTUPS_INTEREST)) scores.visionary += 2;
  if (chapter.includes('business')) scores.visionary += 2;
  if (p1 === 'now') scores.visionary += 1;
  if (includesOpt(n2, 'mentors')) scores.ambitious_networker += 2;
  for (const opt of ['opportunities', 'business', 'ambitious']) {
    if (includesOpt(n2, opt)) scores.ambitious_networker += 1;
  }
  if (hasAny(answerOf(responses, 'T2'))) scores.adventurer += 1;
  if (hasAny(answerOf(responses, 'E2'))) scores.experience_seeker += 1;
  if (hasAny(answerOf(responses, 'X2'))) scores.passionate_pursuer += 1;
  if (includesOpt(x3, 'create')) scores.community_builder += 2;
  if (hasDraft) scores.community_builder += 1;
  if (s1 === 'new') scores.social_connector += 1;
  if (chapter.includes('moved')) scores.social_connector += 1;

  if (purposes.includes('explore') || selected.length === 0) {
    return { primary: 'explorer', secondary: null, scores };
  }

  // Stable sort keeps SCORED_ORDER for ties.
  const ranked = [...SCORED_ORDER].sort((a, b) => scores[b] - scores[a]);
  if (selected.length >= 4) {
    return { primary: 'multidimensional', secondary: ranked[0], scores };
  }
  const [primary, next] = ranked;
  return { primary, secondary: scores[next] >= 3 ? next : null, scores };
}
