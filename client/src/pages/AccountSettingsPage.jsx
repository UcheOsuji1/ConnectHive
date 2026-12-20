import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import MessageNotificationSettings from '../components/settings/MessageNotificationSettings.jsx';
import HiveAlertsSettings from '../components/settings/HiveAlertsSettings.jsx';
import Navbar from '../components/Navbar.jsx';
import SettingsNav, { SettingsIcon } from '../components/settings/SettingsNav.jsx';
import {
  BlockedPeopleCard, DeleteAccountRow, EmailPrefsCard, EmailVerificationRow, PaymentsCard,
} from '../components/settings/AccountControls.jsx';
import { settingsCategories } from '../components/settings/settingsCatalog.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import { api } from '../lib/api.js';
import { usePlan } from '../lib/plan.js';
import SettingsBillingPage from './SettingsBillingPage.jsx';

const SecuritySettings = lazy(() => import('../components/settings/SecuritySettings.jsx'));

function SettingsRow({ id, title, description, to, value, children }) {
  const label = <span className="stn-row-copy">
    <span>{title}</span>
    {description && <small>{description}</small>}
  </span>;
  const detail = value != null && <span className="stn-value">{value}</span>;

  return (
    <div id={id} tabIndex={-1} className="stn-row">
      {to ? (
        <Link className="stn-row-link" to={to}>
          {label}{detail}<SettingsIcon name="chevron" />
        </Link>
      ) : (
        <div className="stn-row-content">{label}{detail}{children}</div>
      )}
    </div>
  );
}

