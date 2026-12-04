import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { EmailVerificationRow } from './AccountControls.jsx';
import { SettingsIcon } from './SettingsNav.jsx';
import MfaSettings from './MfaSettings.jsx';
import { socket } from '../../lib/socket.js';

const base = '/settings/security';
const titles = {
  email: 'Email addresses', password: 'Change password', methods: 'Connected sign-in methods',
  sessions: "Where you're signed in", activity: 'Security activity',
  mfa: 'Two-factor authentication',
};
const events = {
  registered: 'Account registered', login_password: 'Signed in with a password', login_google: 'Signed in with Google',
  password_changed: 'Password changed', password_reset: 'Password reset', email_change_requested: 'Email change requested',
  email_changed: 'Email address changed', session_revoked: 'Session signed out',
  other_sessions_revoked: 'Other sessions signed out', account_deletion_requested: 'Account deletion requested',
  mfa_enabled: 'Two-factor authentication enabled', mfa_disabled: 'Two-factor authentication disabled',
  mfa_replaced: 'Authenticator replaced', mfa_recovery_regenerated: 'Recovery codes regenerated',
  login_failed: 'An unsuccessful password sign-in was recorded',
};
const formatDate = value => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function SecurityCard({ title, children, id }) {
  return <section className="acct-card stn-security-card" id={id} tabIndex={id ? -1 : undefined}>
    <h2 className="acct-section-label">{title}</h2>
    {children}
  </section>;
}

function SecurityRow({ id, title, value, view }) {
  const body = <><span className="stn-row-copy">{title}</span><span className="stn-value">{value}</span></>;
  return <div id={id} tabIndex={id ? -1 : undefined} className="stn-row">
    {view ? <Link className="stn-row-link" to={base + '?view=' + view}>{body}<SettingsIcon name="chevron" /></Link>
      : <div className="stn-row-content">{body}</div>}
  </div>;
}

function useSecurityAction(onSuccess) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  async function run(request) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await request();
      setMessage(result.message ?? '');
      await onSuccess?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  const feedback = <>
    {error && <p role="alert" className="acct-payments-error">{error}</p>}
    {message && <p role="status" className="acct-payments-success">{message}</p>}
  </>;
  return { busy, run, feedback };
}

function ChangePassword({ hasPassword }) {
  const [show, setShow] = useState(false);
  const [problem, setProblem] = useState('');
  const action = useSecurityAction();
  async function save(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const currentPassword = values.get('current');
    const newPassword = values.get('new');
    if (newPassword !== values.get('confirm')) {
      setProblem('The new passwords must match.');
      return;
    }
    setProblem('');
    await action.run(async () => {
      const result = await api.post('/api/account/password/change', { currentPassword, newPassword });
      socket.connect();
      form.reset();
      setShow(false);
      return result;
    });
  }
  return <SecurityCard title="Change password">
    {hasPassword ? <form className="stn-security-form" onSubmit={save}>
      {[
        ['current', 'Current password', 'current-password'],
        ['new', 'New password', 'new-password'],
        ['confirm', 'Confirm new password', 'new-password'],
      ].map(([name, label, autoComplete]) => (
        <label key={name}>{label}
          <input name={name} type={show ? 'text' : 'password'} autoComplete={autoComplete} required
            minLength={name === 'current' ? undefined : 15} maxLength={name === 'current' ? 4096 : 72} />
        </label>
      ))}
      <p>Use at least 15 characters and at most 72 UTF-8 bytes. A password manager or a unique passphrase can help.</p>
      <label className="stn-security-checkbox"><input type="checkbox" checked={show} onChange={event => setShow(event.target.checked)} /> Show passwords</label>
      {problem && <p role="alert" className="acct-payments-error">{problem}</p>}
      {action.feedback}
      <div className="stn-security-actions">
        <button className="acct-btn acct-btn-gold" disabled={action.busy}>Save password</button>
        <Link to="/forgot-password">Forgot current password?</Link>
      </div>
    </form> : <p>This account uses Google sign-in. Manage your Google password in your Google Account.</p>}
  </SecurityCard>;
}

