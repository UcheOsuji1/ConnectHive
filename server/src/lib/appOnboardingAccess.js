// Who sees app onboarding v2 (Prompt 111 §0.1). Three independent gates,
// checked in order — the first one that applies wins:
//
//   1. APP_ONBOARDING_V2=true in env — hard override, same convention as
//      every other env-gated feature in this codebase.
//   2. The `app_onboarding_v2` site setting ('off' | 'testers' | 'everyone',
//      default 'testers' — seeded in schema.sql).
//   3. Under 'testers', a privileged tester: a site admin, a "+alias" of a
//      site admin's email (uche+test1@truehive.app counts when
//      uche@truehive.app admins), or an account flagged
//      exclude_from_stats (Prompt 91 test accounts) — the only way to get a
//      *fresh* non-admin test account into the flow without flipping the
//      switch for everyone.
import { getSetting } from './siteWaitlist.js';
import { siteAdminEmails } from './siteAdmin.js';

function splitEmail(email) {
  const lower = String(email || '').toLowerCase();
  const at = lower.indexOf('@');
  if (at === -1) return { local: lower, domain: '' };
  const local = lower.slice(0, at);
  const domain = lower.slice(at + 1);
  const plusIdx = local.indexOf('+');
  return { local: plusIdx === -1 ? local : local.slice(0, plusIdx), domain };
}

function isPlusAliasOfAdmin(email, adminEmails) {
  const { local, domain } = splitEmail(email);
  if (!domain) return false;
  return adminEmails.some(admin => {
    const a = splitEmail(admin);
    return a.local === local && a.domain === domain;
  });
}

// `user` needs `email` and `excludeFromStats`. Independent of the site
// setting's value — a privileged tester can always use /onboarding?preview=1
// and DELETE /api/app-onboarding, even when the setting is 'off' or
// 'everyone', because preview/reset are admin tools, not the rollout gate.
export function isPrivilegedTester(user) {
  const email = (user?.email || '').toLowerCase();
  if (!email) return false;
  const admins = siteAdminEmails();
  if (admins.includes(email)) return true;
  if (isPlusAliasOfAdmin(email, admins)) return true;
  return Boolean(user?.excludeFromStats);
}

export async function appOnboardingV2For(user) {
  if (process.env.APP_ONBOARDING_V2 === 'true') return true;
  const setting = (await getSetting('app_onboarding_v2')) ?? 'testers';
  if (setting === 'everyone') return true;
  if (setting === 'off') return false;
  return isPrivilegedTester(user);
}
