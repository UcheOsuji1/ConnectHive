import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

// The unverified-email notice used to render here, above every page's own
// <Navbar/>. Since Navbar is fixed-position and RequireAuth's own markup sits
// in normal flow ahead of it, the banner's top edge was visually covered by
// the fixed nav drawing over it. It now lives inside Navbar itself (see
// VerifyStrip in Navbar.jsx) so it can sit truly under the nav bar, on every
// page that renders one — logged-in or not, Navbar already branches on `user`.
export default function RequireAuth() {
  const { user, loading } = useAuth();
  const location = useLocation();
  const inSettings = location.pathname === '/settings' || location.pathname.startsWith('/settings/');

  if (loading) {
    return (
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        height: '100vh',
        background: '#f5f0e8',
      }}>
        <svg
          width="40" height="40" viewBox="0 0 40 40"
          style={{ animation: 'spin 0.8s linear infinite' }}
          aria-label="Loading"
        >
          <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
          <circle cx="20" cy="20" r="16" fill="none" stroke="#e9dfcf" strokeWidth="3" />
          <path d="M20 4 a16 16 0 0 1 16 16" fill="none" stroke="#c49a28" strokeWidth="3" strokeLinecap="round" />
        </svg>
      </div>
    );
  }

  if (!user) {
    const next = location.pathname + location.search;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }

  // Waitlist (Prompt 89) — a 'waiting' account can only use the waitlist
  // page itself, Settings and the consent screen; every other authenticated
  // route sends it back to /waitlist. Checked before youreInPending: a
  // waiting account is never also youreInPending.
  if (user.accessStatus === 'waiting' &&
      !inSettings && !['/waitlist', '/confirm-details'].includes(location.pathname)) {
    return <Navigate to="/waitlist" replace />;
  }

  // Let in but hasn't seen the "You're in" screen yet — route there first,
  // same way requireConsent routes to /confirm-details above. Behind
  // appOnboardingV2, screen 01 of the new journey takes over this moment
  // instead (Prompt 110).
  if (user.youreInPending && !inSettings) {
    const dest = user.appOnboardingV2 ? '/onboarding' : '/youre-in';
    if (location.pathname !== dest) return <Navigate to={dest} replace />;
  }

  // Signed in, let in, onboarding not finished — send through the new
  // onboarding journey (Prompt 111 §0.2). `onboarding.needed` is the real
  // signal (flag on, not waitlisted, journey not completed, profile not
  // finished) — it replaces 110's `!hasProfile` check, which never fired for
  // waitlist sign-ups (the waitlist already writes a `profiles.full_name`
  // row, so `hasProfile` was true for almost everyone and nobody who left
  // mid-journey was ever brought back). The exclusion list covers every
  // place onboarding itself, its hand-off, Settings, a Hive invite link, the
  // consent screen and the billing-return page need to render without being
  // bounced straight back.
  const EXCLUDED_PREFIXES = ['/onboarding', '/profile-setup', '/i/', '/confirm-details', '/logout'];
  if (user.onboarding?.needed && !inSettings &&
      !EXCLUDED_PREFIXES.some(p => location.pathname === p || location.pathname.startsWith(p))) {
    return <Navigate to="/onboarding" replace />;
  }

  // Hive invite (Prompt 90) — a remembered invite (from sign-up through a
  // Hive's link, or from using one once already active) is finished once
  // the profile is set up. Redirected to once per session only, keyed by
  // the code itself, so a user who navigates away to browse first isn't
  // trapped into bouncing back here on every render. Never mid-journey:
  // screen 07 writes the profile, which would otherwise yank an invite user
  // out of onboarding at 08 (Prompt 111 §9.4). Screen 12's "Enter TrueHive"
  // sends them to the invite itself.
  if (user.pendingHiveInvite && user.hasProfile &&
      !inSettings && location.pathname !== '/profile-setup' &&
      !location.pathname.startsWith('/onboarding') &&
      !location.pathname.startsWith('/i/')) {
    let alreadyRedirected = false;
    try { alreadyRedirected = sessionStorage.getItem('th_hi_redirected') === user.pendingHiveInvite.code; } catch { /* ignore */ }
    if (!alreadyRedirected) {
      try { sessionStorage.setItem('th_hi_redirected', user.pendingHiveInvite.code); } catch { /* ignore */ }
      return <Navigate to={`/i/${user.pendingHiveInvite.code}`} replace />;
    }
  }

  return <Outlet />;
}
