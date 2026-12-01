import { useCallback, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import TrueHiveMark from '../components/TrueHiveMark.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import PublicHeader from '../components/PublicHeader.jsx';
import SectionFrame from '../components/landing/SectionFrame.jsx';
import { landingSections } from '../components/landing/landingSections.js';
import { goToFindYourHive } from '../components/FindYourHiveCTA.jsx';
import { EARLY_ACCESS_BAR_HEIGHT } from '../components/EarlyAccessBar.jsx';
import '../styles/landing-sections.css';

// The only two static landing sections with a "Find Your Hive" CTA of their
// own (grep: `grep -n "Find Your Hive" client/public/landing/sections/**`).
// Each reads `?ea=1` off its own iframe src and relabels its own button —
// the parent page passes the state in rather than each section calling the API.
const EARLY_ACCESS_IFRAME_IDS = new Set(['01', '10']);

// New landing page (Nov 2026). The previous page is kept in
// LegacyLandingPage.jsx — point the "/" route back at it to roll back.
export default function LandingPage() {
  const { user, loading, siteStatus } = useAuth();
  const navigate = useNavigate();
  const earlyAccess = siteStatus?.earlyAccess === true;

  // Same rule as before: signed-in visitors go straight to Find Your Hive,
  // unless they arrived on a #link into the page.
  useEffect(() => {
    if (loading) return;
    if (user && !window.location.hash) navigate('/find-your-hive', { replace: true });
  }, [loading]); // eslint-disable-line react-hooks/exhaustive-deps

  // Buttons inside the sections that are marked data-th-action="…".
  const handleAction = useCallback((action, link) => {
    if (action === 'find-your-hive') {
      goToFindYourHive({ user, navigate, label: earlyAccess ? 'Get early access' : 'Find Your Hive', source: 'landing' });
    } else if (action.startsWith('scroll-to:')) {
      const id = action.slice('scroll-to:'.length);
      document.querySelector(`[data-section="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      console.warn('TrueHive landing: unknown button action', action, link);
    }
  }, [user, navigate, earlyAccess]);

  const handleNavigate = useCallback((path) => navigate(path), [navigate]);

  return (
    <>
      {/* Prompt 95: the early-access bar is fixed above everything, including
          this overlay header — the hero itself has to move down by the bar's
          height so the bar never covers it. Nothing else about the hero changes. */}
      <main id="truehive-landing" style={earlyAccess ? { marginTop: EARLY_ACCESS_BAR_HEIGHT } : undefined}>
        {/* The site header, laid over the hero (the hero's own copy is hidden). */}
        <PublicHeader overlay />
        {landingSections.map((s) => (
          <SectionFrame key={s.id} {...s}
            src={earlyAccess && EARLY_ACCESS_IFRAME_IDS.has(s.id) ? `${s.src}?ea=1` : s.src}
            onAction={handleAction} onNavigate={handleNavigate} />
        ))}
      </main>

      {/* Plans band — the one landing-page addition from Prompt 92's
          ProductPlans.dc.html, directly above the footer. Nothing else on
          this page changed. */}
      <section style={{ padding: '56px 32px', background: '#0a0705' }}>
        <div style={{
          maxWidth: 1100, margin: '0 auto', display: 'flex', alignItems: 'center', gap: 32,
          background: 'radial-gradient(ellipse at left,rgba(201,162,74,.16),transparent 70%), #0d0907',
          border: '1px solid rgba(201,162,74,.25)', borderRadius: 28, padding: '36px 44px', flexWrap: 'wrap',
        }}>
          <TrueHiveMark size={56} />
          <div style={{ flex: 1, minWidth: 320, color: '#f5f0e8', fontFamily: "'DM Sans',system-ui,sans-serif" }}>
            <h2 style={{ fontFamily: "'Cormorant Garamond',Georgia,serif", fontSize: 36, fontWeight: 600, margin: '0 0 6px', color: '#f5f0e8' }}>
              Free to join. <em style={{ color: '#e8c84a', fontStyle: 'italic' }}>Plus when you lead.</em>
            </h2>
            <p style={{ margin: 0, color: '#cfc6b6', fontSize: 16 }}>Join up to 5 Hives and run 1 for free. Plus unlocks 3 Hives, unlimited joining and paid memberships.</p>
          </div>
          <Link to="/subscriptions" style={{ border: '1px solid rgba(232,200,74,.6)', color: '#e8c84a', textDecoration: 'none', fontWeight: 700, padding: '14px 24px', borderRadius: 999 }}>
            Compare plans
          </Link>
        </div>
      </section>

      <SiteFooter />
    </>
  );
}
