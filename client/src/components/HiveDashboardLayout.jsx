import { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import { useDirectCalls } from './chat/DirectCallsProvider.jsx';
import { GenderBadge, NotForYouButton } from './GenderPolicyBits.jsx';
import {
  Outlet, useParams, useNavigate, useLocation, Link, NavLink,
} from 'react-router-dom';
import Navbar from './Navbar.jsx';
import Avatar from './Avatar.jsx';
import FollowButton from './FollowButton.jsx';
import CreatePostModal from './CreatePostModal.jsx';
import MemberOnboardingSequence from './MemberOnboardingSequence.jsx';
import HiveNotificationPrefsBell from './HiveNotificationPrefsBell.jsx';
import OwnerCelebrationTakeover from './OwnerCelebrationTakeover.jsx';
import ReportModal from './ReportModal.jsx';
import StarterHiveBadge from './StarterHiveBadge.jsx';
import ApplyForRoleSheet from './collab/ApplyForRoleSheet.jsx';
import UpgradeSheet from './billing/UpgradeSheet.jsx';
import { hiddenPlaceholderText } from './HiddenPlaceholder.jsx';
import '../styles/safety.css';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../lib/api.js';
import posthog, { isPostHogEnabled } from '../lib/posthog';
import { joinHive, leaveHive, socket } from '../lib/socket.js';
import '../styles/hive-dashboard-layout.css';
import '../styles/hive-workspace.css';
// PublicHiveView below uses .dhp-*, .hive-page, .hive-inner and .hive-dark-card,
// which all live in hive.css. Without this the non-member view of a Hive renders
// with no styling at all.
import '../styles/hive.css';

// ── Category hex icon ────────────────────────────────────────────────────────
const CAT_CFG = {
  'Social Groups':           { color: '#5dcaa5', icon: '👥' },
  'Professional Networking': { color: '#c49a28', icon: '💼' },
  'Travel Buddies':          { color: '#4db6c4', icon: '✈️' },
  'Project Collaboration':   { color: '#f08a4b', icon: '🚀' },
  'Event Buddies':           { color: '#e86a7c', icon: '🎟️' },
  'Specialized Groups':      { color: '#a59ae8', icon: '⭐' },
};

// ── Hive code chip — copy-to-share, since sharing is the entire point of a code ─
function HiveCodeChip({ code }) {
  const [copied, setCopied] = useState(false);
  if (!code) return null;

  const handleCopy = () => {
    navigator.clipboard.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <button type="button" className="hdl-hive-code" onClick={handleCopy} title="Copy Hive code">
      <span>{code}</span>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {copied
          ? <path d="M20 6L9 17l-5-5" />
          : <><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" /></>}
      </svg>
      {copied && <span className="hdl-hive-code-copied">Copied</span>}
    </button>
  );
}

function HexTile({ categoryName, size = 36, logoUrl = null }) {
  const cfg = CAT_CFG[categoryName] ?? { color: '#8a8070', icon: '✦' };
  // A Hive with its own logo should show it rather than the generic category
  // glyph; the hexagon clip keeps the shape consistent either way.
  if (logoUrl) {
    return (
      <img
        src={logoUrl}
        alt=""
        style={{
          width: size, height: size, flexShrink: 0, objectFit: 'cover',
          clipPath: 'polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%)',
        }}
      />
    );
  }
  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg viewBox="0 0 36 36" width={size} height={size} style={{ position: 'absolute', inset: 0 }}>
        <polygon points="18,2 33,10 33,26 18,34 3,26 3,10"
          fill={cfg.color} fillOpacity="0.22" stroke={cfg.color}
          strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
      <div style={{
        position: 'absolute', inset: 0, display: 'flex',
        alignItems: 'center', justifyContent: 'center',
        fontSize: size * 0.33 + 'px',
      }}>{cfg.icon}</div>
    </div>
  );
}

// Update 1: automatic category-aware theme direction — Professional
// Networking / Project Collaboration Hives render in the cooler, compact
// Workbench direction; every other category (and the loading/not-found
// states, which have no catConfig yet) falls back to the default
// Notebook/Workshop pairing. See globals.css's
// [data-direction="workbench"] block (reusable since Prompt 107).
function getDesignDirection(catConfig) {
  return catConfig?.designDirection === 'workbench' ? 'workbench' : 'notebook';
}

function RoleBadge({ role }) {
  if (!role) return null;
  const cls = { owner: 'hdl-badge-owner', admin: 'hdl-badge-admin', member: 'hdl-badge-member' }[role] ?? '';
  return (
    <span className={`hdl-role-badge ${cls}`}>
      {role.charAt(0).toUpperCase() + role.slice(1)}
    </span>
  );
}

// ── Rail icons ───────────────────────────────────────────────────────────────
const I = {
  home:     <><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V21h14V9.5" /></>,
  chat:     <><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-3.6-.7L3 21l1.9-5A8.2 8.2 0 0 1 4 11.5a8.4 8.4 0 0 1 8.5-8.4 8.4 8.4 0 0 1 8.5 8.4z" /></>,
  plans:    <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 11h18" /></>,
  members:  <><path d="M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 20v-2a4 4 0 0 0-3-3.9" /><path d="M16 3.1a4 4 0 0 1 0 7.8" /></>,
  image:    <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8.5" cy="9.5" r="1.8" /><path d="m21 16-5-5L5 20" /></>,
  about:    <><circle cx="12" cy="12" r="9" /><path d="M12 16v-4M12 8h.01" /></>,
  category: <><path d="M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 20v-2a4 4 0 0 0-3-3.9" /></>,
  pin:      <><path d="M12 21s7-5.7 7-11a7 7 0 1 0-14 0c0 5.3 7 11 7 11z" /><circle cx="12" cy="10" r="2.6" /></>,
  globe:    <><circle cx="12" cy="12" r="9" /><path d="M3 12h18" /><path d="M12 3a15 15 0 0 1 0 18 15 15 0 0 1 0-18z" /></>,
  pencil:   <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></>,
  tools:    <><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.1-3.1a4 4 0 0 1-4.9 4.9L7.9 19.1a2 2 0 1 1-2.8-2.8L13 8.3a4 4 0 0 1 4.9-4.9l-3.1 3" /></>,
};

function Ico({ name, size = 16, className }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none"
         stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
         aria-hidden="true">
      {I[name]}
    </svg>
  );
}

