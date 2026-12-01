import { Link, useLocation } from 'react-router-dom';
import '../../styles/settings-nav.css';

// Shared left nav for Settings pages (Prompt 92's SettingsBilling.dc.html).
// Account/Notifications/Privacy are anchors on the main Settings page since
// that page has no sub-routes of its own; Profile and Billing are real
// pages. Stacks horizontally on phones via settings-nav.css.
const ITEMS = [
  { key: 'account',       label: 'Account',               to: '/settings#account' },
  { key: 'profile',       label: 'Profile',                to: '/profile' },
  { key: 'notifications', label: 'Notifications',          to: '/settings#notifications' },
  { key: 'billing',       label: 'Billing & subscriptions', to: '/settings/billing' },
  { key: 'privacy',       label: 'Privacy & safety',       to: '/settings#privacy' },
];

export default function SettingsNav({ active }) {
  const location = useLocation();
  return (
    <nav aria-label="Settings" className="stn-nav">
      {ITEMS.map(item => {
        const isActive = active ? active === item.key : location.pathname + location.hash === item.to;
        return (
          <Link key={item.key} to={item.to} aria-current={isActive ? 'page' : undefined} className={`stn-item${isActive ? ' stn-item--active' : ''}`}>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
