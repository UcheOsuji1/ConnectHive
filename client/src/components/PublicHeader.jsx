import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { goToFindYourHive } from './FindYourHiveCTA.jsx';
import EarlyAccessBar, { EarlyAccessTag, EARLY_ACCESS_BAR_HEIGHT } from './EarlyAccessBar.jsx';
import '../styles/public-header.css';
import '../styles/truehive-brand.css';

// The signed-out header, shared by the landing page and every public page
// (Navbar renders this whenever nobody is signed in). It matches the header in
// the landing page's hero section; Sign In and Find Your Hive are the original
// TrueHive buttons. Signed-in pages keep their own header in Navbar.
//
// overlay: used on the landing page, where the header sits transparently over
// the hero animation instead of being a fixed bar.

const NAV = [
  { label: 'Product', to: '/product' },
  { label: 'Subscriptions', to: '/subscriptions' },
  { label: 'Safety', to: '/safety' },
  { label: 'Support', to: '/contact' },
  { label: 'Download' },
  { label: 'Gift Cards' },
  { label: 'Events' },
];

export default function PublicHeader({ overlay = false }) {
  const { user, siteStatus } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const ref = useRef(null);
  const [scrolled, setScrolled] = useState(false);
  const earlyAccess = siteStatus?.earlyAccess === true;
  // The overlay header sits on the ivory hero, so it uses the light-background logo.
  const symbol = overlay ? 'truehive-mark' : 'truehive-symbol';
  const ctaLabel = earlyAccess ? 'Get early access' : 'Find Your Hive';

  // The fixed header is taller than the old 72px bar (and wraps to two rows on
  // phones), so publish its real height as --nav-h. Every page already pads
  // its content by --nav-h / --header-h, so nothing hides underneath it.
  // Prompt 95: the early-access bar sits above this header, so --nav-h also
  // grows by the bar's height while it's showing — the header's own CSS
  // `top` shifts down by the same amount (inline style below), so the two
  // stay stacked with no overlap at any width.
  useEffect(() => {
    if (overlay || !ref.current) return undefined;
    const root = document.documentElement;
    const apply = () => root.style.setProperty('--nav-h', `${Math.ceil(ref.current.getBoundingClientRect().height) + (earlyAccess ? EARLY_ACCESS_BAR_HEIGHT : 0)}px`);
    apply();
    const ro = 'ResizeObserver' in window ? new ResizeObserver(apply) : null;
    ro?.observe(ref.current);
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      ro?.disconnect();
      window.removeEventListener('scroll', onScroll);
      root.style.removeProperty('--nav-h');
    };
  }, [overlay, earlyAccess]);

  return (
    <>
      <EarlyAccessBar />
      <nav
        ref={ref}
        className={`th-public-header${overlay ? ' th-public-header--overlay' : ''}${scrolled ? ' scrolled' : ''}`}
        role="navigation"
        aria-label="Main navigation"
        style={earlyAccess ? { top: EARLY_ACCESS_BAR_HEIGHT } : undefined}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <Link to="/" className="th-ph-logo" aria-label="TrueHive home">
            <img
              className="th-ph-symbol"
              src={`/brand/${symbol}-128.png`}
              srcSet={`/brand/${symbol}-128.png 1x, /brand/${symbol}-256.png 2x, /brand/${symbol}-512.png 3x`}
              width="36" height="36" alt="" aria-hidden="true" draggable="false"
            />
            <span className={`th-oldgold-text${overlay ? ' th-oldgold-text--deep' : ''}`}>TrueHive</span>
          </Link>
          <EarlyAccessTag dark={!overlay} />
        </div>

        <div className="th-ph-links" aria-label="Site navigation">
          {NAV.map(({ label, to }) => {
            if (!to) return <span key={label} title="Coming soon">{label}</span>;
            const active = location.pathname === to;
            return (
              <Link key={label} to={to} className={active ? 'th-ph-active' : undefined} aria-current={active ? 'page' : undefined}>
                {label}
              </Link>
            );
          })}
        </div>

        <div className="th-ph-actions">
          <Link to="/login" className="nav-signin th-ph-signin">Sign In</Link>
          <button
            type="button"
            className="btn btn-primary btn-sm th-ph-cta"
            onClick={() => goToFindYourHive({ user, navigate, label: ctaLabel, source: 'header' })}
          >
            {ctaLabel}
          </button>
        </div>
      </nav>
    </>
  );
}
