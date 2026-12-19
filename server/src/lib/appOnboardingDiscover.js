// Prompt 111 Phase 6 — pure helpers for screen 09 (recommendations, fallback,
// Hive drafts). No queries here; the controller supplies the data.
import { CANONICAL_PURPOSE_ORDER } from './appOnboarding.js';

// Onboarding purpose → Hive category key (CATEGORY_NAME_MAP's keys). Note
// events → 'event' here, while profiles.connection_purposes uses 'events'.
export const HIVE_CATEGORY_BY_PURPOSE = {
  friends: 'social', career: 'professional', travel: 'travel',
  projects: 'project', events: 'event', passions: 'specialized',
};
export const HIVE_CATEGORY_LABELS = {
  social: 'Social Groups', professional: 'Professional Networking', travel: 'Travel Buddies',
  project: 'Project Collaboration', event: 'Event Buddies', specialized: 'Specialized Groups',
};
const DRAFT_NOUN = {
  friends: 'Club', career: 'Network', travel: 'Crew', projects: 'Builders', events: 'Crew', passions: 'Circle',
};

export function hiveCategoryKeysFor(purposes) {
  const real = CANONICAL_PURPOSE_ORDER.filter(p => (purposes ?? []).includes(p));
  if (!real.length || (purposes ?? []).includes('explore')) return Object.values(HIVE_CATEGORY_BY_PURPOSE);
  return real.map(p => HIVE_CATEGORY_BY_PURPOSE[p]);
}

// Orange County cities inside the 'los-angeles' launch metro, so an Irvine
// member's draft reads "OC …" rather than "LA …". The metros table has no
// short names or counties, hence this small map.
const OC_CITIES = new Set([
  'aliso viejo', 'anaheim', 'brea', 'buena park', 'costa mesa', 'coto de caza', 'cypress', 'dana point',
  'fountain valley', 'fullerton', 'garden grove', 'huntington beach', 'irvine', 'la habra', 'la palma',
  'ladera ranch', 'laguna beach', 'laguna hills', 'laguna niguel', 'laguna woods', 'lake forest',
  'los alamitos', 'mission viejo', 'newport beach', 'orange', 'placentia', 'rancho santa margarita',
  'san clemente', 'san juan capistrano', 'santa ana', 'seal beach', 'stanton', 'tustin', 'villa park',
  'westminster', 'yorba linda', 'orange county',
]);
const METRO_SHORT = { 'los-angeles': 'LA', 'new-york': 'NYC', 'san-francisco': 'SF' };

// "LA" / "OC" / "Long Beach", or the metro name without " area", or null.
export function areaShortFor({ placeLabel = null, metroKey = null, metroName = null } = {}) {
  const city = String(placeLabel ?? '').split(',')[0].trim().toLowerCase();
  if (metroKey === 'los-angeles' || !metroKey) {
    if (city === 'long beach') return 'Long Beach';
    if (OC_CITIES.has(city)) return 'OC';
  }
  if (metroKey && METRO_SHORT[metroKey]) return METRO_SHORT[metroKey];
  if (metroName) return metroName.replace(/\s+area$/i, '');
  return null;
}

// Human list of open areas for "Widen your area": the LA launch metro covers
// LA County, Orange County and Long Beach, so it's named for all three.
export function areaNamesFor(openMetros) {
  const names = (openMetros ?? []).map(m => (m.metro_key === 'los-angeles'
    ? 'LA, Orange County and Long Beach'
    : String(m.name ?? m.metro_key).replace(/\s+area$/i, '')));
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

// Words that make a draft name read badly ("LA Coffee culture Club").
const FILLER = new Set(['culture', 'scene', 'lovers', 'lover', 'fans', 'fan', 'enthusiasts', 'trying', 'new',
  'the', 'and', '&', 'of', 'a', 'an', 'my', 'your', 'local']);

function titleWord(w) {
  if (/^[A-Z0-9]{2,}$/.test(w)) return w; // AI, DJ, NBA stay as they are
  return w.charAt(0).toUpperCase() + w.slice(1);
}

// "☕ Coffee culture" → "Coffee"; "🤖 AI / Machine Learning" → "AI";
// "🎲 Board Games" → "Board Games"; "🎤 Hip-Hop / Rap" → "Hip-Hop".
export function draftInterestWord(chip) {
  const label = String(chip ?? '').replace(/^[^\p{L}\p{N}]+/u, '').split(' / ')[0].trim();
  const words = label.split(/\s+/).filter(w => w && !FILLER.has(w.toLowerCase()));
  return words.slice(0, 2).map(titleWord).join(' ');
}

export function stripEmoji(chip) {
  return String(chip ?? '').replace(/^[^\p{L}\p{N}]+/u, '').trim();
}

// Deterministic draft, no AI. `interests` are the chosen taxonomy strings.
export function buildHiveDraft({ purposes = [], primaryPurpose = null, interests = [], areaShort = null, onlineOnly = false } = {}) {
  const purpose = primaryPurpose && HIVE_CATEGORY_BY_PURPOSE[primaryPurpose]
    ? primaryPurpose
    : CANONICAL_PURPOSE_ORDER.find(p => purposes.includes(p)) ?? 'friends';
  const categoryKey = HIVE_CATEGORY_BY_PURPOSE[purpose];
  const noun = DRAFT_NOUN[purpose];
  let word = '';
  for (const chip of interests) { word = draftInterestWord(chip); if (word) break; }
  if (word.toLowerCase().endsWith(noun.toLowerCase())) word = word.slice(0, -noun.length).trim();
  const area = onlineOnly ? 'Online' : (areaShort || '');
  const name = [area, word, noun].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  const tags = interests.slice(0, 3).map(stripEmoji).filter(Boolean);
  const where = onlineOnly || !areaShort ? 'online every week' : `weekly meetups around ${areaShort}`;
  const description = [HIVE_CATEGORY_LABELS[categoryKey], tags.join(', '), where].filter(Boolean).join(' · ');
  return { name, categoryKey, description, tags, locationType: onlineOnly ? 'online' : 'in-person' };
}

// Plain-language reasons only — never anything that reads as a score.
export function sanitizeReasons(reasons) {
  return (Array.isArray(reasons) ? reasons : [])
    .filter(r => typeof r === 'string' && !/score|\d+\s*%|percent|match strength/i.test(r))
    .slice(0, 3);
}

// Display fields only. match_score / purpose_score / people_score never leave.
export function toDisplayHive(h) {
  return {
    id: h.hive_id,
    name: h.hive_name,
    category: h.category_name,
    location: h.location ?? null,
    location_type: h.location_type ?? null,
    member_count: Number(h.member_count ?? 0),
    distance: h.distance_miles ?? null,
    logo_url: h.logo_url ?? null,
    banner_url: h.banner_url ?? null,
    tags: Array.isArray(h.tags) ? h.tags.slice(0, 3) : [],
    collab: h.collab
      ? { openRoles: (h.collab.openRoles ?? []).map(r => r.title).filter(Boolean).slice(0, 3) }
      : null,
    reasons: sanitizeReasons(h.reasons),
    viewer_fits: h.viewer_fits !== false,
  };
}
