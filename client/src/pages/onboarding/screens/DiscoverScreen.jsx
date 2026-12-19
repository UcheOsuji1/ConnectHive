import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../../lib/api.js';
import {
  BookmarkIcon, CheckIcon, ChevronRight, GlobeIcon, HexIcon, PencilIcon, WidenIcon,
} from '../../../components/onboarding/icons.jsx';

const MAX_SAVED = 10;

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

// Screen 09 — real Hive picks with plain-language reasons, or the no-match
// fallback (wider area, online, related, a Hive draft, an alert). Nothing on
// this screen shows a score.
export default function DiscoverScreen({ ctx }) {
  const { fire, advance, headingRef } = ctx;
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [saved, setSaved] = useState([]);
  const [scoped, setScoped] = useState(null); // { scope, hives, loading }
  const [draft, setDraft] = useState(null);
  const [draftSaved, setDraftSaved] = useState(false);
  const [alertOn, setAlertOn] = useState(false);
  const alertPersisted = useRef(false);
  const [busy, setBusy] = useState(false);

  async function load() {
    setLoadError('');
    try {
      const d = await api.get('/api/app-onboarding/recommendations');
      setData(d);
      setSaved(d.savedHiveIds ?? []);
      setDraft(d.fallback?.draft ?? null);
      setDraftSaved(Boolean(d.draftSaved));
      alertPersisted.current = Boolean(d.alertOptIn);
      setAlertOn(Boolean(d.alertOptIn) || d.mode === 'none');
      if (d.mode === 'none') fire('no_exact_match_found', { count: 0, mode: d.mode });
      else fire('hive_recommendations_viewed', { count: d.hives.length, mode: d.mode });
      if (d.mode === 'none' && d.fallback?.draft && !d.draftSaved) fire('hive_draft_generated');
    } catch (err) {
      setLoadError('We couldn’t load Hives for you just now.');
      fire('onboarding_error', { code: err?.status ?? 'network' });
    }
  }

  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  async function toggleSave(hive) {
    const isSaved = saved.includes(hive.id);
    if (!isSaved && saved.length >= MAX_SAVED) return;
    const next = isSaved ? saved.filter(id => id !== hive.id) : [...saved, hive.id];
    const prev = saved;
    setSaved(next);
    try {
      await api.put('/api/app-onboarding/saved-hives', { hiveIds: next });
      if (!isSaved) fire('recommended_hive_saved', { hive_id: hive.id });
    } catch {
      setSaved(prev);
    }
  }

  async function openScope(scope) {
    setScoped({ scope, hives: [], loading: true });
    try {
      const d = await api.get(`/api/app-onboarding/recommendations?scope=${scope}`);
      setScoped({ scope, hives: d.hives, loading: false });
      fire('hive_recommendations_viewed', { count: d.hives.length, mode: d.mode });
    } catch {
      setScoped(null);
    }
  }

  async function saveDraft() {
    if (!draft) return false;
    try {
      const d = await api.post('/api/app-onboarding/draft', draft);
      setDraft(d.draft);
      setDraftSaved(true);
      fire('hive_draft_saved');
      return true;
    } catch {
      return false;
    }
  }

  async function editDraft() {
    if (await saveDraft()) navigate('/create-hive?fromDraft=onboarding');
  }

  async function setAlert(on) {
    setAlertOn(on);
    try {
      await api.put('/api/app-onboarding/alerts', { on });
      alertPersisted.current = on;
      if (on) fire('community_alert_opted_in');
    } catch {
      setAlertOn(!on);
    }
  }

  async function handleContinue() {
    setBusy(true);
    // The switch defaults on in "none" mode; commit that default here.
    const showsAlert = data && data.mode !== 'matches';
    if (showsAlert && alertOn && !alertPersisted.current) await setAlert(true);
    fire('screen_completed');
    await advance();
    setBusy(false);
  }

  const hives = data?.hives ?? [];
  const fb = data?.fallback ?? {};
  const mode = data?.mode;
  const savedCount = saved.length;

  const cardsOf = list => (
    <div className="onb-disc-grid">
      {list.map(h => (
        <HiveCard key={h.id} hive={h} saved={saved.includes(h.id)} canSave={saved.includes(h.id) || savedCount < MAX_SAVED}
          onToggle={() => toggleSave(h)} onOpen={() => fire('recommended_hive_clicked', { hive_id: h.id })} />
      ))}
    </div>
  );

  const fallbackRows = (
    <div className="onb-disc-rows">
      {fb.widen && (
        <FallbackRow icon={<WidenIcon />} title="Widen your area"
          sub={`${plural(fb.widen.count, 'Hive')} across ${fb.widen.areaNames}`} onClick={() => openScope('widen')} />
      )}
      {fb.online && (
        <FallbackRow icon={<GlobeIcon />} title="Meet online"
          sub={`${plural(fb.online.count, 'online Hive')} for what you picked`} onClick={() => openScope('online')} />
      )}
      {fb.related && (
        <FallbackRow icon={<HexIcon />} title="Related communities"
          sub={`${plural(fb.related.count, `${fb.related.label} Hive`)} near you`}
          href={`/find-your-hive?cat=${encodeURIComponent(fb.related.categoryKey)}`} />
      )}
    </div>
  );

  const scopedBlock = scoped && (
    <section className="onb-disc-scoped" aria-live="polite">
      <div className="onb-disc-scoped-head">
        <p className="onb-disc-section-title">
          {scoped.scope === 'online' ? 'Online Hives' : `Across ${fb.widen?.areaNames ?? 'the launch area'}`}
        </p>
        <button type="button" className="onb-text-link" onClick={() => setScoped(null)}>Other options</button>
      </div>
      {scoped.loading ? <p className="onb-disc-line">Loading…</p> : cardsOf(scoped.hives)}
    </section>
  );

  const alertRow = mode && mode !== 'matches' && (
    <label className="onb-disc-alert">
      <input type="checkbox" role="switch" className="onb-switch-input" checked={alertOn}
        onChange={e => setAlert(e.target.checked)} />
      <span className="onb-switch" aria-hidden="true"><span className="onb-switch-knob" /></span>
      <span className="onb-disc-alert-text">Tell me when a matching Hive opens near me</span>
    </label>
  );

  return (
    <div className="onb-content onb-content-desktop-split onb-disc-content">
      <div className="onb-screen onb-disc-screen">
        {!data && !loadError && <p className="onb-disc-line" role="status">Finding Hives for you…</p>}
        {loadError && (
          <div className="onb-disc-error" role="alert">
            <p className="onb-disc-line">{loadError}</p>
            <button type="button" className="onb-secondary-btn" onClick={load}>Try again</button>
          </div>
        )}

        {data && mode !== 'none' && (
          <>
            <p className="onb-eyebrow">{plural(hives.length, 'Hive')} fit you</p>
            <h1 ref={headingRef} tabIndex={-1} className="onb-h1 onb-disc-h1" style={{ outline: 'none' }}>Your people. Your possibilities.</h1>
            <p className="onb-disc-line">Save any you like. They’ll be waiting on your homepage, and you can request to join there.</p>
            {cardsOf(hives)}
            <a className="onb-text-link onb-disc-more" href="/find-your-hive">See more Hives</a>
            {mode === 'partial' && (fb.widen || fb.online || fb.related || scoped) && (
              <section className="onb-disc-more-options">
                <p className="onb-disc-section-title">Want more options?</p>
                {scoped ? scopedBlock : fallbackRows}
              </section>
            )}
            {alertRow}
          </>
        )}

        {data && mode === 'none' && (
          <>
            <p className="onb-eyebrow">No exact match yet</p>
            <h1 ref={headingRef} tabIndex={-1} className="onb-h1 onb-disc-h1 onb-disc-h1-none" style={{ outline: 'none' }}>
              Your Hive might not exist yet. Here’s what’s close.
            </h1>
            <p className="onb-disc-line">
              {data.areaShort && !data.onlineOnly
                ? `TrueHive is new in ${data.areaShort}, so some Hives are still forming.`
                : 'TrueHive is new, so some Hives are still forming.'}
            </p>
            <div className="onb-disc-fallback">
              {scoped ? scopedBlock : fallbackRows}
              {draft && (
                <DraftCard draft={draft} saved={draftSaved} freeLimit={data.freeHiveLimit}
                  onRename={name => { setDraft(d => ({ ...d, name })); setDraftSaved(false); }}
                  onEdit={editDraft} onSave={saveDraft} />
              )}
            </div>
            {alertRow}
          </>
        )}
      </div>
      <div className="onb-sticky-actions">
        <button type="button" className="onb-primary-btn" onClick={handleContinue} disabled={busy || (!data && !loadError)}>
          {savedCount > 0 ? `Continue · ${savedCount} saved` : 'Continue'}
        </button>
      </div>
    </div>
  );
}

