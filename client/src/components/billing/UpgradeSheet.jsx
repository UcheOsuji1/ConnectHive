import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { usePlan, startPlusCheckout } from '../../lib/plan.js';
import PlanMeter from './PlanMeter.jsx';
import '../../styles/upgrade-sheet.css';

function lastSeenLabel(lastSeenAt) {
  if (!lastSeenAt) return { text: 'No activity from you yet', stale: true };
  const days = Math.floor((Date.now() - new Date(lastSeenAt).getTime()) / 86400000);
  if (days >= 30) return { text: `No activity from you in ${days} days`, stale: true };
  if (days === 0) return { text: 'Active today', stale: false };
  return { text: `Last active ${days} day${days === 1 ? '' : 's'} ago`, stale: false };
}

// The free-plan-limit upgrade sheet (Prompt 92) — two variants of the same
// dialog: `create` (LimitCreate.dc.html, centered modal) for the owned-Hive
// limit, `join` (LimitJoin.dc.html, right-side panel / bottom sheet under
// 640px) for the free-Hive-joins limit. Both read live usage from
// usePlan() and never hardcode a number.
export default function UpgradeSheet({ variant, hiveName, onClose, onContinueJoin }) {
  const { plan, refresh } = usePlan();
  const dialogRef = useRef(null);
  const [freeHives, setFreeHives] = useState(null);
  const [ownedHive, setOwnedHive] = useState(null);
  const [leavingId, setLeavingId] = useState(null);
  const [confirmLeaveId, setConfirmLeaveId] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (variant === 'join') {
      api.get('/api/billing/plan/free-hives').then(d => setFreeHives(d.hives ?? [])).catch(() => setFreeHives([]));
    } else {
      api.get('/api/hives/mine').then(d => setOwnedHive((d.hives ?? []).find(h => h.role === 'owner') ?? null)).catch(() => setOwnedHive(null));
    }
  }, [variant]);

  // Focus trap + Escape + return focus to the trigger — same pattern
  // HiveInviteModal.jsx already uses.
  useEffect(() => {
    const previous = document.activeElement;
    const dialog = dialogRef.current;
    dialog?.querySelector('button, a[href]')?.focus();
    function onKey(e) {
      if (e.key === 'Escape') onClose();
      if (e.key !== 'Tab') return;
      const controls = [...dialog.querySelectorAll('button:not(:disabled), a[href], input, select, textarea')].filter(el => el.offsetParent !== null);
      const first = controls[0], last = controls.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    }
    dialog.addEventListener('keydown', onKey);
    return () => { dialog.removeEventListener('keydown', onKey); previous?.focus(); };
  }, [onClose]);

  async function handleUpgrade() {
    setError('');
    setBusy(true);
    try { await startPlusCheckout('month'); }
    catch (e) { setError(e.message); setBusy(false); }
  }

  async function handleLeave(hive) {
    setLeavingId(hive.hiveId);
    setError('');
    try {
      await api.post(`/api/hives/${hive.hiveId}/leave`, {});
      setConfirmLeaveId(null);
      setFreeHives(prev => (prev ?? []).filter(h => h.hiveId !== hive.hiveId));
      const updated = await refresh();
      const joins = updated?.limits?.freeHiveJoins;
      if (joins && (joins.limit == null || joins.used < joins.limit)) {
        onContinueJoin?.();
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLeavingId(null);
    }
  }

  const purchasesEnabled = plan?.purchasesEnabled !== false;
  const trialAvailable = plan?.trial?.available === true;

  if (variant === 'create') {
    return (
      <div className="ups-create-overlay" onClick={onClose}>
        <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="ups-lc-title" className="ups-create-modal" onClick={e => e.stopPropagation()}>
          <div style={{ background: 'linear-gradient(135deg,#1e160b,#3a2a10)', padding: '32px 36px', color: '#f5f0e8', position: 'relative' }}>
            <button type="button" aria-label="Close" onClick={onClose}
              style={{ position: 'absolute', top: 18, right: 18, width: 44, height: 44, borderRadius: '50%', border: 0, background: 'rgba(245,240,232,.1)', color: '#f5f0e8', fontSize: 20, cursor: 'pointer' }}>×</button>
            <div style={{ fontSize: 12, letterSpacing: '.14em', textTransform: 'uppercase', color: '#e8c84a' }}>Free plan limit</div>
            <h2 id="ups-lc-title" style={{ fontFamily: "'Cormorant Garamond',Georgia,serif", fontSize: 38, fontWeight: 600, margin: '8px 0 18px', lineHeight: 1.1 }}>
              You're already running your free Hive
            </h2>
            {plan && <PlanMeter dark label="Active Hives you own" used={plan.limits.ownedHives.used} limit={plan.limits.ownedHives.limit} />}
          </div>
          <div style={{ padding: '28px 36px 32px', display: 'flex', flexDirection: 'column', gap: 16, background: 'var(--th-card)', color: 'var(--th-text)' }}>
            {error && <p role="alert" style={{ color: 'var(--th-danger)', margin: 0, fontSize: 14 }}>{error}</p>}
            <div style={{ border: '1.5px solid var(--th-gold)', borderRadius: 20, padding: '20px 22px', display: 'flex', gap: 18, alignItems: 'center', background: 'color-mix(in srgb, var(--th-gold) 10%, var(--th-card))', flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 200 }}>
                <div style={{ fontWeight: 700, fontSize: 17 }}>Upgrade to Plus</div>
                <div style={{ fontSize: 14, color: 'var(--th-muted)', marginTop: 4, lineHeight: 1.5 }}>
                  Run up to 3 Hives, join unlimited, and offer paid memberships.
                  {trialAvailable ? ` ${plan.trial.days} days free, then $7.99/month.` : ' $7.99/month.'}
                </div>
              </div>
              {!purchasesEnabled ? (
                <span style={{ fontSize: 14, color: 'var(--th-muted)' }}>Plus is temporarily unavailable.</span>
              ) : (
                <button type="button" disabled={busy} onClick={handleUpgrade}
                  style={{ whiteSpace: 'nowrap', background: 'linear-gradient(135deg,#e8c84a,#c49a28 55%,#8a6510)', color: '#17120a', border: 0, fontWeight: 700, padding: '14px 20px', borderRadius: 999, cursor: 'pointer', minHeight: 44 }}>
                  {trialAvailable ? 'Start free trial' : 'Get Plus'}
                </button>
              )}
            </div>
            {ownedHive && (
              <div style={{ border: '1px solid var(--th-border)', borderRadius: 20, padding: '18px 22px', display: 'flex', gap: 18, alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 200 }}>
                  <div style={{ fontWeight: 700, fontSize: 16 }}>Or archive a Hive you own</div>
                  <div style={{ fontSize: 14, color: 'var(--th-muted)', marginTop: 4 }}>{ownedHive.hive_name} · {ownedHive.member_count} member{ownedHive.member_count === 1 ? '' : 's'}</div>
                </div>
                <Link to={`/hive/${ownedHive.hive_id}/settings`} onClick={onClose}
                  style={{ whiteSpace: 'nowrap', border: '1px solid var(--th-border)', color: 'var(--th-text)', textDecoration: 'none', fontWeight: 600, padding: '12px 18px', borderRadius: 999, minHeight: 44, display: 'inline-flex', alignItems: 'center' }}>
                  Manage Hive
                </Link>
              </div>
            )}
            <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--th-muted)', textAlign: 'center' }}>
              Your current Hive keeps working either way. <Link to="/subscriptions" onClick={onClose}>Compare plans</Link>
            </p>
          </div>
        </section>
      </div>
    );
  }

  // variant === 'join'
  const limit = plan?.limits?.freeHiveJoins;
  return (
    <div className="ups-join-overlay" onClick={onClose}>
      <aside ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="ups-lj-title" className="ups-join-panel" onClick={e => e.stopPropagation()} style={{ background: 'var(--th-card)', color: 'var(--th-text)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <div>
            <div style={{ fontSize: 12, letterSpacing: '.14em', textTransform: 'uppercase', color: 'var(--th-gold)' }}>Free plan limit</div>
            <h2 id="ups-lj-title" style={{ fontFamily: "'Cormorant Garamond',Georgia,serif", fontSize: 34, fontWeight: 600, margin: '6px 0 0', lineHeight: 1.1 }}>
              Your {limit?.limit ?? 5} free Hive spots are full
            </h2>
          </div>
          <button type="button" aria-label="Close" onClick={onClose}
            style={{ width: 44, height: 44, borderRadius: '50%', border: '1px solid var(--th-border)', background: 'var(--th-card)', color: 'var(--th-text)', fontSize: 20, cursor: 'pointer', flexShrink: 0 }}>×</button>
        </div>
        {limit && (
          <div aria-label={`${limit.used} of ${limit.limit} free Hive spots used`} style={{ display: 'flex', gap: 6 }}>
            {Array.from({ length: limit.limit ?? 5 }).map((_, i) => (
              <span key={i} style={{ flex: 1, height: 10, borderRadius: 999, background: i < limit.used ? 'var(--th-gold)' : 'var(--th-border)' }} />
            ))}
          </div>
        )}
        {error && <p role="alert" style={{ color: 'var(--th-danger)', margin: 0, fontSize: 14 }}>{error}</p>}
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.6, color: 'var(--th-text)' }}>
          {hiveName ? <>To join <b>{hiveName}</b>, upgrade for unlimited spots, or leave a Hive you're not using.</>
            : "Upgrade for unlimited spots, or leave a Hive you're not using."}
        </p>
        {!purchasesEnabled ? (
          <p style={{ margin: 0, fontSize: 14, color: 'var(--th-muted)' }}>Plus is temporarily unavailable.</p>
        ) : (
          <button type="button" disabled={busy} onClick={handleUpgrade}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'linear-gradient(135deg,#1e160b,#3a2a10)', color: '#f5f0e8', border: 0, borderRadius: 20, padding: '20px 22px', cursor: 'pointer', textAlign: 'left', minHeight: 44 }}>
            <span>
              <span style={{ display: 'block', fontWeight: 700, fontSize: 17 }}>{trialAvailable ? 'Join with Plus · 7 days free' : 'Join with Plus'}</span>
              <span style={{ display: 'block', fontSize: 13, color: '#cfc6b6', marginTop: 4 }}>Unlimited free Hives, then $7.99/month</span>
            </span>
            <span style={{ background: 'linear-gradient(135deg,#e8c84a,#c49a28)', color: '#17120a', fontWeight: 700, padding: '10px 16px', borderRadius: 999, fontSize: 14 }}>
              {trialAvailable ? 'Try Plus' : 'Get Plus'}
            </span>
          </button>
        )}
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--th-muted)', letterSpacing: '.06em', textTransform: 'uppercase', marginTop: 4 }}>Or free up a spot</div>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {(freeHives ?? []).slice(0, 3).map(h => {
            const seen = lastSeenLabel(h.lastSeenAt);
            return (
              <li key={h.hiveId} style={{ display: 'flex', alignItems: 'center', gap: 12, border: '1px solid var(--th-border)', borderRadius: 14, padding: '10px 14px' }}>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <b style={{ fontSize: 15, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.hiveName}</b>
                  <span style={{ display: 'block', fontSize: 12, color: seen.stale ? 'var(--th-gold)' : 'var(--th-muted)' }}>{seen.text}</span>
                </span>
                {h.isOwner ? (
                  <Link to={`/hive/${h.hiveId}/settings`} onClick={onClose} style={{ fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap' }}>You own this</Link>
                ) : confirmLeaveId === h.hiveId ? (
                  <span style={{ display: 'flex', gap: 6 }}>
                    <button type="button" disabled={leavingId === h.hiveId} onClick={() => handleLeave(h)}
                      style={{ minHeight: 44, padding: '0 12px', borderRadius: 999, border: '1px solid var(--th-danger)', color: 'var(--th-danger)', background: 'var(--th-card)', cursor: 'pointer', fontSize: 13 }}>
                      {leavingId === h.hiveId ? 'Leaving…' : 'Confirm'}
                    </button>
                    <button type="button" onClick={() => setConfirmLeaveId(null)}
                      style={{ minHeight: 44, padding: '0 12px', borderRadius: 999, border: '1px solid var(--th-border)', background: 'var(--th-card)', color: 'var(--th-text)', cursor: 'pointer', fontSize: 13 }}>
                      Cancel
                    </button>
                  </span>
                ) : (
                  <button type="button" onClick={() => setConfirmLeaveId(h.hiveId)}
                    style={{ minHeight: 44, padding: '0 16px', borderRadius: 999, border: '1px solid var(--th-border)', background: 'var(--th-card)', color: 'var(--th-text)', font: '600 14px DM Sans,sans-serif', cursor: 'pointer' }}>
                    Leave
                  </button>
                )}
              </li>
            );
          })}
          {freeHives && freeHives.length === 0 && <p style={{ margin: 0, fontSize: 14, color: 'var(--th-muted)' }}>You don't have a free Hive to leave right now.</p>}
        </ul>
        {(freeHives ?? []).length > 3 && <Link to="/my-hive" onClick={onClose} style={{ fontSize: 14, fontWeight: 600 }}>See all {freeHives.length} Hives</Link>}
        <p style={{ margin: 'auto 0 0', fontSize: 13, color: 'var(--th-muted)', lineHeight: 1.5, borderTop: '1px solid var(--th-border)', paddingTop: 14 }}>
          Paid Hives don't use these spots.
        </p>
      </aside>
    </div>
  );
}
