import { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import Navbar from '../components/Navbar.jsx';
import PublicHeader from '../components/PublicHeader.jsx';
import SiteFooter from '../components/SiteFooter.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { usePlan, startPlusCheckout } from '../lib/plan.js';
import { api } from '../lib/api.js';
import '../styles/subscriptions.css';

function money(cents) { return `$${(cents / 100).toFixed(2)}`; }

export default function SubscriptionsPage() {
  const { user, config, siteStatus } = useAuth();
  const earlyAccess = siteStatus?.earlyAccess === true;
  const { plan } = usePlan();
  const [interval, setInterval_] = useState('month');
  const [hasOpenCheckout, setHasOpenCheckout] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const prices = plan?.prices ?? config?.plusPrices ?? null;
  const trial = plan?.trial ?? config?.trial ?? { available: false };
  const purchasesEnabled = plan ? plan.purchasesEnabled !== false : config?.billing?.purchasesEnabled !== false;

  useEffect(() => {
    if (user && plan?.plan === 'free') {
      api.get('/api/billing/summary')
        .then(d => setHasOpenCheckout(Boolean(d.subscriptions?.some(s => s.kind === 'plus' && s.hasOpenCheckout))))
        .catch(() => {});
    } else {
      setHasOpenCheckout(false);
    }
  }, [user, plan?.plan]);

  const annual = useMemo(() => {
    if (!prices) return null;
    const monthlyOverYear = prices.month * 12;
    const savingsCents = monthlyOverYear - prices.year;
    return {
      percent: Math.round((savingsCents / monthlyOverYear) * 100),
      savingsLabel: money(savingsCents),
      perMonthLabel: money(Math.round(prices.year / 12)),
    };
  }, [prices]);

  async function handleUpgrade() {
    setError('');
    setBusy(true);
    try { await startPlusCheckout(interval); }
    catch (e) { setError(e.message); setBusy(false); }
  }

  const price = prices ? (interval === 'year' ? money(prices.year) : money(prices.month)) : '…';
  const per = interval === 'year' ? '/ year' : '/ month';
  const priceNote = !annual ? '' : interval === 'year'
    ? `Just ${annual.perMonthLabel} a month, billed yearly. You save ${annual.savingsLabel}.`
    : `Billed monthly. Switch to annual anytime and save ${annual.percent}%.`;

  // Prompt 95 — label only, no checkout/plan logic touched. Signed-out gets
  // the early-access label; a signed-in user who hasn't been let off the
  // waitlist yet (access_status='waiting', already on the /api/auth/me user
  // object — no billing code involved) can't check out at all, so the
  // button is disabled rather than silently failing at Checkout.
  function PlusCta({ className = 'subs-cta subs-cta--primary' }) {
    if (!user) return <Link to={earlyAccess ? '/early-access?from=subscriptions' : '/signup?next=%2Fsubscriptions'} className={className}>{earlyAccess ? 'Get early access' : trial.available ? 'Start 7-day free trial' : 'Get Plus'}</Link>;
    if (plan?.plan === 'plus') return <Link to="/settings/billing" className={className}>You're on Plus</Link>;
    if (earlyAccess && user.accessStatus === 'waiting') {
      return <button type="button" className={className} disabled>Available once you're in</button>;
    }
    return (
      <button type="button" className={className} disabled={busy || !purchasesEnabled} onClick={handleUpgrade}>
        {!purchasesEnabled ? 'Plus is temporarily unavailable' : hasOpenCheckout ? 'Resume checkout' : trial.available ? 'Start 7-day free trial' : 'Get Plus'}
      </button>
    );
  }

  return (
    <div className="subs-page">
      {user ? <Navbar /> : <PublicHeader />}

      <section className="subs-hero" style={{ paddingTop: user ? 'calc(var(--nav-h, 64px) + 56px)' : undefined }}>
        <div className="subs-eyebrow">Subscriptions</div>
        <h1 className="subs-serif">Free to belong. <em className="subs-gold-text" style={{ fontStyle: 'italic' }}>Plus</em> when you're ready to lead.</h1>
        <p>Joining Hives and running your first one is free. TrueHive Plus gives organizers room for more Hives and the tools to run paid memberships.</p>
        <div role="group" aria-label="Billing period" className="subs-toggle">
          <button type="button" aria-pressed={interval === 'month'} onClick={() => setInterval_('month')}>Monthly</button>
          <button type="button" aria-pressed={interval === 'year'} onClick={() => setInterval_('year')}>
            Annual {annual && <span style={{ marginLeft: 6, fontSize: 12, fontWeight: 700 }}>Save {annual.percent}%</span>}
          </button>
        </div>
      </section>

      {error && <p role="alert" style={{ textAlign: 'center', color: '#f0a98a' }}>{error}</p>}

      <section className="subs-cards">
        <div className="subs-card">
          <div>
            <div style={{ fontSize: 13, letterSpacing: '.14em', textTransform: 'uppercase', color: '#a89c88' }}>Free</div>
            <h2 className="subs-serif" style={{ fontSize: 40, fontWeight: 600, margin: '8px 0 6px' }}>Member</h2>
            <p style={{ margin: 0, color: '#a89c88', fontSize: 15, lineHeight: 1.5 }}>Find your people and start your first Hive.</p>
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <span className="subs-serif" style={{ fontSize: 64, fontWeight: 600 }}>$0</span><span style={{ color: '#a89c88' }}>forever</span>
          </div>
          {!user ? (
            <Link to="/signup" className="subs-cta subs-cta--outline">Get started free</Link>
          ) : (
            <span className="subs-cta subs-cta--outline" aria-disabled="true">{plan?.plan === 'plus' ? 'Included in Plus' : 'Your current plan'}</span>
          )}
          <ul className="subs-feature-list">
            <li><Check /><span><b style={{ color: '#f5f0e8' }}>Create 1</b> active Hive</span></li>
            <li><Check /><span><b style={{ color: '#f5f0e8' }}>Join up to 5</b> free Hives</span></li>
            <li><Check /><span>AI matching, chat, plans and every Hive tool</span></li>
            <li><Check /><span>Join paid Hives (priced by each owner)</span></li>
          </ul>
        </div>

        <div className="subs-card subs-card--plus">
          {trial.available && <div className="subs-trial-pill">{trial.days}-day{trial.days === 1 ? '' : 's'} free</div>}
          <div>
            <div style={{ fontSize: 13, letterSpacing: '.14em', textTransform: 'uppercase', color: '#e8c84a' }}>TrueHive Plus</div>
            <h2 className="subs-serif" style={{ fontSize: 40, fontWeight: 600, margin: '8px 0 6px' }}>Organizer</h2>
            <p style={{ margin: 0, color: '#cfc6b6', fontSize: 15, lineHeight: 1.5 }}>More Hives, unlimited joining, and paid memberships.</p>
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
              <span className="subs-serif subs-gold-text" style={{ fontSize: 64, fontWeight: 600 }}>{price}</span><span style={{ color: '#cfc6b6' }}>{per}</span>
            </div>
            {priceNote && <div style={{ fontSize: 14, color: '#a89c88', marginTop: 4 }}>{priceNote}</div>}
          </div>
          <PlusCta />
          {trial.available && <p style={{ margin: '-10px 0 0', fontSize: 13, color: '#a89c88', textAlign: 'center' }}>No charge today. We'll remind you 2 days before it ends.</p>}
          <ul className="subs-feature-list">
            <li><Check gold /><span>Everything in Free</span></li>
            <li><Check gold /><span><b style={{ color: '#f5f0e8' }}>Create up to 3</b> active Hives</span></li>
            <li><Check gold /><span><b style={{ color: '#f5f0e8' }}>Join unlimited</b> free Hives</span></li>
            <li><Check gold /><span><b style={{ color: '#f5f0e8' }}>Run paid Hives</b>: keep 90% of every membership, minus card processing</span></li>
            <li><Check gold /><span>Plus badge on your profile and Hives</span></li>
          </ul>
        </div>

        <div className="subs-card subs-card--note">
          <div style={{ fontSize: 13, letterSpacing: '.14em', textTransform: 'uppercase', color: '#a89c88' }}>Not a plan</div>
          <h2 className="subs-serif" style={{ fontSize: 36, fontWeight: 600, margin: 0, lineHeight: 1.1 }}>Paid Hive memberships</h2>
          <p style={{ margin: 0, color: '#cfc6b6', fontSize: 15, lineHeight: 1.6 }}>Some Hives charge a monthly membership for workshops, coaching or members-only resources. The owner sets the price.</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 14, color: '#ddd5c6' }}>
            <div style={{ display: 'flex', gap: 10 }}><span style={{ color: '#e8c84a' }}>01</span>You don't need Plus to join one</div>
            <div style={{ display: 'flex', gap: 10 }}><span style={{ color: '#e8c84a' }}>02</span>Doesn't count toward your free-Hive limit</div>
            <div style={{ display: 'flex', gap: 10 }}><span style={{ color: '#e8c84a' }}>03</span>Cancel anytime, keep access through the month</div>
          </div>
          <Link to="/product#paid" style={{ marginTop: 'auto', color: '#e8c84a', fontWeight: 600, textDecoration: 'none' }}>How paid Hives work →</Link>
        </div>
      </section>

      <section className="subs-compare-wrap">
        <h2 className="subs-serif" style={{ fontSize: 'clamp(30px,4vw,48px)', fontWeight: 600, textAlign: 'center', margin: '0 0 36px' }}>Compare plans</h2>
        <div className="subs-compare-table">
          <table>
            <thead><tr><th scope="col"></th><th scope="col">Free</th><th scope="col" style={{ color: '#e8c84a' }}>Plus</th></tr></thead>
            <tbody>
              <tr><th scope="row">Active Hives you can create</th><td>1</td><td style={{ color: '#f5f0e8', fontWeight: 600 }}>3</td></tr>
              <tr><th scope="row">Free Hives you can join</th><td>5</td><td style={{ color: '#f5f0e8', fontWeight: 600 }}>Unlimited</td></tr>
              <tr><th scope="row">AI matching, chat, plans, Hive tools</th><td>Included</td><td>Included</td></tr>
              <tr><th scope="row">Join paid Hives</th><td>Yes</td><td>Yes</td></tr>
              <tr><th scope="row">Run a paid Hive and get paid</th><td style={{ color: '#7d7262' }}>Not included</td><td style={{ color: '#f5f0e8', fontWeight: 600 }}>Keep 90%</td></tr>
              <tr><th scope="row">Plus badge</th><td style={{ color: '#7d7262' }}>Not included</td><td>Included</td></tr>
              <tr><th scope="row">Price</th><td>$0</td><td style={{ color: '#f5f0e8', fontWeight: 600 }}>{prices ? `${money(prices.month)}/mo or ${money(prices.year)}/yr` : '…'}</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="subs-faq-wrap">
        <h2 className="subs-serif" style={{ fontSize: 'clamp(30px,4vw,44px)', fontWeight: 600, textAlign: 'center', margin: '0 0 32px' }}>Questions</h2>
        <details className="subs-faq-item" open>
          <summary>What happens if I reach my limit?</summary>
          <p>Nothing breaks. You can keep using every Hive you're in. To create or join another, archive one you no longer need or upgrade to Plus.</p>
        </details>
        <details className="subs-faq-item">
          <summary>If I cancel Plus, do I lose my Hives?</summary>
          <p>No. They stay. Above the Free limits, you just can't create or join new ones until you're back under.</p>
        </details>
        {trial.available && (
          <details className="subs-faq-item">
            <summary>Can I get a free trial more than once?</summary>
            <p>One trial per account.</p>
          </details>
        )}
        <details className="subs-faq-item">
          <summary>Who can buy Plus?</summary>
          <p>Plus is available in the United States with a U.S. billing address. Payments are handled by Stripe.</p>
        </details>
      </section>

      <section className="subs-final">
        <h2 className="subs-serif">Start free. <em className="subs-gold-text">Grow with Plus.</em></h2>
        <div className="subs-final-actions">
          <PlusCta />
          <Link to="/find-your-hive" className="subs-cta subs-cta--outline">Find Your Hive</Link>
        </div>
      </section>

      <div className="subs-sticky-cta"><PlusCta /></div>

      {!user && <SiteFooter />}
    </div>
  );
}

function Check({ gold }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={gold ? '#e8c84a' : '#c9a24a'} strokeWidth="2" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="m5 12 4.5 4.5L19 7" />
    </svg>
  );
}