function ThemeChoices() {
  const { theme, setTheme } = useTheme();
  return (
    <fieldset className="stn-themes">
      <legend>Color theme</legend>
      <div className="stn-theme-options">
        {Object.entries({ light: 'Light', dark: 'Dark', system: 'System' }).map(([mode, label]) => (
          <label key={mode} className="stn-theme-option">
            <span className={`stn-theme-preview stn-theme-${mode}`} aria-hidden="true"><i /><i /></span>
            <span><input type="radio" name="settings-theme" value={mode} checked={theme === mode}
              onChange={() => setTheme(mode)} /> {label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function DiscoveryRadius() {
  const [saved, setSaved] = useState(null);
  const [radius, setRadius] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    api.get('/api/users/profile').then(({ profile }) => {
      if (!active) return;
      if (!profile) {
        setError('Create a profile to save your discovery radius.');
        return;
      }
      const value = String(profile.max_distance_miles ?? '');
      setRadius(value);
      setSaved(value);
    }).catch(() => { if (active) setError('Could not load your discovery radius.'); });
    return () => { active = false; };
  }, []);

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await api.put('/api/users/max-distance', { maxDistanceMiles: radius === '' ? null : Number(radius) });
      const value = String(result.max_distance_miles ?? '');
      setRadius(value);
      setSaved(value);
      setMessage('Discovery radius saved.');
    } catch (err) {
      setError(err.data?.error ?? 'Could not save your discovery radius. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stn-radius" onSubmit={save}>
      {saved === null && !error && <p role="status">Loading discovery radius…</p>}
      {saved !== null && (
        <>
          <div className="stn-radius-fields">
            <label>Distance in miles
              <input type="number" min="1" max="2147483647" step="1" value={radius} placeholder="Any distance"
                disabled={busy} onChange={event => { setRadius(event.target.value); setMessage(''); }} />
            </label>
            <button type="submit" className="acct-btn acct-btn-gold" disabled={busy || radius === saved}>
              {busy ? 'Saving…' : 'Save radius'}
            </button>
          </div>
          <small>Leave blank to search at any distance.</small>
        </>
      )}
      {error && <p role="alert" className="acct-payments-error">{error}</p>}
      {message && <p role="status" className="acct-payments-success">{message}</p>}
    </form>
  );
}

function CategoryContent({ active, user, plan }) {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);
  const values = {
    'member-id': user?.memberId || '—',
    'member-since': user?.createdAt ? new Date(user.createdAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : '—',
    'account-type': plan ? (plan.plan === 'plus' ? 'TrueHive Plus' : 'Free') : (user?.isPlus ? 'TrueHive Plus' : '—'),
    'account-status': user?.accountStatus ? user.accountStatus.replaceAll('_', ' ') : '—',
    'email-address': user?.email || '—',
    'sign-in-methods': user?.hasGoogle ? 'Google connected' : 'Google not connected',
  };
  const controls = {
    'email-verification': <EmailVerificationRow verified={user?.emailVerified} email={user?.email} />,
    'blocked-members': <BlockedPeopleCard />,
    'message-notifications': <MessageNotificationSettings />,
    'hive-alerts': <HiveAlertsSettings />,
    'email-notifications': <EmailPrefsCard />,
    subscriptions: <SettingsBillingPage />,
    'payment-handles': <PaymentsCard />,
    theme: <ThemeChoices />,
    'delete-account': <DeleteAccountRow />,
  };

  async function signOut() {
    setSigningOut(true);
    await logout();
    navigate('/', { replace: true });
  }

  return settingsCategories[active].groups.map(([group, rows]) => {
    const content = rows.map(([id, title, description, to]) => {
      if (Object.hasOwn(controls, id)) {
        return <div className="stn-control" key={id} id={id} tabIndex={-1}>{controls[id]}</div>;
      }
      return (
        <div className="stn-entry" key={id}>
          <SettingsRow id={id} title={title} description={to?.startsWith('/profile/edit') ? undefined : description}
            to={to} value={values[id]}>
            {id === 'log-out' && (
              <button type="button" className="acct-btn acct-btn-outline" onClick={signOut} disabled={signingOut}>
                {signingOut ? 'Signing out…' : 'Log out'}
              </button>
            )}
          </SettingsRow>
          {id === 'discovery-radius' && <DiscoveryRadius />}
        </div>
      );
    });
    if (!group) return <div className="stn-stack" key={rows[0][0]}>{content}</div>;

    const danger = group === 'Danger zone';
    return (
      <section key={group} className={`stn-card${danger ? ' acct-card-danger' : ''}`} aria-labelledby={`group-${rows[0][0]}`}>
        <h2 id={`group-${rows[0][0]}`}>{group}</h2>
        {content}
      </section>
    );
  });
}

export default function AccountSettingsPage() {
  const { category } = useParams();
  const { user } = useAuth();
  const { plan } = usePlan();
  const { hash, search, key } = useLocation();
  const heading = useRef(null);
  const lastLocation = useRef(null);
  const active = category ?? 'account';
  const details = Object.hasOwn(settingsCategories, active) ? settingsCategories[active] : null;
  const params = new URLSearchParams(search);
  const legacy = { '#account': 'account', '#privacy': 'privacy', '#notifications': 'notifications', '#billing': 'billing' };
  const redirect = !category && (
    (params.get('confirmDelete') === '1' && 'account-management') ||
    (params.has('billing') && 'billing') || legacy[hash]
  );
  const autoOpenedDelete = active === 'account-management' && params.get('confirmDelete') === '1';

  useEffect(() => {
    if (redirect || !details || autoOpenedDelete) return;
    if (lastLocation.current === key) return;
    const hasNavigated = lastLocation.current !== null;
    lastLocation.current = key;
    const target = hash && document.getElementById(hash.slice(1));
    if (target) {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'start' });
    } else if (hasNavigated) {
      const fallback = category || !matchMedia('(max-width: 680px)').matches
        ? heading.current : document.querySelector('.stn-search input');
      fallback?.focus({ preventScroll: true });
      window.scrollTo({ top: 0 });
    }
  }, [category, hash, key, details, redirect, autoOpenedDelete]);

  if (redirect) return <Navigate to={`/settings/${redirect}${search}`} replace />;
  if (!details) return <Navigate to={{ pathname: '/settings', search, hash }} replace />;

  return (
    <>
      <Navbar />
      <div className={`stn-page${category ? ' stn-page-detail' : ' stn-page-index'}`}>
        <div className="stn-workspace">
          <SettingsNav active={active} user={user} plus={plan ? plan.plan === 'plus' : user?.isPlus} />
          <main className="stn-main">
            <Link className="stn-back" to="/settings"><SettingsIcon name="chevron" /> All settings</Link>
            <header className="stn-intro">
              <h1 ref={heading} tabIndex={-1}>{details.title}</h1>
              <p>{details.description}</p>
            </header>
            {active === 'security' ? <Suspense fallback={<p role="status">Loading security settings…</p>}>
              <SecuritySettings />
            </Suspense> : <CategoryContent key={active} active={active} user={user} plan={plan} />}
          </main>
        </div>
      </div>
    </>
  );
}
