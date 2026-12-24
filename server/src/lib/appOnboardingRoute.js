// The adaptive route (Prompt 111 §1.2) — a pure function so the server
// (authoritative, for validation) and the client (for an honest progress
// bar and local resume) can build the exact same ordered step list from the
// exact same inputs. Mirrored at client/src/pages/onboarding/route.js; keep
// both in lockstep, same convention as onboardingData.js mirroring
// appOnboarding.js's PURPOSES/QUESTIONS.
import { CANONICAL_PURPOSE_ORDER, FIRST_CHOICE_BY_CATEGORY, SECOND_QUESTION_BY_CATEGORY } from './appOnboarding.js';

function nextInCanonicalOrder(canonicalSelected, primary) {
  const idx = canonicalSelected.indexOf(primary);
  if (idx === -1) return canonicalSelected.find(id => id !== primary) ?? null;
  for (let i = 1; i <= canonicalSelected.length; i++) {
    const candidate = canonicalSelected[(idx + i) % canonicalSelected.length];
    if (candidate !== primary) return candidate;
  }
  return null;
}

// U2 is only ever asked for 3+ purposes; for 1-2 purposes there's no U2
// answer to consult, so the primary is always the canonical-first selected
// purpose. For 3+, the U2 answer wins when it's one of the selected
// purposes; an unanswered/skipped/invalid U2 falls back to canonical-first,
// same as the "canonical first if U2 is skipped" rule in the spec.
export function resolvePrimaryPurpose(purposes, u2Answer = null) {
  if (!Array.isArray(purposes) || !purposes.length || purposes.includes('explore')) return null;
  const canonicalSelected = CANONICAL_PURPOSE_ORDER.filter(id => purposes.includes(id));
  if (!canonicalSelected.length) return null;
  if (purposes.length >= 3 && u2Answer && canonicalSelected.includes(u2Answer)) return u2Answer;
  return canonicalSelected[0];
}

// Returns the ordered step list for this purpose set. `primaryPurpose`
// should already be resolved (resolvePrimaryPurpose, using the U2 answer if
// one exists) — buildRoute itself only falls back to canonical-first if the
// value given isn't actually one of the selected purposes.
export function buildRoute({ purposes, primaryPurpose = null } = {}) {
  const middle = [];
  const list = Array.isArray(purposes) ? purposes : [];

  // Prompt 120: everyone is asked B1 right after their first story, and
  // the 'fix' screen answers it straight away.
  const blocker = [{ screen: 'question', questionId: 'B1' }, { screen: 'fix' }];

  if (!list.length || list.includes('explore')) {
    middle.push({ screen: 'story', slot: 'explore' });
    middle.push(...blocker);
  } else {
    const canonicalSelected = CANONICAL_PURPOSE_ORDER.filter(id => list.includes(id));
    const primary = canonicalSelected.includes(primaryPurpose) ? primaryPurpose : canonicalSelected[0];

    if (list.length === 1) {
      middle.push({ screen: 'question', questionId: FIRST_CHOICE_BY_CATEGORY[primary] });
      middle.push({ screen: 'story', slot: 'primary' });
      middle.push(...blocker);
      middle.push({ screen: 'question', questionId: SECOND_QUESTION_BY_CATEGORY[primary] });
    } else if (list.length === 2) {
      const other = canonicalSelected.find(id => id !== primary);
      middle.push({ screen: 'question', questionId: FIRST_CHOICE_BY_CATEGORY[primary] });
      middle.push({ screen: 'story', slot: 'primary' });
      middle.push(...blocker);
      middle.push({ screen: 'question', questionId: FIRST_CHOICE_BY_CATEGORY[other] });
      middle.push({ screen: 'story', slot: 'insight' });
    } else {
      middle.push({ screen: 'question', questionId: 'U2' });
      middle.push({ screen: 'question', questionId: FIRST_CHOICE_BY_CATEGORY[primary] });
      middle.push({ screen: 'story', slot: 'primary' });
      middle.push(...blocker);
      const next = nextInCanonicalOrder(canonicalSelected, primary);
      if (next) middle.push({ screen: 'question', questionId: FIRST_CHOICE_BY_CATEGORY[next] });
      middle.push({ screen: 'story', slot: 'insight' });
    }
  }

  return [
    { screen: 'welcome' }, { screen: 'purpose' }, { screen: 'life_chapter' },
    ...middle,
    { screen: 'demo' }, { screen: 'essentials' }, { screen: 'universe' },
    { screen: 'discover' }, { screen: 'membership' }, { screen: 'share' }, { screen: 'welcome_final' },
  ];
}

// "At most 7 question screens in total, counting purpose and life chapter."
export function countsTowardQuestionBudget(step) {
  return step.screen === 'purpose' || step.screen === 'life_chapter' || step.screen === 'question';
}
