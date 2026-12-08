import { Link } from 'react-router-dom';
import TrueHiveMark from './TrueHiveMark.jsx';
import TrueHiveWordmark from './TrueHiveWordmark.jsx';

// Shared dark header for every admin page (Prompt 91) — unifies the
// Dashboard/Waitlist/Funnel/Reports nav that used to be hand-copied (with
// drifting link sets) into AdminWaitlistPage, AdminFunnelPage,
// AdminReportsPage and AdminNewsletterPage. `active` highlights the current
// page in gold, same as the mockups.
const NAV = [
  { key: 'dashboard',   label: 'Dashboard',   to: '/admin/dashboard' },
  { key: 'waitlist',    label: 'Waitlist',    to: '/admin/waitlist' },
  { key: 'funnel',      label: 'Funnel',      to: '/admin/funnel' },
  { key: 'reports',     label: 'Reports',     to: '/admin/reports' },
  { key: 'newsletter',  label: 'Newsletter',  to: '/admin/newsletter' },
  { key: 'monetization', label: 'Monetization', to: '/admin/monetization' },
];

export default function AdminHeader({ active }) {
  return (
    <header style={{ background: 'var(--th-text)', color: 'var(--th-bg)' }}>
      <div style={{ maxWidth: 1280, margin: '0 auto', padding: '14px 24px', display: 'flex', alignItems: 'center', gap: 24, flexWrap: 'wrap' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <TrueHiveMark size={26} />
          <span style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <TrueHiveWordmark variant="dark" size={22} />
            <span style={{ fontSize: 13, color: 'color-mix(in srgb, var(--th-bg) 73%, var(--th-muted) 27%)', fontWeight: 500 }}>Admin</span>
          </span>
        </span>
        <nav style={{ display: 'flex', gap: 18, fontSize: 14, flexWrap: 'wrap' }}>
          {NAV.map(item => (
            item.key === active
              ? <span key={item.key} style={{ color: 'color-mix(in srgb, var(--th-highlight) 85%, var(--th-card) 15%)', fontWeight: 700 }}>{item.label}</span>
              : <Link key={item.key} to={item.to} style={{ color: 'color-mix(in srgb, var(--th-bg) 73%, var(--th-muted) 27%)', textDecoration: 'none' }}>{item.label}</Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
