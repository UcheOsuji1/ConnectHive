// Shared "is this profile finished" condition — the signup funnel
// (funnelController.js) and app-onboarding's "needs onboarding" signal
// (appOnboardingAccess.js) must agree on exactly one definition, or a
// profile the funnel calls finished could still get pulled back into
// onboarding, or vice versa.
//
// Skills is deliberately NOT required (Prompt 111 decision 10): onboarding
// now defers skills to the homepage checklist, so a "finished" profile here
// only needs a name, age, location, at least one interest and at least one
// connection purpose.
export function profileFinishedSql(alias = 'p') {
  return `(
    ${alias}.user_id IS NOT NULL
    AND ${alias}.full_name IS NOT NULL AND ${alias}.full_name <> ''
    AND ${alias}.age IS NOT NULL
    AND COALESCE(${alias}.location, '') <> ''
    AND COALESCE(jsonb_array_length(${alias}.interests), 0) > 0
    AND COALESCE(jsonb_array_length(${alias}.connection_purposes), 0) > 0
  )`;
}
