import { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../lib/api.js';
import posthog, { isPostHogEnabled } from '../lib/posthog';
import { NotForYouButton, PrivateGenderField } from '../components/GenderPolicyBits.jsx';
import { saveMyGender } from '../lib/genderPolicy.js';
import { validateUrl } from '../lib/validateUrl.js';
import Navbar from '../components/Navbar.jsx';
import UpgradeSheet from '../components/billing/UpgradeSheet.jsx';
import TrueHiveMark from '../components/TrueHiveMark.jsx';
import TrueHiveWordmark from '../components/TrueHiveWordmark.jsx';
import '../styles/hive-invite.css';
import { firstRunPath } from '../lib/firstRunPath.js';

const GOLD = '#c49a28';
const INK = '#1e1b18';
const PAPER = '#f5f0e8';

// Public route: /i/:code. Signed-out visitors get the full two-column
// mockup (HiveInvite.dc.html); a signed-in visitor already knows what
// TrueHive is, so they get just the Hive card and the action that fits
// their state, centered — no "create your account" panel to sell them.
export default function HiveInvitePage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const { user, loading: authLoading, refreshUser } = useAuth();

  const [preview, setPreview] = useState(null);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [roleId, setRoleId] = useState('');
  const [portfolioUrl, setPortfolioUrl] = useState('');
  const [portfolioError, setPortfolioError] = useState(null);
  const [accepting, setAccepting] = useState(false);
  const [acceptError, setAcceptError] = useState(null);
  const [waitingResult, setWaitingResult] = useState(false);
  const [pendingGender, setPendingGender] = useState(null);
  const [genderSaving, setGenderSaving] = useState(false);
  const [genderError, setGenderError] = useState(null);
  const [showLimitSheet, setShowLimitSheet] = useState(false);

  const load = () => api.get(`/api/hive-invites/${code}`)
    .then(d => {
      setPreview(d);
      if (isPostHogEnabled) posthog.capture('hive_invite_opened', { signedIn: Boolean(user) });
    })
    .catch(e => { if (e.status === 404) setNotFound(true); else setLoadError('Could not load this invite.'); });

  useEffect(() => {
    if (authLoading) return;
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, authLoading, user]);

  function handleSignUp() {
    try { sessionStorage.setItem('th_hi', code); } catch { /* ignore */ }
    navigate(`/signup?hi=${encodeURIComponent(code)}`);
  }

  async function handleSaveGender() {
    if (!pendingGender) { setGenderError('Choose your gender (private) to continue.'); return; }
    setGenderSaving(true);
    setGenderError(null);
    try {
      await saveMyGender(api, pendingGender);
      await load();
    } catch (e) {
      setGenderError(e.data?.error ?? 'Could not save.');
    } finally {
      setGenderSaving(false);
    }
  }

  async function handleAccept() {
    if (accepting) return;
    if (preview?.hive?.joinForm) {
      const { error } = validateUrl(portfolioUrl);
      if (error) { setPortfolioError(error); return; }
    }
    setAccepting(true);
    setAcceptError(null);
    setPortfolioError(null);
    try {
      const result = await api.post(`/api/hive-invites/${code}/accept`, {
        roleId: roleId || undefined,
        portfolioUrl: portfolioUrl || undefined,
      });
      if (result.waiting) { setWaitingResult(true); return; }
      if (result.letIn) {
        // Active now, but no profile yet — same next step a brand new
        // sign-up gets. The remembered invite brings them back here once
        // profile setup is done.
        const me = await refreshUser();
        navigate(firstRunPath(me));
        return;
      }
      if (isPostHogEnabled) posthog.capture('hive_invite_accepted', { skippedLine: Boolean(result.skippedLine), paid: Boolean(result.paid) });
      if (result.paid) { navigate(result.membershipUrl); return; }
      navigate(`/hive/${result.hiveId}`);
    } catch (e) {
      if (e.data?.code === 'plan_limit_joins') { setShowLimitSheet(true); setAccepting(false); return; }
      setAcceptError(e.data?.error ?? 'Something went wrong.');
      setAccepting(false);
    }
  }

  if (notFound) {
    return (
      <div style={{ minHeight: '100vh', background: PAPER, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, fontFamily: "'DM Sans', sans-serif" }}>
        <div style={{ background: '#fff', border: '1px solid #e4d9c3', borderRadius: 18, padding: 40, maxWidth: 440, textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 16 }}>
          <h1 style={{ margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: 28, fontWeight: 700 }}>
            This invite link isn't valid anymore.
          </h1>
          <p style={{ margin: 0, color: '#4a443b' }}>Ask the Hive for a new one.</p>
          <Link to="/" style={{ color: GOLD, fontWeight: 600 }}>Go to TrueHive</Link>
        </div>
      </div>
    );
  }

  if (loadError) return <div style={{ padding: 40 }}>{loadError}</div>;
  if (!preview) return <div style={{ padding: 40 }}>Loading…</div>;

  const { hive, inviter, skipAvailable, viewer, waitlistOn } = preview;
  const showPill = waitlistOn && skipAvailable;

  // The sub-line and steps must match what actually happens next, which
  // depends on whether the waitlist is on and whether this link still has
  // a spot to skip — not always "you go straight in."
  let heroSubLine, heroSteps;
  if (waitlistOn && skipAvailable) {
    heroSubLine = 'Other people are waiting to get into TrueHive. Because a member invited you to their Hive, you go straight in.';
    heroSteps = ['Create your account and verify your email', 'Set up your profile', `You land in ${hive.name} as a member`];
  } else if (waitlistOn && !skipAvailable) {
    heroSubLine = `TrueHive has a waitlist right now. Sign up and you'll join ${hive.name} as soon as you're let in.`;
    heroSteps = ['Create your account and verify your email', 'Wait for your spot', `Set up your profile and join ${hive.name}`];
  } else {
    heroSubLine = `Create your account and you'll land in ${hive.name}.`;
    heroSteps = ['Create your account and verify your email', 'Set up your profile', `You land in ${hive.name} as a member`];
  }

  const hiveCard = (
    <>
      <article style={{ background: '#fff', border: '1px solid #e4d9c3', borderRadius: 18, padding: 26, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <span style={{ width: 56, height: 56, borderRadius: 14, background: '#fbf3dc', border: '1px solid #ecd9a0', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Cormorant Garamond', serif", fontWeight: 700, fontSize: 24, color: '#8a6510', flexShrink: 0, overflow: 'hidden' }}>
            {hive.logoUrl ? <img src={hive.logoUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : hive.name.slice(0, 2).toUpperCase()}
          </span>
          <div>
            <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 26, fontWeight: 700 }}>{hive.name}</div>
            <div style={{ fontSize: 14, color: '#5c554a' }}>
              {[hive.categoryName, hive.location, `${hive.memberCount} member${hive.memberCount === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}
            </div>
          </div>
        </div>
        {hive.description && <p style={{ margin: 0, fontSize: 15, lineHeight: 1.55, color: '#4a443b' }}>{hive.description}</p>}
        {inviter && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingTop: 6, borderTop: '1px solid #efe6d3' }}>
            <span style={{ width: 32, height: 32, borderRadius: '50%', background: '#8a6510', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 700 }}>
              {inviter.firstName?.[0]?.toUpperCase() ?? '?'}
            </span>
            <span style={{ fontSize: 14 }}>Invited by <strong>{inviter.firstName}</strong>, {inviter.role}</span>
          </div>
        )}
      </article>

      {!user ? (
        <>
          <button type="button" onClick={handleSignUp}
            style={{ textAlign: 'center', fontWeight: 700, fontSize: 16, padding: 16, borderRadius: 12, border: 'none', background: `linear-gradient(135deg,#e8c84a,${GOLD})`, color: INK, cursor: 'pointer' }}>
            Create my account and join
          </button>
          <Link to={`/login?next=${encodeURIComponent(`/i/${code}`)}`}
            style={{ textAlign: 'center', textDecoration: 'none', fontWeight: 600, fontSize: 15, padding: 14, borderRadius: 12, border: '1px solid #d6c8a8', color: INK, background: '#fff' }}>
            I already have an account
          </Link>
        </>
      ) : waitingResult ? (
        <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <p style={{ margin: 0, fontSize: 15, color: '#4a443b' }}>
            You're in line. You'll join {hive.name} as soon as you're let in.
          </p>
          <Link to="/waitlist" style={{ color: GOLD, fontWeight: 600 }}>Back to the waitlist</Link>
        </div>
      ) : viewer?.isMember ? (
        <button type="button" onClick={() => navigate(`/hive/${hive.hiveId}`)}
          style={{ textAlign: 'center', fontWeight: 700, fontSize: 16, padding: 16, borderRadius: 12, border: 'none', background: INK, color: PAPER, cursor: 'pointer' }}>
          Open Hive
        </button>
      ) : viewer && !viewer.fits && !viewer.genderSet && hive.genderPolicy !== 'open' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, background: '#fff', border: '1px solid #e4d9c3', borderRadius: 14, padding: 18 }}>
          <PrivateGenderField value={pendingGender} onChange={setPendingGender} id="hi-gender" />
          {genderError && <p style={{ margin: 0, fontSize: 13, color: '#c0512a' }}>{genderError}</p>}
          <button type="button" onClick={handleSaveGender} disabled={genderSaving}
            style={{ textAlign: 'center', fontWeight: 700, fontSize: 16, padding: 16, borderRadius: 12, border: 'none', background: `linear-gradient(135deg,#e8c84a,${GOLD})`, color: INK, cursor: 'pointer' }}>
            {genderSaving ? 'Saving…' : 'Continue'}
          </button>
        </div>
      ) : viewer && !viewer.fits ? (
        <NotForYouButton policy={hive.genderPolicy} />
      ) : (
        <>
          {hive.joinForm?.openRoles?.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, background: '#fff', border: '1px solid #e4d9c3', borderRadius: 14, padding: 18 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <label htmlFor="hi-role" style={{ fontWeight: 600, fontSize: 14 }}>Role (optional)</label>
                <select id="hi-role" value={roleId} onChange={e => setRoleId(e.target.value)}
                  style={{ font: 'inherit', fontSize: 15, padding: '10px 12px', border: '1px solid #d6c8a8', borderRadius: 10, background: '#fbf8f2' }}>
                  <option value="">No specific role</option>
                  {hive.joinForm.openRoles.map(r => <option key={r.roleId} value={r.roleId}>{r.title}</option>)}
                </select>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <label htmlFor="hi-portfolio" style={{ fontWeight: 600, fontSize: 14 }}>Portfolio link (optional)</label>
                <input id="hi-portfolio" type="url" value={portfolioUrl} onChange={e => setPortfolioUrl(e.target.value)}
                  placeholder="https://…"
                  style={{ font: 'inherit', fontSize: 15, padding: '10px 12px', border: '1px solid #d6c8a8', borderRadius: 10, background: '#fbf8f2' }} />
                {portfolioError && <span style={{ fontSize: 13, color: '#c0512a' }}>{portfolioError}</span>}
              </div>
            </div>
          )}
          <button type="button" onClick={handleAccept} disabled={accepting}
            style={{ textAlign: 'center', fontWeight: 700, fontSize: 16, padding: 16, borderRadius: 12, border: 'none', background: `linear-gradient(135deg,#e8c84a,${GOLD})`, color: INK, cursor: 'pointer' }}>
            {accepting ? 'Joining…' : `Join ${hive.name}`}
          </button>
        </>
      )}
      {acceptError && <p style={{ margin: 0, textAlign: 'center', fontSize: 13, color: '#c0512a' }}>{acceptError}</p>}
      {showLimitSheet && (
        <UpgradeSheet variant="join" hiveName={hive.name} onClose={() => setShowLimitSheet(false)} onContinueJoin={() => { setShowLimitSheet(false); handleAccept(); }} />
      )}
    </>
  );

  if (!user) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', flexWrap: 'wrap', fontFamily: "'DM Sans', sans-serif", color: INK, background: PAPER }}>
        <div style={{ flex: '1 1 420px', background: INK, color: PAPER, padding: 48, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 40 }}>
          <Link to="/" style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none' }} aria-label="TrueHive home">
            <TrueHiveMark tone="dark" size={36} />
            <TrueHiveWordmark variant="dark" />
          </Link>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 460 }}>
            {showPill && (
              <span style={{ alignSelf: 'flex-start', fontSize: 12, fontWeight: 700, letterSpacing: '0.14em', color: INK, background: '#e8c84a', borderRadius: 999, padding: '7px 14px' }}>
                HIVE INVITES SKIP THE LINE
              </span>
            )}
            <h1 style={{ margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: 52, lineHeight: 1.05, fontWeight: 700, color: '#ffffff' }}>
              {inviter ? `${inviter.firstName} invited you to` : "You're invited to"} <span style={{ color: GOLD }}>{hive.name}</span>.
            </h1>
            <p style={{ margin: 0, fontSize: 17, lineHeight: 1.6, color: '#d8cfbf' }}>
              {heroSubLine}
            </p>
          </div>
          {waitlistOn && (
            <p style={{ margin: 0, fontSize: 13, color: '#b9ae9a' }}>Invites from a Hive's owner or admins skip the TrueHive waitlist.</p>
          )}
        </div>
        <div style={{ flex: '1 1 520px', padding: 48, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ width: '100%', maxWidth: 480, display: 'flex', flexDirection: 'column', gap: 20 }}>
            {hiveCard}
            <ol style={{ margin: '4px 0 0', padding: '0 0 0 18px', fontSize: 14, lineHeight: 1.8, color: '#4a443b' }}>
              {heroSteps.map(step => <li key={step}>{step}</li>)}
            </ol>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <Navbar />
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px', paddingTop: 'calc(var(--nav-h, 64px) + 24px)', fontFamily: "'DM Sans', sans-serif", color: INK, background: PAPER }}>
        <div style={{ width: '100%', maxWidth: 480, display: 'flex', flexDirection: 'column', gap: 20 }}>
          {hiveCard}
        </div>
      </div>
    </>
  );
}
