// Plan usage (Prompt 92) — one fetch of /api/billing/plan, cached in
// context so every meter, badge and upgrade sheet reads the same numbers
// instead of each re-fetching. .js (not .jsx): the Provider is built with
// createElement so this file needs no JSX transform.
import { createContext, useContext, useState, useEffect, useCallback, createElement } from 'react';
import { api } from './api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { redirectToStripe } from './billingLinks.js';

const PlanContext = createContext(null);

export function PlanProvider({ children }) {
  const { user } = useAuth();
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!user) { setPlan(null); setLoading(false); return null; }
    setLoading(true);
    try {
      const data = await api.get('/api/billing/plan');
      setPlan(data);
      return data;
    } catch {
      setPlan(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => { void refresh(); }, [refresh]);

  return createElement(PlanContext.Provider, { value: { plan, loading, refresh } }, children);
}

// { plan, loading, refresh } — plan is null while loading or signed out.
export function usePlan() {
  const ctx = useContext(PlanContext);
  if (!ctx) throw new Error('usePlan must be used inside <PlanProvider>');
  return ctx;
}

// Reuses BillingPanel's own redirect helper — never a second implementation
// of the Stripe Checkout redirect.
export async function startPlusCheckout(interval) {
  const result = await api.post('/api/billing/checkout', { interval });
  redirectToStripe(result?.url, 'checkout');
}

// Trial day math (Prompt 93) — shared by the Settings/Billing plan card pill
// and the app-wide trial-ending banner, so "day N of 7" and "N days left"
// can never say different things for the same endsAt.
export function trialDaysLeft(endsAt) {
  return Math.max(0, Math.ceil((new Date(endsAt).getTime() - Date.now()) / 86400000));
}
export function trialDayNumber(endsAt, days = 7) {
  return Math.min(days, Math.max(1, days - trialDaysLeft(endsAt)));
}
