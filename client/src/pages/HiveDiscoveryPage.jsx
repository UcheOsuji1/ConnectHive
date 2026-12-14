import { useState, useEffect, useRef, useReducer, useCallback } from 'react';
import { GenderBadge, NotForYouButton } from '../components/GenderPolicyBits.jsx';
import { useLocation, useNavigate } from 'react-router-dom';
import Navbar from '../components/Navbar';
import { api } from '../lib/api';
import TrueHiveMark from '../components/TrueHiveMark.jsx';
import StarterHiveBadge from '../components/StarterHiveBadge.jsx';
import { DISTANCE_STOPS } from '../components/DistanceSlider.jsx';
import ApplyForRoleSheet from '../components/collab/ApplyForRoleSheet.jsx';
import UpgradeSheet from '../components/billing/UpgradeSheet.jsx';
import '../styles/hive-discovery.css';
import { HiveCardCover, HiveCollabPreview } from '../components/hive-card/HiveCardParts.jsx';
import { hiveDirection } from '../lib/designDirection.js';
import DiscoveryEngine from '../components/discovery/DiscoveryEngine.jsx';
import {
  CATEGORY_NAMES, searchReducer, initialSearchState, searchContextChips, selectedTags,
  searchSignature, pacingKind, pacingFor, SLOW_AFTER_MS, SEEN_KEY, LAST_KEY,
} from '../lib/discoveryEngine.js';

// The six collab reasons buildReasons (Prompt 81) prepends — matched by
// content, since the API sends plain reason strings, not tagged objects.
function isCollabReason(text) {
  return /^You fit the open .+ role$/.test(text)
    || /^They offer .+, which you're looking for$/.test(text)
    || text === 'Same project stage you want'
    || text === 'Matches your weekly commitment'
    || /^Built for /.test(text)
    || /^For .+ people like you$/.test(text);
}

const CATEGORY_LABELS = {
  social:       'Social Groups',
  professional: 'Professional',
  travel:       'Travel Buddy',
  project:      'Project Collab',
  event:        'Event Buddy',
  specialized:  'Specialized Groups',
};

const BG_HEXES = [
  { left: '7%',  top: '16%', size: 52 },
  { left: '3%',  top: '54%', size: 36 },
  { left: '87%', top: '11%', size: 58 },
  { left: '90%', top: '42%', size: 42 },
  { left: '82%', top: '70%', size: 40 },
  { left: '12%', top: '74%', size: 46 },
];

// Presentation pacing and the slow-search threshold live in
// lib/discoveryEngine.js (PACING_MS, SLOW_AFTER_MS). Neither ever delays the
// request itself — see the search effect in HiveDiscoveryPage below.

// prefers-reduced-motion, live-updating.
function usePrefersReducedMotion() {
  const query = '(prefers-reduced-motion: reduce)';
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const m = window.matchMedia?.(query);
    if (!m) return undefined;
    const on = () => setReduced(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return reduced;
}

// Every category's "What city or area are you in?" question id — only one
// is ever populated per search, since only one category's deep-dive runs.
const LOCATION_IDS = ['social-location', 'event-location', 'professional-location', 'travel-location', 'project-location', 'spec-location'];

// An old saved cards[id] may still be a plain string (from before ages went
// multi-select) — read it as a one-item array either way.
function asArray(v) { return Array.isArray(v) ? v : (v ? [v] : []); }

// Derives the new area-search fields from whichever *-location question the
// user actually answered. "Online community only" wins outright; otherwise
// a resolved metro_key (from current-location or autocomplete) is used.
function deriveSearchFields(chips, metroKeys, placeLabels) {
  for (const id of LOCATION_IDS) {
    if (chips?.[id]?.[0] === '💻 Online community only') {
      return { searchMode: 'online', searchMetroKey: null, searchPlaceLabel: null };
    }
  }
  for (const id of LOCATION_IDS) {
    if (metroKeys?.[id]) {
      return { searchMode: 'area', searchMetroKey: metroKeys[id], searchPlaceLabel: placeLabels?.[id] ?? null };
    }
  }
  return { searchMode: 'area', searchMetroKey: null, searchPlaceLabel: null };
}

function HexOutline({ size }) {
  const pad = 2;
  const r = (size - pad * 2) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const points = Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 180) * (60 * i - 30);
    return `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`;
  }).join(' ');
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} fill="none">
      <polygon points={points} stroke="#c49a28" strokeWidth="1" fill="none" />
    </svg>
  );
}

