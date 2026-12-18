import { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api.js';
import posthog, { isPostHogEnabled, posthogLog } from '../lib/posthog';
import '../styles/signin.css';
import TrueHiveMark from '../components/TrueHiveMark.jsx';
import TrueHiveWordmark from '../components/TrueHiveWordmark.jsx';
import EarlyAccessBar, { EarlyAccessTag, EARLY_ACCESS_BAR_HEIGHT } from '../components/EarlyAccessBar.jsx';
import { firstRunPath } from '../lib/firstRunPath.js';

export default function LoginPage() {
  const [showPw,     setShowPw]     = useState(false);
  const [email,      setEmail]      = useState('');
  const [password,   setPassword]   = useState('');
  const [error,      setError]      = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [mfaCode, setMfaCode] = useState('');

  const { login, refreshUser, config, siteStatus } = useAuth();
  const earlyAccess = siteStatus?.earlyAccess === true;
  const navigate        = useNavigate();
  const [searchParams]  = useSearchParams();
  const showMfa = mfaRequired || searchParams.get('mfa') === '1';

  // Surface errors from the OAuth callback redirect, or a verified=1 success flag
  useEffect(() => {
    const oauthError = searchParams.get('error');
    if (oauthError) {
      const messages = {
        oauth_state_mismatch: 'Sign-in was interrupted — please try again.',
        google_email_unverified: 'Your Google account email is not verified.',
        oauth_failed: 'Google sign-in failed — please try again.',
        oauth_account_mismatch: 'Choose the Google account linked to this TrueHive account.',
        account_suspended: 'Your account is suspended. Contact hello@truehive.app.',
      };
      setError(messages[oauthError] ?? 'Sign-in failed — please try again.');
    }
  }, [searchParams]);

  const emailVerifiedSuccess = searchParams.get('verified') === '1';

  const handleSubmit = async () => {
    if (submitting) return;
    setError('');
    setSubmitting(true);
    try {
      const challenge = showMfa ? await api.post('/api/auth/mfa', { code: mfaCode.trim() }) : null;
      const user = challenge ? await refreshUser() : await login(email, password);
      if (user?.mfaRequired) {
        setPassword('');
        setMfaRequired(true);
        return;
      }
      if (!user) throw new Error('Could not complete sign-in. Please start again.');
      if (isPostHogEnabled) {
        posthog.capture('user_logged_in', {
          has_profile: Boolean(user.hasProfile),
          has_active_hive: Boolean(user.hasActiveHive),
        });
        posthogLog.info('email login completed', {
          has_profile: Boolean(user.hasProfile),
          has_active_hive: Boolean(user.hasActiveHive),
        });
      }
      const next = challenge?.next ?? searchParams.get('next');
      if (next?.startsWith('/') && !/^\/[/\\]/.test(next)) {
        navigate(next, { replace: true });
      } else if (!user.hasProfile) {
        navigate(firstRunPath(user));
      } else if (!user.hasActiveHive) {
        navigate('/find-your-hive');
      } else {
        navigate('/my-hive');
      }
    } catch (err) {
      setError(err.message || 'Something went wrong, please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <EarlyAccessBar />
      <div className="si-page" style={earlyAccess ? { marginTop: EARLY_ACCESS_BAR_HEIGHT } : undefined}>

      {/* ══ LEFT PANEL ══ */}
      <div className="si-left">

        {/* Honeycomb tiling — hex circumradius 20, tile 34.64 × 60 */}
        <svg
          width="100%" height="100%"
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
          aria-hidden="true"
        >
          <defs>
            <pattern id="hexbg" x="0" y="0" width="34.64" height="60" patternUnits="userSpaceOnUse">
              <polygon
                points="17.32,0 34.64,10 34.64,30 17.32,40 0,30 0,10"
                fill="none" stroke="#c49a28" strokeWidth="1.5"
              />
              <polygon
                points="0,30 17.32,40 17.32,60 0,70 -17.32,60 -17.32,40"
                fill="none" stroke="#c49a28" strokeWidth="1.5"
              />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#hexbg)" opacity="0.07" />
        </svg>

        {/* Radial gradient overlay */}
        <div style={{
          position: 'absolute', inset: 0, pointerEvents: 'none',
          background: 'radial-gradient(ellipse at 60% 40%, rgba(196,154,40,0.063) 0%, transparent 70%)',
        }} />

        {/* Content block */}
        <div className="si-left-content">

          {/* Logo + wordmark — links back to landing page */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <Link to="/" className="si-brand">
              <TrueHiveMark tone="dark" size={36} />
              <TrueHiveWordmark variant="dark" className="th-wordmark--auth" />
            </Link>
            <EarlyAccessTag dark={false} />
          </div>

          {/* Heading */}
          <div className="si-heading">
            <span className="si-heading-line1">Find your</span>
            <span className="si-heading-line2">people.</span>
          </div>

          {/* Subtext */}
          <p className="si-subtext">
            Your Hive is waiting. Purpose-based groups built around who you are and what you actually want.
          </p>

          {/* Value props */}
          <ul className="si-value-list">
            <li>Purpose-based groups built around who you are</li>
            <li>Matched on goals, interests, and availability</li>
            <li>A real group chat from day one</li>
          </ul>

        </div>
      </div>

      {/* ══ RIGHT PANEL ══ */}
      <div className="si-right">

        {/* Back to landing page */}
        <Link to="/" className="si-back">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
          Back to home
        </Link>

        <div className="si-form-inner">

          {/* Eyebrow */}
          <div className="si-eyebrow">
            <div className="si-eyebrow-dash" />
            <span className="si-eyebrow-text">Welcome Back</span>
          </div>

          {showMfa ? (
            <form onSubmit={event => { event.preventDefault(); void handleSubmit(); }}>
              <h1 className="si-title">Two-factor authentication</h1>
              <p className="si-subtitle">Enter a code from your authenticator app or one of your saved recovery codes.</p>
              <div className="si-field">
                <label className="si-label" htmlFor="signin-mfa">Authentication or recovery code</label>
                <div className="si-input-wrap">
                  <input className="si-input" id="signin-mfa" autoComplete="one-time-code" autoFocus required
                    maxLength={40} value={mfaCode} onChange={event => setMfaCode(event.target.value)} />
                </div>
              </div>
              {error && <p role="alert">{error}</p>}
              <button className="si-cta" disabled={submitting}>{submitting ? 'Verifying…' : 'Verify and sign in'}</button>
              <button type="button" className="si-forgot" onClick={() => {
                setMfaRequired(false); setMfaCode(''); setError(''); navigate('/login', { replace: true });
              }}>Start sign-in again</button>
            </form>
          ) : <>
          {/* Title */}
          <h1 className="si-title">
            Sign in to your <em>Hive</em>
          </h1>

          {/* Subtitle */}
          <p className="si-subtitle">
            Don't have an account?{' '}
            <Link to="/signup">Join TrueHive →</Link>
          </p>

          {/* OAuth buttons */}
          {config?.googleSignIn && (
            <>
              <div className="si-oauth-row">
                <button
                  className="si-oauth si-oauth--full"
                  type="button"
                  onClick={() => {
                    window.location.href = `${import.meta.env.VITE_API_URL ?? ''}/api/auth/google`;
                  }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                  </svg>
                  Continue with Google
                </button>
              </div>

              {/* OR divider */}
              <div className="si-or">
                <div className="si-or-line" />
                <span className="si-or-text">OR</span>
                <div className="si-or-line" />
              </div>
            </>
          )}

          {/* Email */}
          <div className="si-field">
            <label className="si-label" htmlFor="signin-email">Email Address</label>
            <div className="si-input-wrap">
              <input
                id="signin-email"
                type="email"
                className="si-input"
                placeholder="you@example.com"
                autoComplete="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
              />
            </div>
          </div>

          {/* Password */}
          <div className="si-field">
            <label className="si-label" htmlFor="signin-pw">Password</label>
            <div className="si-input-wrap">
              <input
                id="signin-pw"
                type={showPw ? 'text' : 'password'}
                className="si-input si-input--pw"
                placeholder="Enter your password"
                autoComplete="current-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleSubmit()}
              />
              <button
                type="button"
                className="si-pw-toggle"
                onClick={() => setShowPw(v => !v)}
                aria-label={showPw ? 'Hide password' : 'Show password'}
              >
                {showPw ? (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#b0a890" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
                    <circle cx="12" cy="12" r="3"/>
                  </svg>
                ) : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#b0a890" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/>
                    <line x1="1" y1="1" x2="23" y2="23"/>
                  </svg>
                )}
              </button>
            </div>
          </div>

          {/* Email verified success banner */}
          {emailVerifiedSuccess && (
            <p style={{ margin: '0', fontSize: '12.5px', color: '#3a7a3a' }}>
              Email verified — sign in to continue.
            </p>
          )}

          {/* Inline error */}
          {error && (
            <p style={{ margin: '0', fontSize: '12.5px', color: '#c0512a' }}>
              {error}
            </p>
          )}

          {/* Remember + Forgot */}
          <div className="si-row">
            <label className="si-remember">
              <input type="checkbox" />
              <span>Keep me signed in</span>
            </label>
            <button type="button" className="si-forgot" onClick={() => navigate('/forgot-password')}>Forgot password?</button>
          </div>

          {/* CTA */}
          <button
            type="button"
            className="si-cta"
            onClick={handleSubmit}
            disabled={submitting}
          >
            {submitting ? 'Signing in…' : 'Sign In to TrueHive'}
          </button>

          {/* Footer line */}
          <p className="si-footer-line">
            New here? <Link to="/signup">Create your profile</Link> and find your Hive.
          </p>

          {/* Legal */}
          <p className="si-legal">
            By signing in you agree to our{' '}
            <Link to="/terms">Terms of Service</Link>
            {' '}and{' '}
            <Link to="/privacy">Privacy Policy</Link>.
            <br />
            © 2026 True Hive LLC. All rights reserved.
          </p>
          </>}

        </div>
      </div>

    </div>
    </>
  );
}
