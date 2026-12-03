import { useState, useEffect } from 'react';
import Avatar from '../Avatar.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { emailPreferences } from './settingsCatalog.js';
import '../../styles/account.css';
import '../../styles/safety.css';

// R6 — Blocked people, with Unblock. Loads once on mount; an unblock just
// removes that row locally rather than refetching the whole list.
export function BlockedPeopleCard() {
  const [blocked, setBlocked] = useState(null); // null = loading
  const [error, setError] = useState(null);
  const [unblockingId, setUnblockingId] = useState(null);

  useEffect(() => {
    api.get('/api/blocks')
      .then(d => setBlocked(d.blocked ?? []))
      .catch(() => setError('Could not load your blocked people.'));
  }, []);

  async function handleUnblock(userId) {
    setUnblockingId(userId);
    try {
      await api.delete(`/api/blocks/${userId}`);
      setBlocked(prev => prev.filter(b => b.user_id !== userId));
    } catch {
      setError('Could not unblock this person. Please try again.');
    } finally {
      setUnblockingId(null);
    }
  }

  return (
    <div className="acct-card">
      <h2 className="acct-section-label">Blocked members</h2>
      {error && <p role="alert" className="acct-payments-error">{error}</p>}
      {blocked === null ? (
        <p className="acct-session-sub">Loading…</p>
      ) : blocked.length === 0 ? (
        <p className="acct-session-sub">You haven't blocked anyone.</p>
      ) : (
        <ul className="acct-blocked-list">
          {blocked.map(b => (
            <li key={b.user_id} className="acct-blocked-row">
              <Avatar name={b.full_name} src={b.profile_photo_url} size={36} />
              <span className="acct-blocked-name">{b.full_name ?? 'Member'}</span>
              <button
                type="button"
                className="acct-btn acct-btn-outline"
                onClick={() => handleUnblock(b.user_id)}
                disabled={unblockingId === b.user_id}
              >
                {unblockingId === b.user_id ? 'Unblocking…' : 'Unblock'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Delete account (Danger zone) — a blockers/solo-Hives check, then password
// or Google re-auth if the session isn't fresh (last_login within 10 min).
export function DeleteAccountRow() {
  const navigate = useNavigate();
  const { logout } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [open, setOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [check, setCheck] = useState(null); // { blockers, soloOwnedHives, reauthRequired, canDelete }
  const [checkError, setCheckError] = useState(null);
  const [password, setPassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(null);
  const [reauthNeeded, setReauthNeeded] = useState(null); // set from a 403 on the delete attempt itself

  async function openPanel() {
    setOpen(true);
    setCheck(null);
    setPassword('');
    setCheckError(null);
    setDeleteError(null);
    setReauthNeeded(null);
    setChecking(true);
    try {
      const data = await api.get('/api/account/deletion-check');
      setCheck(data);
    } catch (err) {
      setCheckError(err.data?.error ?? 'Could not check your account. Please try again.');
    } finally {
      setChecking(false);
    }
  }

  // Landed back here from Google's re-confirm redirect
  // (googleCallback -> /settings?confirmDelete=1). Reopen straight at the
  // confirm step — the blockers check runs again regardless, so a blocker
  // that appeared in the meantime still shows step 1, not a stale confirm
  // screen. The query param is a one-shot trigger, not page state, so it
  // comes off the URL once handled.
  useEffect(() => {
    if (searchParams.get('confirmDelete') === '1') {
      openPanel();
      setSearchParams(prev => {
        const next = new URLSearchParams(prev);
        next.delete('confirmDelete');
        return next;
      }, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function confirmDelete() {
    setDeleting(true);
    setDeleteError(null);
    try {
      const result = await api.post('/api/account/delete', { confirm: true, ...(password ? { password } : {}) });
      await logout();
      navigate('/goodbye', { state: { scheduledFor: result.scheduledFor } });
    } catch (err) {
      if (err.status === 403 && err.data?.reauth) {
        setReauthNeeded(err.data.reauth);
        setDeleteError(err.data?.error ?? null);
      } else {
        setDeleteError(err.data?.error ?? 'Could not delete your account. Please try again.');
      }
      setDeleting(false);
    }
  }

  const reauth = reauthNeeded ?? check?.reauthRequired ?? null;
  const blockers = check?.blockers ?? [];
  const soloOwnedHives = check?.soloOwnedHives ?? [];

  return (
    <div className="acct-session-row acct-session-row--stacked">
      <div className="acct-session-row">
        <div>
          <div className="acct-session-title">Delete account</div>
          <div className="acct-session-sub">Hide your profile and schedule permanent deletion after 30 days. Signing in during that period restores your account.</div>
        </div>
        {!open && (
          <button className="acct-btn acct-btn-danger" onClick={openPanel}>Delete</button>
        )}
      </div>

      {open && (
        <div className="acct-delete-panel">
          {checking && <p className="acct-delete-hint">Checking your account…</p>}
          {checkError && (
            <>
              <p role="alert" className="acct-delete-error">{checkError}</p>
              <button type="button" className="acct-btn acct-btn-outline" onClick={openPanel}>Try again</button>
            </>
          )}

          {check && blockers.length > 0 && (
            <>
              <p className="acct-delete-hint acct-delete-hint--warn">
                You own {blockers.length === 1 ? 'a Hive' : 'Hives'} with other active members.
                Transfer ownership or delete {blockers.length === 1 ? 'it' : 'them'} first.
              </p>
              <ul className="acct-delete-blocker-list">
                {blockers.map(b => (
                  <li key={b.hive_id}><Link to={`/hive/${b.hive_id}/members-roles`}>{b.hive_name}</Link> · {b.other_members} other member{b.other_members === 1 ? '' : 's'}</li>
                ))}
              </ul>
            </>
          )}

          {check?.billingMessage && <p role="alert" className="acct-delete-error">{check.billingMessage} <Link to="/settings/billing">Manage monetization</Link></p>}
          {check && check.canDelete && blockers.length === 0 && (
            <>
              <p className="acct-delete-hint">After 30 days, TrueHive removes account credentials and anonymizes profile information. Posts and messages you authored in shared spaces can remain.</p>
              {soloOwnedHives.length > 0 && (
                <p className="acct-delete-hint acct-delete-hint--warn">
                  {soloOwnedHives.length === 1
                    ? `"${soloOwnedHives[0].hive_name}" will also be deleted — you're its only member.`
                    : `${soloOwnedHives.length} Hives you solely own will also be deleted.`}
                  {' '}Restorable for 30 days if you log back in.
                </p>
              )}

              {reauth === 'password' && (
                <>
                  <p className="acct-delete-hint">Confirm your password to continue.</p>
                  <input
                    type="password"
                    className="acct-delete-password"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    aria-label="Current password"
                    autoComplete="current-password"
                    placeholder="Password"
                    autoFocus
                  />
                </>
              )}

              {reauth === 'google' && (
                <p className="acct-delete-hint acct-delete-hint--warn">
                  Your session has aged out. Sign in with Google again, then
                  come back to this page and click Delete again.
                </p>
              )}

              {deleteError && <p role="alert" className="acct-delete-error">{deleteError}</p>}

              <div className="acct-delete-actions">
                <button className="acct-btn acct-btn-outline" onClick={() => setOpen(false)} disabled={deleting}>
                  Cancel
                </button>
                {reauth === 'google' ? (
                  <button
                    className="acct-btn acct-btn-gold"
                    onClick={() => { window.location.href = `${import.meta.env.VITE_API_URL ?? ''}/api/auth/google?intent=confirm-delete`; }}
                  >
                    Sign in with Google
                  </button>
                ) : (
                  <button
                    className="acct-btn acct-btn-danger"
                    onClick={confirmDelete}
                    disabled={deleting || (reauth === 'password' && !password)}
                  >
                    {deleting ? 'Deleting…' : 'Delete My Account'}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// Payments (Prompt 62, Part 1) — optional handles used by Split costs to
// build deep links into each person's own payment app. Never pre-filled with
// an amount; TrueHive never touches the money itself.
export function PaymentsCard() {
  const [handles, setHandles] = useState(null);
  const [error, setError] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    api.get('/api/users/profile')
      .then(d => setHandles({
        venmoHandle: d.profile?.venmo_handle ?? '',
        cashappHandle: d.profile?.cashapp_handle ?? '',
        paypalHandle: d.profile?.paypal_handle ?? '',
      }))
      .catch(() => setError('Could not load your payment handles.'));
  }, []);

  function set(key, val) { setSuccess(false); setHandles(h => ({ ...h, [key]: val })); }

  async function save() {
    setSaving(true); setSaveError(null); setSuccess(false);
    try {
      await api.put('/api/users/profile', handles);
      setSuccess(true);
    } catch (err) {
      setSaveError(err?.data?.error ?? 'Could not save your payment handles.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="acct-card">
      <h2 className="acct-section-label">Split Costs &amp; payment handles</h2>
      <p className="acct-payments-sub">
        Split Costs shares these handles with eligible members in the same Hive.
        Transfers happen in your payment app.
      </p>
      {error && <p role="alert" className="acct-payments-error">{error}</p>}
      {!handles && !error && <p role="status">Loading payment handles…</p>}
      {handles && (
        <>
          <fieldset className="acct-payments-fields" disabled={saving} aria-label="Payment handles">
            <label className="acct-payments-field">
              <span>Venmo</span>
              <input value={handles.venmoHandle} maxLength={31}
                     placeholder="your-venmo-handle"
                     onChange={e => set('venmoHandle', e.target.value)} />
            </label>
            <label className="acct-payments-field">
              <span>Cash App</span>
              <input value={handles.cashappHandle} maxLength={31}
                     placeholder="$your-cashtag"
                     onChange={e => set('cashappHandle', e.target.value)} />
            </label>
            <label className="acct-payments-field">
              <span>PayPal</span>
              <input value={handles.paypalHandle} maxLength={31}
                     placeholder="your-paypal-me"
                     onChange={e => set('paypalHandle', e.target.value)} />
            </label>
          </fieldset>
          {saveError && <p role="alert" className="acct-payments-error">{saveError}</p>}
          {success && <p role="status" className="acct-payments-success">Saved.</p>}
          <button type="button" className="acct-btn acct-btn-gold" disabled={saving} onClick={save}>
            {saving ? 'Saving…' : 'Save payment handles'}
          </button>
        </>
      )}
    </div>
  );
}

export function EmailPrefsCard() {
  const [prefs, setPrefs] = useState(null);
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(null);
  const [savedMessage, setSavedMessage] = useState('');

  useEffect(() => {
    api.get('/api/account/email-prefs')
      .then(d => setPrefs(d.prefs))
      .catch(() => setError('Could not load your email preferences.'));
  }, []);

  async function toggle(key) {
    if (!prefs || pending) return;
    const next = !prefs[key];
    setPending(key);
    setError(null);
    setSavedMessage('');
    try {
      const { prefs: saved } = await api.patch('/api/account/email-prefs', { [key]: next });
      setPrefs(saved);
      setSavedMessage('Email preference saved.');
    } catch {
      setError('Could not save that change. Please try again.');
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="acct-card">
      <h2 className="acct-section-label">Email notifications</h2>
      {error && <p role="alert" className="acct-payments-error">{error}</p>}
      {savedMessage && <p role="status" className="acct-payments-success">{savedMessage}</p>}
      {!prefs && !error && <p role="status">Loading email preferences…</p>}
      <dl className="acct-rows">
        {emailPreferences.map(([id, label, description, key]) => (
          <div className="acct-row stn-control" key={id} id={id} tabIndex={-1}>
            <dt className="acct-row-label">
              {label}
              <p className="acct-row-sub">{description}</p>
            </dt>
            <dd className="acct-row-value acct-row-action">
              {prefs && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={prefs[key]}
                  aria-label={label}
                  className={`acct-toggle${prefs[key] ? ' acct-toggle--on' : ''}`}
                  disabled={Boolean(pending)}
                  onClick={() => toggle(key)}
                >
                  <span className="acct-toggle-knob" />
                </button>
              )}
            </dd>
          </div>
        ))}
        <div className="acct-row">
          <dt className="acct-row-label">
            Account and security
            <p className="acct-row-sub">Verification, password resets, and security alerts.</p>
          </dt>
          <dd className="acct-row-value acct-row-action">
            <span className="acct-row-always-on">Always on</span>
          </dd>
        </div>
      </dl>
    </div>
  );
}

export function EmailVerificationRow({ verified, email }) {
  const [sending, setSending] = useState(false);
  const [sent,    setSent]    = useState(false);
  const [error,   setError]   = useState(null);

  async function handleResend() {
    if (sending || sent) return;
    setSending(true);
    setError(null);
    try {
      await api.post('/api/auth/resend-verification');
      setSent(true);
    } catch (err) {
      setError(err.data?.error ?? 'Could not send verification email. Please try again.');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="acct-row">
      <span className="acct-row-label">Email verification</span>
      <div className="acct-row-value acct-row-action">
        <span className={verified ? 'acct-verified-badge' : 'acct-unverified-badge'}>
          {verified ? 'Verified' : 'Not verified'}
        </span>
        {!verified && (
          sent ? (
            <span className="acct-payments-success">Sent — check {email || 'your inbox'}.</span>
          ) : (
            <button className="acct-btn acct-btn-outline" onClick={handleResend} disabled={sending}>
              {sending ? 'Sending…' : 'Resend link'}
            </button>
          )
        )}
        {error && <span className="acct-payments-error" style={{ margin: 0 }}>{error}</span>}
      </div>
    </div>
  );
}
