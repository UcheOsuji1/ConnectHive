// Prompt 120: the words B1 drives (screen 08's paragraph line and the
// homepage tip). Pure, no queries, so identityCard.js can use it. The
// ranking signals for screen 09 live in blockers.js. B1 is private: none of
// this ever reaches a card front, a profile, a share image or another member.

export const BLOCKER_IDS = ['like', 'starting', 'time', 'flake', 'where', 'nearby', 'industry'];

// The member's picks in the order they made them, 'none' and unknown ids
// dropped. [] for skipped, unanswered or "Nothing really".
export function blockersFrom(responses = {}) {
  const r = responses?.B1;
  if (!r || r.skipped || !Array.isArray(r.answer)) return [];
  return r.answer.filter(id => BLOCKER_IDS.includes(id)).slice(0, 2);
}

// Screen 08 only (getCard with context=onboarding). Says it back once, about
// the first pick.
const PARAGRAPH_LINE = {
  like: 'You said finding people who get you is the hard part, so we rank Hives by the interests you share.',
  starting: 'You said starting the conversation is the hard part, so we point you to Hives with a plan you can simply say yes to.',
  time: 'You said finding time is the hard part, so we look for Hives that pick a time with a quick vote.',
  flake: 'You said plans tend to fall through, so we favor Hives where plans have a time, a place and people saying “I’m in.”',
  where: 'You said knowing where to go is the hard part, so we favor Hives whose plans come with a place.',
  nearby: 'You said there’s no one nearby, so we put the Hives closest to you first.',
  industry: 'You said meeting people in your industry is the hard part, so professional Hives in your field come first.',
};
export function paragraphLine(responses) {
  const [first] = blockersFrom(responses);
  return first ? PARAGRAPH_LINE[first] : null;
}

// Homepage, first weeks only (the module itself disappears after 30 days).
const HOME_TIP = {
  like: { text: 'Add a few more interests. Each one sharpens which Hives we suggest.', cta: 'Add interests', link: '/profile/edit#ps-s3' },
  starting: { text: 'Skip the hello. Tapping “I’m in” on a plan is the easiest first message there is.', cta: 'Find a plan', link: '/find-your-hive' },
  time: { text: 'When a Hive asks “When works?”, tap every time you could make. The time most people can do wins.', cta: null, link: null },
  flake: { text: 'Tap “I’m in” on one plan this week. Everyone going gets a reminder before it starts.', cta: 'Find a plan', link: '/find-your-hive' },
  where: { text: 'Start with a Hive’s upcoming plans. Each one comes with a time and a place.', cta: 'Browse Hives', link: '/find-your-hive' },
  nearby: { text: 'Set how far you’ll travel, and we’ll only suggest Hives you can actually get to.', cta: 'Set your distance', link: '/find-your-hive' },
  industry: { text: 'Add your skills. Professional Hives use them to find people in your field.', cta: 'Add skills', link: '/profile/edit#ps-s4' },
};
export function homeTip(responses) {
  const [first] = blockersFrom(responses);
  if (!first) return null;
  return { blocker: first, ...HOME_TIP[first] };
}
