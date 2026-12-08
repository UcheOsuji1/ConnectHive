import { useState, useEffect, useCallback } from 'react';
import { api } from '../lib/api.js';
import posthog, { isPostHogEnabled } from '../lib/posthog';
import NotFoundPage from './NotFoundPage.jsx';
import AdminHeader from '../components/AdminHeader.jsx';
import { GROUP_OPTIONS, MEET_OPTIONS, groupShortLabel, meetLabel } from '../lib/waitlistOptions.js';
import { getCachedMetros } from '../lib/geo.js';

const INK = 'var(--th-text)';
const GOLD = 'var(--th-gold-fill)';
const PAPER = 'var(--th-bg)';

const WANTS_FILTER_OPTIONS = [{ key: '', label: 'Any group type' }, ...GROUP_OPTIONS];
const MEET_FILTER_OPTIONS = [{ key: '', label: 'Any' }, ...MEET_OPTIONS];

// Prompt 95 — early access regions.
const REGION_FILTER_OPTIONS = [
  { key: 'open', label: 'Open areas' },
  { key: 'california', label: 'California' },
  { key: 'elsewhere', label: 'Elsewhere' },
  { key: 'unknown', label: 'No location' },
  { key: 'all', label: 'All' },
];
const REGION_LABELS = { open: 'Open', california: 'California', elsewhere: 'Elsewhere', unknown: 'No location' };
const REGION_PILL_COLORS = {
  open: { bg: 'var(--th-success-bg)', color: 'var(--th-success-text)' }, california: { bg: 'var(--th-chip-bg)', color: 'var(--th-gold)' },
  elsewhere: { bg: 'var(--th-raised)', color: 'var(--th-muted)' }, unknown: { bg: 'var(--th-raised)', color: 'var(--th-muted)' },
};

const th = { padding: '12px 14px', textAlign: 'left', fontSize: 12, fontWeight: 700, letterSpacing: '0.06em', color: 'var(--th-muted)', background: 'var(--th-raised)', borderBottom: '1px solid var(--th-border)', whiteSpace: 'nowrap' };
const td = { padding: '12px 14px', borderBottom: '1px solid var(--th-border)', whiteSpace: 'nowrap' };
const srOnly = { position: 'absolute', left: -9999, top: 'auto', width: 1, height: 1, overflow: 'hidden' };
const fieldLabel = { fontSize: 13, fontWeight: 600, color: INK };

