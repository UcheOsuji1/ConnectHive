// Single source of truth for "who counts" on the founder dashboard and the
// signup funnel (Prompt 91) — every real-people number and list on both
// pages excludes the same three groups: site admins, FUNNEL_EXCLUDE_EMAILS,
// and anyone marked exclude_from_stats (test/seed accounts). The Test & seed
// tab is the only place marked accounts appear.
import { siteAdminEmails } from './siteAdmin.js';
import { funnelExcludedEmails } from './funnelExclude.js';

// A SQL fragment selecting the user_id of every excluded user — admins and
// FUNNEL_EXCLUDE_EMAILS matched by email, plus every exclude_from_stats row.
// $N is the next bound parameter; callers splice the excluded-emails array
// into their own parameter list at that position.
export function excludedUserIdsSql(paramIndex) {
  return `(
    SELECT user_id FROM users
     WHERE exclude_from_stats = TRUE
        OR lower(email) = ANY($${paramIndex}::text[])
  )`;
}

export function excludedEmails() {
  return [...siteAdminEmails(), ...funnelExcludedEmails()];
}
