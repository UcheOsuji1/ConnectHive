import { useState } from 'react';
import { Link } from 'react-router-dom';
import { usePlan, trialDaysLeft } from '../../lib/plan.js';

const DISMISS_KEY = 'th_trial_strip_dismissed_until';

function isDismissedToday() {
  try {
    const until = localStorage.getItem(DISMISS_KEY);
    return !!until && new Date() < new Date(until);
  } catch {
    return false;
  }
}
function dismissUntilTomorrow() {
  try {
    const tomorrow = new Date();
    tomorrow.setHours(24, 0, 0, 0);
    localStorage.setItem(DISMISS_KEY, tomorrow.toISOString());
  } catch { /* private window / storage blocked — strip just won't stay hidden */ }
}

function money(cents) { return `$${(cents / 100).toFixed(2)}`; }
function day(iso) { return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }

// Prompt 93 — same pattern as VerifyStrip.jsx, rendered from Navbar on every
// signed-in page. Shows only while a Plus trial has 2 or fewer days left.
export default function TrialEndingStrip() {
  const { plan } = usePlan();
  const [dismissed, setDismissed] = useState(isDismissedToday);

  const trialing = plan?.plan === 'plus' && plan?.plus?.status === 'trialing' && plan?.trial?.endsAt;
  const daysLeft = trialing ? trialDaysLeft(plan.trial.endsAt) : null;
  if (!trialing || daysLeft > 2 || dismissed) return null;

  const whenLabel = daysLeft <= 0 ? 'today' : daysLeft === 1 ? 'in 1 day' : `in ${daysLeft} days`;

  return (
    <div className="trial-strip" role="status">
      <span className="trial-strip-text">
        Your Plus trial ends <strong>{whenLabel}</strong> ({day(plan.trial.endsAt)}). You'll be charged {money(plan.plus.priceCents)} then.{' '}
        <Link to="/settings/billing" className="trial-strip-link">Manage trial</Link>
      </span>
      <button className="trial-strip-close" onClick={() => { dismissUntilTomorrow(); setDismissed(true); }} aria-label="Dismiss">
        ×
      </button>
    </div>
  );
}
