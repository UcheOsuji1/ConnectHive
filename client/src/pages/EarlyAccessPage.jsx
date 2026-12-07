import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api.js';
import posthog, { isPostHogEnabled } from '../lib/posthog';
import '../styles/signup.css';
import TrueHiveMark from '../components/TrueHiveMark.jsx';
import TrueHiveWordmark from '../components/TrueHiveWordmark.jsx';
import EarlyAccessBar, { EarlyAccessTag, EARLY_ACCESS_BAR_HEIGHT, joinNames } from '../components/EarlyAccessBar.jsx';

// Email-only early access (2026-12-07). One field, no account. The server
// keeps this person's place in line; if they create an account later with
// the same email, they keep it (see server lib/earlyAccess.js).
//
// ?from=<source> records where the click came from (landing, header, bar…).
// A ?ref= or a stored th_ref (the /join/:code drop) travels with the lead,
// so the friend who invited them still gets credit when they sign up.

const SOURCE_RE = /^[a-z0-9_-]{1,40}$/;

export default function EarlyAccessPage() {
  const { siteStatus } = useAuth();
  const earlyAccess = siteStatus?.earlyAccess === true;
  const navigate = useNavigate();
  const location = useLocation();
  const params = new URLSearchParams(location.search);

  const from = params.get('from');
  const source = from && SOURCE_RE.test(from) ? from : 'direct';
  const ref = params.get('ref') ||
    (() => { try { return sessionStorage.getItem('th_ref'); } catch { return null; } })();

  const [email, setEmail]           = useState('');
  const [website, setWebsite]       = useState(''); // honeypot, never shown
  const [error, setError]           = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [joinedEmail, setJoinedEmail] = useState(null);

  const areaNames = joinNames(siteStatus?.openAreaNames ?? []);

  async function handleSubmit(e) {
    e.preventDefault();
    if (submitting) return;
    setError('');
    const trimmed = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError('Please enter a valid email address.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.post('/api/early-access', { email: trimmed, ref: ref || undefined, source, website });
      if (isPostHogEnabled) posthog.capture('early_access_email_submitted', { source });
      setJoinedEmail(res.email || trimmed.toLowerCase());
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  function finishAccount() {
    if (isPostHogEnabled) posthog.capture('early_access_finish_account_clicked', { source });
    const qs = new URLSearchParams({ email: joinedEmail });
    if (ref) qs.set('ref', ref);
    navigate(`/signup?${qs.toString()}`);
  }

  return (
    <>
      <EarlyAccessBar />
      <div className="su-page" style={earlyAccess ? { marginTop: EARLY_ACCESS_BAR_HEIGHT } : undefined}>

        {/* ══ LEFT PANEL ══ */}
        <div className="su-left">
          <svg width="100%" height="100%" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} aria-hidden="true">
            <defs>
              <pattern id="ea-hexbg" x="0" y="0" width="34.64" height="60" patternUnits="userSpaceOnUse">
                <polygon points="17.32,0 34.64,10 34.64,30 17.32,40 0,30 0,10" fill="none" stroke="#c49a28" strokeWidth="1.5"/>
                <polygon points="0,30 17.32,40 17.32,60 0,70 -17.32,60 -17.32,40" fill="none" stroke="#c49a28" strokeWidth="1.5"/>
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#ea-hexbg)" opacity="0.07"/>
          </svg>
          <div style={{
            position: 'absolute', inset: 0, pointerEvents: 'none',
            background: 'radial-gradient(ellipse at 60% 40%, rgba(196,154,40,0.063) 0%, transparent 70%)',
          }} />

          <div className="su-left-content">
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <Link to="/" className="su-brand">
                <TrueHiveMark size={36} />
                <TrueHiveWordmark variant="dark" className="th-wordmark--auth" />
              </Link>
              <EarlyAccessTag dark={false} />
            </div>

            <div className="su-heading">
              <div className="su-heading-line1">Get early access</div>
              <div className="su-heading-line2">to <em>TrueHive.</em></div>
            </div>

            <p className="su-subtext">
              {areaNames
                ? <>We're opening TrueHive a few people at a time, starting in {areaNames}. Leave your email to save your place in line.</>
                : <>We're opening TrueHive a few people at a time. Leave your email to save your place in line.</>}
            </p>

            <ul className="su-value-list">
              <li>Join groups built around what you want to do: friends, projects, travel and events</li>
              <li>See how well you fit a Hive before you ask to join</li>
              <li>Can't find the Hive you want? Start your own</li>
            </ul>
          </div>
        </div>

        {/* ══ RIGHT PANEL ══ */}
        <div className="su-right">
          <button type="button" className="su-back" onClick={() => navigate(-1)}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            Back
          </button>

          <div className="su-form-inner">
            {joinedEmail ? (
              <div role="status" aria-live="polite">
                <div className="su-eyebrow">
                  <div className="su-eyebrow-dash" />
                  <span className="su-eyebrow-text">Your place is saved</span>
                </div>
                <h1 className="su-title">You're on the <em>list</em></h1>
                <p className="su-subtitle" style={{ marginBottom: 18 }}>
                  When it's your turn, we'll email you at <strong>{joinedEmail}</strong>.
                </p>
                <p className="su-subtitle" style={{ marginBottom: 22 }}>
                  Want to be ready? Create your account now. You'll keep your place, tell us what kind of
                  Hives you're looking for, and you can invite friends to move up the line.
                </p>
                <button type="button" className="su-cta" onClick={finishAccount}>
                  Finish my account →
                </button>
                <p className="su-subtitle" style={{ marginTop: 16, textAlign: 'center' }}>
                  <Link to="/" className="su-gold-link">Maybe later</Link>
                </p>
              </div>
            ) : (
              <form onSubmit={handleSubmit} noValidate>
                <div className="su-eyebrow">
                  <div className="su-eyebrow-dash" />
                  <span className="su-eyebrow-text">Free to join</span>
                </div>
                <h1 className="su-title">Save your <em>spot</em></h1>
                <p className="su-subtitle" style={{ marginBottom: 20 }}>
                  Just your email for now.{' '}
                  Already a member? <Link to="/login" className="su-gold-link">Sign in →</Link>
                </p>

                <div className="su-field">
                  <label className="su-label" htmlFor="ea-email">Email Address</label>
                  <input
                    id="ea-email"
                    type="email"
                    inputMode="email"
                    className="su-input"
                    placeholder="you@example.com"
                    autoComplete="email"
                    autoFocus
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                  />
                </div>

                {/* Honeypot: hidden from people and screen readers; bots fill it. */}
                <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', width: 1, height: 1, overflow: 'hidden' }}>
                  <label htmlFor="ea-website">Website</label>
                  <input id="ea-website" type="text" tabIndex={-1} autoComplete="off"
                    value={website} onChange={e => setWebsite(e.target.value)} />
                </div>

                {error && (
                  <p role="alert" style={{ margin: '0 0 10px', fontSize: '12.5px', color: '#c0512a' }}>{error}</p>
                )}

                <button type="submit" className="su-cta" disabled={submitting}>
                  {submitting ? 'Saving your spot…' : 'Get early access'}
                </button>

                <p style={{ fontSize: '11.5px', color: '#9a8c72', marginTop: 12, lineHeight: 1.5 }}>
                  We'll only use your email for your early access spot. See our{' '}
                  <Link to="/privacy" className="su-gold-link">Privacy Policy</Link>.
                  TrueHive is for people 18 and over.
                </p>
              </form>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
