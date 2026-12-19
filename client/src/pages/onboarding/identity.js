// Client mirror of server/src/lib/appOnboardingIdentity.js's IDENTITIES
// (display copy only; scoring stays server-side). Appendix D copy.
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

const BY_ID = Object.fromEntries(IDENTITIES.map(i => [i.id, i]));

export function identityName(id) {
  return BY_ID[id]?.name ?? '';
}

// "The Ambitious Networker" → "Ambitious Networker"
export function bareName(id) {
  return identityName(id).replace(/^The\s+/, '');
}

// "an" before a vowel sound: "with an Ambitious Networker side", "with a Visionary side".
export function secondaryParts(id) {
  if (!id) return null;
  const bare = bareName(id);
  return { article: /^[AEIOU]/i.test(bare) ? 'an' : 'a', name: bare };
}

export function identityDescription(primary, secondary) {
  const p = BY_ID[primary]?.phrase;
  if (!p) return '';
  const s = secondary ? BY_ID[secondary]?.phrase : null;
  return s ? `You want ${p} and ${s}.` : `You want ${p}.`;
}
