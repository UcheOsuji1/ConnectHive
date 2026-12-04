import { useState } from 'react';
import { api } from '../../lib/api.js';
import { socket } from '../../lib/socket.js';

function CodeField({ label }) {
  return <label>{label}<input name="code" autoComplete="one-time-code" maxLength={40} required /></label>;
}

export default function MfaSettings({ summary, reload }) {
  const [setup, setSetup] = useState(null);
  const [codes, setCodes] = useState(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [action, setAction] = useState('setup');
  const googleReauth = (import.meta.env.VITE_API_URL ?? '') + '/api/auth/google?intent=confirm-mfa';

  async function run(event, endpoint, apply) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const form = event.currentTarget;
      const values = Object.fromEntries(new FormData(form));
      const result = await api.post('/api/account/mfa/' + endpoint, { ...values, saved });
      if (endpoint === 'enable' || endpoint === 'disable') socket.connect();
      form.reset();
      apply(result);
      if (result.message) setMessage(result.message);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  const setupCodes = codes && action === 'setup';
  const needsPassword = !summary.recent && summary.has_password;
  const needsGoogle = !summary.recent && !summary.has_password;
  const showControls = !setup && !codes;

  return <>
    <p>Require a code from your authenticator app when signing in with a password or Google. Save recovery codes in case you lose access to the app.</p>
    {!summary.mfa_available && <p role="status">Authenticator management is temporarily unavailable.</p>}
    {summary.mfa_available && showControls && (
      <>
        {summary.mfa_enabled && <div className="stn-security-actions" aria-label="Authenticator actions">
          <button type="button" className="acct-btn acct-btn-outline" disabled={busy} onClick={() => setAction('setup')}>Replace authenticator</button>
          <button type="button" className="acct-btn acct-btn-outline" disabled={busy} onClick={() => setAction('recovery')}>Regenerate recovery codes</button>
          <button type="button" className="acct-btn acct-btn-outline" disabled={busy} onClick={() => setAction('disable')}>Disable two-factor authentication</button>
        </div>}
        {!summary.tracked || needsGoogle ? (
          <p>{summary.has_google ? <a href={googleReauth}>Reauthenticate with Google</a> : 'Sign in again before configuring two-factor authentication.'}</p>
        ) : (
          <form key={action} className="stn-security-form" onSubmit={event => {
            if (action === 'setup') return run(event, 'setup', setSetup);
            if (action === 'recovery') return run(event, 'recovery/regenerate', result => setCodes(result.codes));
            return run(event, 'disable', () => { setAction('setup'); void reload(); });
          }}>
            {needsPassword && <label>Current password<input name="password" type="password" autoComplete="current-password" required /></label>}
            {summary.mfa_enabled && <CodeField label={action === 'recovery' ? 'Authenticator code' : 'Current authenticator or recovery code'} />}
            {action === 'disable' && <p>Disabling two-factor authentication ends other sessions and removes your recovery codes.</p>}
            {action === 'recovery' && <p>Regenerating recovery codes invalidates all previous recovery codes.</p>}
            <button className="acct-btn acct-btn-gold" disabled={busy}>
              {action === 'setup' ? 'Set up authenticator' : action === 'recovery' ? 'Generate new codes' : 'Confirm disable'}
            </button>
          </form>
        )}
      </>
    )}
    {setup && <form className="stn-security-form" onSubmit={event => run(event, 'verify', result => {
      setSetup(null); setCodes(result.codes);
    })}>
      <p>Scan this QR code in your authenticator app or enter the manual setup key.</p>
      <img className="stn-mfa-qr" src={setup.qr} width={200} height={200} alt="Authenticator setup QR code" />
      <p><strong>Manual setup key</strong><br /><code>{setup.key}</code></p>
      <CodeField label="New authenticator code" />
      <button className="acct-btn acct-btn-gold" disabled={busy}>Verify authenticator</button>
    </form>}
    {codes && <form className="stn-security-form" onSubmit={event => {
      if (setupCodes) return run(event, 'enable', () => { setCodes(null); setSaved(false); void reload(); });
      event.preventDefault(); setCodes(null); setSaved(false);
    }}>
      <h3>Recovery codes</h3>
      <p>Save these codes somewhere private. Each code works once. TrueHive displays this set only once.</p>
      <ul className="stn-mfa-codes">{codes.map(code => <li key={code}><code>{code}</code></li>)}</ul>
      <label className="stn-security-checkbox"><input type="checkbox" checked={saved} onChange={event => setSaved(event.target.checked)} /> I saved my recovery codes</label>
      <button className="acct-btn acct-btn-gold" disabled={!saved || busy}>{setupCodes ? 'Enable two-factor authentication' : 'Done'}</button>
    </form>}
    {error && <p className="acct-payments-error" role="alert">{error}</p>}
    {message && <p className="acct-payments-success" role="status">{message}</p>}
  </>;
}
