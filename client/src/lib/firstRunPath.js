// Where a signed-in user with no finished profile goes first. The old
// destination (/profile-setup) stays the default until `onboarding.needed`
// is true for this user (Prompt 111 §0.2 — flag on, not waitlisted, journey
// not completed, profile not finished). Every call site that used to
// hardcode navigate('/profile-setup') for a first-run user goes through
// this so the signal only has to be checked in one place.
export function firstRunPath(user) {
  if (user?.onboarding?.needed) return '/onboarding';
  return '/profile-setup';
}