function HiveCard({ hive, saved, canSave, onToggle, onOpen }) {
  const meta = [hive.location_type === 'online' ? 'Online' : hive.location, plural(hive.member_count, 'member')]
    .filter(Boolean).join(' · ');
  const roles = hive.collab?.openRoles ?? [];
  return (
    <article className="onb-disc-card">
      <div className="onb-disc-card-head">
        {hive.logo_url
          ? <img className="onb-disc-logo" src={hive.logo_url} alt="" width="40" height="40" />
          : <svg className="onb-disc-logo-hex" width="40" height="40" viewBox="0 0 40 40" aria-hidden="true"><path d="M20 2l16 9v18l-16 9-16-9V11z" /></svg>}
        <div className="onb-disc-card-title">
          <p className="onb-disc-cat">{hive.category}</p>
          <a className="onb-disc-name" href={`/hive/${hive.id}`} target="_blank" rel="noopener noreferrer" onClick={onOpen}>{hive.name}</a>
          <p className="onb-disc-meta">{meta}</p>
        </div>
        <button type="button" className={`onb-disc-save${saved ? ' is-saved' : ''}`} aria-pressed={saved}
          aria-label={`Save ${hive.name}`} onClick={onToggle} disabled={!canSave}>
          <BookmarkIcon filled={saved} />
        </button>
      </div>
      {hive.reasons.length > 0 && (
        <ul className="onb-disc-reasons">
          {hive.reasons.map(r => <li key={r}><span className="onb-disc-check"><CheckIcon /></span>{r}</li>)}
        </ul>
      )}
      {roles.length > 0 && <p className="onb-disc-roles">Looking for: {roles.join(', ')}</p>}
    </article>
  );
}

