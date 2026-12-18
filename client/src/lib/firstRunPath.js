// Where a signed-in user with no profile goes first. The old destination
// (/profile-setup) stays the default until the onboarding v2 flag is on for
// this user — once it is, and they have no profile yet, they go through
// /onboarding instead. Every call site that used to hardcode
// navigate('/profile-setup') for a first-run user goes through this so the
// flag only has to be checked in one place.
export function firstRunPath(user) {
  if (user?.appOnboardingV2 && !user?.hasProfile) return '/onboarding';
  return '/profile-setup';
}
