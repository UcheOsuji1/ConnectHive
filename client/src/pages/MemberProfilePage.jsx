import { useDirectCalls } from '../components/chat/DirectCallsProvider.jsx';
import { useState, useEffect, useRef } from 'react';
import { Link, Navigate, useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import Navbar from '../components/Navbar';
import Avatar from '../components/Avatar.jsx';
import PlusBadge from '../components/billing/PlusBadge.jsx';
import HoneycombBg from '../components/HoneycombBg.jsx';
import ProfileLinkButtons from '../components/ProfileLinkButtons.jsx';
import BlockModal from '../components/BlockModal.jsx';
import ReportModal from '../components/ReportModal.jsx';
import FollowPersonButton from '../components/FollowPersonButton.jsx';
import PersonalPosts from '../components/PersonalPosts.jsx';
import { api } from '../lib/api.js';
import '../styles/profile.css';
import '../styles/memberprofile.css';
import '../styles/safety.css';

// ── Helpers ───────────────────────────────────────────────────────────────────

function arr(v) {
  if (Array.isArray(v)) return v;
  if (typeof v === 'string') { try { const p = JSON.parse(v); return Array.isArray(p) ? p : []; } catch { return []; } }
  return [];
}

function obj(v) {
  if (v && typeof v === 'object' && !Array.isArray(v)) return v;
  if (typeof v === 'string') { try { return JSON.parse(v) || {}; } catch { return {}; } }
  return {};
}

// Emoji is stripped everywhere chips are rendered, per the Prompt 37 rule.
function stripEmoji(str) {
  return String(str).replace(/^[\p{Emoji_Presentation}\p{Emoji}️‍]+\s*/u, '').trim();
}

function timeAgo(dateStr) {
  if (!dateStr) return null;
  const mins = Math.floor((Date.now() - new Date(dateStr).getTime()) / 60000);
  if (mins < 2) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  if (days < 30) return `${Math.floor(days / 7)}w ago`;
  return `${Math.floor(days / 30)}mo ago`;
}

const GROUP_SIZE = { s: 'Small groups (3–10)', m: 'Medium groups (11–30)', l: 'Large groups (30+)' };
const CONNECTION = { idea: 'Idea partners', accountability: 'Accountability', social: 'Social first', mentor: 'Mentorship' };

// ── Icons ─────────────────────────────────────────────────────────────────────

const PeopleIcon = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
       strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>
    <path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>
  </svg>
);
const PinIcon = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
       strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>
  </svg>
);
const ClockIcon = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
       strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>
  </svg>
);
const LinkIcon = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
       strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
  </svg>
);
const LockIcon = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
       strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
  </svg>
);

// ── Compatibility card ────────────────────────────────────────────────────────

const FACTOR_LABELS = {
  interests:    'Interests',
  goals:        'Goals',
  availability: 'Availability',
  personality:  'Personality',
  age:          'Age range',
};

