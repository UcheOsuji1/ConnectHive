import { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import posthog, { isPostHogEnabled } from '../lib/posthog';
import '../styles/signup.css';
import TrueHiveMark from '../components/TrueHiveMark.jsx';
import TrueHiveWordmark from '../components/TrueHiveWordmark.jsx';
import EarlyAccessBar, { EarlyAccessTag, EARLY_ACCESS_BAR_HEIGHT, joinNames } from '../components/EarlyAccessBar.jsx';

const STEPS = [
  { n: 1, label: 'Create your account', desc: ': takes less than a minute.' },
  { n: 2, label: 'Build your profile',   desc: ': tell us your interests, skills, and goals.' },
  { n: 3, label: 'Find your Hive',       desc: ': get matched with the right groups instantly.' },
];

const PILLS = ['Profile Setup', 'Find Your Hive', 'Your Hive'];

const MIN_AGE = 18;

function ageFromDob(dob) {
  const birth = new Date(dob);
  if (isNaN(birth.getTime())) return NaN;
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const m = today.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--;
  return age;
}

export default function SignUpPage() {
  const [showPw,     setShowPw]     = useState(false);
  // Prefilled when arriving from /early-access or its confirmation email.
  const [email,      setEmail]      = useState(() => {
    try { return new URLSearchParams(window.location.search).get('email') || ''; } catch { return ''; }
  });
  const [password,   setPassword]   = useState('');
  const [dob,        setDob]        = useState('');
  const [agreed,     setAgreed]     = useState(false);
  const [newsOptIn,  setNewsOptIn]  = useState(false);
  const [error,      setError]      = useState('');
  const [submitting, setSubmitting] = useState(false);

  const { register, config, siteStatus } = useAuth();
  const earlyAccess = siteStatus?.earlyAccess === true;
  const navigate = useNavigate();
  const location = useLocation();
  const nextPath = new URLSearchParams(location.search).get('next') || '/profile-setup';

  // Waitlist referral code (Prompt 89) — from the URL if present, otherwise
  // from the /join/:code redirect's sessionStorage drop. URL wins so a
  // pasted ?ref= link always takes effect even if an older code is stored.
  const ref = new URLSearchParams(location.search).get('ref') ||
    (() => { try { return sessionStorage.getItem('th_ref'); } catch { return null; } })();

  // Hive invite link (Prompt 90) — same pattern as ref above: URL wins over
  // the /i/:code page's sessionStorage drop.
  const hiveInvite = new URLSearchParams(location.search).get('hi') ||
    (() => { try { return sessionStorage.getItem('th_hi'); } catch { return null; } })();

  const maxDob = (() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - MIN_AGE);
    return d.toISOString().split('T')[0];
  })();

  function validateConsent() {
    if (!agreed) {
      setError('You must agree to the Terms of Service and Privacy Policy to create an account.');
      return false;
    }
    if (!dob) {
      setError('Date of birth is required.');
      return false;
    }
    if (ageFromDob(dob) < MIN_AGE) {
      setError(`You must be at least ${MIN_AGE} years old to create an account.`);
      return false;
    }
    return true;
  }

  const handleSubmit = async () => {
    if (submitting) return;
    setError('');
    if (!validateConsent()) return;
    setSubmitting(true);
    try {
      const newUser = await register(email, password, agreed, dob, newsOptIn, ref || undefined, hiveInvite || undefined);
      if (isPostHogEnabled) posthog.capture('account_registered');
      navigate(newUser.accessStatus === 'waiting' ? '/waitlist' : nextPath);
    } catch (err) {
      setError(err.message || 'Something went wrong, please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  function handleGoogleClick() {
    if (!validateConsent()) return;
    const params = new URLSearchParams();
    if (ref) params.set('ref', ref);
    if (hiveInvite) params.set('hi', hiveInvite);
    const qs = params.toString();
    window.location.href = `${import.meta.env.VITE_API_URL ?? ''}/api/auth/google${qs ? `?${qs}` : ''}`;
  }

  return (
    <>
      <EarlyAccessBar />
      <div className="su-page" style={earlyAccess ? { marginTop: EARLY_ACCESS_BAR_HEIGHT } : undefined}>

      {/* ══ LEFT PANEL ══ */}
      <div className="su-left">

        {/* Honeycomb tiling */}
        <svg
          width="100%" height="100%"
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
          aria-hidden="true"
        >
          <defs>
            <pattern id="su-hexbg" x="0" y="0" width="34.64" height="60" patternUnits="userSpaceOnUse">
              <polygon points="17.32,0 34.64,10 34.64,30 17.32,40 0,30 0,10"
                       fill="none" stroke="#c49a28" strokeWidth="1.5"/>
              <polygon points="0,30 17.32,40 17.32,60 0,70 -17.32,60 -17.32,40"
                       fill="none" stroke="#c49a28" strokeWidth="1.5"/>
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#su-hexbg)" opacity="0.07"/>
        </svg>

        {/* Radial overlay */}
        <div style={{
          position: 'absolute', inset: 0, pointerEvents: 'none',
          background: 'radial-gradient(ellipse at 60% 40%, rgba(196,154,40,0.063) 0%, transparent 70%)',
        }} />

        {/* Content */}
        <div className="su-left-content">

          {/* Logo — links to landing page */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <Link to="/" className="su-brand">
              <TrueHiveMark size={36} />
              <TrueHiveWordmark variant="dark" className="th-wordmark--auth" />
            </Link>
            <EarlyAccessTag dark={false} />
          </div>

          {/* Heading */}
          {earlyAccess ? (
            <div className="su-heading">
              <div className="su-heading-line1">Get early access</div>
              <div className="su-heading-line2">to <em>TrueHive.</em></div>
            </div>
          ) : (
            <div className="su-heading">
              <div className="su-heading-line1">Your Hive</div>
              <div className="su-heading-line2">starts <em>here.</em></div>
            </div>
          )}

          {/* Subtext */}
          <p className="su-subtext">
            {earlyAccess
              ? <>We're letting people in from {joinNames(siteStatus.openAreaNames)} a few at a time. Create your account to save your spot.</>
              : 'Create your account, build your profile, and get matched with groups built around your purpose.'}
          </p>

          {/* 3-step journey */}
          <div className="su-steps">
            {STEPS.map(s => (
              <div key={s.n} className="su-step">
                <div className="su-step-badge">{s.n}</div>
                <div className="su-step-text">
                  <span className="su-step-label">{s.label}</span>
                  <span>{s.desc}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Value props */}
          <ul className="su-value-list">
            <li>Purpose-based groups built around who you are</li>
            <li>Matched on goals, interests, and availability</li>
            <li>A real group chat from day one</li>
          </ul>

        </div>
      </div>

      {/* ══ RIGHT PANEL ══ */}
      <div className="su-right">

        {/* Back — returns to previous page in history */}
        <button type="button" className="su-back" onClick={() => navigate(-1)}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
          Back
        </button>

        <div className="su-form-inner">

          {/* Eyebrow */}
          <div className="su-eyebrow">
            <div className="su-eyebrow-dash" />
            <span className="su-eyebrow-text">Get Started. It's Free</span>
          </div>

          {/* Title */}
          <h1 className="su-title">Create your <em>account</em></h1>

          {/* Subtitle */}
          <p className="su-subtitle">
            Already a member?{' '}
            <Link to="/login" className="su-gold-link">Sign in →</Link>
          </p>

          {/* OAuth buttons */}
          {config?.googleSignIn && (
            <>
              <div className="su-oauth-row">
                <button
                  className="su-oauth su-oauth--full"
                  type="button"
                  onClick={handleGoogleClick}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                  </svg>
                  Sign up with Google
                </button>
              </div>

              {/* OR create with email divider */}
              <div className="su-or">
                <div className="su-or-line" />
                <span className="su-or-text">or create with email</span>
                <div className="su-or-line" />
              </div>
            </>
          )}

          {/* Name row — side by side (captured during profile setup) */}
          <div className="su-name-row">
            <div className="su-field">
              <label className="su-label" htmlFor="su-first">First Name</label>
              <input id="su-first" type="text" className="su-input" placeholder="Jordan" autoComplete="given-name"/>
            </div>
            <div className="su-field">
              <label className="su-label" htmlFor="su-last">Last Name</label>
              <input id="su-last" type="text" className="su-input" placeholder="Blake" autoComplete="family-name"/>
            </div>
          </div>

          {/* Date of birth — required for age verification */}
          <div className="su-field">
            <label className="su-label" htmlFor="su-dob">Date of Birth</label>
            <input
              id="su-dob"
              type="date"
              className="su-input"
              max={maxDob}
              value={dob}
              onChange={e => setDob(e.target.value)}
              autoComplete="bday"
            />
            <span style={{ fontSize: '11.5px', color: '#9a8c72', marginTop: '4px', display: 'block' }}>
              You must be at least {MIN_AGE} years old to use TrueHive.
            </span>
          </div>

          {/* Email */}
          <div className="su-field">
            <label className="su-label" htmlFor="su-email">Email Address</label>
            <input
              id="su-email"
              type="email"
              className="su-input"
              placeholder="you@example.com"
              autoComplete="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
            />
          </div>

          {/* Password */}
          <div className="su-field">
            <label className="su-label" htmlFor="su-pw">Password</label>
            <div className="su-input-wrap">
              <input
                id="su-pw"
                type={showPw ? 'text' : 'password'}
                className="su-input su-input--pw"
                placeholder="Create a password"
                autoComplete="new-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleSubmit()}
              />
              <button
                type="button"
                className="su-pw-toggle"
                onClick={() => setShowPw(v => !v)}
                aria-label={showPw ? 'Hide password' : 'Show password'}
              >
                {showPw ? (
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#b0a890" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
                    <circle cx="12" cy="12" r="3"/>
                  </svg>
                ) : (
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#b0a890" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/>
                    <line x1="1" y1="1" x2="23" y2="23"/>
                  </svg>
                )}
              </button>
            </div>
          </div>

          {/* Inline error */}
          {error && (
            <p style={{ margin: '0', fontSize: '12.5px', color: '#c0512a' }}>
              {error}
            </p>
          )}

          {/* Terms */}
          <div className="su-terms">
            <input
              type="checkbox"
              className="su-check"
              id="su-agree"
              checked={agreed}
              onChange={e => setAgreed(e.target.checked)}
            />
            <label htmlFor="su-agree" className="su-terms-text">
              I agree to TrueHive's{' '}
              <Link to="/terms" className="su-gold-link">Terms of Service</Link>
              {' '}and{' '}
              <Link to="/privacy" className="su-gold-link">Privacy Policy</Link>
              . I'm ready to find my Hive.
            </label>
          </div>

          {/* News opt-in (S2) — unticked by default, never set elsewhere */}
          <div className="su-terms">
            <input
              type="checkbox"
              className="su-check"
              id="su-news"
              checked={newsOptIn}
              onChange={e => setNewsOptIn(e.target.checked)}
            />
            <label htmlFor="su-news" className="su-terms-text">
              Send me TrueHive news
              <span style={{ display: 'block', fontSize: '11.5px', color: '#9a8c72', marginTop: '2px' }}>
                New features and events near you. Unsubscribe any time.
              </span>
            </label>
          </div>

          {/* CTA */}
          <button
            type="button"
            className="su-cta"
            onClick={handleSubmit}
            disabled={submitting}
          >
            {submitting ? 'Creating account…' : 'Create Account & Continue →'}
          </button>

          {/* Journey trail */}
          <div className="su-trail">
            <div className="su-trail-header">
              <div className="su-trail-line" />
              <span className="su-trail-label">After this you'll complete</span>
              <div className="su-trail-line" />
            </div>
            <div className="su-pills">
              {PILLS.map((pill, i) => (
                <span key={pill} className="su-pill-group">
                  <span className="su-pill">{pill}</span>
                  {i < PILLS.length - 1 && <span className="su-pill-arrow">→</span>}
                </span>
              ))}
            </div>
          </div>

          {/* Sign-in link */}
          <p className="su-signin-link">
            Already have an account?{' '}
            <Link to="/login" className="su-gold-link">Sign in</Link>
          </p>

        </div>
      </div>

    </div>
    </>
  );
}