// ── Identity rail + nav (role-aware) ─────────────────────────────────────────
// Replaces the old wide cover banner: the Hive's identity now lives at the top
// of the rail, so every page gets the full content width.
function HiveSidebar({
  hive, hiveId, isOwner, requestCount, reportCount, chatUnread, hiveToolsOn,
  uploading, uploadError, onEditCover, onEditLogo,
}) {
  const { pathname } = useLocation();
  const [expandedChatPath, setExpandedChatPath] = useState(null);
  const chatRoute = pathname === `/hive/${hiveId}/chat` || pathname.startsWith(`/hive/${hiveId}/chat/`);
  const navExpanded = expandedChatPath === pathname;

  // On desktop, keep the selected destination visible in the scrollable rail.
  // Mobile destinations wrap and do not need automatic scrolling.
  useEffect(() => {
    if (window.matchMedia('(max-width: 768px)').matches) return;
    const activeLink = document.querySelector('.hdl-sidebar .hdl-nav-active');
    activeLink?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [pathname]);

  // "Finish setting up (N of M)" — the hive_onboarding_steps checklist stays
  // reachable from the rail until every required step is done, independent of
  // the one-time 5-screen welcome sequence.
  const isInOnboarding = !isOwner && hive.onboarding_status && hive.onboarding_status !== 'completed';
  const [stepProgress, setStepProgress] = useState(null);
  useEffect(() => {
    if (!isInOnboarding) { setStepProgress(null); return; }
    let live = true;
    api.get(`/api/hives/${hiveId}/onboarding/me`)
      .then(d => { if (live) setStepProgress(d.progress ?? null); })
      .catch(() => {});
    return () => { live = false; };
  }, [isInOnboarding, hiveId]);

  const base = `/hive/${hiveId}`;
  const active = (sub) => {
    if (sub === '') return pathname === base || pathname === `${base}/`;
    return pathname === `${base}/${sub}` || pathname.startsWith(`${base}/${sub}/`);
  };

  const NavItem = ({ label, sub, badge, badgeVariant, soon, icon }) => {
    if (soon) {
      return (
        <div className="hdl-nav-item hdl-nav-soon">
          <span className="hdl-nav-label">{label}</span>
          <span className="hdl-soon-pill">Soon</span>
        </div>
      );
    }
    return (
      <NavLink
        to={sub === '' ? base : `${base}/${sub}`}
        end={sub === ''}
        className={({ isActive: ra }) =>
          ['hdl-nav-item', (ra || active(sub)) ? 'hdl-nav-active' : ''].filter(Boolean).join(' ')
        }
      >
        {icon && <Ico name={icon} className="hdl-nav-ico" />}
        <span className="hdl-nav-label">{label}</span>
        {badge != null && Number(badge) > 0 && (
          <span className={['hdl-nav-badge', badgeVariant === 'danger' ? 'hdl-nav-badge--danger' : ''].filter(Boolean).join(' ')}>{badge}</span>
        )}
      </NavLink>
    );
  };

  // Manage Hive console (spec §10). Existing sections keep their routes so
  // old deep links (HiveCard's Requests pill, the Manage button) still
  // resolve. Roles & Permissions, Integrations and Billing are removed from
  // the nav — each needs a product decision from Uche first (what's
  // granular, which integrations, what's charged) — but their routes still
  // point at HiveSoonPage so a bookmarked/shared link doesn't 404.
  const collabLabel = hive.category_name === 'Project Collaboration' ? 'Project & Open Roles'
    : hive.category_name === 'Professional Networking' ? "Who It's For"
    : null;
  const MANAGE_SECTIONS = [
    { label: 'Overview',             sub: 'overview' },
    { label: 'Join Requests',        sub: 'requests',      badge: requestCount },
    { label: 'Members & Roles',      sub: 'members-roles' },
    ...(collabLabel ? [{ label: collabLabel, sub: 'project-roles' }] : []),
    { label: 'Rooms',                sub: 'rooms' },
    { label: 'Reports',              sub: 'reports',       badge: reportCount, badgeVariant: 'danger' },
    { label: 'Tools',                sub: 'manage-tools' },
    { label: 'Appearance',           sub: 'appearance' },
    { label: 'Member Onboarding',    sub: 'onboarding' },
    { label: 'Analytics',            sub: 'analytics' },
    { label: 'General Settings',     sub: 'settings' },
    { label: 'Monetization', sub: 'billing' },
  ];

  const inManage = MANAGE_SECTIONS.some(s => active(s.sub));
  const [manageOpen, setManageOpen] = useState(inManage);

  // A deep link straight into a management section should land with the group
  // already open rather than looking like it navigated nowhere.
  useEffect(() => { if (inManage) setManageOpen(true); }, [inManage]);

  // Sentence case, not `text-transform: capitalize` — that renders the stored
  // 'in-person' as "In-Person".
  const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const metaLines = [
    hive.category_name && { icon: 'category', text: hive.category_name },
    hive.member_count != null && { icon: 'members', text: `${hive.member_count} member${hive.member_count === 1 ? '' : 's'}` },
    hive.location      && { icon: 'pin',      text: hive.location },
    hive.location_type && { icon: 'globe',    text: sentence(hive.location_type) },
  ].filter(Boolean);

  return (
    <aside aria-label="Hive navigation" className={`hdl-sidebar${chatRoute && !navExpanded ? ' hdl-sidebar--chat-collapsed' : ''}`}>
      {chatRoute && <button className="hdl-chat-nav-toggle" type="button" aria-expanded={navExpanded}
        onClick={() => setExpandedChatPath(navExpanded ? null : pathname)}>
        {navExpanded ? 'Hide Hive navigation' : 'Show Hive navigation'}
      </button>}
      {/* ── Identity ── */}
      <div className="hdl-ident">
        <div className="hdl-ident-coverwrap">
          <div
            className={`hdl-ident-cover${hive.banner_url ? '' : ' hdl-ident-cover--fallback'}`}
            style={hive.banner_url ? { backgroundImage: `linear-gradient(0deg, var(--th-nav), transparent 70%), url(${hive.banner_url})` } : undefined}
          >
            {isOwner && (
              <button type="button" className="hdl-ident-edit" disabled={uploading !== null}
                      onClick={onEditCover} title="Change cover image"
                      aria-label="Change cover image">
                {uploading === 'banner'
                  ? <span className="hdl-ident-edit-wait" aria-hidden="true" />
                  : <Ico name="pencil" size={13} />}
              </button>
            )}
          </div>

          <div className={`hdl-ident-crest${isOwner ? ' hdl-ident-crest--editable' : ''}`}
               onClick={isOwner ? onEditLogo : undefined}
               title={isOwner ? 'Change logo' : undefined}>
            {hive.logo_url
              ? <img src={hive.logo_url} className="hdl-ident-crest-img" alt={hive.hive_name} />
              : <HexTile categoryName={hive.category_name} size={40} />}
            {isOwner && (
              <span className="hdl-ident-crest-edit" aria-hidden="true">
                {uploading === 'logo'
                  ? <span className="hdl-ident-edit-wait" />
                  : <Ico name="pencil" size={11} />}
              </span>
            )}
          </div>
        </div>

        {uploadError && <div className="hdl-ident-error">{uploadError}</div>}

        <h1 className="hdl-ident-name">{hive.hive_name} <GenderBadge policy={hive.gender_policy} /></h1>

        {metaLines.length > 0 && (
          <div className="hdl-ident-meta">
            {metaLines.map(m => (
              <div key={m.icon} className="hdl-ident-meta-row">
                <Ico name={m.icon} size={13} />
                <span>{m.text}</span>
              </div>
            ))}
          </div>
        )}

        <div className="hdl-ident-chips">
          <RoleBadge role={hive.my_role} />
          <HiveCodeChip code={hive.hive_code} />
          <HiveNotificationPrefsBell hiveId={hiveId} />
          <StarterHiveBadge hive={hive} />
        </div>

        {/* Plain text, never a name/avatar/profile link — the owner of a
            starter Hive is the TrueHive Team house account, not a person. */}
        {hive.owner_is_system && (
          <div className="hdl-ident-meta-row" style={{ marginTop: 4 }}>
            <span>Hosted by TrueHive</span>
          </div>
        )}
      </div>

      <div className="hdl-nav-group">
        <div className="hdl-nav-section-label">Hive</div>
        <NavItem label="Hive Home" sub=""        icon="home" />
        <NavItem label="Chat"      sub="chat"    icon="chat"
                 badge={chatUnread > 0 ? (chatUnread > 99 ? '99+' : chatUnread) : null} />
        <NavItem label="Plans"     sub="events"  icon="plans" />
        <NavItem label="Members"   sub="members" icon="members" />
        <NavItem label="Media & Files" sub="media" icon="image" />
        {/* Only shown once at least one hive-scope tool is actually on —
            an empty Tools hub isn't worth a permanent nav slot. */}
        {hiveToolsOn && <NavItem label="Tools" sub="tools" icon="tools" />}
        {/* About was gated behind !isOwner, so owners and admins could not
            reach their own Hive's About page from the nav. Now shown to all. */}
        <NavItem label="About"     sub="about"   icon="about" />
      </div>

      {isInOnboarding && stepProgress && stepProgress.total > 0 && (
        <Link to={`/welcome/hive/${hiveId}`} className="hdl-finish-setup">
          <span className="hdl-finish-setup-icon" aria-hidden="true">🗺️</span>
          <span>Finish setting up ({stepProgress.done} of {stepProgress.total})</span>
        </Link>
      )}

      {isOwner && (
        <div className="hdl-nav-group hdl-nav-group--manage">
          <button
            type="button"
            className={['hdl-manage-toggle', inManage ? 'hdl-manage-toggle--active' : ''].filter(Boolean).join(' ')}
            aria-expanded={manageOpen}
            aria-controls="hdl-manage-sections"
            onClick={() => setManageOpen(o => !o)}
          >
            <span className="hdl-nav-label">Manage Hive</span>
            {!manageOpen && (Number(requestCount ?? 0) + Number(reportCount ?? 0)) > 0 && (
              <span className={['hdl-nav-badge', reportCount > 0 ? 'hdl-nav-badge--danger' : ''].filter(Boolean).join(' ')}>
                {Number(requestCount ?? 0) + Number(reportCount ?? 0)}
              </span>
            )}
            <svg className={`hdl-manage-chev${manageOpen ? ' hdl-manage-chev--open' : ''}`}
                 width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                 strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>

          <div id="hdl-manage-sections" className="hdl-manage-list" hidden={!manageOpen}>
            {MANAGE_SECTIONS.map(s => (
              <NavItem key={s.sub} label={s.label} sub={s.sub} badge={s.badge} badgeVariant={s.badgeVariant} soon={s.soon} />
            ))}
          </div>
        </div>
      )}

      {/* Fills the rail's empty tail with a heavily darkened cover rather than
          flat charcoal. Decorative only. */}
      {hive.banner_url && (
        <div className="hdl-rail-wash" aria-hidden="true"
             style={{ backgroundImage: `url(${hive.banner_url})` }} />
      )}
    </aside>
  );
}

// ── Non-member public view ────────────────────────────────────────────────────
function safeTags(val) {
  if (!val) return [];
  if (Array.isArray(val)) return val;
  try { return JSON.parse(val) || []; } catch { return []; }
}

function JoinBtn({ hiveId, hiveName, initialPending, paid, hasOpenRoles, bestRoleId, viewerFits = true, genderPolicy = 'open' }) {
  const [state, setState] = useState(initialPending ? 'pending' : 'idle');
  const [err, setErr] = useState(null);
  const [applyOpen, setApplyOpen] = useState(false);
  const [showLimitSheet, setShowLimitSheet] = useState(false);

  async function handle() {
    if (state !== 'idle') return;
    setState('loading'); setErr(null);
    try {
      const r = await api.post(`/api/hives/${hiveId}/request`, {});
      if (isPostHogEnabled) {
        posthog.capture('hive_join_requested', {
          join_status: r.joined ? 'joined' : 'pending_approval',
        });
      }
      setState(r.joined ? 'joined' : 'pending');
    } catch (e) {
      if (e.data?.code === 'plan_limit_joins') { setShowLimitSheet(true); setState('idle'); return; }
      setErr(e.data?.error ?? 'Something went wrong.');
      setState('idle');
    }
  }

  // Prompt 88: someone who doesn't fit sees the disabled stand-in (the
  // server would 403 anyway); the Follow button beside it stays.
  if (!viewerFits) return <NotForYouButton policy={genderPolicy} className="dhp-notfor" />;
  if (paid) return <Link className="dhp-join-btn" to={`/paid-hive/${hiveId}`}>View paid membership · ${(paid.monthly_price_cents/100).toFixed(2)} / month</Link>;
  if (state === 'joined')  return <div className="dhp-join-joined">Joined ✓</div>;
  if (state === 'pending') return <div className="dhp-join-disabled">Request pending</div>;
  if (hasOpenRoles) {
    return (
      <div>
        <button type="button" className="dhp-join-btn" onClick={() => setApplyOpen(true)}>Apply for a role</button>
        {applyOpen && (
          <ApplyForRoleSheet
            hiveId={hiveId}
            hiveName={hiveName}
            preselectedRoleId={bestRoleId}
            onClose={() => setApplyOpen(false)}
            onSuccess={r => { setApplyOpen(false); setState(r.joined ? 'joined' : 'pending'); }}
          />
        )}
      </div>
    );
  }
  return (
    <div>
      <button type="button" className="dhp-join-btn" disabled={state === 'loading'} onClick={handle}>
        {state === 'loading' ? 'Requesting…' : 'Request to Join'}
      </button>
      {err && <div className="dhp-join-error">{err}</div>}
      {showLimitSheet && (
        <UpgradeSheet variant="join" hiveName={hiveName} onClose={() => setShowLimitSheet(false)} onContinueJoin={() => { setShowLimitSheet(false); handle(); }} />
      )}
    </div>
  );
}

const EXPERIENCE_LABELS = {
  learning: 'Still learning', some: 'Some experience', experienced: 'Experienced', expert: 'Expert',
};

function PublicHiveView({ hive, hiveId }) {
  const [posts,  setPosts]  = useState([]);
  const [postsL, setPostsL] = useState(true);
  const [members, setMems]  = useState([]);
  const [memsL,  setMemsL]  = useState(true);
  const [tab,    setTab]    = useState('Posts');
  const [showReport, setShowReport] = useState(false); // R1 — "Report this Hive"
  const [collab, setCollab] = useState(null); // Prompt 82 — roles/labels/viewerFit
  const [applyRoleId, setApplyRoleId] = useState(null); // non-null while the per-role Apply sheet is open
  const openApplySheet = roleId => setApplyRoleId(roleId);

  useEffect(() => {
    if (hive.private) { setPostsL(false); setMemsL(false); return; }
    api.get(`/api/hives/${hiveId}/posts`).then(d => setPosts(d.posts ?? [])).catch(() => {}).finally(() => setPostsL(false));
    api.get(`/api/hives/${hiveId}/members`).then(d => setMems(d.members ?? [])).catch(() => {}).finally(() => setMemsL(false));
    if (hive.category_name === 'Project Collaboration' || hive.category_name === 'Professional Networking') {
      api.get(`/api/hives/${hiveId}/collab`).then(setCollab).catch(() => {});
    }
  }, [hiveId]); // eslint-disable-line react-hooks/exhaustive-deps

  const openRoles = (collab?.roles ?? []).filter(r => r.status === 'open' && r.filled < r.slots);
  const hasOpenRoles = openRoles.length > 0;
  const isProfessional = hive.category_name === 'Professional Networking';

  const tags = safeTags(hive.tags);
  const isZeroSeed = hive.is_seed && Number(hive.member_count) === 0;
  const memberText = hive.member_count != null
    ? isZeroSeed
      ? 'Be one of the first to join'
      : hive.max_members
        ? `${hive.member_count} / ${hive.max_members} member${hive.member_count === 1 ? '' : 's'}`
        : `${hive.member_count} member${hive.member_count === 1 ? '' : 's'}`
    : null;
  // .dhp-meta is text-transform: capitalize — fine for single words like
  // "in-person", but it mangles the multi-word "Be one of the first to
  // join" into title case. Only that phrase needs the override.
  const metaParts = [hive.category_name, memberText, hive.location_type, hive.location].filter(Boolean);
  const meta = (
    <>
      {metaParts.map((part, i) => (
        <span key={i}>
          {i > 0 && ' · '}
          {part === memberText && isZeroSeed
            ? <span className="dhp-meta-nocap">{part}</span>
            : part}
        </span>
      ))}
    </>
  );

  if (hive.private) {
    return (
      <div className="hive-page">
        <div className="hive-inner">
          <div className="hive-dark-card dhp-private-gate">
            <HexTile categoryName={hive.category_name} size={52} />
            <div className="dhp-private-title">{hive.hive_name}</div>
            <div className="dhp-private-sub">This Hive is private. Only members can see its content.</div>
            <FollowButton hiveId={hive.hive_id} initialFollowing={hive.is_following} />
            <Link to="/my-hive" className="dhp-private-back">← Back to My Hives</Link>
            <button type="button" onClick={() => setShowReport(true)}
              // dm-fixed: nested in .hive-dark-card, the pre-approved always-dark
              // exception (see hive.css's .dhp-posts-empty-title etc.) — keep the
              // literal, a --th-* token would go unreadable on this fixed-dark card in light mode.
              style={{ background: 'none', border: 'none', color: '#8a8070', fontSize: '0.8rem',
                       textDecoration: 'underline', cursor: 'pointer', marginTop: 4 }}>
              Report this Hive
            </button>
          </div>
        </div>
        {showReport && (
          <ReportModal
            targetType="hive"
            targetId={hive.hive_id}
            title={`Report ${hive.hive_name}`}
            personName={null}
            onClose={() => setShowReport(false)}
          />
        )}
      </div>
    );
  }

  return (
    <div className="hive-page">
      <div className="hive-inner">
        <div className="dhp-breadcrumb">
          <Link to="/my-hive">My Hives</Link>
          <span className="dhp-breadcrumb-sep">›</span>
          <span className="dhp-breadcrumb-current">{hive.hive_name}</span>
        </div>
        <div className="hive-dark-card dhp-header-card">
          <div className="dhp-header-top">
            <HexTile categoryName={hive.category_name} size={56} logoUrl={hive.logo_url} />
            <div className="dhp-header-content">
              <div className="dhp-hive-name-row">
                <span className="dhp-hive-name">{hive.hive_name}</span>
                <GenderBadge policy={hive.gender_policy} />
              </div>
              <div className="dhp-meta">{meta}</div>
              <StarterHiveBadge hive={hive} />
              {hive.owner_is_system && (
                <div className="dhp-meta dhp-meta-nocap" style={{ marginTop: 4 }}>Hosted by TrueHive</div>
              )}
              {hive.description && <div className="dhp-description">{hive.description}</div>}
              {(tags.length > 0 || hasOpenRoles || collab?.labels?.[hive.project_stage] || collab?.labels?.[hive.commitment] || hive.compensation?.length > 0) && (
                <div className="dhp-tags">
                  {hasOpenRoles && <span className="dhp-policy-chip">{openRoles.reduce((s, r) => s + (r.slots - r.filled), 0)} spots open</span>}
                  {collab?.labels?.[hive.project_stage] && <span className="dhp-tag-chip">{collab.labels[hive.project_stage]}</span>}
                  {collab?.labels?.[hive.commitment] && <span className="dhp-tag-chip">{collab.labels[hive.commitment]}</span>}
                  {hive.compensation?.map(k => <span key={k} className="dhp-tag-chip">{collab?.labels?.[k] ?? k}</span>)}
                  {tags.map((t, i) => <span key={i} className="dhp-tag-chip">{t}</span>)}
                  {hive.join_policy && <span className="dhp-policy-chip">{hive.join_policy}</span>}
                </div>
              )}
            </div>
            <div className="dhp-header-actions">
              <FollowButton hiveId={hive.hive_id} initialFollowing={hive.is_following} />
              <JoinBtn
                paid={hive.paid_membership} hiveId={hive.hive_id} hiveName={hive.hive_name}
                initialPending={Boolean(hive.request_pending)}
                hasOpenRoles={hasOpenRoles} bestRoleId={collab?.viewerBestRoleId ?? null}
                viewerFits={hive.viewer_fits !== false} genderPolicy={hive.gender_policy}
              />
              <button type="button" onClick={() => setShowReport(true)}
                // dm-fixed: nested in .hive-dark-card, the pre-approved always-dark
                // exception — keep the literal (same as hive.css's dhp- family).
                style={{ background: 'none', border: 'none', color: '#8a8070', fontSize: '0.78rem',
                         textDecoration: 'underline', cursor: 'pointer' }}>
                Report this Hive
              </button>
            </div>
          </div>
        </div>
        <div className="dhp-tabs" role="tablist">
          {['Posts', 'Members', 'About'].map(t => (
            <button key={t} type="button" role="tab" aria-selected={tab === t}
              className={['dhp-tab', tab === t ? 'active' : ''].join(' ').trim()}
              onClick={() => setTab(t)}>{t}</button>
          ))}
        </div>
        <div className="dhp-body">
          <div>
            {tab === 'Posts' && (
              // dm-fixed: everything below is nested in .hive-dark-card, the
              // pre-approved always-dark exception (same literals as hive.css's
              // dhp-/hrt- card family) — keep them, a --th-* token would go
              // unreadable on this fixed-dark card in light mode.
              <div className="hive-dark-card">
                {postsL ? <div style={{ padding: 20, color: '#8a8070' }}>Loading…</div>
                  : posts.length === 0 ? <div className="dhp-posts-empty"><div className="dhp-posts-empty-title">No posts yet.</div></div>
                  : posts.map(p => (
                      <div key={p.post_id} style={{ padding: '12px 16px', borderBottom: '1px solid rgba(140,127,108,0.15)' }}>
                        {p.hidden
                          ? <span style={{ fontStyle: 'italic', color: '#8a8070' }}>{hiddenPlaceholderText('post', p.hidden)}</span>
                          : p.headline}
                      </div>
                    ))}
              </div>
            )}
            {tab === 'Members' && (
              <div className="hive-dark-card">
                {memsL ? <div style={{ padding: 20, color: '#8a8070' }}>Loading…</div> : (
                  <div className="dhp-members-grid">
                    {members.map(m => (
                      <div key={m.user_id} className="dhp-member-card">
                        <Avatar name={m.full_name} size={48} />
                        <div className="dhp-member-name">{m.full_name ?? 'Member'}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            {tab === 'About' && (
              <>
                {collab && !isProfessional && collab.roles?.length > 0 && (
                  <div className="hive-dark-card dro-sec">
                    <div className="dro-sec-label">Open roles</div>
                    {collab.roles.map(role => {
                      const open = role.slots - role.filled;
                      const full = role.status !== 'open' || open <= 0;
                      return (
                        <div key={role.role_id} className={`dro-role${full ? ' dro-role--full' : ''}`}>
                          <div className="dro-role-top">
                            <div>
                              <div className="dro-role-title">
                                {role.title}
                                {full
                                  ? <span className="dro-full-pill">Filled</span>
                                  : collab.viewerBestRoleId === role.role_id && <span className="dro-fit-pill">Your fit</span>}
                              </div>
                              <div className="dro-role-meta">
                                {full ? `${role.filled} of ${role.slots} filled` : `${open} of ${role.slots} spots open`}
                                {' · '}{EXPERIENCE_LABELS[role.experience_level] ?? 'Any level'}
                              </div>
                            </div>
                            {!full && (
                              <button type="button" className="dro-apply-sm" onClick={() => openApplySheet(role.role_id)}>Apply</button>
                            )}
                          </div>
                          {role.skills?.length > 0 && (
                            <div className="dro-sk">
                              {role.skills.map(skill => (
                                <span key={skill} className={role.viewerFit?.have?.includes(skill) ? 'dro-sk--have' : ''}>{skill}</span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                {collab && !isProfessional && (collab.labels?.[hive.project_stage] || collab.labels?.[hive.commitment] || collab.labels?.[hive.project_timeline] || hive.compensation?.length > 0 || collab.labels?.[hive.work_style] || hive.project_types?.length > 0) && (
                  <div className="hive-dark-card dro-sec">
                    <div className="dro-sec-label">The project</div>
                    <div className="dro-grid">
                      {hive.project_types?.length > 0 && <div className="dro-fact"><div className="dro-fact-k">Type</div><div className="dro-fact-v">{hive.project_types.map(k => collab.labels?.[k] ?? k).join(', ')}</div></div>}
                      {collab.labels?.[hive.project_stage] && <div className="dro-fact"><div className="dro-fact-k">Stage</div><div className="dro-fact-v">{collab.labels[hive.project_stage]}</div></div>}
                      {collab.labels?.[hive.commitment] && <div className="dro-fact"><div className="dro-fact-k">Time</div><div className="dro-fact-v">{collab.labels[hive.commitment]}</div></div>}
                      {collab.labels?.[hive.project_timeline] && <div className="dro-fact"><div className="dro-fact-k">Timeline</div><div className="dro-fact-v">{collab.labels[hive.project_timeline]}</div></div>}
                      {hive.compensation?.length > 0 && <div className="dro-fact"><div className="dro-fact-k">Offers</div><div className="dro-fact-v">{hive.compensation.map(k => collab.labels?.[k] ?? k).join(', ')}</div></div>}
                      {collab.labels?.[hive.work_style] && <div className="dro-fact"><div className="dro-fact-k">Work style</div><div className="dro-fact-v">{collab.labels[hive.work_style]}</div></div>}
                    </div>
                  </div>
                )}
                {collab && isProfessional && (hive.pro_industries?.length > 0 || hive.career_stages?.length > 0 || collab.labels?.[hive.audience_scope]) && (
                  <div className="hive-dark-card dro-sec">
                    <div className="dro-sec-label">Who it's for</div>
                    <div className="dro-grid">
                      {hive.pro_industries?.length > 0 && <div className="dro-fact"><div className="dro-fact-k">Industries</div><div className="dro-fact-v">{hive.pro_industries.map(k => collab.labels?.[k] ?? k).join(', ')}</div></div>}
                      {hive.career_stages?.length > 0 && <div className="dro-fact"><div className="dro-fact-k">Career stages</div><div className="dro-fact-v">{hive.career_stages.map(k => collab.labels?.[k] ?? k).join(', ')}</div></div>}
                      {collab.labels?.[hive.audience_scope] && <div className="dro-fact"><div className="dro-fact-k">Scope</div><div className="dro-fact-v">{collab.labels[hive.audience_scope]}</div></div>}
                    </div>
                  </div>
                )}
                <div className="hive-dark-card" style={{ padding: 20 }}>
                  {/* dm-fixed: nested in .hive-dark-card, the pre-approved always-dark
                      exception — #8a8070/#f0e8d8 are the same literals hive.css already
                      uses for this card family (e.g. .dro-fact-k / .dro-fact-v); a
                      --th-* token would go unreadable on this fixed-dark card in light mode. */}
                  {[{ label: 'Pinned Goal', value: hive.pinned_goal }, { label: 'Ground Rules', value: hive.ground_rules }, { label: 'Icebreaker', value: hive.icebreaker }]
                    .filter(s => s.value).map(s => (
                      <div key={s.label} style={{ marginBottom: 16 }}>
                        <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#8a8070', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 4 }}>{s.label}</div>
                        <div style={{ fontSize: '0.9rem', color: '#f0e8d8' }}>{s.value}</div>
                      </div>
                    ))}
                </div>
                {applyRoleId !== null && (
                  <ApplyForRoleSheet
                    hiveId={hive.hive_id}
                    hiveName={hive.hive_name}
                    preselectedRoleId={applyRoleId}
                    onClose={() => setApplyRoleId(null)}
                    onSuccess={() => setApplyRoleId(null)}
                  />
                )}
              </>
            )}
          </div>
          <div className="dhp-sidebar">
            {collab && !isProfessional && collab.roles?.length > 0 && (
              <div className="hive-dark-card dhp-sidebar-card">
                <div className="dhp-sidebar-label">Roles at a glance</div>
                {collab.roles.map(role => {
                  const open = role.slots - role.filled;
                  const full = role.status !== 'open' || open <= 0;
                  return (
                    <div key={role.role_id} className="dro-side-row">
                      <span>{role.title}</span>
                      <b>{full ? 'Filled' : `${open} open`}</b>
                    </div>
                  );
                })}
              </div>
            )}
            <div className="hive-dark-card dhp-sidebar-card">
              <div className="dhp-sidebar-label">Members · {Number(hive.member_count ?? 0)}</div>
              {memsL ? null : members.slice(0, 5).map(m => (
                <div key={m.user_id} className="dhp-sidebar-member-row">
                  <Avatar name={m.full_name} size={28} />
                  <span className="dhp-sidebar-member-name">{m.full_name ?? 'Member'}</span>
                  <span className="dhp-sidebar-member-role">{m.role}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      {showReport && (
        <ReportModal
          targetType="hive"
          targetId={hive.hive_id}
          title={`Report ${hive.hive_name}`}
          personName={null}
          onClose={() => setShowReport(false)}
        />
      )}
    </div>
  );
}

// The 6 categories' config never changes per-Hive — fetched once per page
// load and shared by every Hive this tab visits, instead of every page under
// the layout (Home, Chat, Plans, Manage > Rooms) re-fetching the same thing.
let categoryConfigCache = null;
let categoryConfigPromise = null;
function loadCategoryConfig() {
  if (categoryConfigCache) return Promise.resolve(categoryConfigCache);
  if (!categoryConfigPromise) {
    categoryConfigPromise = api.get('/api/categories/config')
      .then(d => { categoryConfigCache = d.config ?? {}; return categoryConfigCache; })
      .catch(() => ({}));
  }
  return categoryConfigPromise;
}

// ── Main layout ───────────────────────────────────────────────────────────────
const HiveLivePanel = import.meta.env.DEV && import.meta.env.VITE_HIVE_LIVE_DEV === '1'
  ? lazy(() => import('./chat/HiveLivePanel.jsx')) : null;

export default function HiveDashboardLayout() {
  const { id } = useParams();
  const hiveId = id?.toLowerCase();
  const navigate       = useNavigate();
  const { user }       = useAuth();

  const [hive,              setHive]              = useState(null);
  const [categoryConfig,    setCategoryConfig]     = useState(categoryConfigCache ?? {});
  const [hiveTools,         setHiveTools]         = useState(null);
  const [loading,           setLoading]           = useState(true);
  const [hiveError,         setHiveError]         = useState(null);
  const [requestCount,      setRequestCount]      = useState(null);
  const [reportCount,       setReportCount]       = useState(null);
  const [celebrationMember, setCelebrationMember] = useState(null);
  const [postModalOpen,     setPostModalOpen]     = useState(false);
  const [newPost,           setNewPost]           = useState(null);
  const [uploading,         setUploading]         = useState(null); // 'banner' | 'logo' | null
  const [uploadError,       setUploadError]       = useState(null);
  const [chatUnread,        setChatUnread]        = useState(0);

  const [liveCall, setLiveCall] = useState(null);
  const direct = useDirectCalls();
  const setGroupActive = direct?.setGroupActive;
  const groupActive = Boolean(liveCall);
  useEffect(() => {
    setGroupActive?.(groupActive);
    return () => setGroupActive?.(false);
  }, [groupActive, setGroupActive]);
  useEffect(() => {
    setLiveCall(null);
    const revoke = ({ hive_id }) => { if (hive_id === hiveId) setLiveCall(null); };
    const revokeRoom = ({ hive_id, channel_id }) => {
      if (hive_id === hiveId) setLiveCall(current => current?.channelId === channel_id ? null : current);
    };
    socket.on('hive_access_revoked', revoke);
    socket.on('room_access_revoked', revokeRoom);
    return () => {
      socket.off('hive_access_revoked', revoke);
      socket.off('room_access_revoked', revokeRoom);
    };
  }, [hiveId]);

  const bannerInputRef = useRef(null);
  const logoInputRef   = useRef(null);

  useEffect(() => {
    if (categoryConfigCache) return;
    loadCategoryConfig().then(setCategoryConfig);
  }, []);

  const handleFileSelected = useCallback(async (e, type) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (!ALLOWED.includes(file.type)) {
      setUploadError('Only JPEG, PNG, WebP, or GIF images are allowed.');
      setTimeout(() => setUploadError(null), 5000);
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setUploadError('Image must be under 10 MB.');
      setTimeout(() => setUploadError(null), 5000);
      return;
    }

    setUploading(type);
    setUploadError(null);
    try {
      const sigData = await api.post(`/api/hives/${hiveId}/upload-signature`, { type });

      const formData = new FormData();
      formData.append('file', file);
      formData.append('api_key',   sigData.api_key);
      formData.append('timestamp', String(sigData.timestamp));
      formData.append('signature', sigData.signature);
      formData.append('folder',    sigData.folder);

      const cloudRes  = await fetch(
        `https://api.cloudinary.com/v1_1/${sigData.cloud_name}/image/upload`,
        { method: 'POST', body: formData },
      );
      const cloudData = await cloudRes.json();
      if (!cloudData.secure_url) {
        throw new Error(cloudData.error?.message ?? 'Cloudinary upload failed.');
      }

      const update = type === 'banner'
        ? { banner_url: cloudData.secure_url }
        : { logo_url:   cloudData.secure_url };

      await api.patch(`/api/hives/${hiveId}/media`, update);
      refreshHive(update);
    } catch (err) {
      setUploadError(err.message ?? 'Upload failed — please try again.');
      setTimeout(() => setUploadError(null), 6000);
    } finally {
      setUploading(null);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hiveId]);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setHiveError(null);
    setChatUnread(0);
    setReportCount(0);
    api.get(`/api/hives/${hiveId}`)
      .then(data => {
        if (!current) return;
        setHive(data.hive);
        if (data.hive?.my_role) {
          api.post(`/api/hives/${hiveId}/seen`, {}).catch(() => {});
          // Open report-group count for the sidebar badge — 403s quietly for
          // a plain member (api.get rejects), which is the correct "no badge"
          // outcome for them anyway.
          if (['owner', 'admin'].includes(data.hive?.my_role)) {
            api.get(`/api/hives/${hiveId}/reports?status=open`)
              .then(d => { if (current) setReportCount((d.groups ?? []).length); })
              .catch(() => {});
          }
        }
      })
      .catch(err => { if (current) setHiveError(err.status === 404 ? 'not_found' : 'error'); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [hiveId]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadTools = useCallback(() => {
    api.get(`/api/hives/${hiveId}/tools`).then(d => setHiveTools(d.tools ?? [])).catch(() => setHiveTools([]));
  }, [hiveId]);
  useEffect(() => { loadTools(); }, [loadTools]);

  // Hold the Hive room for as long as the member is anywhere in this Hive.
  // Chat and Hive Home each take their own claim on top of this one; because
  // the claims are reference counted, moving between Hive pages never releases
  // the room, so other members never see you blink offline mid-navigation.
  useEffect(() => {
    if (!hiveId || hive?.hive_id !== hiveId || !hive.my_role) return;
    const onBackgroundUpdate = ({ hive_id, chat_background, chat_appearance }) => {
      if (hive_id === hiveId) setHive(previous => previous?.hive_id === hiveId ? { ...previous, chat_background, chat_appearance } : previous);
    };
    socket.on('hive_chat_background_updated', onBackgroundUpdate);
    joinHive(hiveId);
    return () => {
      socket.off('hive_chat_background_updated', onBackgroundUpdate);
      leaveHive(hiveId);
    };
  }, [hiveId, hive?.hive_id, hive?.my_role]);

  // Chat badge: the server's total across rooms, refetched (debounced) whenever
  // a message arrives, a room is read or marked unread on any device, or the
  // socket reconnects.
  useEffect(() => {
    if (!hiveId || hive?.hive_id !== hiveId || !hive.my_role) return;
    let current = true;
    let timer = null;
    const load = () => api.get(`/api/hives/${hiveId}/messages/unread-count`)
      .then(d => { if (current) setChatUnread(d.count ?? 0); })
      .catch(() => {});
    const reload = event => {
      if (event?.hive_id && event.hive_id !== hiveId) return;
      clearTimeout(timer);
      timer = setTimeout(load, 400);
    };
    const events = ['unread_message', 'channel_activity', 'room_read_state_changed', 'connect'];
    events.forEach(name => socket.on(name, reload));
    load();
    return () => {
      current = false;
      clearTimeout(timer);
      events.forEach(name => socket.off(name, reload));
    };
  }, [hiveId, hive?.hive_id, hive?.my_role]);

  const isOwner  = ['owner', 'admin'].includes(hive?.my_role);
  const isMember = Boolean(hive?.my_role);

  function refreshHive(updates) {
    setHive(prev => prev?.hive_id === hiveId ? { ...prev, ...updates } : prev);
  }

  // ── Loading ──────────────────────────────────────────────────────────────────
  if (loading || (!hiveError && hive && hive.hive_id !== hiveId)) {
    return (
      <>
        <Navbar />
        <div className="hdl-wrapper">
          <div className="hdl-loading">
            <div className="hdl-skel" style={{ height: 14, width: 200, marginBottom: 20 }} />
            <div className="hdl-skel" style={{ height: 70, marginBottom: 8 }} />
            <div className="hdl-skel" style={{ height: 400 }} />
          </div>
        </div>
      </>
    );
  }

  // ── Not found / error ────────────────────────────────────────────────────────
  if (hiveError || !hive) {
    return (
      <>
        <Navbar />
        <div className="hdl-wrapper">
          <div className="hdl-loading">
            <div className="hdl-error-title">{hiveError === 'not_found' ? 'Hive not found.' : 'Something went wrong.'}</div>
            <Link to="/my-hive" className="hdl-error-link">← Back to My Hives</Link>
          </div>
        </div>
      </>
    );
  }

  // ── Non-member public view ───────────────────────────────────────────────────
  if (!isMember) {
    return (
      <>
        <Navbar />
        <PublicHiveView hive={hive} hiveId={hiveId} />
      </>
    );
  }

  // ── Member dashboard ─────────────────────────────────────────────────────────
  const showWelcome = hive.my_role === 'member' && !hive.welcome_seen_at;

  // Access gating: owners/admins always have full access
  const isInOnboarding = !isOwner && hive.onboarding_status && hive.onboarding_status !== 'completed';
  const accessMode     = isInOnboarding ? (hive.onboarding_access_mode ?? 'full') : 'full';
  // canPost: owners always can; members blocked by 'limited' or 'none' access during onboarding
  const canPost = isOwner || accessMode === 'full';

  const catConfig = categoryConfig[hive.category_name] ?? null;
  const hiveToolsOn = (hiveTools ?? []).some(t => t.enabled && (t.scope === 'hive' || t.scope === 'both'));

  const liveEnabled = Boolean(HiveLivePanel && direct?.available);
  const outletCtx = {
    liveEnabled,
    liveCall,
    liveCallBusy: Boolean(liveCall || direct?.directActive),
    joinLiveRoom: liveEnabled && !liveCall && !direct?.directActive ? call => {
      if (call.kind || isOwner) setLiveCall({ ...call, hiveId });
    } : null,
    expandLiveRoom: () => setLiveCall(current => current && { ...current, expand: (current.expand ?? 0) + 1 }),
    hive,
    hiveId,
    isOwner,
    requestCount,
    setRequestCount,
    reportCount,
    setReportCount,
    refreshHive,
    onMemberAccepted: setCelebrationMember,
    openPostModal: isOwner ? () => setPostModalOpen('update') : null,
    openMemoryModal: hive.my_role && canPost ? () => setPostModalOpen('memory') : null,
    newPost,
    accessMode,
    canPost,
    catConfig,
    setChatUnread,
    hiveTools,
    loadTools,
    // Manage > Appearance reuses the exact same cover/logo upload flow the
    // identity rail already uses, instead of a second implementation.
    onEditCover: () => bannerInputRef.current?.click(),
    onEditLogo: () => logoInputRef.current?.click(),
    uploading,
    uploadError,
  };

  return (
    <>
      <Navbar />

      {HiveLivePanel && liveCall?.hiveId === hiveId && (
        <Suspense fallback={<p role="status">Loading Hive Live…</p>}>
          <HiveLivePanel key={liveCall.channelId} hiveId={hiveId} call={liveCall} onLeave={() => setLiveCall(null)}
            onGroupInvite={liveCall.kind ? null : direct?.inviteToGroup} />
        </Suspense>
      )}

      {showWelcome && (
        <MemberOnboardingSequence
          hiveId={hiveId}
          onComplete={() => refreshHive({ welcome_seen_at: new Date().toISOString() })}
        />
      )}

      {celebrationMember && (
        <OwnerCelebrationTakeover
          hive={hive}
          hiveId={hiveId}
          member={celebrationMember}
          onDone={() => setCelebrationMember(null)}
        />
      )}

      <div className="hdl-wrapper" data-direction={getDesignDirection(catConfig)}>

        {/* Breadcrumb */}
        <div className="hdl-crumb">
          <Link to="/my-hive" className="hdl-crumb-link">My Hives</Link>
          <span className="hdl-crumb-sep">›</span>
          <span className="hdl-crumb-current">{hive.hive_name}</span>
        </div>

        {/* Hidden file inputs — the cover and logo controls now live in the rail */}
        {isOwner && (
          <>
            <input ref={bannerInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif"
              style={{ display: 'none' }} onChange={e => handleFileSelected(e, 'banner')} />
            <input ref={logoInputRef}   type="file" accept="image/jpeg,image/png,image/webp,image/gif"
              style={{ display: 'none' }} onChange={e => handleFileSelected(e, 'logo')} />
          </>
        )}

        {/* Body */}
        <div className="hdl-body">
          <HiveSidebar
            hive={hive}
            hiveId={hiveId}
            isOwner={isOwner}
            requestCount={requestCount}
            reportCount={reportCount}
            chatUnread={chatUnread}
            hiveToolsOn={hiveToolsOn}
            uploading={uploading}
            uploadError={uploadError}
            onEditCover={() => bannerInputRef.current?.click()}
            onEditLogo={() => logoInputRef.current?.click()}
          />

          <main className="hdl-content">
            {/* Full block: 'none' access mode — replace outlet entirely */}
            {accessMode === 'none' ? (
              <div className="hdl-ob-block">
                <div className="hdl-ob-block-icon">🔒</div>
                <div className="hdl-ob-block-title">Complete onboarding to unlock access</div>
                <div className="hdl-ob-block-sub">
                  You must finish all required steps before you can access{' '}
                  <strong>{hive.hive_name}</strong>.
                </div>
                <Link to={`/welcome/hive/${hiveId}`} className="hdl-ob-gate-btn">
                  View onboarding steps →
                </Link>
              </div>
            ) : (
              <>
                {/* Onboarding gate banner */}
                {isInOnboarding && (
                  <div className="hdl-ob-gate">
                    <div className="hdl-ob-gate-icon">🗺️</div>
                    <div className="hdl-ob-gate-body">
                      <div className="hdl-ob-gate-title">
                        {accessMode === 'limited'
                          ? 'Limited access — complete onboarding to post'
                          : 'Complete your onboarding'}
                      </div>
                      <div className="hdl-ob-gate-sub">
                        {accessMode === 'limited'
                          ? `You can view content but cannot post until onboarding is complete.`
                          : `Finish the required steps to unlock full access to ${hive.hive_name}.`}
                      </div>
                    </div>
                    <Link to={`/welcome/hive/${hiveId}`} className="hdl-ob-gate-btn">
                      View steps →
                    </Link>
                  </div>
                )}
                <Outlet context={outletCtx} />
              </>
            )}
          </main>
        </div>
      </div>

      {postModalOpen && (
        <CreatePostModal
          hives={isOwner ? [{ hive_id: hive.hive_id, hive_name: hive.hive_name, role: hive.my_role }] : []}
          defaultHiveId={hive.hive_id}
          initialPostType={postModalOpen === 'memory' ? 'memory' : 'update'}
          memoryOnly={postModalOpen === 'memory'}
          onClose={() => setPostModalOpen(false)}
          onCreated={post => {
            setNewPost(post);
            setPostModalOpen(false);
            // Updates now live on Hive Home; /feed only redirects here anyway.
            navigate(`/hive/${hiveId}`);
          }}
        />
      )}
    </>
  );
}
