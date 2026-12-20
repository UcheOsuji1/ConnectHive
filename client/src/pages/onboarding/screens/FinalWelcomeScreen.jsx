import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { usePlan } from '../../../lib/plan.js';
import TrueHiveMark from '../../../components/TrueHiveMark.jsx';
import { BookmarkIcon, HexIcon, CheckIcon } from '../../../components/onboarding/icons.jsx';

// Screen 12 (Prompt 111 §9.1). The plan line reads the live plan, not the
// choice made on screen 10: someone who opened checkout and backed out is
// still on Free, and the line says so.
function planLine(plan) {
  if (plan?.plan === 'plus') {
    return plan?.plus?.status === 'trialing' ? 'Plan: TrueHive Plus (trial)' : 'Plan: TrueHive Plus';
  }
  return 'Plan: Member · Free';
}

export default function FinalWelcomeScreen({ ctx }) {
  const navigate = useNavigate();
  const { user, refreshUser } = useAuth();
  const { plan } = usePlan();
  const [summary, setSummary] = useState(null);
  const [entering, setEntering] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api.get('/api/app-onboarding/summary')
      .then(s => { if (!cancelled) setSummary(s); })
      .catch(() => { if (!cancelled) setSummary({}); });
    return () => { cancelled = true; };
  }, []);

  const first = summary?.firstName || '';
  const saved = summary?.savedHives ?? [];

  async function enter() {
    if (entering) return;
    setEntering(true);
    setError('');
    try {
      const done = await api.post('/api/app-onboarding/complete', {});
      ctx.fire('onboarding_completed', {
        duration_ms: done?.durationMs ?? null,
        route_length: ctx.route.length,
        purpose_count: ctx.purposes.length,
      });
      ctx.fire('homepage_entered');
      await refreshUser();
      const invite = user?.pendingHiveInvite?.code;
      if (invite) {
        try { sessionStorage.setItem('th_hi_redirected', invite); } catch { /* ignore */ }
        navigate(`/i/${invite}`, { replace: true });
      } else {
        navigate('/home?welcome=1', { replace: true });
      }
    } catch {
      ctx.fire('onboarding_error', { code: 'complete_failed' });
      setError('We couldn’t finish that. Please try again.');
      setEntering(false);
    }
  }

  return (
    <div className="onb-content">
      <div className="onb-screen onb-final">
        <div className="onb-final-mark" aria-hidden="true">
          <span className="onb-final-glow" />
          <span className="onb-final-mark-in"><TrueHiveMark size={120} /></span>
        </div>
        <h1 ref={ctx.headingRef} tabIndex={-1} className="onb-h1 onb-final-h1 onb-rise" style={{ animationDelay: '1s' }}>
          {first ? `Welcome to TrueHive, ${first}.` : 'Welcome to TrueHive.'}
        </h1>
        <p className="onb-final-body onb-rise" style={{ animationDelay: '1.3s' }}>
          Your Universe, your saved Hives and your next steps are waiting on your homepage.
        </p>
        {summary && (
          <ul className="onb-final-summary onb-rise" style={{ animationDelay: '1.6s' }}>
            {saved.length > 0 && (
              <li>
                <span className="onb-final-icon"><BookmarkIcon size={16} filled /></span>
                <span>{saved.length} Hive{saved.length === 1 ? '' : 's'} saved · {saved[0].name}</span>
              </li>
            )}
            <li>
              <span className="onb-final-icon"><CheckIcon size={14} /></span>
              <span>{planLine(plan)}</span>
            </li>
            {summary.draft?.name && (
              <li>
                <span className="onb-final-icon"><HexIcon size={16} /></span>
                <span>Hive draft saved · {summary.draft.name}</span>
              </li>
            )}
          </ul>
        )}
        {error && <p className="onb-field-error onb-plan-error" role="alert">{error}</p>}
      </div>
      <div className="onb-sticky-actions">
        <button type="button" className="onb-primary-btn" onClick={enter} disabled={entering}>
          {entering ? 'Entering…' : 'Enter TrueHive'}
        </button>
      </div>
    </div>
  );
}
