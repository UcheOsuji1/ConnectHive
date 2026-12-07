import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import posthog, { isPostHogEnabled } from '../lib/posthog';

export const EARLY_ACCESS_BAR_HEIGHT = 34;

export function joinNames(names) {
  if (!names?.length) return '';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
// "LA and Orange County" only while the sole open metro is the los-angeles
// one (whose own data already spans both) — otherwise just the real names.
function shortAreaNames(names) {
  if (names.length === 1 && names[0] === 'Los Angeles area') return 'LA and Orange County';
  return joinNames(names);
}

// Prompt 95 — sits above the signed-out header everywhere that header
// renders, so this one component covers the landing page (via PublicHeader
// overlay), Product, Subscriptions, Safety/Privacy/Terms/Contact (via
// MarketingLayout -> Navbar -> PublicHeader) and, separately, the sign-in/
// sign-up pages' own minimal header. Renders nothing while earlyAccess is
// off or the status call hasn't resolved yet — "show nothing new."
export default function EarlyAccessBar() {
  const { siteStatus } = useAuth();
  if (!siteStatus?.earlyAccess) return null;
  const names = siteStatus.openAreaNames ?? [];

  return (
    <div className="early-access-bar" role="status">
      <span className="eab-desktop">
        Early access · Now letting people in from {joinNames(names)} a few at a time ·{' '}
      </span>
      <span className="eab-mobile">
        Early access in {shortAreaNames(names)} ·{' '}
      </span>
      <Link to="/early-access?from=bar" onClick={() => isPostHogEnabled && posthog.capture('early_access_bar_clicked')}>Get early access →</Link>
    </div>
  );
}

// The small "Early access" pill next to the wordmark in a signed-out header.
export function EarlyAccessTag({ dark = true }) {
  const { siteStatus } = useAuth();
  if (!siteStatus?.earlyAccess) return null;
  return <span className={`early-access-tag${dark ? '' : ' early-access-tag--light'}`}>Early access</span>;
}
