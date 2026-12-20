// Prompt 112 §7 — `/find-your-hive?cat=<key>` preselects a category. Keys
// are the Hive category keys (as on screen 09's "Related communities"),
// plus `events`, the profile-purpose spelling of `event`. Anything else is
// ignored.
export const CATEGORY_PARAM_TO_KEY = Object.freeze({
  social: 'social',
  professional: 'professional',
  travel: 'travel',
  project: 'project',
  event: 'event',
  events: 'event',
  specialized: 'specialized',
});

export function categoryKeyFromParam(value) {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(CATEGORY_PARAM_TO_KEY, v) ? CATEGORY_PARAM_TO_KEY[v] : null;
}