function CompatibilityCard({ compat, name }) {
  if (!compat) return null;

  // A sparse profile still scores ~13 because personality and age fall back to
  // a flat 50. Showing that as a percentage would read as signal, so it doesn't.
  if (!compat.enoughData) {
    return (
      <div className="pf-card mp-compat mp-compat--thin reveal">
        <div className="mp-compat-head">
          <div className="pf-card-title">Compatibility</div>
        </div>
        <div className="mp-thin-body">
          <div className="mp-thin-icon" aria-hidden="true"><PeopleIcon size={22} /></div>
          <div>
            <div className="mp-thin-title">Not enough profile data yet</div>
            <p className="mp-thin-sub">
              A score needs interests or goals on both sides. Once
              {name ? ` ${name.split(' ')[0]}` : ' they'} and you have both filled
              those in, the match will appear here.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const { total, factors, sharedInterests, sharedSkills } = compat;

  return (
    <div className="pf-card mp-compat reveal">
      <div className="mp-compat-head">
        <div className="pf-card-title">Compatibility</div>
        <span className="mp-compat-src">Same score used across TrueHive</span>
      </div>

      <div className="mp-compat-body">
        <div className="mp-score">
          <div className="mp-score-num">{total}<span>%</span></div>
          <div className="mp-score-label">match with you</div>
        </div>

        <ul className="mp-factors" role="list">
          {Object.entries(FACTOR_LABELS).map(([k, label]) => (
            <li key={k} className="mp-factor">
              <div className="mp-factor-top">
                <span>{label}</span>
                <span className="mp-factor-val">{Math.round(factors[k] ?? 0)}</span>
              </div>
              <div className="mp-bar" aria-hidden="true">
                <div className="mp-bar-fill" style={{ width: `${Math.max(0, Math.min(100, factors[k] ?? 0))}%` }} />
              </div>
            </li>
          ))}
        </ul>
      </div>

      {/* Literal readout of what the score is based on — no generated prose. */}
      {(sharedInterests.length > 0 || sharedSkills.length > 0) && (
        <div className="mp-shared">
          {sharedInterests.length > 0 && (
            <div className="mp-shared-row">
              <div className="mp-shared-label">
                Interests you both listed ({sharedInterests.length})
              </div>
              <div className="pf-chips" role="list">
                {sharedInterests.slice(0, 8).map((c, i) => (
                  <span key={i} className="pf-chip" role="listitem">{stripEmoji(c)}</span>
                ))}
              </div>
            </div>
          )}
          {sharedSkills.length > 0 && (
            <div className="mp-shared-row">
              <div className="mp-shared-label">
                Skills you both listed ({sharedSkills.length})
              </div>
              <div className="pf-chips" role="list">
                {sharedSkills.slice(0, 8).map((c, i) => (
                  <span key={i} className="pf-chip" role="listitem">{stripEmoji(c)}</span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Profile ⋯ menu (R4) ─────────────────────────────────────────────────────
function ProfileMenu({ userId, name, connected, onBlocked, onConnectionRemoved }) {
  const [open, setOpen]             = useState(false);
  const [showBlock, setShowBlock]   = useState(false);
  const [showReport, setShowReport] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    function h(e) { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); }
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);

  return (
    <div className="mp-menu" ref={wrapRef}>
      <button type="button" className="mp-menu-btn" onClick={() => setOpen(o => !o)} aria-label="Profile actions">⋯</button>
      {open && (
        <div className="mp-menu-dropdown">
          {connected && (
            <>
              <button
                type="button"
                className="mp-menu-item"
                onClick={async () => {
                  setOpen(false);
                  if (!window.confirm(`Remove your connection with ${name}? They won't be notified.`)) return;
                  try {
                    await api.delete(`/api/users/${userId}/connection`);
                    onConnectionRemoved();
                  } catch { /* the label stays; nothing changed */ }
                }}
              >
                Remove connection
              </button>
              <div className="sf-menu-divider" />
            </>
          )}
          <button
            type="button"
            className="mp-menu-item sf-menu-item--danger"
            onClick={() => { setOpen(false); setShowBlock(true); }}
          >
            Block {name}
          </button>
          <div className="sf-menu-divider" />
          <button
            type="button"
            className="mp-menu-item"
            onClick={() => { setOpen(false); setShowReport(true); }}
          >
            Report {name}
          </button>
        </div>
      )}
      {showBlock && (
        <BlockModal
          userId={userId}
          name={name}
          onClose={() => setShowBlock(false)}
          onBlocked={() => { setShowBlock(false); onBlocked(); }}
        />
      )}
      {showReport && (
        <ReportModal
          targetType="user"
          targetId={userId}
          title={`Report ${name}`}
          personName={name}
          onClose={() => setShowReport(false)}
        />
      )}
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

// Your own id goes to your own (editable) profile. The other-member API
// answers 400 for yourself, so this has to be decided before any fetch —
// which is why it's a wrapper and not an early return inside the page.
export default function MemberProfilePage() {
  const { id } = useParams();
  const { user, loading } = useAuth();
  if (loading) {
    return (<><Navbar /><div className="mp-state"><p>Loading…</p></div></>);
  }
  if (user?.userId && id === user.userId) return <Navigate to="/profile" replace />;
  return <MemberProfileView id={id} />;
}

// "{First}'s Hives" (Prompt 87): discoverable Hives they're active in. Join
// goes to the Hive page, whose own non-member join flow (request, approval,
// policies) runs there; members and pending requests just get a label.
function PublicHives({ firstName, hives }) {
  if (!hives?.length) return null;
  return (
    <div className="pf-card mp-public-hives reveal">
      <div className="pf-card-title">{firstName}’s Hives</div>
      <ul className="mp-ph-list" role="list">
        {hives.map(h => (
          <li key={h.hive_id} className="mp-ph-row">
            <Link to={`/hive/${h.hive_id}`} className="mp-ph-main">
              <span className="mp-ph-hex" aria-hidden="true">
                {h.logo_url || h.banner_url ? <img src={h.logo_url || h.banner_url} alt="" /> : null}
              </span>
              <span className="mp-ph-body">
                <span className="mp-ph-name">{h.hive_name}</span>
                <span className="mp-ph-meta">
                  {[h.category_name, `${h.member_count} member${h.member_count === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}
                </span>
              </span>
            </Link>
            {h.viewer_status === 'member' ? <span className="mp-ph-status">You’re a member</span>
              : h.viewer_status === 'pending' ? <span className="mp-ph-status">Requested</span>
              : <Link to={`/hive/${h.hive_id}`} className="mp-ph-join">Join</Link>}
          </li>
        ))}
      </ul>
    </div>
  );
}



function MemberProfileView({ id }) {
  const calling = useDirectCalls();
  const navigate = useNavigate();
  const [data,     setData]     = useState(undefined);
  const [activity, setActivity] = useState([]);
  const [error,    setError]    = useState(null);
  const [blocked,  setBlocked]  = useState(false);

  function setFollowing(next) {
    setData(d => ({
      ...d,
      is_following: next,
      follower_count: Math.max(0, (d.follower_count ?? 0) + (next === d.is_following ? 0 : next ? 1 : -1)),
    }));
  }

  useEffect(() => {
    if (!id) return;
    setData(undefined); setError(null);
    api.get(`/api/users/${id}/profile`)
      .then(setData)
      .catch(e => setError(e?.data?.error ?? 'Failed to load this member.'));
    api.get(`/api/users/${id}/activity`)
      .then(d => setActivity(d.activity ?? []))
      .catch(() => setActivity([]));
  }, [id]);

  useEffect(() => {
    if (!data) return;
    const rm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (rm) { document.querySelectorAll('.reveal').forEach(el => el.classList.add('visible')); return; }
    const io = new IntersectionObserver(entries => {
      entries.forEach(e => { if (e.isIntersecting) { e.target.classList.add('visible'); io.unobserve(e.target); } });
    }, { threshold: 0.12 });
    document.querySelectorAll('.reveal').forEach(el => io.observe(el));
    return () => io.disconnect();
  }, [data]);

  if (error) {
    return (
      <>
        <Navbar />
        <div className="mp-state"><p>{error}</p><Link to="/home" className="mp-state-btn">Home</Link></div>
      </>
    );
  }
  if (data === undefined) {
    return (<><Navbar /><div className="mp-state"><p>Loading…</p></div></>);
  }

  function handleBlocked() {
    setBlocked(true);
    // The profile 404s for both of us from here on — nothing left to show.
    setTimeout(() => navigate('/home'), 1400);
  }

  if (blocked) {
    const blockedName = data?.profile?.full_name?.split(' ')[0] ?? 'They';
    return (
      <>
        <Navbar />
        <div className="mp-state"><p>Blocked. Taking you back…</p></div>
        <div className="sf-toast-wrap"><div className="sf-toast">{blockedName} is blocked.</div></div>
      </>
    );
  }

  const { profile: p, compatibility, sharedHives, hiveHistory } = data;
  const interests = arr(p.interests);
  const skills    = arr(p.skills);
  const goals     = arr(p.goals);
  const avail     = arr(p.availability);
  const purposes  = arr(p.connection_purposes);
  const social    = obj(p.social_preferences);
  const lastSeen  = timeAgo(p.last_login);
  const firstName = p.full_name?.split(' ')[0] ?? 'This member';
  const headlineParts = [p.headline, p.school_company].filter(Boolean);

  return (
    <>
      <Navbar />
      <div className="prof-page">
        <div className="mp-wrap">

          {/* ── Identity ─────────────────────────────────────────────── */}
          <div className="pf-card prof-hero">
            <div className="prof-cover">
              {p.cover_photo_url ? (
                <>
                  <img src={p.cover_photo_url} alt="" className="prof-cover-img" />
                  <div className="prof-cover-scrim" aria-hidden="true" />
                </>
              ) : (
                <HoneycombBg className="prof-cover-hc" id="mp-cover" />
              )}
            </div>
            <div className="prof-avatar-wrap">
              <Avatar name={p.full_name} src={p.profile_photo_url} size={130} className="prof-avatar" />
            </div>
            <div className="prof-hero-body">
            <div className="prof-hero-inner">
            <div className="prof-hero-main">
              <ProfileMenu
                userId={id}
                name={firstName}
                connected={!!data.connection?.connected}
                onBlocked={handleBlocked}
                onConnectionRemoved={() => setData(d => ({ ...d, connection: { connected: false, via: null } }))}
              />
              <h1 className="prof-name">{p.full_name ?? 'Member'}{p.isPlus && <PlusBadge size="sm" style={{ marginLeft: 10, verticalAlign: 'middle' }} />}</h1>
              {headlineParts.length > 0 && (
                <p className="prof-headline">
                  {headlineParts[0]}
                  {headlineParts.length > 1 && <span className="prof-headline-sep">·</span>}
                  {headlineParts.length > 1 && headlineParts[1]}
                </p>
              )}
              <div className="mp-meta">
                {p.location && <span><PinIcon /> {p.location}</span>}
                {lastSeen && <span><ClockIcon /> Active {lastSeen}</span>}
                {data.connection?.connected && (
                  <span className="mp-connected">
                    <LinkIcon /> {data.connection.via ? `Connected · via ${data.connection.via}` : 'Connected'}
                  </span>
                )}
              </div>
              <p className="mp-counts">
                <strong>{data.follower_count ?? 0}</strong> follower{data.follower_count === 1 ? '' : 's'}
                <span aria-hidden="true"> · </span>
                <strong>{data.following_count ?? 0}</strong> following
                <span aria-hidden="true"> · </span>
                <strong>{data.connection_count ?? 0}</strong> connection{data.connection_count === 1 ? '' : 's'}
              </p>
              <ProfileLinkButtons links={p.links} />
              {p.bio && <p className="prof-bio">{p.bio}</p>}

              {interests.length > 0 && (
                <div className="pf-chips mp-hero-chips" role="list">
                  {interests.slice(0, 6).map((c, i) => (
                    <span key={i} className="pf-chip" role="listitem">{stripEmoji(c)}</span>
                  ))}
                </div>
              )}

              {/* Follow (gold) and Message (outlined), as in the mockup. Both
                  hidden across a block (the profile 404s then anyway). */}
              {(data.dm_mode !== 'blocked' || sharedHives.length > 0) && (
                <div className="mp-actions">
                  {data.dm_mode && data.dm_mode !== 'blocked' && (
                    <FollowPersonButton userId={id} following={!!data.is_following} onChange={setFollowing} size="lg" />
                  )}
                  {data.dm_mode && data.dm_mode !== 'blocked' && (
                    <Link to={`/messages?to=${id}`} className="mp-msg-btn">Message</Link>
                  )}
                  {calling?.canStart && data.dm_mode !== 'blocked' && data.shares_active_hive && <>
                    <button type="button" className="mp-msg-btn" onClick={() => calling.startForMember(id, 'voice')}>Voice call</button>
                    <button type="button" className="mp-msg-btn" onClick={() => calling.startForMember(id, 'video')}>Video call</button>
                  </>}
                  {sharedHives.length > 0 && (
                    <Link to={`/hive/${sharedHives[0].hive_id}`} className="mp-cta">
                      View shared Hive →
                    </Link>
                  )}
                </div>
              )}
              {data.dm_mode !== 'blocked' && !data.connection?.connected && !data.shares_active_hive
                && (data.public_hives ?? []).some(h => h.viewer_status === 'none') && (
                <p className="mp-connect-hint">Join one of {firstName}’s Hives to connect.</p>
              )}
            </div>
            {p.profile_quote && (
              <aside className="prof-quote" aria-label="Personal quote">
                <p className="prof-quote-text">&ldquo;{p.profile_quote}&rdquo;</p>
                <div className="prof-quote-rule" aria-hidden="true" />
              </aside>
            )}
            </div>
            </div>
          </div>

          <PublicHives firstName={firstName} hives={data.public_hives} />

          <div className="mp-grid">
            <div className="mp-main">
              <PersonalPosts userId={id} firstName={firstName} />
              <CompatibilityCard compat={compatibility} name={p.full_name} />

              {/* ── Shared Hives ───────────────────────────────────── */}
              <div className="pf-card reveal">
                <div className="pf-card-title">
                  Shared Hives {sharedHives.length > 0 && <span className="mp-count">{sharedHives.length}</span>}
                </div>
                {sharedHives.length === 0 ? (
                  <p className="mp-empty">You and {firstName} aren’t in any of the same Hives yet.</p>
                ) : (
                  <ul className="mp-hive-list" role="list">
                    {sharedHives.map(h => (
                      <li key={h.hive_id}>
                        <Link to={`/hive/${h.hive_id}`} className="mp-hive-row">
                          <span className="mp-hive-thumb" aria-hidden="true">
                            {h.logo_url || h.banner_url
                              ? <img src={h.logo_url || h.banner_url} alt="" />
                              : <HoneycombBg className="mp-hive-hc" id={`mph-${h.hive_id}`} />}
                          </span>
                          <span className="mp-hive-body">
                            <span className="mp-hive-name">{h.hive_name}</span>
                            <span className="mp-hive-meta">
                              {[h.category_name, h.location_type].filter(Boolean).join(' · ')}
                            </span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* ── Recent activity ────────────────────────────────── */}
              <div className="pf-card reveal">
                <div className="pf-card-title">Recent Activity</div>
                {activity.length === 0 ? (
                  <p className="mp-empty">
                    Nothing {firstName} has posted is visible to you.
                  </p>
                ) : (
                  <ul className="mp-act-list" role="list">
                    {activity.map(a => (
                      <li key={a.post_id} className="mp-act">
                        <span className="mp-act-dot" aria-hidden="true" />
                        <span className="mp-act-body">
                          <span className="mp-act-head">{a.headline}</span>
                          <span className="mp-act-meta">
                            {a.hive_name} · {timeAgo(a.created_at)}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {/* ── Right rail ──────────────────────────────────────── */}
            <div className="mp-rail">

              <div className="pf-card reveal">
                <div className="pf-card-title">Hive History</div>
                {hiveHistory.length === 0 ? (
                  <p className="mp-empty">No Hives visible to you.</p>
                ) : (
                  <ul className="mp-hist-list" role="list">
                    {hiveHistory.map(h => (
                      <li key={h.hive_id} className="mp-hist">
                        <span className="mp-hist-name">{h.hive_name}</span>
                        <span className="mp-hist-meta">
                          {h.category_name ?? 'Hive'}
                          {h.role === 'owner' ? ' · Owner' : ''}
                          {!h.discoverable && h.viewer_is_member && (
                            <span className="mp-private" title="Private Hive you are both in">
                              <LockIcon /> Private
                            </span>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {(goals.length > 0 || purposes.length > 0) && (
                <div className="pf-card reveal">
                  <div className="pf-card-title">What {firstName} Is Looking For</div>
                  {purposes.length > 0 && (
                    <div className="pf-chips" role="list">
                      {purposes.map((c, i) => (
                        <span key={i} className="pf-chip" role="listitem">{stripEmoji(c)}</span>
                      ))}
                    </div>
                  )}
                  {goals.length > 0 && (
                    <div className="pf-chips" role="list" style={{ marginTop: 8 }}>
                      {goals.map((c, i) => (
                        <span key={i} className="pf-chip" role="listitem">{stripEmoji(c)}</span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {skills.length > 0 && (
                <div className="pf-card reveal">
                  <div className="pf-card-title">Skills</div>
                  <div className="pf-chips" role="list">
                    {skills.slice(0, 12).map((c, i) => (
                      <span key={i} className="pf-chip" role="listitem">{stripEmoji(c)}</span>
                    ))}
                  </div>
                </div>
              )}

              {(avail.length > 0 || p.group_size_preference || p.connection_preference || social.socialEnergy) && (
                <div className="pf-card reveal">
                  <div className="pf-card-title">Availability & Style</div>
                  <dl className="mp-dl">
                    {avail.length > 0 && (
                      <><dt>Available</dt><dd>{avail.map(stripEmoji).join(', ')}</dd></>
                    )}
                    {p.group_size_preference && (
                      <><dt>Group size</dt><dd>{GROUP_SIZE[p.group_size_preference] ?? p.group_size_preference}</dd></>
                    )}
                    {p.connection_preference && (
                      <><dt>Connection</dt><dd>{CONNECTION[p.connection_preference] ?? p.connection_preference}</dd></>
                    )}
                    {social.socialEnergy && (
                      <><dt>Social energy</dt><dd>{String(social.socialEnergy)}</dd></>
                    )}
                  </dl>
                </div>
              )}

            </div>
          </div>
        </div>
      </div>
    </>
  );
}
