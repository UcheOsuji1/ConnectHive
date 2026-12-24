import { useState, useEffect, useCallback } from 'react';
import { api } from '../lib/api.js';
import posthog, { isPostHogEnabled } from '../lib/posthog';
import NotFoundPage from './NotFoundPage.jsx';
import AdminHeader from '../components/AdminHeader.jsx';
import { trackOnboarding } from '../lib/onboardingEvents.js';

const INK = 'var(--th-text)';
const GOLD = 'var(--th-gold-fill)';
const PAPER = 'var(--th-bg)';
const API_BASE = import.meta.env.VITE_API_URL ?? '';

// dm-fixed: Tile's `dark` variant is pinned to its light-mode ink/cream look
// in both themes (same "always-dark chrome" convention as AdminHeader and
// .hrt-card) — INK/PAPER would flip the tile backwards (bright bg, dark
// text) in dark mode, since --th-text/--th-bg swap between themes.
const TILE_DARK_INK = '#1e1b18';
const TILE_DARK_CREAM = '#f8f4ea';
const TILE_DARK_MUTED = '#70675a';
const TILE_DARK_HIGHLIGHT = '#d5aa48';
const TILE_DARK_CARD_TINT = '#fff';

const RANGES = [
  { key: 'today', label: 'Today' },
  { key: '7d',    label: '7 days' },
  { key: '30d',   label: '30 days' },
  { key: 'all',   label: 'All time' },
];

const PEOPLE_TABS = [
  { key: 'everyone',     label: 'Everyone' },
  { key: 'waiting',      label: 'Waiting' },
  { key: 'letIn',        label: 'Let in' },
  { key: 'signedInWeek', label: 'Signed in this week' },
  { key: 'testSeed',     label: 'Test & seed' },
];

const card = { background: 'var(--th-card)', border: `1px solid var(--th-border)`, borderRadius: 18, padding: 24, display: 'flex', flexDirection: 'column', gap: 16 };
const th = { padding: '12px 14px', textAlign: 'left', fontSize: 12, fontWeight: 700, letterSpacing: '0.06em', color: 'var(--th-muted)', background: 'var(--th-raised)', borderBottom: '1px solid var(--th-border)', whiteSpace: 'nowrap' };
const td = { padding: '12px 14px', borderBottom: '1px solid var(--th-border)', whiteSpace: 'nowrap' };
const h2Style = { margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: 30, fontWeight: 700 };

function Tile({ label, value, sub, dark }) {
  return (
    <div style={{ background: dark ? TILE_DARK_INK : 'var(--th-card)', color: dark ? TILE_DARK_CREAM : INK, border: dark ? 'none' : '1px solid var(--th-border)', borderRadius: 16, padding: '16px 18px' }}>
      <div style={{ fontSize: 13, fontWeight: 600, color: dark ? `color-mix(in srgb, ${TILE_DARK_CREAM} 73%, ${TILE_DARK_MUTED} 27%)` : 'var(--th-muted)' }}>{label}</div>
      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 40, fontWeight: 700, color: dark ? `color-mix(in srgb, ${TILE_DARK_HIGHLIGHT} 85%, ${TILE_DARK_CARD_TINT} 15%)` : INK }}>{value}</div>
      <div style={{ fontSize: 13, color: dark ? `color-mix(in srgb, ${TILE_DARK_CREAM} 73%, ${TILE_DARK_MUTED} 27%)` : 'color-mix(in srgb, var(--th-text) 50%, var(--th-muted) 50%)' }}>{sub}</div>
    </div>
  );
}

