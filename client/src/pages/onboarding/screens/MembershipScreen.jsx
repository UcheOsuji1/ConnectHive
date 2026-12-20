import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../lib/api.js';
import { usePlan, startPlusCheckout } from '../../../lib/plan.js';
import { planCopy, planLimitsFrom, money, annualSavings } from '../../../lib/planCopy.js';
import Segmented from '../../../components/onboarding/Segmented.jsx';
import TrueHiveMark from '../../../components/TrueHiveMark.jsx';
import { CheckIcon } from '../../../components/onboarding/icons.jsx';

// Screen 10 — Free vs Plus from live billing data (GET /api/billing/plan):
// prices, trial, purchasesEnabled and the plan limits. Billing itself is
// untouched; Plus goes through the existing startPlusCheckout.
export default function MembershipScreen({ ctx }) {
  const { fire, advance, headingRef, isPreview, route } = ctx;
  const { plan } = usePlan();
  const [interval, setInterval_] = useState('month');
  const [summary, setSummary] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fire('paywall_viewed');
    api.get('/api/app-onboarding/summary').then(setSummary).catch(() => setSummary({}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const prices = plan?.prices ?? null;
  const trial = plan?.trial ?? { available: false, days: 7 };
  const purchasesEnabled = plan ? plan.purchasesEnabled !== false : false;
  const limits = planLimitsFrom(plan);
  const copy = planCopy(limits);
  const annual = annualSavings(prices, { floor: true });
  const onPlus = plan?.plan === 'plus';
  const trialing = plan?.plus?.status === 'trialing';

  function pickInterval(next) {
    setInterval_(next);
    fire('billing_period_selected', { interval: next });
  }

  async function chooseFree() {
    setBusy(true);
    fire('free_plan_selected');
    try {
      if (!isPreview) await api.put('/api/app-onboarding/state', { planChoice: 'free' });
    } catch { /* the choice is a record only; never block moving on */ }
    fire('screen_completed');
    await advance();
    setBusy(false);
  }

  async function choosePlus() {
    setError('');
    fire('plus_plan_selected', { interval });
    if (isPreview) {
      fire('screen_completed');
      await advance();
      return;
    }
    setBusy(true);
    try {
      // Save first, so returning from Checkout resumes at screen 11.
      const shareIdx = route.findIndex(s => s.screen === 'share');
      await api.put('/api/app-onboarding/state', {
        planChoice: 'plus_checkout', currentScreen: 'share', ...(shareIdx >= 0 ? { stepIndex: shareIdx } : {}),
      });
      fire('checkout_started', { interval });
      await startPlusCheckout(interval);
    } catch (e) {
      setError(e?.message || 'Checkout couldn’t start. Try again, or continue with Free.');
      setBusy(false);
    }
  }

  async function continueOnPlus() {
    fire('screen_completed');
    await advance();
  }

  const priceCents = prices ? (interval === 'year' ? prices.year : prices.month) : null;
  const price = priceCents != null ? money(priceCents) : '…';
  const unit = interval === 'year' ? 'year' : 'month';
  const note = !annual ? '' : interval === 'year'
    ? `About ${annual.perMonthLabel} a month, billed yearly. You save ${annual.savingsLabel}.`
    : `Billed monthly. Switch to annual anytime and save ${annual.percent}%.`;
  const renewal = `${price} a ${unit} plus any tax, renewing automatically until you cancel in Settings › Billing. One trial per account. US billing address required.`;
  const terms = trial.available
    ? `No charge today. We’ll remind you 2 days before your ${trial.days}-day trial ends. Then ${renewal}`
    : renewal;
  const freeJoins = limits.free.freeHiveJoins;
  const founding = summary?.areaShort && !summary?.onlineOnly
    ? `You’re one of TrueHive’s founding members in ${summary.areaShort}.`
    : 'You’re one of TrueHive’s founding members.';

  const perkList = (perks, gold) => (
    <ul className="onb-plan-perks">
      {perks.map(p => (
        <li key={p.text}>
          <span className={`onb-plan-check${gold ? ' is-gold' : ''}`}><CheckIcon /></span>
          <span>{p.strong && <strong>{p.strong}</strong>}{p.text}</span>
        </li>
      ))}
    </ul>
  );

  if (onPlus) {
    return (
      <div className="onb-content">
        <div className="onb-screen onb-plan-screen">
          <h1 ref={headingRef} tabIndex={-1} className="onb-h1 onb-plan-h1" style={{ outline: 'none' }}>You’re on TrueHive Plus</h1>
          <p className="onb-plan-line">{trialing ? 'Your free trial is active.' : 'Thanks for supporting TrueHive.'} Here’s what’s included.</p>
          <div className="onb-plan-card onb-plan-card-plus">
            <p className="onb-plan-eyebrow">{copy.plus.name} · {copy.plus.label}</p>
            {perkList(copy.plus.perks, true)}
          </div>
        </div>
        <div className="onb-sticky-actions">
          <button type="button" className="onb-primary-btn" onClick={continueOnPlus}>Continue</button>
        </div>
      </div>
    );
  }

  const plusCard = (
    <section className="onb-plan-card onb-plan-card-plus" aria-labelledby="onb-plan-plus">
      {trial.available && <span className="onb-plan-trial-pill">{trial.days} days free</span>}
      <p className="onb-plan-eyebrow" id="onb-plan-plus">{copy.plus.name} · {copy.plus.label}</p>
      <p className="onb-plan-price"><span className="onb-plan-amount">{price}</span> <span className="onb-plan-unit">/ {unit}</span></p>
      {note && <p className="onb-plan-note">{note}</p>}
      <p className="onb-plan-tagline">{copy.plus.tagline}</p>
      {perkList(copy.plus.perks, true)}
      {purchasesEnabled || isPreview ? (
        <button type="button" className="onb-primary-btn onb-plan-btn" onClick={choosePlus} disabled={busy || (!plan && !isPreview)}>
          {trial.available ? `Start ${trial.days}-day free trial` : 'Get Plus'}
        </button>
      ) : (
        <Link className="onb-secondary-btn onb-plan-btn" to="/subscriptions">See Plus</Link>
      )}
      <p className="onb-plan-terms">{terms}</p>
    </section>
  );

  const freeCard = (
    <section className="onb-plan-card onb-plan-card-free" aria-labelledby="onb-plan-free">
      <p className="onb-plan-eyebrow onb-plan-eyebrow-muted" id="onb-plan-free">{copy.free.name} · {copy.free.label}</p>
      <p className="onb-plan-price"><span className="onb-plan-amount">$0</span> <span className="onb-plan-unit">forever</span></p>
      <p className="onb-plan-tagline">{copy.free.tagline}</p>
      {perkList(copy.free.perks, false)}
      <button type="button" className="onb-secondary-btn onb-plan-btn onb-plan-free-btn" onClick={chooseFree} disabled={busy}>
        Continue with Free
      </button>
    </section>
  );

  return (
    <div className="onb-content onb-content-desktop-split onb-plan-content">
      <div className="onb-screen onb-plan-screen">
        <h1 ref={headingRef} tabIndex={-1} className="onb-h1 onb-plan-h1" style={{ outline: 'none' }}>Choose how you want to grow.</h1>
        <p className="onb-plan-line">Free is a full membership. Plus is for running more.</p>
        <Segmented
          className="onb-plan-toggle"
          label="Billing period"
          value={interval}
          onChange={pickInterval}
          options={[
            { value: 'month', label: 'Monthly' },
            { value: 'year', label: annual ? `Annual · save ${annual.percent}%` : 'Annual' },
          ]}
        />
        {error && <p className="onb-field-error onb-plan-error" role="alert">{error}</p>}
        {/* Plus first on mobile (and for screen readers); CSS puts Free on
            the left on desktop. */}
        <div className="onb-plan-grid">
          {plusCard}
          {freeCard}
        </div>
        <details className="onb-plan-details">
          <summary>What’s a paid Hive?</summary>
          <p>
            Some Hives charge a monthly membership for workshops, coaching or members-only resources. The owner sets the price.
            You don’t need Plus to join one, and it doesn’t count toward your {freeJoins ?? 'unlimited'} free Hives.
            Cancel anytime and keep access through the month.
          </p>
        </details>
        <p className="onb-plan-founding"><TrueHiveMark size={18} /> {founding}</p>
      </div>
    </div>
  );
}
