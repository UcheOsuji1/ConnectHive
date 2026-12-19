import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import PlanMeter from '../components/billing/PlanMeter.jsx';
import BillingPanel from '../components/billing/BillingPanel.jsx';
import { ConfirmDialog } from '../components/billing/BillingUI.jsx';
import { usePlan, trialDayNumber } from '../lib/plan.js';
import { api } from '../lib/api.js';
import { redirectToStripe } from '../lib/billingLinks.js';
import { useAuth } from '../context/AuthContext.jsx';
import '../styles/billing.css';
import '../styles/settings-billing.css';

function money(cents) { return `$${(cents / 100).toFixed(2)}`; }
function day(iso) { return iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'; }

export default function SettingsBillingPage() {
  const { plan, loading: planLoading, refresh: refreshPlan } = usePlan();
  const { user } = useAuth();
  const onboardingActive = user?.onboarding?.status === 'active';
  const activating = new URLSearchParams(window.location.search).get('billing') === 'activating';
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);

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
      else { setConfirmCancel(false); await load(); await refreshPlan(); }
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
      stateCard = { label: 'Checkout unfinished', text: "You started Plus but didn't finish.", actionLabel: 'Resume checkout', action: () => act('/api/billing/checkout', true) };
    } else if (['past_due', 'unpaid'].includes(plusSub.status)) {
      stateCard = { label: 'Payment failed', tone: 'danger', text: '3 days to update your card. Failed renewals keep paid access with a grace period.', actionLabel: 'Update card', action: () => act(`/api/billing/subscriptions/${plusSub.id}/portal`, true) };
    } else if (plusSub.status === 'trialing' && plusSub.cancel_at_period_end) {
      // Stripe ends the subscription at trial_end with no charge — never "Access ends".
      stateCard = { label: `Trial ends ${day(plusSub.access_until)}`, text: "Cancelled. You won't be charged.", actionLabel: 'Keep Plus', action: () => act(`/api/billing/subscriptions/${plusSub.id}/portal`, true) };
    } else if (plusSub.status === 'trialing') {
      // No bottom notice box for a plain in-progress trial — just the eyebrow pill.
      stateCard = { label: `Free trial · day ${trialDayNumber(plusSub.access_until)} of 7` };
    } else if (plusSub.cancel_at_period_end && plan?.plan === 'plus' && !plusSub.access_revoked && ['active', 'canceled'].includes(plusSub.status)) {
      stateCard = { label: `Ends ${day(plusSub.paid_through)}`, text: 'Cancelled. Plus stays until then.', actionLabel: 'Keep Plus', action: () => act(`/api/billing/subscriptions/${plusSub.id}/portal`, true) };
    } else if (plusSub.status === 'active') {
      stateCard = { label: 'Active', tone: 'success', text: `Renews ${day(plusSub.paid_through)} · ${money(plusSub.price_cents)}`, actionLabel: 'Manage', action: () => act(`/api/billing/subscriptions/${plusSub.id}/portal`, true) };
    } else {
      stateCard = { label: plusSub.status.replaceAll('_', ' ') };
    }
  }

  return (
    <div className="stn-billing" id="billing">
    {/* Prompt 111 §7.3: back from Plus Checkout mid-onboarding. Display
        only; activation itself is BillingPanel's verified-payment flow. */}
    {onboardingActive && activating && (
      <p className="bill-notice" role="status">
        <Link to="/onboarding" style={{ color: 'inherit', fontWeight: 600 }}>Plus is activating. Continue setting up your TrueHive →</Link>
      </p>
    )}
    {error && <p role="alert" className="bill-error bill-notice">{error}</p>}
    {!plan && !planLoading && <p role="alert">Could not load your plan details.</p>}

    {!plan || !summary ? (!error && (planLoading || plan) && <p role="status">Loading your billing details…</p>) : (
      <>
        {/* The dark plan card */}
        <section className="setbill-plan-card">
          <div className="setbill-plan-main">
            <div className="setbill-plan-eyebrow">
              Your plan
              {/* dm-fixed: sits on the fixed dark premium plan-card (settings-billing.css .setbill-plan-card), stays fixed with it */}
              {stateCard && <span className="setbill-plan-pill" style={{ background: 'rgba(232,200,74,.18)', color: '#e8c84a' }}>{stateCard.label}</span>}
            </div>
            <h2 className="setbill-gold-text" style={{ fontFamily: "'Cormorant Garamond',Georgia,serif", fontSize: 44, fontWeight: 600, margin: '6px 0 4px' }}>
              {plan.plan === 'plus' ? 'TrueHive Plus' : 'Free'}
            </h2>
            {/* dm-fixed: sits on the fixed dark premium plan-card (settings-billing.css .setbill-plan-card), stays fixed with it */}
            <p style={{ margin: 0, color: '#cfc6b6', fontSize: 15, lineHeight: 1.6 }}>
              {plan.plan === 'plus' && plusSub && ['active', 'trialing'].includes(plusSub.status)
                ? plusSub.status === 'trialing'
                  ? <>Trial ends {day(plusSub.access_until)}.{!plusSub.cancel_at_period_end && <> Then {money(plusSub.price_cents)}/{plusSub.interval}.</>}</>
                  : <>{plusSub.cancel_at_period_end ? 'Access ends' : 'Renews'} {day(plusSub.paid_through)}. {money(plusSub.price_cents)}/{plusSub.interval}.</>
                : plan.plan !== 'plus' && `Upgrade for ${money(plan.prices.month)}/month or ${money(plan.prices.year)}/year.`}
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
                    <button type="button" className="setbill-btn setbill-btn--text" disabled={busy} onClick={() => setConfirmCancel(true)}>Cancel {plusSub.status === 'trialing' ? 'trial' : 'Plus'}</button>
                  )}
                </>
              ) : summary.purchasesEnabled !== false ? (
                <Link to="/subscriptions" className="setbill-btn setbill-btn--gold">See Plus</Link>
              ) : null}
            </div>
          </div>
          <div className="setbill-plan-meters">
            <PlanMeter dark label="Hives you own" used={plan.limits.ownedHives.used} limit={plan.limits.ownedHives.limit} />
            <PlanMeter dark label="Free Hives joined" used={plan.limits.freeHiveJoins.used} limit={plan.limits.freeHiveJoins.limit} />
          </div>
        </section>

        {stateCard?.text && (
          <div className="setbill-state-card" data-tone={stateCard.tone}>
            <span className="setbill-state-pill">{stateCard.label}</span>
            <p>{stateCard.text}</p>
            {(stateCard.actionLabel === 'Resume checkout' || plusSub.hasCustomer) &&
              <button type="button" disabled={busy} onClick={stateCard.action}>{stateCard.actionLabel}</button>}
          </div>
        )}

        {/* Everything else BillingPanel already does: paid-Hive
            memberships, refunds, invoices, owner earnings, Connect,
            the purchasesEnabled pause message. */}
        <BillingPanel hidePlusSection />
        <ConfirmDialog open={confirmCancel && Boolean(plusSub)} title="Cancel TrueHive Plus?" busy={busy}
          onClose={() => setConfirmCancel(false)} confirmLabel="Confirm cancellation"
          onConfirm={() => act(`/api/billing/subscriptions/${plusSub.id}/cancel`)}>
          <p>Your plan ends at the end of the current billing period or trial. If you operate paid Hives, losing Plus pauses new subscriptions and schedules existing memberships to end at their paid-period boundaries.</p>
          {error && <p role="alert">{error}</p>}
        </ConfirmDialog>
      </>
    )}
    </div>
  );
}
