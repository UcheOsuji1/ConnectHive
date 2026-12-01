import { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Navbar from '../components/Navbar.jsx';
import SettingsNav from '../components/settings/SettingsNav.jsx';
import PlanMeter from '../components/billing/PlanMeter.jsx';
import BillingPanel from '../components/billing/BillingPanel.jsx';
import { usePlan, trialDayNumber } from '../lib/plan.js';
import { api } from '../lib/api.js';
import { redirectToStripe } from '../lib/billingLinks.js';
import '../styles/billing.css';
import '../styles/settings-billing.css';

function money(cents) { return `$${(cents / 100).toFixed(2)}`; }
function day(iso) { return iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'; }

export default function SettingsBillingPage() {
  const navigate = useNavigate();
  const { plan, refresh: refreshPlan } = usePlan();
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setSummary(await api.get('/api/billing/summary')); }
    catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function act(path, redirect = false) {
    setBusy(true); setError('');
    try {
      const result = await api.post(path, {});
      if (redirect) redirectToStripe(result?.url, path.endsWith('/portal') ? 'portal' : 'checkout');
      else { await load(); await refreshPlan(); }
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  // The newest REAL Plus subscription — expired/incomplete_expired rows
  // with no invoice behind them are abandoned checkouts, never shown.
  const invoicedSubIds = new Set((summary?.invoices ?? []).map(i => i.subscription_id));
  const plusSub = (summary?.subscriptions ?? [])
    .filter(s => s.kind === 'plus')
    .find(s => !(['expired', 'incomplete_expired'].includes(s.status) && !invoicedSubIds.has(s.id)))
    ?? null;

  let stateCard = null;
  if (plusSub) {
    if (plusSub.status === 'processing' && plusSub.hasOpenCheckout) {
      stateCard = { label: 'Checkout unfinished', color: '#5e5244', bg: '#ece4d3', text: "You started Plus but didn't finish.", actionLabel: 'Resume checkout', action: () => act('/api/billing/checkout', true) };
    } else if (['past_due', 'unpaid'].includes(plusSub.status)) {
      stateCard = { label: 'Payment failed', color: '#9b2c1c', bg: '#fbe3dd', text: '3 days to update your card. Failed renewals keep paid access with a grace period.', actionLabel: 'Update card', action: () => act(`/api/billing/subscriptions/${plusSub.id}/portal`, true) };
    } else if (plusSub.status === 'trialing' && plusSub.cancel_at_period_end) {
      // Stripe ends the subscription at trial_end with no charge — never "Access ends".
      stateCard = { label: `Trial ends ${day(plusSub.access_until)}`, color: '#8a6510', bg: '#f3ead6', text: "Cancelled. You won't be charged.", actionLabel: 'Keep Plus', action: () => act(`/api/billing/subscriptions/${plusSub.id}/portal`, true) };
    } else if (plusSub.status === 'trialing') {
      // No bottom notice box for a plain in-progress trial — just the eyebrow pill.
      stateCard = { label: `Free trial · day ${trialDayNumber(plusSub.access_until)} of 7` };
    } else if (plusSub.cancel_at_period_end) {
      stateCard = { label: `Ends ${day(plusSub.paid_through)}`, color: '#8a6510', bg: '#f3ead6', text: 'Cancelled. Plus stays until then.', actionLabel: 'Keep Plus', action: () => act(`/api/billing/subscriptions/${plusSub.id}/portal`, true) };
    } else if (plusSub.status !== 'processing') {
      stateCard = { label: 'Active', color: '#2b6a35', bg: '#e6f2e7', text: `Renews ${day(plusSub.paid_through)} · ${money(plusSub.price_cents)}`, actionLabel: 'Manage', action: () => act(`/api/billing/subscriptions/${plusSub.id}/portal`, true) };
    }
  }

  return (
    <>
      <Navbar />
      <main className="bill-page" style={{ display: 'flex', gap: 40, paddingTop: 'calc(var(--nav-h, 64px) + 24px)' }}>
        <SettingsNav active="billing" />
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 24 }}>
          <h1 style={{ fontFamily: "'Cormorant Garamond',Georgia,serif", fontSize: 44, fontWeight: 600, margin: 0 }}>Billing &amp; subscriptions</h1>
          {error && <p className="bill-error bill-notice">{error}</p>}

          {!plan || !summary ? <p role="status">Loading your billing details…</p> : (
            <>
              {/* The dark plan card */}
              <section className="setbill-plan-card">
                <div className="setbill-plan-main">
                  <div className="setbill-plan-eyebrow">
                    Your plan
                    {stateCard && <span className="setbill-plan-pill" style={{ background: 'rgba(232,200,74,.18)', color: '#e8c84a' }}>{stateCard.label}</span>}
                  </div>
                  <h2 className="setbill-gold-text" style={{ fontFamily: "'Cormorant Garamond',Georgia,serif", fontSize: 44, fontWeight: 600, margin: '6px 0 4px' }}>
                    {plan.plan === 'plus' ? 'TrueHive Plus' : 'Free'}
                  </h2>
                  <p style={{ margin: 0, color: '#cfc6b6', fontSize: 15, lineHeight: 1.6 }}>
                    {plan.plan === 'plus' && plusSub
                      ? plusSub.status === 'trialing'
                        ? <>Trial ends {day(plusSub.access_until)}. Then {money(plusSub.price_cents)}/{plusSub.interval}.</>
                        : <>{plusSub.cancel_at_period_end ? 'Access ends' : 'Renews'} {day(plusSub.paid_through)}. {money(plusSub.price_cents)}/{plusSub.interval}.</>
                      : `Upgrade for ${money(plan.prices.month)}/month or ${money(plan.prices.year)}/year.`}
                  </p>
                  <div style={{ display: 'flex', gap: 12, marginTop: 22, flexWrap: 'wrap' }}>
                    {plan.plan === 'plus' && plusSub ? (
                      <>
                        {/* No dedicated switch-interval endpoint — the Stripe
                            portal is where a subscriber actually changes it. */}
                        <button type="button" className="setbill-btn setbill-btn--gold" disabled={busy} onClick={() => act(`/api/billing/subscriptions/${plusSub.id}/portal`, true)}>
                          Switch to {plusSub.interval === 'month' ? 'annual · save ' + Math.round((1 - plan.prices.year / (plan.prices.month * 12)) * 100) + '%' : 'monthly'}
                        </button>
                        {plusSub.hasCustomer && (
                          <button type="button" className="setbill-btn setbill-btn--outline" disabled={busy} onClick={() => act(`/api/billing/subscriptions/${plusSub.id}/portal`, true)}>Payment method &amp; invoices</button>
                        )}
                        {!plusSub.cancel_at_period_end && !['processing', 'canceled', 'expired', 'refunded', 'incomplete_expired'].includes(plusSub.status) && (
                          <button type="button" className="setbill-btn setbill-btn--text" disabled={busy} onClick={() => act(`/api/billing/subscriptions/${plusSub.id}/cancel`)}>Cancel {plusSub.status === 'processing' ? 'checkout' : plusSub.status === 'trialing' ? 'trial' : 'Plus'}</button>
                        )}
                      </>
                    ) : (
                      <Link to="/subscriptions" className="setbill-btn setbill-btn--gold">See Plus</Link>
                    )}
                  </div>
                </div>
                <div className="setbill-plan-meters">
                  <PlanMeter dark label="Hives you own" used={plan.limits.ownedHives.used} limit={plan.limits.ownedHives.limit} />
                  <PlanMeter dark label="Free Hives joined" used={plan.limits.freeHiveJoins.used} limit={plan.limits.freeHiveJoins.limit} />
                </div>
              </section>

              {stateCard?.text && (
                <div className="setbill-state-card" style={{ background: stateCard.bg }}>
                  <span className="setbill-state-pill" style={{ color: stateCard.color }}>{stateCard.label}</span>
                  <p>{stateCard.text}</p>
                  <button type="button" disabled={busy} onClick={stateCard.action}>{stateCard.actionLabel}</button>
                </div>
              )}

              {/* Everything else BillingPanel already does: paid-Hive
                  memberships, refunds, invoices, owner earnings, Connect,
                  the purchasesEnabled pause message. */}
              <BillingPanel hidePlusSection />
            </>
          )}
        </div>
      </main>
    </>
  );
}