// ── Matching ──────────────────────────────────────────────────────────────────
// Swap ONLY this function body when AI re-ranking is added (STAGE 2).
// Must return { hives: Array, waitingCount: number, needsProfile?: boolean }.
async function runMatching(category, prefillData) {
  try {
    return await api.post('/api/hives/match', { category, ...prefillData });
  } catch (err) {
    // Same empty shape as before, now flagged: a failed request must never be
    // shown as "no Hives found" (Discovery Engine spec §8). A 4xx carries the
    // server's own user-facing message (e.g. the gender-preference checks).
    const clientError = err?.status >= 400 && err?.status < 500;
    return { hives: [], waitingCount: 0, error: true, errorMessage: clientError ? (err.data?.error ?? null) : null };
  }
}
// ──────────────────────────────────────────────────────────────────────────────

// ── HiveMatchCard ─────────────────────────────────────────────────────────────
function MemberAvatar({ member, size = 32 }) {
  const initial = (member.full_name ?? '?')[0].toUpperCase();
  return (
    <div className="hmd-avatar" style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {member.profile_photo_url
        ? <img src={member.profile_photo_url} alt={member.full_name} className="hmd-avatar-img" />
        : <span>{initial}</span>}
    </div>
  );
}

function HiveMatchCard({ hive, autoFetch = false }) {
  const [membersOpen, setMembersOpen] = useState(false);
  const [joinState,   setJoinState]   = useState(hive.request_pending ? 'pending' : 'idle');
  const [joinError,   setJoinError]   = useState(null);
  const [aiStatus,    setAiStatus]    = useState('idle'); // 'idle' | 'loading' | 'done'
  const [aiData,      setAiData]      = useState(null);
  const [applyOpen,   setApplyOpen]   = useState(false);
  const [showLimitSheet, setShowLimitSheet] = useState(false);
  const fetchedRef = useRef(false);
  const tags = Array.isArray(hive.tags) ? hive.tags : [];
  const collab = hive.collab;
  const hasOpenRoles = (collab?.openRolesCount ?? 0) > 0;

  async function fetchAiMatch() {
    if (fetchedRef.current) return;
    fetchedRef.current = true;
    setAiStatus('loading');
    try {
      const result = await api.get(`/api/hives/${hive.hive_id}/ai-match`);
      setAiData(result);
    } catch { /* silent — fall back to rules chips */ }
    setAiStatus('done');
  }

  useEffect(() => {
    if (autoFetch) fetchAiMatch();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleJoin() {
    if (joinState !== 'idle') return;
    setJoinState('loading');
    setJoinError(null);
    try {
      const result = await api.post(`/api/hives/${hive.hive_id}/request`, {});
      setJoinState(result.joined ? 'joined' : 'pending');
    } catch (err) {
      if (err.data?.code === 'plan_limit_joins') { setShowLimitSheet(true); setJoinState('idle'); return; }
      setJoinError(err.data?.error ?? 'Something went wrong. Try again.');
      setJoinState('idle');
    }
  }

  return (
    <div className="hmd-card thc" data-direction={hiveDirection(hive.category_name)}>

      {/* ── Cover (Design B): owner's cover or branded fallback, logo, fit ── */}
      <HiveCardCover hive={hive} score={hive.match_score} scoreLabel="Hive fit" />

      {/* ── Header ── */}
      <div className="hmd-card-head">
        <div className="hmd-card-title-row">
          <span className="hmd-hive-name">{hive.hive_name}</span>
          {hive.category_name && <span className="hmd-cat-badge">{hive.category_name}</span>}
          <StarterHiveBadge hive={hive} />
          <GenderBadge policy={hive.gender_policy} />
        </div>
      </div>

      {/* ── Description ── */}
      {hive.description && <p className="hmd-description">{hive.description}</p>}

      {/* ── Tags ── */}
      {tags.length > 0 && (
        <div className="hmd-tags">
          {tags.map((tag, i) => <span key={i} className="hmd-tag">{tag}</span>)}
        </div>
      )}

      {/* ── Workbench previews (Design B): open roles, skills needed, what
          the owner offers, stage/time, or who a Professional Hive is for —
          each only when the Hive has set it. ── */}
      <HiveCollabPreview collab={collab} />

      {/* ── Stats ── */}
      <div className="hmd-stats">
        <span className="hmd-stat">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <circle cx="6" cy="4" r="2.5" stroke="#8a6510" strokeWidth="1.2"/>
            <path d="M1.5 10.5c0-2.485 2.015-4.5 4.5-4.5s4.5 2.015 4.5 4.5" stroke="#8a6510" strokeWidth="1.2" strokeLinecap="round"/>
          </svg>
          {hive.is_seed && Number(hive.member_count) === 0
            ? 'Be one of the first to join'
            : `${Number(hive.member_count)}/${hive.max_members ?? '∞'} member${Number(hive.member_count) === 1 ? '' : 's'}`}
        </span>
        {hive.location_type === 'online' ? (
          <span className="hmd-location-pill hmd-location-pill--online">💻 Online</span>
        ) : hive.location ? (
          <span className="hmd-location-pill hmd-location-pill--inperson">
            📍 {hive.location} · {hive.location_type === 'hybrid' ? 'Hybrid' : 'In person'}
            {hive.distance_miles != null ? ` · ${hive.distance_miles} mi away` : ''}
          </span>
        ) : null}
      </div>

      {/* ── Why you match ── */}
      {(hive.reasons?.length > 0 || aiStatus !== 'idle') && (
        <div className="hmd-reasons">
          <div className="hmd-reasons-header">
            <span className="hmd-reasons-label">Why you match</span>
            {aiStatus === 'done' && aiData?.source === 'ai' && (
              <span className="hmd-ai-badge">✨ AI</span>
            )}
          </div>

          {aiStatus === 'loading' && (
            <div className="hmd-ai-shimmer-wrap">
              <div className="hmd-ai-shimmer" />
              <div className="hmd-ai-shimmer" style={{ width: '72%' }} />
            </div>
          )}

          {aiStatus === 'done' && aiData?.match?.summary && (
            <p className="hmd-ai-summary">{aiData.match.summary}</p>
          )}

          {aiStatus !== 'loading' && (
            <div className="hmd-reasons-list">
              {(aiStatus === 'done' && aiData?.match?.highlights?.length > 0
                ? aiData.match.highlights
                : hive.reasons ?? []
              ).map((r, i) => (
                <span
                  key={i}
                  className={`hmd-reason-chip${aiStatus === 'done' && aiData?.source === 'ai' ? ' hmd-reason-chip-ai' : isCollabReason(r) ? ' hmd-reason-chip-collab' : ''}`}
                >
                  {r}
                </span>
              ))}
            </div>
          )}

          {aiStatus === 'idle' && !autoFetch && (
            <button className="hmd-ai-fetch-btn" onClick={fetchAiMatch}>
              ✨ Get AI analysis
            </button>
          )}
        </div>
      )}

      {/* ── Member breakdown ── */}
      {hive.people_score === null ? (
        <p className="hmd-new-hive">✦ New Hive — be one of the first members</p>
      ) : hive.member_matches?.length > 0 ? (
        <div className="hmd-members-section">
          <button
            type="button"
            className="hmd-members-toggle"
            onClick={() => setMembersOpen(v => !v)}
          >
            <div className="hmd-avatar-strip">
              {hive.member_matches.slice(0, 5).map(m => (
                <MemberAvatar key={m.user_id} member={m} size={28} />
              ))}
              {hive.member_matches.length > 5 && (
                <span className="hmd-avatar-more">+{hive.member_matches.length - 5}</span>
              )}
            </div>
            <span className="hmd-members-toggle-label">
              {membersOpen ? 'Hide' : `${hive.member_matches.length} member${hive.member_matches.length !== 1 ? 's' : ''}`}
              <span className="hmd-members-chevron">{membersOpen ? '▲' : '▼'}</span>
            </span>
          </button>

          {membersOpen && (
            <div className="hmd-members-list">
              {hive.member_matches.map(m => (
                <div key={m.user_id} className="hmd-member-row">
                  <MemberAvatar member={m} size={32} />
                  <span className="hmd-member-name">{m.full_name ?? 'Member'}</span>
                  <span className="hmd-member-score">{m.pair_score}% with you</span>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {/* ── CTA ── */}
      <div className="hmd-cta">
        {hive.viewer_fits === false ? <NotForYouButton policy={hive.gender_policy} className="hmd-btn" /> : hive.paid_membership ? <a href={`/paid-hive/${hive.hive_id}`} className="hmd-btn">Paid · ${(hive.paid_membership.monthly_price_cents/100).toFixed(2)} / month · View membership</a> : joinState === 'joined' ? (
          <a href={`/hive/${hive.hive_id}`} className="hmd-btn hmd-btn-joined">
            Joined — Open Hive →
          </a>
        ) : joinState === 'pending' ? (
          <button className="hmd-btn hmd-btn-pending" disabled>Request pending</button>
        ) : hasOpenRoles ? (
          <>
            <button className="hmd-btn hmd-btn-request" onClick={() => setApplyOpen(true)}>
              Apply for a role
            </button>
            {collab.bestRole && <span className="hmd-cta-note">You'll pick a role on the next step.</span>}
          </>
        ) : (
          <button
            className="hmd-btn hmd-btn-request"
            disabled={joinState === 'loading'}
            onClick={handleJoin}
          >
            {joinState === 'loading' ? 'Requesting…' : 'Request to Join'}
          </button>
        )}
        {joinError && <span className="hmd-join-error">{joinError}</span>}
        {hive.is_following && <span className="hmd-following-pill">Following</span>}
      </div>

      {applyOpen && (
        <ApplyForRoleSheet
          hiveId={hive.hive_id}
          hiveName={hive.hive_name}
          preselectedRoleId={collab?.bestRole?.role_id ?? null}
          onClose={() => setApplyOpen(false)}
          onSuccess={result => {
            setApplyOpen(false);
            setJoinState(result.joined ? 'joined' : 'pending');
          }}
        />
      )}
      {showLimitSheet && (
        <UpgradeSheet variant="join" hiveName={hive.hive_name} onClose={() => setShowLimitSheet(false)} onContinueJoin={() => { setShowLimitSheet(false); handleJoin(); }} />
      )}

    </div>
  );
}

// ── MatchResults ──────────────────────────────────────────────────────────────
function MatchResults({ hives, waitingCount, categoryLabel, city, category, area, prefillData, needsArea, questionState, onWaitlistJoined, outsideLaunch = false }) {
  const navigate = useNavigate();
  const [waitlistDone,    setWaitlistDone]    = useState(false);
  const [waitlistLoading, setWaitlistLoading] = useState(false);
  const [liveCount,       setLiveCount]       = useState(waitingCount);
  const [waitlistError, setWaitlistError] = useState(null);
  const ages = prefillData.ageBands.filter(b => b !== 'Any age');
  const displayCity = city || area?.name || 'your area';
  const create = () => navigate('/create-hive', { state: { category, prefillData } });
  const editArea = () => navigate('/category-deep-dive', { state: questionState });

  async function handleJoinWaitlist() {
    if (waitlistDone || waitlistLoading) return;
    setWaitlistLoading(true);
    setWaitlistError(null);
    try {
      const result = await api.post('/api/hives/waitlist', { category, location: city || null, metro_key: area?.metro_key ?? null });
      setLiveCount(result.waitingCount);
      if (onWaitlistJoined) onWaitlistJoined(result.waitingCount);
      setWaitlistDone(true);
    } catch (err) { setWaitlistError(err.message || 'Could not save your spot. Try again.'); }
    finally { setWaitlistLoading(false); }
  }

  return (
    <div className={`hmd-results hmd-results--discovery${outsideLaunch ? ' hmd-results--outside' : ''}`}>

      {/* Header */}
      <div className="hmd-results-head">
        <div className="hd-eyebrow">
          <div className="hd-eyebrow-line" />
          <span className="hd-eyebrow-text">
            {outsideLaunch ? area.name : `${hives.length} Compatible Hive${hives.length !== 1 ? 's' : ''} Found`}
          </span>
        </div>
        <h1 className="hd-headline">{outsideLaunch ? <>TrueHive is in <em>Los Angeles first</em></> : <>Your <em>matches</em> are ready</>}</h1>
        {outsideLaunch && (
          <p className="hmd-outside-copy">
            There are no in-person {categoryLabel} Hives near {displayCity} yet.{' '}
            {hives.length > 0 ? `Here ${hives.length === 1 ? 'is' : 'are'} ${hives.length} online Hive${hives.length === 1 ? '' : 's'} you can join today, or start the first one in ${displayCity}.` : `Start the first one in ${displayCity}.`}
          </p>
        )}
        <div className="hmd-search-filters" aria-label="Your search">
          <span>{categoryLabel}</span>
          {area && <span>📍 {area.name}</span>}
          {prefillData.searchMode === 'online' && <span>💻 Online community only</span>}
          {ages.length > 0 && <span>Ages {ages.join(', ')}</span>}
        </div>
      </div>

      {needsArea && (
        <p className="hmd-area-prompt">Add your city to see in-person Hives near you.{' '}
          <button className="es-alt-btn" onClick={editArea}>Add your city →</button>
        </p>
      )}
      {outsideLaunch && (
        <div className="hmd-outside-actions">
          <button className="es-btn-gold" onClick={create}>Become the founder in {displayCity}</button>
          <button className="es-btn-outline" disabled={waitlistDone || waitlistLoading} onClick={handleJoinWaitlist}>
            {waitlistDone ? `We'll email you when ${displayCity} opens.` : waitlistLoading ? 'Saving…' : `Tell me when ${displayCity} opens`}
          </button>
          {waitlistError && <p role="alert" className="hmd-join-error">{waitlistError}</p>}
        </div>
      )}
      <div className="hmd-results-columns">
        <div className="hmd-cards">
        {hives.map((hive, idx) => (
          <HiveMatchCard key={hive.hive_id} hive={hive} autoFetch={idx < 3} />
        ))}
        </div>
        {!outsideLaunch && <aside className="hmd-founder-panel">
          <div className="hmd-create-panel">
            <TrueHiveMark size={56} />
            <h2>Don't see your Hive?</h2>
            <p>Start one. We'll match people like you straight into it.</p>
            <dl className="hmd-search-summary">
              <div><dt>Category</dt><dd>{categoryLabel}</dd></div>
              <div><dt>Area</dt><dd>{prefillData.searchMode === 'online' ? 'Online' : area?.name || city || 'Add your city'}</dd></div>
              <div><dt>Ages</dt><dd>{ages.length ? ages.join(', ') : 'Any age'}</dd></div>
            </dl>
            <button className="es-btn-gold" onClick={create}>Create a Hive</button>
            <p className="hmd-prefill-note">Your answers are filled in. You can change anything.</p>
          </div>
        <div className="hmd-waitlist-nudge">
          <p className="hmd-waitlist-text">
            {liveCount > 0 ? <><strong>{liveCount} {liveCount === 1 ? 'person is' : 'people are'}</strong> waiting for a {categoryLabel} Hive near {displayCity}.</> : <>Be the first to join the queue for a {categoryLabel} Hive near {displayCity}.</>}{' '}
            Join the queue to be notified of new openings.
          </p>
          <button
            className="hmd-waitlist-btn"
            disabled={waitlistDone || waitlistLoading}
            onClick={handleJoinWaitlist}
          >
            {waitlistDone ? 'You\'re in the queue ✓' : waitlistLoading ? 'Saving…' : 'Join the queue'}
          </button>
          {waitlistError && <p role="alert" className="hmd-join-error">{waitlistError}</p>}
        </div>
        </aside>}
      </div>

      <p className="es-alt-link" style={{ marginTop: '12px' }}>
        Not quite right?{' '}
        <button className="es-alt-btn" onClick={() => navigate('/find-your-hive')}>
          Browse other categories →
        </button>
      </p>

    </div>
  );
}

const ES_AVATARS = [
  { init: 'M', bg: 'var(--th-gold-fill)', color: 'var(--th-on-gold-fill)' },
  { init: 'J', bg: 'var(--th-gold)', color: 'var(--th-on-gold-fill)' },
  { init: 'A', bg: 'color-mix(in srgb, var(--th-gold-fill) 90%, var(--th-text) 10%)', color: 'var(--th-on-gold-fill)' },
  { init: '+', bg: 'color-mix(in srgb, var(--th-gold-fill) 40%, var(--th-card) 60%)', color: 'var(--th-gold)' },
];

function FounderEmptyState({ categoryLabel, city, category, waitingCount: initialCount = 0, prefillData, onWaitlistJoined }) {
  const navigate    = useNavigate();
  const [queueJoined,  setQueueJoined]  = useState(false);
  const [queueLoading, setQueueLoading] = useState(false);
  const [hovCard,      setHovCard]      = useState(null);
  const [liveCount,    setLiveCount]    = useState(initialCount);
  const [queueError, setQueueError] = useState(null);

  const displayCity   = city || 'your area';
  const hasWaiting    = liveCount >= 1;
  const queuePosition = liveCount + 1;

  async function handleHoldSpot() {
    if (queueJoined || queueLoading) return;
    setQueueLoading(true);
    setQueueError(null);
    try {
      const result = await api.post('/api/hives/waitlist', {
        category,
        location: city || null,
        metro_key: prefillData.searchMetroKey ?? null,
      });
      setLiveCount(result.waitingCount);
      if (onWaitlistJoined) onWaitlistJoined(result.waitingCount);
      setQueueJoined(true);
    } catch (err) { setQueueError(err.message || 'Could not save your spot. Try again.'); }
    finally { setQueueLoading(false); }
  }

  return (
    <div className="hd-founder-stage">
      {queueError && <p role="alert" className="hmd-join-error">{queueError}</p>}

      {/* ── Badge ── */}
      <div className="hd-founder-badge-wrap">
        <TrueHiveMark size={88} className="hd-founder-logo" />
        <div className="hd-founder-badge-dot">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path d="M6 1.2 L7.18 4.02 L10.24 4.31 L8.07 6.24 L8.71 9.25 L6 7.74 L3.29 9.25 L3.93 6.24 L1.76 4.31 L4.82 4.02 Z" fill="#1a1508"/>
          </svg>
        </div>
      </div>

      {/* ── Eyebrow ── */}
      <div className="hd-eyebrow" style={{ marginBottom: '14px' }}>
        <div className="hd-eyebrow-line" />
        <span className="hd-eyebrow-text">You're Early</span>
      </div>

      {/* ── Headline ── */}
      <h1 className="es-headline">
        No {categoryLabel} Hives in {displayCity} <em>yet</em>{' '}
        — so start the one everyone joins.
      </h1>

      {/* ── Sub-line ── */}
      <p className="es-subline">
        You're ahead of the curve. There aren't active Hives matching your preferences
        in your area right now, but others nearby are looking for the same thing.
        Be the founder, and we'll match them straight into your Hive.
      </p>

      {/* ── Two path cards ── */}
      <div className="es-cards">

        {/* LEFT: Founder */}
        <div
          className={`es-card es-card-left${hovCard === 'founder' ? ' es-card-hov' : ''}`}
          onMouseEnter={() => setHovCard('founder')}
          onMouseLeave={() => setHovCard(null)}
        >
          <span className="es-tag es-tag-gold">RECOMMENDED</span>
          <div className="es-icon-box">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path d="M8 1.5 L9.54 4.65 L13.02 5.13 L10.51 7.58 L11.07 11.04 L8 9.42 L4.93 11.04 L5.49 7.58 L2.98 5.13 L6.46 4.65 Z" fill="#c49a28"/>
            </svg>
          </div>
          <h2 className="es-card-title">Become the founder</h2>
          {hasWaiting ? (
            <p className="es-card-body">
              Start your {categoryLabel} Hive in under a minute.{' '}
              <strong className="es-waiting-strong">
                The {liveCount} people already waiting in your area
              </strong>{' '}
              get matched and invited automatically as soon as it&apos;s live.
            </p>
          ) : (
            <p className="es-card-body">
              Be the very first to start a {categoryLabel} Hive in {displayCity}.
              As others join, we&apos;ll match them straight to you.
            </p>
          )}
          <button
            className="es-btn-gold"
            onClick={() => navigate('/create-hive', { state: { category, prefillData } })}
          >
            Create This Hive →
          </button>
        </div>

        {/* RIGHT: Queue */}
        <div
          className={`es-card${hovCard === 'queue' ? ' es-card-hov' : ''}`}
          onMouseEnter={() => setHovCard('queue')}
          onMouseLeave={() => setHovCard(null)}
        >
          <span className="es-tag es-tag-muted">OR WAIT</span>
          <div className="es-icon-box">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <circle cx="8" cy="8" r="6.2" stroke="#c49a28" strokeWidth="1.2"/>
              <path d="M8 4.8 V8.2 L10.4 9.6" stroke="#c49a28" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </div>
          <h2 className="es-card-title">Join the queue</h2>
          <p className="es-card-body">
            Prefer to join rather than lead? Hold your spot and we&apos;ll notify
            you the moment someone founds a compatible Hive — or enough people
            gather to form one.
          </p>
          <button
            className="es-btn-outline"
            disabled={queueJoined || queueLoading}
            onClick={handleHoldSpot}
          >
            {queueJoined ? 'Spot Held ✓' : queueLoading ? 'Saving…' : 'Hold My Spot'}
          </button>
        </div>

      </div>

      {/* ── Queue strip ── */}
      {hasWaiting ? (
        <div className="es-queue-strip">
          <div className="es-avatars">
            {ES_AVATARS.map((av, i) => (
              <div
                key={i}
                className="es-avatar"
                style={{ background: av.bg, color: av.color, marginLeft: i > 0 ? '-8px' : 0 }}
              >
                {av.init}
              </div>
            ))}
          </div>
          <p className="es-queue-text">
            <strong>{liveCount} people</strong> near {displayCity} are waiting
            for a {categoryLabel} Hive. Founding one now puts you at the center of it.
          </p>
          <div className="es-queue-pos">
            <span className="es-queue-num">#{queuePosition}</span>
            <span className="es-queue-lbl">YOUR SPOT</span>
          </div>
        </div>
      ) : (
        <div className="es-queue-strip es-queue-strip-first">
          <p className="es-queue-first-text">
            You&apos;d be the first — every great Hive starts with one person.
          </p>
        </div>
      )}

      {/* ── Alt link ── */}
      <p className="es-alt-link">
        Not quite right?{' '}
        <button className="es-alt-btn" onClick={() => navigate('/find-your-hive')}>
          Browse other categories →
        </button>
      </p>

    </div>
  );
}

export default function HiveDiscoveryPage() {
  const location   = useLocation();
  const state      = location.state ?? {};
  const category   = state.category ?? '';
  const chips      = state.chips      ?? {};
  const cards      = state.cards      ?? {};
  const textValues = state.textValues ?? {};
  const metroKeys   = state.metroKeys   ?? {};
  const placeLabels = state.placeLabels ?? {};
  const { searchMode, searchMetroKey, searchPlaceLabel } = deriveSearchFields(chips, metroKeys, placeLabels);
  const ageBands = asArray(cards['social-age']).length ? asArray(cards['social-age']) : asArray(cards['event-age']);
  // genderPref (Prompt 88): the Deep Dive's "Who do you want in your group?" answer.
  const prefillData = { chips, cards, textValues, searchMetroKey, searchMode, searchPlaceLabel, ageBands, refineFilters: state.refineFilters, genderPref: state.genderPref ?? 'none' };

  const categoryLabel = CATEGORY_LABELS[category] ?? 'Hive';
  const city = searchPlaceLabel || textValues['social-city'] || textValues['event-city'] || textValues['professional-city'] || textValues['travel-city'] || textValues['project-city'] || textValues['spec-city'] || null;

  // ── Matching flow state ───────────────────────────────────────
  const [status,      setStatus]      = useState('loading');
  const [matchResult, setMatchResult] = useState({ hives: [], waitingCount: 0 });
  // The active radius for this results view — starts at whatever Quick Find
  // or the Deep Dive's own distance question handed off; "Widen to..." below
  // bumps it one stop and triggers the refetch effect, same mechanism as the
  // first search.
  const [maxDistance, setMaxDistance] = useState(state.refineFilters?.maxDistance);
  const area = matchResult.area ?? null;
  const resolvedPrefills = { ...prefillData, searchMetroKey: area?.metro_key ?? searchMetroKey, searchPlaceLabel: city || area?.name || null };
  const outsideLaunch = searchMode !== 'online' && area && matchResult.isLaunchArea === false && !matchResult.hives.some(h => h.location_type === 'in-person' || h.location_type === 'hybrid');
  const questionState = { category, chips, cards, textValues, metroKeys, placeLabels, refineFilters: state.refineFilters, genderPref: state.genderPref ?? 'none' };

  // ── Search lifecycle (Discovery Engine spec §8) ──────────────
  // One request per intentional action (mount, "Widen to…", "Try again"),
  // tagged with an id so a stale response — after navigation, cancel, retry
  // or a newer search — can never land. The request starts immediately; the
  // engine's pacing is presentation only and never gates it.
  const navigate = useNavigate();
  const reducedMotion = usePrefersReducedMotion();
  const [search, dispatch] = useReducer(searchReducer, initialSearchState);
  const searchRef = useRef(search);
  searchRef.current = search;
  const requestSeq = useRef(0);
  const deliveredId = useRef(0);
  const retryRef = useRef(false);
  const mountedAt = useRef(typeof performance !== 'undefined' ? performance.now() : 0);
  const [attempt, setAttempt] = useState(0);
  const [handoff, setHandoff] = useState(false);
  const signature = searchSignature(category, prefillData, maxDistance);
  // First visit 10–12s, new category 5–8s, changed answers 3–5s, repeat 1–3s
  // (spec §4); a retry always gets the short repeat pacing.
  const computePacing = () => {
    let seenBefore = false; let last = null;
    try {
      seenBefore = localStorage.getItem(SEEN_KEY) === '1';
      last = JSON.parse(sessionStorage.getItem(LAST_KEY) || 'null');
    } catch { /* storage unavailable: treat as a first visit */ }
    const kind = retryRef.current ? 'repeat' : pacingKind({ seenBefore, last, category, signature });
    return pacingFor(kind, reducedMotion);
  };
  const [pacingMs, setPacingMs] = useState(computePacing);

  useEffect(() => {
    const requestId = ++requestSeq.current;
    const searchPayload = { ...prefillData, refineFilters: { ...prefillData.refineFilters, maxDistance } };

    setPacingMs(computePacing());
    retryRef.current = false;
    setHandoff(false);
    setStatus('loading');
    dispatch({ type: 'start', requestId, now: performance.now() });

    let live = true;
    // Deferred one tick so React StrictMode's dev-only mount→unmount→mount
    // doesn't fire a duplicate request: the first mount's timer is cleared.
    const kickoff = setTimeout(() => {
      runMatching(category, searchPayload).then(result => {
        if (!live || requestId !== requestSeq.current) return; // stale
        dispatch({ type: 'response', requestId, result, now: performance.now() });
      });
    }, 0);
    // Honest slow state — never converted into an empty result.
    const slow = setTimeout(() => dispatch({ type: 'slow', requestId }), SLOW_AFTER_MS);

    return () => {
      live = false;
      clearTimeout(kickoff);
      clearTimeout(slow);
    };
    // category & prefillData are stable route state — only maxDistance
    // (moved by "Widen to...") and an explicit "Try again" re-trigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maxDistance, attempt]);

  // Hand the finished search to the existing result views — exactly once per
  // request, with the original payload, and the same status mapping as before.
  const deliver = useCallback(() => {
    const s = searchRef.current;
    if (!s.result || deliveredId.current === s.requestId) return;
    deliveredId.current = s.requestId;
    const result = s.result;
    setMatchResult(result);
    setHandoff(!reducedMotion);
    if (result.needsProfile) setStatus('needs_profile');
    else setStatus(result.hives.length > 0 ? 'results' : 'empty');
    try {
      localStorage.setItem(SEEN_KEY, '1');
      sessionStorage.setItem(LAST_KEY, JSON.stringify({ category, signature }));
    } catch { /* storage unavailable */ }
  }, [category, signature, reducedMotion]);

  useEffect(() => {
    if (search.phase === 'needs_profile') deliver();
  }, [search.phase, deliver]);

  const cancelSearch = () => {
    dispatch({ type: 'cancel' });
    requestSeq.current += 1; // anything still in flight is now stale
    if (category) navigate('/category-deep-dive', { state: questionState });
    else navigate('/find-your-hive');
  };
  const retrySearch = () => {
    retryRef.current = true;
    setAttempt(a => a + 1);
  };

  const engineChips = searchContextChips({ category, prefill: prefillData, city, maxDistance });
  const engineTags = selectedTags(category, chips, cards);
  const engineCategory = CATEGORY_NAMES[category] ?? null;
  const engineContextLine = prefillData.searchMode === 'online'
    ? 'This search includes online Hives only.'
    : city
    ? `This search includes Hives near ${city}, plus online Hives.`
    : null;
  const enginePhase = ['idle', 'cancelled', 'needs_profile'].includes(search.phase) ? 'searching' : search.phase;

  return (
    <div className="hd-root">
      <Navbar />

      <div className={`hd-page${status !== 'loading' ? ' hd-page--finished' : ' hd-page--engine'}${handoff && status !== 'loading' ? ' hd-page--handoff' : ''}`}>

        {/* Decorative background hexagons (the engine draws its own drifting set) */}
        {status !== 'loading' && (
        <div className="hd-bg-hexes">
          {BG_HEXES.map((h, i) => (
            <div key={i} style={{ position: 'absolute', left: h.left, top: h.top, opacity: 0.5 }}>
              <HexOutline size={h.size} />
            </div>
          ))}
        </div>
        )}

        {status === 'needs_profile' && (
          <div className="hmd-needs-profile">
            <p className="hmd-needs-profile-text">
              Complete your profile so we can find your best matches.
            </p>
            <a href="/profile" className="hmd-btn hmd-btn-profile">Set up profile →</a>
          </div>
        )}

        {matchResult.needsArea && status === 'empty' && !outsideLaunch && (
          <p className="hmd-area-prompt">Add your city to see in-person Hives near you.{' '}
            <button className="es-alt-btn" onClick={() => navigate('/category-deep-dive', { state: questionState })}>Add your city →</button>
          </p>
        )}
        {status === 'empty' && !outsideLaunch && matchResult.limitedByDistance && (
          <p className="hmd-area-prompt">
            No Hives within {maxDistance} mi yet.{' '}
            <button
              className="es-alt-btn"
              onClick={() => setMaxDistance(DISTANCE_STOPS[DISTANCE_STOPS.indexOf(maxDistance) + 1])}
            >
              {DISTANCE_STOPS[DISTANCE_STOPS.indexOf(maxDistance) + 1] == null
                ? 'Show any distance'
                : `Widen to ${DISTANCE_STOPS[DISTANCE_STOPS.indexOf(maxDistance) + 1]} mi`} →
            </button>
          </p>
        )}
        {status === 'empty' && !outsideLaunch && !matchResult.limitedByDistance && (
          <FounderEmptyState
            categoryLabel={categoryLabel}
            city={city}
            category={category}
            waitingCount={matchResult.waitingCount}
            prefillData={resolvedPrefills}
            onWaitlistJoined={count =>
              setMatchResult(prev => ({ ...prev, waitingCount: count }))
            }
          />
        )}

        {(status === 'results' || (status === 'empty' && outsideLaunch)) && (
          <MatchResults
            hives={matchResult.hives}
            waitingCount={matchResult.waitingCount}
            categoryLabel={categoryLabel}
            city={city}
            category={category}
            area={area}
            prefillData={resolvedPrefills}
            needsArea={matchResult.needsArea}
            questionState={questionState}
            outsideLaunch={outsideLaunch}
            onWaitlistJoined={count =>
              setMatchResult(prev => ({ ...prev, waitingCount: count }))
            }
          />
        )}

        {status === 'loading' && (
          <DiscoveryEngine
            phase={enginePhase}
            startedAt={search.startedAt || mountedAt.current}
            pacingMs={pacingMs}
            category={category}
            contextChips={engineChips}
            tags={engineTags}
            contextLine={engineContextLine}
            hasAges={prefillData.ageBands.some(b => b !== 'Any age')}
            resultCount={search.result?.hives?.length ?? 0}
            errorMessage={search.error}
            reducedMotion={reducedMotion}
            onDeliver={deliver}
            onCancel={cancelSearch}
            onRetry={retrySearch}
          />
        )}
      </div>
    </div>
  );
}