function fmtDate(iso) {
  if (!iso) return 'Never';
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

// Prompt 111 §10.2 — the Onboarding switch and Uche's preview/reset tools.
// The numbers and the unmet-demand table are deferred (lean run).
const ONBOARDING_MODES = [
  { key: 'off', label: 'Off' },
  { key: 'testers', label: 'Testers only' },
  { key: 'everyone', label: 'Everyone' },
];

// Prompt 112 §2 — onboarding numbers. A null count means the cohort is under
// 5 (suppressed server-side); it reads "fewer than 5". Bars are plain divs.
const SCREEN_NAMES = {
  welcome: '01 Welcome', purpose: '02 Purpose', life_chapter: '03 Life chapter', question: '04 Questions',
  story: '05 Story', fix: '05b How we fix it', demo: '06 Demo', essentials: '07 Essentials', universe: '08 Universe',
  discover: '09 Hive picks', membership: '10 Membership', share: '11 Share', welcome_final: '12 Welcome',
};
const SMALL = 'fewer than 5';
const num = n => (n == null ? SMALL : n.toLocaleString());
const pct = n => (n == null ? SMALL : `${n}%`);
function duration(ms) {
  if (ms == null) return SMALL;
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)} min ${s % 60}s`;
}

function StatLine({ label, value, sub }) {
  return (
    <div style={{ padding: 12, borderRadius: 12, background: 'var(--th-raised)', border: '1px solid var(--th-border)', minWidth: 0 }}>
      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--th-muted)' }}>{label}</div>
      <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 28, fontWeight: 700, fontVariantNumeric: 'lining-nums', color: INK }}>{value}</div>
      {sub && <div style={{ fontSize: 12, color: 'var(--th-muted)' }}>{sub}</div>}
    </div>
  );
}

function BarList({ title, rows }) {
  const max = Math.max(1, ...rows.map(r => r.count ?? 0));
  return (
    <div style={{ minWidth: 0 }}>
      <h3 style={{ margin: '0 0 8px', fontSize: 15, fontWeight: 700 }}>{title}</h3>
      {rows.length === 0 ? <p style={{ margin: 0, fontSize: 14, color: 'var(--th-muted)' }}>Nothing yet.</p> : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {rows.map(r => (
            <li key={r.key} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 9rem) minmax(0, 1fr) auto', gap: 10, alignItems: 'center', fontSize: 13 }}>
              <span style={{ overflowWrap: 'anywhere' }}>{r.label}</span>
              <span style={{ height: 8, borderRadius: 999, background: 'var(--th-chip-bg)', overflow: 'hidden' }}>
                <span style={{ display: 'block', height: '100%', width: `${r.count == null ? 0 : (r.count / max) * 100}%`, background: GOLD }} />
              </span>
              <span style={{ color: 'var(--th-muted)', whiteSpace: 'nowrap' }}>{r.text ?? num(r.count)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function OnboardingStats({ stats }) {
  if (!stats) return null;
  const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <p style={{ margin: 0, fontSize: 13, color: 'var(--th-muted)' }}>
        Leaves out test accounts, site admins and preview runs. Any group under 5 shows "fewer than 5".
      </p>
      <div style={grid}>
        <StatLine label="Started" value={num(stats.started)} />
        <StatLine label="Completed" value={num(stats.completed)} />
        <StatLine label="Completion rate" value={pct(stats.completionRate)} />
        <StatLine label="Median time to complete" value={duration(stats.medianMsToComplete)} />
      </div>
      <div style={grid}>
        <StatLine label="Active now" value={num(stats.activeNow)} sub="seen in the last 30 min" />
        <StatLine label="Paused" value={num(stats.paused)} sub="30 min – 24 h" />
        <StatLine label="Incomplete" value={num(stats.incomplete)} sub="24 h – 7 days" />
        <StatLine label="Abandoned" value={num(stats.abandoned)} sub="over 7 days, not completed" />
      </div>
      <div style={grid}>
        <StatLine label="Chose Free" value={num(stats.planChoice.free)} />
        <StatLine label="Started Plus checkout" value={num(stats.planChoice.plusCheckout)} />
        <StatLine label="Got Hive picks" value={pct(stats.recommendations.coverage)} sub="journeys with at least 1 pick" />
        <StatLine label="No match" value={num(stats.recommendations.noMatch)} sub="journeys with 0 picks" />
        <StatLine label="Alert opt-ins" value={num(stats.alertOptIns)} />
        <StatLine label="Drafts saved" value={num(stats.draftsSaved)} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 18 }}>
        <BarList title="Where people stopped" rows={stats.dropOff.map(d => ({ key: d.screen, label: SCREEN_NAMES[d.screen] ?? d.screen, count: d.count }))} />
        <BarList title="Purposes chosen" rows={stats.purposes.map(p => ({ key: p.id, label: p.label, count: p.count, text: p.share == null ? SMALL : `${num(p.count)} · ${p.share}%` }))} />
        <BarList title="Life chapter" rows={stats.lifeChapter.map(l => ({ key: l.id, label: l.label, count: l.count }))} />
        {Array.isArray(stats.blockers) && (
          <BarList title="What gets in the way (private, counts only)" rows={stats.blockers.map(b => ({ key: b.id, label: b.label, count: b.count }))} />
        )}
        <BarList title="Getting-started checklist (completed journeys)" rows={stats.checklist.map(c => ({ key: c.key, label: c.label, count: c.share, text: pct(c.share) }))} />
      </div>
      <div style={{ minWidth: 0 }}>
        <h3 style={{ margin: '0 0 8px', fontSize: 15, fontWeight: 700 }}>Unmet demand</h3>
        {stats.unmetDemand.length === 0 ? <p style={{ margin: 0, fontSize: 14, color: 'var(--th-muted)' }}>No unmet demand yet.</p> : (
          <div style={{ overflowX: 'auto', border: '1px solid var(--th-border)', borderRadius: 12 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
              <thead><tr>{['Area', 'Category', 'Demand', 'Active alerts', 'No-match journeys', 'Open Hives'].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
              <tbody>
                {stats.unmetDemand.map(r => (
                  <tr key={`${r.area}|${r.category}`}>
                    <td style={td}>{r.area}</td><td style={td}>{r.category}</td><td style={td}>{num(r.demand)}</td>
                    <td style={td}>{num(r.alerts)}</td><td style={td}>{num(r.noMatch)}</td><td style={td}>{r.hives}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function OnboardingSection() {
  const [state, setState] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    api.get('/api/admin/onboarding').then(setState).catch(() => setNote('Couldn’t load the onboarding switch.'));
  }, []);

  async function save(mode) {
    setBusy(true); setNote('');
    try {
      const next = await api.put('/api/admin/onboarding/settings', { mode });
      setState(prev => ({ ...prev, ...next }));
      setNote(`Onboarding v2 is now: ${ONBOARDING_MODES.find(m => m.key === mode).label}.`);
    } catch (err) {
      setNote(err.data?.error ?? 'Couldn’t save that.');
    } finally {
      setBusy(false); setConfirming(false);
    }
  }

  function choose(mode) {
    if (!state || mode === state.mode || busy) return;
    if (mode === 'everyone') { setConfirming(true); return; }
    save(mode);
  }

  async function resetJourney() {
    setBusy(true); setNote('');
    try {
      trackOnboarding('onboarding_restarted', { screen_id: 'admin', elapsed_ms: 0, step_index: null });
      await api.delete('/api/app-onboarding');
      setNote('Your journey was reset. Open the preview to start again.');
    } catch (err) {
      setNote(err.data?.error ?? 'Couldn’t reset your journey.');
    } finally {
      setBusy(false);
    }
  }

  const segBtn = active => ({
    minHeight: 44, padding: '0 18px', borderRadius: 999, cursor: 'pointer', fontWeight: 600, fontSize: 14,
    border: `1.5px solid ${active ? GOLD : 'var(--th-border)'}`,
    background: active ? 'var(--th-select-bg)' : 'var(--th-card)', color: INK,
  });
  const toolBtn = { minHeight: 44, padding: '0 18px', borderRadius: 999, cursor: 'pointer', fontWeight: 600, fontSize: 14, border: '1.5px solid var(--th-border)', background: 'transparent', color: INK };

  return (
    <section style={card} aria-labelledby="admin-onboarding-title">
      <h2 id="admin-onboarding-title" style={h2Style}>Onboarding</h2>
      <div>
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--th-muted)', marginBottom: 8 }}>Onboarding v2</div>
        <div role="group" aria-label="Onboarding v2" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {ONBOARDING_MODES.map(m => (
            <button key={m.key} type="button" aria-pressed={state?.mode === m.key} disabled={!state || busy}
              style={segBtn(state?.mode === m.key)} onClick={() => choose(m.key)}>{m.label}</button>
          ))}
        </div>
        {state?.envOverride && (
          <p style={{ margin: '8px 0 0', fontSize: 13, color: 'var(--th-muted)' }}>
            APP_ONBOARDING_V2=true is set on the server, so everyone sees v2 whatever this switch says.
          </p>
        )}
      </div>
      {confirming && (
        <div role="alertdialog" aria-labelledby="admin-onb-confirm" style={{ padding: 16, borderRadius: 12, background: 'var(--th-raised)', border: `1.5px solid ${GOLD}` }}>
          <p id="admin-onb-confirm" style={{ margin: 0, fontWeight: 600 }}>Every newly let-in person will go through the new onboarding.</p>
          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <button type="button" style={{ ...segBtn(true), background: GOLD, color: 'var(--th-on-gold-fill)' }} disabled={busy} onClick={() => save('everyone')}>Turn on for everyone</button>
            <button type="button" style={toolBtn} onClick={() => setConfirming(false)}>Cancel</button>
          </div>
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <a href="/onboarding?preview=1" target="_blank" rel="noopener noreferrer" style={{ ...toolBtn, display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>Preview onboarding</a>
        <button type="button" style={toolBtn} disabled={busy} onClick={resetJourney}>Reset my journey</button>
      </div>
      {note && <p role="status" style={{ margin: 0, fontSize: 14, color: 'var(--th-muted)' }}>{note}</p>}
      <OnboardingStats stats={state?.stats} />
    </section>
  );
}

export default function AdminDashboardPage() {
  const [allowed, setAllowed] = useState(null);
  const [range, setRange] = useState('30d');
  const [dash, setDash] = useState(null);
  const [error, setError] = useState(null);

  const [tab, setTab] = useState('everyone');
  const [q, setQ] = useState('');
  const [city, setCity] = useState('');
  const [page, setPage] = useState(1);
  const [people, setPeople] = useState(null);
  const [selected, setSelected] = useState(new Set());

  const [drawerId, setDrawerId] = useState(null);
  const [drawer, setDrawer] = useState(null);

  const loadDashboard = useCallback(() => {
    api.get(`/api/admin/dashboard?range=${range}`)
      .then(d => { setAllowed(true); setDash(d); })
      .catch(e => { if (e.status === 404) setAllowed(false); else setError(e.data?.error ?? 'Could not load the dashboard.'); });
  }, [range]);

  const loadPeople = useCallback(() => {
    const params = new URLSearchParams({ tab, range, page });
    if (q) params.set('q', q);
    if (city) params.set('city', city);
    api.get(`/api/admin/people?${params.toString()}`).then(setPeople).catch(() => {});
  }, [tab, range, q, city, page]);

  useEffect(() => { loadDashboard(); }, [loadDashboard]);
  useEffect(() => { loadPeople(); }, [loadPeople]);
  useEffect(() => { if (isPostHogEnabled) posthog.capture('admin_dashboard_viewed', { range }); }, [range]);

  if (allowed === false) return <NotFoundPage />;

  async function markExcluded(userIds, exclude) {
    await api.put('/api/admin/people/exclude', { userIds, exclude });
    setSelected(new Set());
    loadPeople();
    loadDashboard();
    if (drawerId && userIds.includes(drawerId)) openDrawer(drawerId);
  }

  async function openDrawer(userId) {
    setDrawerId(userId);
    setDrawer(null);
    const d = await api.get(`/api/admin/people/${userId}`).catch(() => null);
    setDrawer(d);
  }

  function toggleSelected(userId) {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId); else next.add(userId);
      return next;
    });
  }

  const csvUrl = (() => {
    const params = new URLSearchParams({ tab, range });
    if (q) params.set('q', q);
    if (city) params.set('city', city);
    return `${API_BASE}/api/admin/people.csv?${params.toString()}`;
  })();

  return (
    <div style={{ minHeight: '100vh', background: PAPER, fontFamily: "'DM Sans', sans-serif", color: INK }}>
      <AdminHeader active="dashboard" />
      <main style={{ maxWidth: 1280, margin: '0 auto', padding: '36px 24px 64px', display: 'flex', flexDirection: 'column', gap: 24 }}>
        {error && <div style={{ color: 'var(--th-danger)' }}>{error}</div>}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' }}>
          <div>
            <h1 style={{ margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: 48, fontWeight: 700 }}>Dashboard</h1>
            <p style={{ margin: '4px 0 0', fontSize: 14, color: 'color-mix(in srgb, var(--th-text) 50%, var(--th-muted) 50%)' }}>
              Real people only. {dash?.excludedCount ?? 0} test and seed accounts are hidden.{' '}
              <button type="button" onClick={() => setTab('testSeed')} style={{ font: 'inherit', color: 'var(--th-gold)', fontWeight: 600, background: 'none', border: 'none', cursor: 'pointer', padding: 0, textDecoration: 'underline' }}>Manage</button>
            </p>
          </div>
          <div style={{ display: 'flex', gap: 6 }} role="group" aria-label="Time range">
            {RANGES.map(r => (
              <button key={r.key} type="button" aria-pressed={range === r.key} onClick={() => setRange(r.key)}
                style={{ font: 'inherit', fontSize: 14, fontWeight: range === r.key ? 600 : 400, padding: '9px 14px', borderRadius: 999, border: `1px solid ${range === r.key ? GOLD : 'var(--th-input-border)'}`, background: range === r.key ? 'var(--th-chip-bg)' : 'var(--th-card)', color: INK, cursor: 'pointer' }}>
                {r.label}
              </button>
            ))}
          </div>
        </div>

        <OnboardingSection />

        {!dash ? <p>Loading…</p> : (
          <>
            {/* Headline */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
              <Tile label="Visitors" value={dash.headline.visitors.connected ? dash.headline.visitors.count.toLocaleString() : '—'} sub="people on truehive.app" />
              <Tile label="Signed up" value={dash.headline.signedUp.count.toLocaleString()} sub={dash.headline.signedUp.pctOfVisitors != null ? `${dash.headline.signedUp.pctOfVisitors}% of visitors` : ''} />
              <Tile label="Signed in" value={dash.headline.signedIn.count.toLocaleString()} sub="different people" />
              <Tile label="Waiting" value={dash.headline.waiting.count.toLocaleString()} sub="in line now" />
              <Tile label="Let in" value={dash.headline.letIn.count.toLocaleString()} sub={`${dash.headline.letIn.groups} groups · ${dash.headline.letIn.hiveInvites} Hive invites · ${dash.headline.letIn.byFriends} by friends`} />
              <Tile dark label="Hives" value={dash.headline.hives.active.toLocaleString()} sub={`active · ${dash.headline.hives.new} new`} />
            </div>

            {/* Visitors */}
            <section style={card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
                <h2 style={h2Style}>Who's coming to the website</h2>
                <span style={{ fontSize: 13, color: 'var(--th-muted)' }}>From PostHog · visitors aren't signed in, so these are counts, not names</span>
              </div>
              {!dash.visitors.connected ? (
                <div>
                  <p style={{ margin: 0 }}>Connect PostHog to see visitors.</p>
                  <ol style={{ fontSize: 14, color: 'color-mix(in srgb, var(--th-text) 50%, var(--th-muted) 50%)' }}>
                    <li>Create a personal API key with query:read access, scoped to the TrueHive project.</li>
                    <li>Find the project ID.</li>
                    <li>Add POSTHOG_PERSONAL_API_KEY, POSTHOG_PROJECT_ID (and POSTHOG_HOST if not US cloud) to the connecthive-api service on Render.</li>
                  </ol>
                </div>
              ) : (
                <>
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 120, padding: '0 4px', borderBottom: '1px solid var(--th-border)' }} role="img" aria-label="Visitors per day">
                    {dash.visitors.perDay.map((d, i) => {
                      const max = Math.max(1, ...dash.visitors.perDay.map(p => p.count));
                      return <div key={i} title={`${d.label}: ${d.count}`} style={{ flex: 1, height: `${Math.max(2, (d.count / max) * 100)}%`, background: 'var(--th-gold-fill)', borderRadius: '4px 4px 0 0' }} />;
                    })}
                    {dash.visitors.perDay.length === 0 && <span style={{ fontSize: 13, color: 'var(--th-muted)' }}>No visitor data yet.</span>}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 20, fontSize: 14 }}>
                    {[['CITIES', dash.visitors.cities], ['CAME FROM', dash.visitors.sources], ['PAGES', dash.visitors.pages]].map(([label, rows]) => (
                      <div key={label} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <strong style={{ fontSize: 13, color: 'var(--th-muted)' }}>{label}</strong>
                        {rows.map(r => <div key={r.label} style={{ display: 'flex', justifyContent: 'space-between' }}><span>{r.label}</span><span>{r.count.toLocaleString()}</span></div>)}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </section>

            {/* People */}
            <section style={card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <h2 style={h2Style}>People</h2>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }} role="tablist" aria-label="Filter people">
                  {PEOPLE_TABS.map(t => (
                    <button key={t.key} type="button" role="tab" aria-selected={tab === t.key}
                      onClick={() => { setTab(t.key); setPage(1); setSelected(new Set()); }}
                      style={{ font: 'inherit', fontSize: 14, fontWeight: tab === t.key ? 600 : 400, padding: '9px 14px', borderRadius: 999, border: `1px solid ${tab === t.key ? GOLD : 'var(--th-input-border)'}`, background: tab === t.key ? 'var(--th-chip-bg)' : 'var(--th-card)', color: INK, cursor: 'pointer' }}>
                      {t.label} {people?.counts?.[t.key] ?? ''}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: '1 1 240px' }}>
                  <label htmlFor="adm-p-q" style={{ fontSize: 13, fontWeight: 600 }}>Search</label>
                  <input id="adm-p-q" type="search" placeholder="Name or email" value={q} onChange={e => { setQ(e.target.value); setPage(1); }}
                    style={{ font: 'inherit', fontSize: 14, padding: '10px 12px', border: '1px solid var(--th-input-border)', borderRadius: 10 }} />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label htmlFor="adm-p-city" style={{ fontSize: 13, fontWeight: 600 }}>City</label>
                  <input id="adm-p-city" placeholder="Any city" value={city} onChange={e => { setCity(e.target.value); setPage(1); }}
                    style={{ font: 'inherit', fontSize: 14, padding: '10px 12px', border: '1px solid var(--th-input-border)', borderRadius: 10, minWidth: 180 }} />
                </div>
                <a href={csvUrl} target="_blank" rel="noreferrer"
                  style={{ font: 'inherit', fontSize: 14, fontWeight: 600, padding: '11px 16px', borderRadius: 10, border: '1px solid var(--th-input-border)', background: 'var(--th-card)', color: INK, textDecoration: 'none' }}>
                  Download CSV
                </a>
              </div>

              {selected.size > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, background: 'var(--th-chip-bg)', border: '1px solid color-mix(in srgb, var(--th-chip-bg) 72%, var(--th-highlight) 28%)', borderRadius: 10, padding: '10px 14px' }}>
                  <span style={{ fontSize: 14 }}>{selected.size} selected</span>
                  <button type="button" onClick={() => markExcluded([...selected], true)}
                    style={{ font: 'inherit', fontSize: 13, fontWeight: 600, padding: '8px 12px', borderRadius: 8, border: '1px solid var(--th-input-border)', background: 'var(--th-card)', cursor: 'pointer' }}>
                    Mark selected as test
                  </button>
                  <button type="button" onClick={() => setSelected(new Set())} style={{ font: 'inherit', fontSize: 13, background: 'none', border: 'none', color: 'var(--th-muted)', cursor: 'pointer' }}>Clear</button>
                </div>
              )}

              <div style={{ overflowX: 'auto', border: '1px solid var(--th-border)', borderRadius: 12 }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
                  <thead>
                    <tr>
                      <th style={th}><span style={{ position: 'absolute', left: -9999 }}>Select</span></th>
                      <th style={th}>Name</th><th style={th}>Email</th><th style={th}>City</th><th style={th}>Status</th>
                      <th style={th}>Signed up</th><th style={th}>Last signed in</th><th style={th}>Hives</th><th style={th}>Came through</th>
                      <th style={th}><span style={{ position: 'absolute', left: -9999 }}>Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {(people?.rows ?? []).map(r => (
                      <tr key={r.userId}>
                        <td style={td}><input type="checkbox" checked={selected.has(r.userId)} onChange={() => toggleSelected(r.userId)} style={{ accentColor: GOLD }} aria-label={`Select ${r.name}`} /></td>
                        <td style={td}><button type="button" onClick={() => openDrawer(r.userId)} style={{ font: 'inherit', fontWeight: 700, background: 'none', border: 'none', color: INK, cursor: 'pointer', textDecoration: 'underline', padding: 0 }}>{r.name}</button></td>
                        <td style={td}>{r.email}</td>
                        <td style={td}>{r.city || '—'}</td>
                        <td style={td}><span style={{ fontSize: 12, fontWeight: 700, padding: '4px 9px', borderRadius: 999, background: r.status === 'Active' || r.status.startsWith('Let in') ? 'var(--th-success-bg)' : r.status.startsWith('Waiting') ? 'var(--th-chip-bg)' : 'var(--th-raised)', color: r.status === 'Active' || r.status.startsWith('Let in') ? 'var(--th-success-text)' : r.status.startsWith('Waiting') ? 'var(--th-gold)' : 'var(--th-muted)' }}>{r.status}</span></td>
                        <td style={td}>{fmtDate(r.signedUpAt)}</td>
                        <td style={td}>{fmtDate(r.lastSignedIn)}</td>
                        <td style={td}>{r.hives}</td>
                        <td style={td}>{r.cameThrough}</td>
                        <td style={td}>
                          <button type="button" onClick={() => markExcluded([r.userId], !r.excluded)}
                            style={{ font: 'inherit', fontSize: 13, padding: '6px 10px', borderRadius: 8, border: '1px solid var(--th-input-border)', background: 'var(--th-card)', cursor: 'pointer' }}>
                            {r.excluded ? 'Unmark' : 'Mark as test'}
                          </button>
                        </td>
                      </tr>
                    ))}
                    {people && people.rows.length === 0 && (
                      <tr><td colSpan={10} style={{ ...td, textAlign: 'center', color: 'var(--th-muted)' }}>Nobody here yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div style={{ display: 'flex', justifyContent: 'center', gap: 10 }}>
                <button type="button" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>← Prev</button>
                <span style={{ fontSize: 14, alignSelf: 'center' }}>Page {page} of {people?.pageCount ?? 1}</span>
                <button type="button" disabled={!people || page >= people.pageCount} onClick={() => setPage(p => p + 1)}>Next →</button>
              </div>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--th-muted)' }}>Click a name for their full history: every sign-in, place in line, when and how they were let in, Hives joined.</p>
            </section>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'flex-start' }}>
              {/* Where */}
              <section style={{ ...card, flex: '1 1 520px', minWidth: 0 }}>
                <h2 style={h2Style}>Where people and Hives are</h2>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr><th style={th}>City</th><th style={th}>People</th><th style={th}>Waiting</th><th style={th}>Hives</th></tr></thead>
                  <tbody>
                    {dash.where.rows.map(r => (
                      <tr key={r.city}><td style={td}>{r.city}</td><td style={td}>{r.people}</td><td style={td}>{r.waiting}</td><td style={td}>{r.hives}</td></tr>
                    ))}
                    <tr><td style={td}>Online only</td><td style={td}>—</td><td style={td}>—</td><td style={td}>{dash.where.onlineHives}</td></tr>
                    <tr><td style={{ ...td, color: 'var(--th-muted)' }}>No city given</td><td style={td}>{dash.where.noCityGiven.people}</td><td style={td}>{dash.where.noCityGiven.waiting}</td><td style={td}>{dash.where.noCityGiven.hives}</td></tr>
                  </tbody>
                </table>
                {dash.where.insight && <p style={{ margin: 0, fontSize: 13, color: 'var(--th-muted)' }}>{dash.where.insight}</p>}
              </section>

              {/* Hives */}
              <section style={{ ...card, flex: '1 1 520px', minWidth: 0 }}>
                <h2 style={h2Style}>Hives</h2>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 14 }}>
                  {dash.hives.categories.map(c => {
                    const max = Math.max(1, ...dash.hives.categories.map(x => x.count));
                    return (
                      <div key={c.name} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span style={{ flex: '0 0 150px' }}>{c.name}</span>
                        <div style={{ flex: 1, height: 12, background: PAPER, borderRadius: 4 }}>
                          <div style={{ width: `${(c.count / max) * 100}%`, height: '100%', background: GOLD, borderRadius: 4 }} />
                        </div>
                        <span style={{ flex: '0 0 28px', textAlign: 'right' }}>{c.count}</span>
                      </div>
                    );
                  })}
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr><th style={th}>Newest Hives</th><th style={th}>City</th><th style={th}>Members</th><th style={th}>Created</th></tr></thead>
                  <tbody>
                    {dash.hives.newest.map(h => (
                      <tr key={h.name}><td style={td}>{h.name}</td><td style={td}>{h.city || '—'}</td><td style={td}>{h.members}</td><td style={td}>{fmtDate(h.createdAt)}</td></tr>
                    ))}
                  </tbody>
                </table>
                <p style={{ margin: 0, fontSize: 13, color: 'var(--th-muted)' }}>Starter (seed) Hives you made are counted separately: {dash.hives.starterCount} starter Hives, not included above.</p>
              </section>
            </div>

            {/* Health */}
            <section style={card}>
              <h2 style={h2Style}>Is it working?</h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
                {[
                  ['Sharing', dash.health.sharing, 'brought at least 1 friend'],
                  ['Activation', dash.health.activation, 'joined a Hive or messaged within 7 days of getting in'],
                  ['Came back', dash.health.cameBack, 'signed in again in their second week'],
                  ['Found their people', dash.health.foundPeople, 'said yes on the 7-day check-in'],
                ].map(([label, stat, sub]) => (
                  <div key={label} style={{ padding: 14, borderRadius: 12, background: 'var(--th-raised)', border: '1px solid var(--th-border)' }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--th-muted)' }}>{label}</div>
                    <div style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: 32, fontWeight: 700 }}>{stat ? `${stat.pct}%` : '—'}</div>
                    <div style={{ fontSize: 13, color: 'color-mix(in srgb, var(--th-text) 50%, var(--th-muted) 50%)' }}>{stat ? `${sub} (of ${stat.denom})` : 'Not enough data yet.'}</div>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </main>

      {drawerId && (
        <div role="dialog" aria-modal="true" aria-label="Person details" style={{ position: 'fixed', inset: 0, background: 'var(--th-overlay)', display: 'flex', justifyContent: 'flex-end', zIndex: 1000 }}
          onClick={() => setDrawerId(null)}>
          <div onClick={e => e.stopPropagation()} style={{ background: 'var(--th-card)', width: 440, maxWidth: '100%', height: '100%', overflowY: 'auto', padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <h2 style={{ margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: 26 }}>{drawer?.email ?? 'Loading…'}</h2>
              <button type="button" onClick={() => setDrawerId(null)} aria-label="Close"
                style={{ flex: '0 0 36px', height: 36, borderRadius: '50%', border: '1px solid var(--th-border)', background: 'var(--th-card)', cursor: 'pointer' }}>✕</button>
            </div>
            {!drawer ? <p>Loading…</p> : (
              <>
                <p style={{ margin: 0, fontSize: 14 }}>{drawer.emailVerified ? 'Verified' : 'Not verified'} · {drawer.city || 'No city'} · Joined {fmtDate(drawer.createdAt)}</p>
                {drawer.waitlist && (
                  <p style={{ margin: 0, fontSize: 14 }}>
                    {drawer.waitlist.status === 'waiting' ? `Waiting · #${drawer.waitlist.place}` : drawer.waitlist.letInAt ? `Let in ${fmtDate(drawer.waitlist.letInAt)} (${drawer.waitlist.letInReason})` : null}
                    {drawer.waitlist.invitedBy && <> · {drawer.waitlist.invitedBy}</>}
                  </p>
                )}
                <div>
                  <h3 style={{ fontSize: 15, margin: '0 0 6px' }}>Friends brought</h3>
                  {drawer.friendsBrought.length === 0 ? <p style={{ margin: 0, fontSize: 13, color: 'var(--th-muted)' }}>None yet.</p> :
                    drawer.friendsBrought.map((f, i) => <p key={i} style={{ margin: 0, fontSize: 14 }}>{f.name} — {f.status}</p>)}
                </div>
                <div>
                  <h3 style={{ fontSize: 15, margin: '0 0 6px' }}>Hives joined</h3>
                  {drawer.hives.length === 0 ? <p style={{ margin: 0, fontSize: 13, color: 'var(--th-muted)' }}>None yet.</p> :
                    drawer.hives.map(h => <p key={h.hiveId} style={{ margin: 0, fontSize: 14 }}>{h.name} — {h.role}, {fmtDate(h.joinedAt)}</p>)}
                </div>
                <div>
                  <h3 style={{ fontSize: 15, margin: '0 0 6px' }}>7-day check-in</h3>
                  {!drawer.checkin || !drawer.checkin.answer ? <p style={{ margin: 0, fontSize: 13, color: 'var(--th-muted)' }}>No answer yet.</p> : (
                    <p style={{ margin: 0, fontSize: 14 }}>{drawer.checkin.answer}{drawer.checkin.reasons?.length ? ` — ${drawer.checkin.reasons.join(', ')}` : ''}{drawer.checkin.note ? ` — "${drawer.checkin.note}"` : ''}</p>
                  )}
                </div>
                <div>
                  <h3 style={{ fontSize: 15, margin: '0 0 6px' }}>Last sign-ins</h3>
                  {drawer.signIns.length === 0 ? <p style={{ margin: 0, fontSize: 13, color: 'var(--th-muted)' }}>None recorded yet.</p> :
                    drawer.signIns.map((s, i) => <p key={i} style={{ margin: 0, fontSize: 13 }}>{new Date(s.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · {s.method}</p>)}
                  <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--th-muted)' }}>{drawer.activeDaysLast30} active day{drawer.activeDaysLast30 === 1 ? '' : 's'} in the last 30.</p>
                </div>
                <button type="button" onClick={() => markExcluded([drawer.userId], !drawer.excluded)}
                  style={{ font: 'inherit', fontSize: 14, fontWeight: 600, padding: '11px 16px', borderRadius: 10, border: '1px solid var(--th-input-border)', background: 'var(--th-card)', cursor: 'pointer', alignSelf: 'flex-start' }}>
                  {drawer.excluded ? 'Unmark' : 'Mark as test'}
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
