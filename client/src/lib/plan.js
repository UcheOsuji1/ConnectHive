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