export default function AdminWaitlistPage() {
  const [allowed, setAllowed] = useState(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);

  const [region, setRegion] = useState('open');
  const [city, setCity] = useState('');
  const [wants, setWants] = useState('');
  const [meet, setMeet] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [batchSize, setBatchSize] = useState(25);
  const [allMetros, setAllMetros] = useState([]);
  const [areaQuery, setAreaQuery] = useState('');

  useEffect(() => { getCachedMetros().then(setAllMetros).catch(() => {}); }, []);

  const load = useCallback(() => {
    const params = new URLSearchParams();
    params.set('region', region);
    if (city) params.set('city', city);
    if (wants) params.set('wants', wants);
    if (meet) params.set('meet', meet);
    if (q) params.set('q', q);
    params.set('page', page);
    api.get(`/api/admin/waitlist?${params.toString()}`)
      .then(d => { setAllowed(true); setData(d); setBatchSize(d.settings.nextGroupSize ?? 25); })
      .catch(e => {
        if (e.status === 404) setAllowed(false);
        else setError(e.data?.error ?? 'Could not load the waitlist.');
      });
  }, [region, city, wants, meet, q, page]);

  useEffect(() => { load(); }, [load]);

  if (allowed === false) return <NotFoundPage />;

  const filters = { region, city: city || undefined, wants: wants || undefined, meet: meet || undefined };
  const openMetroKeys = new Set((data?.openAreas ?? []).map(a => a.metroKey));
  const areaResults = areaQuery.trim()
    ? allMetros.filter(m => !openMetroKeys.has(m.metro_key) && m.name.toLowerCase().includes(areaQuery.trim().toLowerCase())).slice(0, 8)
    : [];

  const addOpenArea = async (metroKey) => {
    const metro = allMetros.find(m => m.metro_key === metroKey);
    const result = await api.put('/api/admin/waitlist/open-metros', { metroKeys: [...openMetroKeys, metroKey] });
    setAreaQuery('');
    window.alert(`${metro?.name ?? 'That area'} opens now. ${result.movedIn} people waiting there will move into the open line. They won't get an email yet.`);
    load();
  };
  const removeOpenArea = async (metroKey) => {
    const remaining = [...openMetroKeys].filter(k => k !== metroKey);
    if (!remaining.length) { window.alert('At least one open area is required.'); return; }
    await api.put('/api/admin/waitlist/open-metros', { metroKeys: remaining });
    load();
  };

  const toggleWaitlist = async (next) => {
    const msg = next
      ? "New sign-ups will wait in line until you let them in. People already using TrueHive aren't affected."
      : `New sign-ups will go straight in. The ${data?.counts.waiting ?? 0} people already in line stay there until you let them in.`;
    if (!window.confirm(msg)) return;
    await api.put('/api/admin/waitlist/settings', { waitlistEnabled: next });
    load();
  };

  const saveGroupSize = async () => {
    await api.put('/api/admin/waitlist/settings', { nextGroupSize: batchSize || null });
    load();
  };

  const letInNext = async () => {
    const regionLabel = REGION_FILTER_OPTIONS.find(o => o.key === region)?.label ?? region;
    if (!window.confirm(`Let in ${batchSize} people from the top of the ${regionLabel} line using these filters? They'll each get the You're in email.`)) return;
    const result = await api.post('/api/admin/waitlist/let-in-next', { n: batchSize, filters });
    if (isPostHogEnabled) posthog.capture('admin_waitlist_let_in', { count: result.letIn });
    setToast(`Let in ${result.letIn}. Skipped ${result.skippedUnverified} unverified.`);
    setTimeout(() => setToast(null), 4000);
    load();
  };

  const letInOne = async (row) => {
    if (row.emailVerified === false) return;
    await api.post(`/api/admin/waitlist/${row.userId}/let-in`);
    if (isPostHogEnabled) posthog.capture('admin_waitlist_let_in', { count: 1 });
    load();
  };

  return (
    <div style={{ minHeight: '100vh', background: PAPER, fontFamily: "'DM Sans', sans-serif", color: INK }}>
      <AdminHeader active="waitlist" />

      <main style={{ maxWidth: 1280, margin: '0 auto', padding: '36px 24px 56px', display: 'flex', flexDirection: 'column', gap: 24 }}>
        {error && <div style={{ color: 'var(--th-danger)' }}>{error}</div>}
        {toast && <div style={{ background: INK, color: PAPER, padding: '10px 16px', borderRadius: 10, fontSize: 14 }}>{toast}</div>}

        {data && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' }}>
              <div>
                <h1 style={{ margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: 40, fontWeight: 700 }}>Waitlist</h1>
                <p style={{ margin: '4px 0 0', fontSize: 15, color: 'color-mix(in srgb, var(--th-text) 50%, var(--th-muted) 50%)' }}>
                  {data.counts.waiting.toLocaleString()} waiting · {data.counts.letIn.toLocaleString()} let in · {data.counts.joinedThisWeek.toLocaleString()} joined this week
                </p>
                <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--th-muted)' }}>
                  {data.counts.byRegion.open.toLocaleString()} open · {data.counts.byRegion.california.toLocaleString()} California · {data.counts.byRegion.elsewhere.toLocaleString()} elsewhere · {data.counts.byRegion.unknown.toLocaleString()} no location
                </p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: 'var(--th-card)', border: '1px solid var(--th-border)', borderRadius: 999, padding: '8px 8px 8px 16px' }}>
                <span id="wl-toggle-label" style={{ fontSize: 14, fontWeight: 600 }}>New sign-ups go to the waitlist</span>
                <button type="button" role="switch" aria-checked={data.settings.waitlistEnabled} aria-labelledby="wl-toggle-label"
                  onClick={() => toggleWaitlist(!data.settings.waitlistEnabled)}
                  style={{ width: 48, height: 28, borderRadius: 999, border: 'none', background: data.settings.waitlistEnabled ? GOLD : 'var(--th-input-border)', position: 'relative', cursor: 'pointer' }}>
                  <span style={{ position: 'absolute', top: 3, width: 22, height: 22, borderRadius: '50%', background: 'var(--th-card)', left: data.settings.waitlistEnabled ? 23 : 3, transition: 'left .15s' }} />
                </button>
              </div>
            </div>

            <section style={{ background: 'var(--th-card)', border: '1px solid var(--th-border)', borderRadius: 18, padding: 24, display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ maxWidth: 560 }}>
                <h2 style={{ margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: 24, fontWeight: 700 }}>Let in the next group</h2>
                <p style={{ margin: 0, fontSize: 14, color: 'color-mix(in srgb, var(--th-text) 50%, var(--th-muted) 50%)' }}>
                  Takes people from the top of the line (Priority first), using the filters below. Each gets the "You're in" email.
                  The number you set is the "spots in the next group" everyone in line sees.
                </p>
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label htmlFor="wl-batch" style={fieldLabel}>How many</label>
                  <input id="wl-batch" type="number" min="1" value={batchSize} onChange={e => setBatchSize(parseInt(e.target.value, 10) || 1)}
                    style={{ width: 96, font: 'inherit', fontSize: 16, padding: 12, border: '1px solid var(--th-input-border)', borderRadius: 12, background: 'var(--th-raised)' }} />
                </div>
                <button type="button" onClick={saveGroupSize} style={{ font: 'inherit', fontWeight: 600, fontSize: 14, padding: '13px 16px', borderRadius: 12, border: '1px solid var(--th-input-border)', background: 'var(--th-card)', cursor: 'pointer' }}>Save as next group size</button>
                <button type="button" onClick={letInNext} disabled={data.counts.waiting === 0}
                  title={data.counts.waiting === 0 ? 'Nobody is waiting right now.' : undefined}
                  style={{ font: 'inherit', fontWeight: 700, fontSize: 14, padding: '13px 20px', borderRadius: 12, border: 'none', background: data.counts.waiting === 0 ? 'var(--th-input-border)' : `linear-gradient(135deg,#e8c84a,#c49a28)` /* dm-fixed: approved brand gold gradient button */, color: INK, cursor: data.counts.waiting === 0 ? 'not-allowed' : 'pointer' }}>Let in {batchSize} people</button>
              </div>
              {data.counts.waiting === 0 && (
                <p style={{ margin: 0, fontSize: 13, color: 'var(--th-muted)', width: '100%' }}>Nobody is waiting right now.</p>
              )}
            </section>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20 }}>
              <section style={{ flex: '1 1 320px', background: 'var(--th-card)', border: '1px solid var(--th-border)', borderRadius: 18, padding: 24, display: 'flex', flexDirection: 'column', gap: 14 }}>
                <h2 style={{ margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: 22, fontWeight: 700 }}>Open areas</h2>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {(data.openAreas ?? []).map(a => (
                    <span key={a.metroKey} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, padding: '6px 6px 6px 14px', borderRadius: 999, background: 'var(--th-success-bg)', color: 'var(--th-success-text)' }}>
                      {a.name}
                      <button type="button" onClick={() => removeOpenArea(a.metroKey)} aria-label={`Remove ${a.name}`}
                        style={{ width: 22, height: 22, borderRadius: '50%', border: 'none', background: 'rgba(0,0,0,.08)', color: 'var(--th-success-text)', cursor: 'pointer', fontSize: 13, lineHeight: 1 }}>×</button>
                    </span>
                  ))}
                </div>
                <div style={{ position: 'relative' }}>
                  <label htmlFor="wl-area-add" style={fieldLabel}>Add area</label>
                  <input id="wl-area-add" placeholder="Search metro areas…" value={areaQuery} onChange={e => setAreaQuery(e.target.value)}
                    style={{ font: 'inherit', fontSize: 14, padding: '10px 12px', border: '1px solid var(--th-input-border)', borderRadius: 10, width: '100%', boxSizing: 'border-box', marginTop: 6 }} />
                  {areaResults.length > 0 && (
                    <div style={{ position: 'absolute', zIndex: 5, top: '100%', left: 0, right: 0, background: 'var(--th-card)', border: '1px solid var(--th-border)', borderRadius: 10, marginTop: 4, overflow: 'hidden' }}>
                      {areaResults.map(m => (
                        <button key={m.metro_key} type="button" onClick={() => addOpenArea(m.metro_key)}
                          style={{ display: 'block', width: '100%', textAlign: 'left', font: 'inherit', fontSize: 14, padding: '10px 14px', border: 'none', background: 'var(--th-card)', cursor: 'pointer' }}>
                          {m.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </section>

              <section style={{ flex: '1 1 320px', background: 'var(--th-card)', border: '1px solid var(--th-border)', borderRadius: 18, padding: 24, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <h2 style={{ margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: 22, fontWeight: 700 }}>Where people are waiting</h2>
                {(data.topAreas ?? []).length === 0 ? (
                  <p style={{ margin: 0, fontSize: 14, color: 'color-mix(in srgb, var(--th-text) 50%, var(--th-muted) 50%)' }}>Nobody outside the open area yet.</p>
                ) : (
                  <ol style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {data.topAreas.map(a => (
                      <li key={`${a.metroKey ?? a.stateCode}-${a.areaName}`} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--th-border)', fontSize: 14 }}>
                        <span>{a.areaName}</span>
                        <strong>{a.count}</strong>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <label htmlFor="wl-region-filter" style={fieldLabel}>Region</label>
                <select id="wl-region-filter" value={region} onChange={e => { setRegion(e.target.value); setPage(1); }}
                  style={{ font: 'inherit', fontSize: 14, padding: '10px 12px', border: '1px solid var(--th-input-border)', borderRadius: 10, minWidth: 150 }}>
                  {REGION_FILTER_OPTIONS.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
                </select>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <label htmlFor="wl-city-filter" style={fieldLabel}>City</label>
                <input id="wl-city-filter" placeholder="City" value={city} onChange={e => { setCity(e.target.value); setPage(1); }}
                  style={{ font: 'inherit', fontSize: 14, padding: '10px 12px', border: '1px solid var(--th-input-border)', borderRadius: 10, minWidth: 160 }} />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <label htmlFor="wl-wants-filter" style={fieldLabel}>Wants</label>
                <select id="wl-wants-filter" value={wants} onChange={e => { setWants(e.target.value); setPage(1); }}
                  style={{ font: 'inherit', fontSize: 14, padding: '10px 12px', border: '1px solid var(--th-input-border)', borderRadius: 10, minWidth: 200 }}>
                  {WANTS_FILTER_OPTIONS.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
                </select>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <label htmlFor="wl-meet-filter" style={fieldLabel}>Meets</label>
                <select id="wl-meet-filter" value={meet} onChange={e => { setMeet(e.target.value); setPage(1); }}
                  style={{ font: 'inherit', fontSize: 14, padding: '10px 12px', border: '1px solid var(--th-input-border)', borderRadius: 10, minWidth: 140 }}>
                  {MEET_FILTER_OPTIONS.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
                </select>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: '1 1 220px' }}>
                <label htmlFor="wl-q-filter" style={fieldLabel}>Search</label>
                <input id="wl-q-filter" placeholder="Name or email" value={q} onChange={e => { setQ(e.target.value); setPage(1); }}
                  style={{ font: 'inherit', fontSize: 14, padding: '10px 12px', border: '1px solid var(--th-input-border)', borderRadius: 10 }} />
              </div>
              <span style={{ fontSize: 14, color: 'color-mix(in srgb, var(--th-text) 50%, var(--th-muted) 50%)', paddingBottom: 10 }}>{data.matchCount} match</span>
            </div>

            <div style={{ background: 'var(--th-card)', border: '1px solid var(--th-border)', borderRadius: 18, overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
                <thead>
                  <tr>
                    <th style={th}>Line</th><th style={th}>Name</th><th style={th}>Region</th><th style={th}>City</th><th style={th}>Wants</th>
                    <th style={th}>Meets</th><th style={th}>Friends joined</th><th style={th}>Signed up</th>
                    <th style={th}><span style={srOnly}>Action</span></th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.length === 0 && (
                    <tr><td colSpan={9} style={{ ...td, textAlign: 'center', color: 'var(--th-muted)' }}>
                      {(city || wants || meet || q) ? 'Nobody matches these filters.' : 'Nobody in line yet.'}
                    </td></tr>
                  )}
                  {data.rows.map(r => (
                    <tr key={r.userId}>
                      <td style={td}><strong>{r.place ?? '—'}</strong></td>
                      <td style={td}>{r.name}{r.priority && (
                        <span style={{ marginLeft: 6, fontSize: 11, fontWeight: 700, background: 'var(--th-chip-bg)', border: '1px solid color-mix(in srgb, var(--th-chip-bg) 72%, var(--th-highlight) 28%)', color: 'var(--th-gold)', padding: '3px 8px', borderRadius: 999 }}>Priority</span>
                      )}</td>
                      <td style={td}>
                        <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 999, background: REGION_PILL_COLORS[r.region]?.bg, color: REGION_PILL_COLORS[r.region]?.color }}>{REGION_LABELS[r.region] ?? r.region}</span>
                        {r.areaName && <span style={{ marginLeft: 6, color: 'var(--th-muted)' }}>{r.areaName}</span>}
                      </td>
                      <td style={td}>{r.city || '—'}</td>
                      <td style={td}>{(r.wants || []).map(groupShortLabel).join(', ') || '—'}</td>
                      <td style={td}>{r.meetPref ? meetLabel(r.meetPref) : '—'}</td>
                      <td style={td}>{r.credits}</td>
                      <td style={td}>{new Date(r.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</td>
                      <td style={td}>
                        <button type="button" disabled={!r.emailVerified} onClick={() => letInOne(r)}
                          title={!r.emailVerified ? 'Not verified' : undefined}
                          style={{ font: 'inherit', fontSize: 13, fontWeight: 600, padding: '8px 14px', borderRadius: 8, border: `1px solid ${r.emailVerified ? GOLD : 'var(--th-input-border)'}`, background: 'var(--th-card)', color: r.emailVerified ? INK : 'color-mix(in srgb, var(--th-muted) 48%, var(--th-border) 52%)', cursor: r.emailVerified ? 'pointer' : 'not-allowed' }}>
                          {r.emailVerified ? 'Let in' : 'Not verified'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ display: 'flex', justifyContent: 'center', gap: 10 }}>
              <button type="button" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>← Prev</button>
              <span style={{ fontSize: 14, alignSelf: 'center' }}>Page {page}</span>
              <button type="button" disabled={data.rows.length < 50} onClick={() => setPage(p => p + 1)}>Next →</button>
            </div>

            <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <h2 style={{ margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: 22, fontWeight: 700 }}>Recently let in</h2>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                {data.recent.length === 0 && <span style={{ fontSize: 14, color: 'color-mix(in srgb, var(--th-text) 50%, var(--th-muted) 50%)' }}>Nobody yet.</span>}
                {data.recent.map(r => (
                  <span key={r.userId} style={{ background: 'var(--th-card)', border: '1px solid var(--th-border)', borderRadius: 12, padding: '10px 14px', fontSize: 14 }}>
                    {r.name} · <span style={{ color: 'var(--th-muted)' }}>{r.reasonText}</span>
                  </span>
                ))}
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