function EmailSettings({ summary, reload }) {
  const { refreshUser } = useAuth();
  const { hash } = useLocation();
  const [params, setParams] = useSearchParams();
  const action = useSecurityAction(async () => { await reload(); await refreshUser(); });
  const token = /^#verify-email-change=([a-f0-9]{64})$/.exec(hash)?.[1];
  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    await action.run(async () => {
      const result = await api.post('/api/account/email/change', { email: values.get('email'), password: values.get('password') });
      form.reset();
      return result;
    });
  }
  return <SecurityCard title="Email addresses">
    <SecurityRow title="Primary email" value={summary.email} />
    <EmailVerificationRow verified={summary.email_verified} email={summary.email} />
    {token && <div className="stn-security-actions">
      <button className="acct-btn acct-btn-gold" disabled={action.busy} onClick={() => action.run(async () => {
        const result = await api.post('/api/account/email/verify', { token });
        socket.connect();
        setParams(params, { replace: true });
        return result;
      })}>Confirm new email address</button>
    </div>}
    {summary.pending_email && <div className="stn-security-actions">
      <span>Pending confirmation: {summary.pending_email}</span>
      <button className="acct-btn acct-btn-outline" disabled={action.busy}
        onClick={() => action.run(() => api.post('/api/account/email/cancel'))}>Cancel pending change</button>
    </div>}
    {summary.email_verified && <form className="stn-security-form" onSubmit={submit}>
      <p>Your current email stays active until you confirm the new address. Submit the form again to resend the link.</p>
      {summary.has_password && <label>Current password<input name="password" type="password" autoComplete="current-password" required /></label>}
      {!summary.has_password && !summary.recent && <p><a href={(import.meta.env.VITE_API_URL ?? '') + '/api/auth/google?intent=confirm-email'}>Reauthenticate with Google</a> before requesting a change.</p>}
      <label>New email address<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
      <button className="acct-btn acct-btn-gold" disabled={action.busy || (!summary.has_password && !summary.recent)}>Send confirmation link</button>
    </form>}
    {action.feedback}
  </SecurityCard>;
}

function Sessions({ tracked, onChange }) {
  const [sessions, setSessions] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const refresh = useSecurityAction();
  const action = useSecurityAction(async () => {
    setSessions((await api.get('/api/account/sessions')).sessions);
    await onChange();
  });
  const load = () => refresh.run(async () => { setSessions((await api.get('/api/account/sessions')).sessions); return {}; });
  useEffect(() => { void load(); }, []);
  return <SecurityCard title="Where you’re signed in">
    {!tracked && <p>Sign in again to see this device in your session list.</p>}
    <p>Device labels come from the browser. Location information is unavailable.</p>
    <div className="stn-security-actions">
      <button className="acct-btn acct-btn-outline" disabled={refresh.busy || action.busy} onClick={load}>Refresh sessions</button>
      <button className="acct-btn acct-btn-outline" disabled={action.busy} onClick={() => setConfirm(true)}>Sign out of all other sessions</button>
    </div>
    {confirm && <div className="stn-security-actions">
      <p>End your other sessions and keep this one signed in?</p>
      <button className="acct-btn acct-btn-gold" disabled={action.busy} onClick={() => action.run(async () => {
        const result = await api.post('/api/account/sessions/revoke-others');
        socket.connect();
        setConfirm(false);
        return result;
      })}>Confirm sign out</button>
      <button className="acct-btn acct-btn-outline" disabled={action.busy} onClick={() => setConfirm(false)}>Cancel</button>
    </div>}
    {refresh.feedback}{action.feedback}
    {refresh.busy && <p role="status">Loading sessions…</p>}
    {sessions?.length === 0 && <p>No recorded sessions.</p>}
    {sessions?.map(session => <div key={session.session_id} className="stn-security-device">
      <div><strong>{session.device}</strong><p>Signed in {formatDate(session.created_at)}</p><p>Last active {formatDate(session.last_active)}</p></div>
      {session.current ? <span>Current session</span> : <button className="acct-btn acct-btn-outline" disabled={action.busy}
        onClick={() => action.run(() => api.delete('/api/account/sessions/' + session.session_id))}>Sign out</button>}
    </div>)}
  </SecurityCard>;
}

