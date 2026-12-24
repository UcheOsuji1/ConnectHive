// Client mirror of server/src/lib/appOnboardingRoute.js — used only to
// render an honest progress bar and decide which screen component to show
// next without waiting on a round-trip. The server is still authoritative:
// every PUT /state recomputes and stores its own route server-side and
// rejects a stepIndex outside it, so a stale client copy of this file can
// only ever produce a wrong *display*, never a wrong write.
import { CANONICAL_PURPOSE_ORDER, FIRST_CHOICE_BY_CATEGORY, SECOND_QUESTION_BY_CATEGORY } from './onboardingData.js';

function nextInCanonicalOrder(canonicalSelected, primary) {
  const idx = canonicalSelected.indexOf(primary);
  if (idx === -1) return canonicalSelected.find(id => id !== primary) ?? null;
  for (let i = 1; i <= canonicalSelected.length; i++) {
    const candidate = canonicalSelected[(idx + i) % canonicalSelected.length];
    if (candidate !== primary) return candidate;
  }
  return null;
}

export function resolvePrimaryPurpose(purposes, u2Answer = null) {
  if (!Array.isArray(purposes) || !purposes.length || purposes.includes('explore')) return null;
  const canonicalSelected = CANONICAL_PURPOSE_ORDER.filter(id => purposes.includes(id));
  if (!canonicalSelected.length) return null;
  if (purposes.length >= 3 && u2Answer && canonicalSelected.includes(u2Answer)) return u2Answer;
  return canonicalSelected[0];
}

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