function FallbackRow({ icon, title, sub, onClick, href }) {
  const inner = (
    <>
      <span className="onb-disc-row-icon">{icon}</span>
      <span className="onb-disc-row-text">
        <span className="onb-disc-row-title">{title}</span>
        <span className="onb-disc-row-sub">{sub}</span>
      </span>
      <span className="onb-disc-row-chev"><ChevronRight /></span>
    </>
  );
  return href
    ? <a className="onb-disc-row" href={href} target="_blank" rel="noopener noreferrer">{inner}</a>
    : <button type="button" className="onb-disc-row" onClick={onClick}>{inner}</button>;
}

function DraftCard({ draft, saved, freeLimit, onRename, onEdit, onSave }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(draft.name);
  useEffect(() => { setValue(draft.name); }, [draft.name]);

  function commit() {
    const v = value.trim().replace(/\s+/g, ' ').slice(0, 60);
    if (v && v !== draft.name) onRename(v);
    else setValue(draft.name);
    setEditing(false);
  }

  return (
    <section className="onb-disc-draft" aria-labelledby="onb-draft-name">
      <p className="onb-eyebrow onb-disc-draft-eyebrow">Or start your own · draft</p>
      {editing ? (
        <input className="onb-input onb-disc-draft-input" value={value} maxLength={60} autoFocus
          aria-label="Hive name" onChange={e => setValue(e.target.value)} onBlur={commit}
          onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { setValue(draft.name); setEditing(false); } }} />
      ) : (
        <div className="onb-disc-draft-name-row">
          <p className="onb-disc-draft-name" id="onb-draft-name">{draft.name}</p>
          <button type="button" className="onb-disc-pencil" aria-label="Rename draft" onClick={() => setEditing(true)}><PencilIcon /></button>
        </div>
      )}
      <p className="onb-disc-draft-desc">{draft.description}</p>
      <div className="onb-disc-draft-actions">
        <button type="button" className="onb-primary-btn onb-disc-draft-btn" onClick={onEdit}>Edit draft</button>
        <button type="button" className="onb-secondary-btn onb-disc-draft-btn" onClick={onSave} disabled={saved}>
          {saved ? 'Saved' : 'Save for later'}
        </button>
      </div>
      {freeLimit != null && (
        <p className="onb-disc-draft-note">Free includes {freeLimit} active Hive{freeLimit === 1 ? '' : 's'}.</p>
      )}
    </section>
  );
}