function Activity() {
  const [history, setHistory] = useState(null);
  const action = useSecurityAction();
  function load(before) {
    return action.run(async () => {
      const result = await api.get('/api/account/security/activity' + (before ? '?before=' + encodeURIComponent(before) : ''));
      setHistory(previous => ({ events: before ? [...previous.events, ...result.events] : result.events, next: result.next }));
      return {};
    });
  }
  useEffect(() => { void load(); }, []);
  return <SecurityCard title="Security activity">
    <p>Review recorded security changes from the past 90 days. If you don’t recognize an event, <Link to={base + '?view=sessions'}>review your sessions</Link>.</p>
    {action.feedback}
    {action.busy && <p role="status">Loading activity…</p>}
    {history?.events.length === 0 && <p>No security activity recorded yet.</p>}
    {history?.events.map(event => <div className="stn-security-device" key={event.id}>
      <div><strong>{events[event.kind] ?? 'Account security update'}</strong><p>{event.device ?? 'Unknown device'}</p></div>
      <time dateTime={event.created_at}>{formatDate(event.created_at)}</time>
    </div>)}
    {history?.next && <button className="acct-btn acct-btn-outline" disabled={action.busy} onClick={() => load(history.next)}>Load older activity</button>}
    {!history && !action.busy && <button className="acct-btn acct-btn-outline" onClick={() => load()}>Try again</button>}
  </SecurityCard>;
}

export default function SecuritySettings() {
  const [params] = useSearchParams();
  const { hash } = useLocation();
  const view = params.get('view');
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');
  const reload = useCallback(async () => {
    try { setSummary(await api.get('/api/account/security')); setError(''); }
    catch (failure) { setError(failure.message); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => {
    const target = summary && !view && hash ? document.getElementById(hash.slice(1)) : null;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'start' });
  }, [summary, view, hash]);

  if (error) return <SecurityCard title="Account protection"><p role="alert">{error}</p>
    <button className="acct-btn acct-btn-outline" onClick={reload}>Try again</button>
  </SecurityCard>;
  if (!summary) return <p role="status">Loading security settings…</p>;
  if (Object.hasOwn(titles, view)) {
    const screens = {
      email: <EmailSettings summary={summary} reload={reload} />,
      password: <ChangePassword hasPassword={summary.has_password} />,
      methods: <SecurityCard title={titles.methods}>
        <SecurityRow title="Email and password" value={summary.has_password ? 'Configured' : 'Unavailable for this account'} />
        <SecurityRow title="Google" value={summary.has_google ? 'Connected' : 'Not connected'} />
      </SecurityCard>,
      sessions: <Sessions tracked={summary.tracked} onChange={reload} />,
      activity: <Activity />,
      mfa: <SecurityCard title={titles.mfa}><MfaSettings summary={summary} reload={reload} /></SecurityCard>,
    };
    return <><Link className="stn-security-back" to={base}>Back to Sign-In &amp; Security</Link>{screens[view]}</>;
  }
  return <>
    <SecurityCard title="Account protection">
      <SecurityRow title="Email verification" value={summary.email_verified ? 'Verified' : 'Verify your email'} view="email" />
      {(summary.mfa_enabled || summary.mfa_available) && <SecurityRow title="Two-factor authentication" value={summary.mfa_enabled ? 'Enabled' : 'Set up'} view="mfa" />}
      <SecurityRow title="Recorded active sessions" value={summary.session_count} view="sessions" />
    </SecurityCard>
    <SecurityCard title="Account access">
      <SecurityRow id="email-address" title="Email addresses" value={summary.pending_email ? 'Confirmation pending' : summary.email} view="email" />
      <SecurityRow id="password" title="Change password" value={summary.has_password ? undefined : 'Google sign-in'} view="password" />
      <SecurityRow id="sign-in-methods" title="Connected sign-in methods" value={summary.has_google ? 'Google' : 'Email and password'} view="methods" />
      <SecurityRow id="two-factor" title="Two-factor authentication & recovery codes"
        value={summary.mfa_enabled ? 'On' : summary.mfa_available ? 'Off' : 'Unavailable'}
        view={summary.mfa_enabled || summary.mfa_available ? 'mfa' : undefined} />
    </SecurityCard>
    <SecurityCard title="Sessions & devices">
      <SecurityRow id="active-sessions" title="Where you’re signed in" view="sessions" />
    </SecurityCard>
    <SecurityCard title="Security activity">
      <SecurityRow id="security-activity" title="Recent security activity" view="activity" />
    </SecurityCard>
    <SecurityCard title="Security notifications">
      <SecurityRow id="security-alerts" title="Account security emails" value="Always on" />
    </SecurityCard>
  </>;
}
