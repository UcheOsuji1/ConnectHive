import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { trackOnboarding } from '../../lib/onboardingEvents.js';
import { identityName, secondaryParts } from '../../pages/onboarding/identity.js';
import Universe from './Universe.jsx';
import UpgradeSheet from '../billing/UpgradeSheet.jsx';
import { CheckIcon } from './icons.jsx';
import '../../styles/app-onboarding.css';

// Prompt 111 §9.2 — "Your TrueHive" at the top of the homepage. Everything
// in it comes from GET /api/app-onboarding/home, which computes the
// checklist from real data (photo, bio, skills, requests, memberships,
// posts), so an item is only ever ticked because the thing exists.

const PICKS_ID = 'your-truehive-picks';

function storageGet(key) {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; }
}
function storageSet(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
}

function SavedHiveCard({ hive, onState }) {
  const [state, setState] = useState(hive.joinState);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [limitSheet, setLimitSheet] = useState(false);

  async function join() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await api.post(`/api/hives/${hive.id}/request`, {});
      const next = result.joined ? 'member' : 'requested';
      setState(next);
      onState(hive.id, next);
    } catch (err) {
      if (err.data?.code === 'plan_limit_joins') setLimitSheet(true);
      else setError(err.data?.error ?? 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  const meta = [hive.category, hive.location_type === 'online' ? 'Online' : hive.location].filter(Boolean).join(' · ');
  return (
    <div className="onb-home-hive">
      <Link className="onb-home-hive-name" to={`/hive/${hive.id}`}>{hive.name}</Link>
      {meta && <p className="onb-home-hive-meta">{meta}</p>}
      {state === 'member' ? (
        <span className="onb-home-hive-state">Member</span>
      ) : state === 'requested' ? (
        <span className="onb-home-hive-state">Requested</span>
      ) : (
        <button type="button" className="onb-home-hive-btn" onClick={join} disabled={busy}>
          {busy ? 'Sending…' : 'Request to join'}
        </button>
      )}
      {error && <p className="onb-home-hive-error" role="alert">{error}</p>}
      {limitSheet && (
        <UpgradeSheet variant="join" hiveName={hive.name} onClose={() => setLimitSheet(false)}
          onContinueJoin={() => { setLimitSheet(false); join(); }} />
      )}
    </div>
  );
}

function ChecklistItem({ item, onCompose, hasPicks }) {
  if (item.done) {
    return (
      <li className="onb-home-item onb-home-item-done">
        <span className="onb-home-tick" aria-hidden="true"><CheckIcon size={11} /></span>
        <span>{item.label}</span>
        <span className="sr-only"> (done)</span>
      </li>
    );
  }
  let control;
  if (item.link === 'compose') {
    control = <button type="button" className="onb-home-item-link" onClick={onCompose}>{item.label}</button>;
  } else if (item.link.startsWith('#')) {
    control = hasPicks
      ? <button type="button" className="onb-home-item-link"
          onClick={() => document.getElementById(PICKS_ID)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>{item.label}</button>
      : <Link className="onb-home-item-link" to="/find-your-hive">{item.label}</Link>;
  } else {
    control = <Link className="onb-home-item-link" to={item.link}>{item.label}</Link>;
  }
  return (
    <li className="onb-home-item">
      <span className="onb-home-ring" aria-hidden="true" />
      {control}
    </li>
  );
}

export default function HomeOnboardingModule({ onCompose, onShowChange }) {
  const [searchParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [risen] = useState(() => searchParams.get('welcome') === '1');
  const fired = useRef(false);

  useEffect(() => {
    let cancelled = false;
    api.get('/api/app-onboarding/home')
      .then(d => { if (!cancelled) setData(d); })
      .catch(() => { if (!cancelled) setData({ show: false }); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => { onShowChange?.(Boolean(data?.show)); }, [data?.show]); // eslint-disable-line react-hooks/exhaustive-deps

  // Events: viewed on every load; tutorial_started the first time this
  // journey's module is shown; tutorial_step_completed for each item that
  // was undone on the previous load and is done now.
  useEffect(() => {
    if (!data?.show || fired.current) return;
    fired.current = true;
    const base = { journey_id: data.journey.journeyId, screen_id: 'home', elapsed_ms: 0, step_index: null,
      ...(data.journey.isPreview ? { is_preview: true } : {}) };
    trackOnboarding('personalized_homepage_viewed', base);
    const startedKey = `th_onb_home_started:${data.journey.journeyId}`;
    if (!storageGet(startedKey)) {
      storageSet(startedKey, true);
      trackOnboarding('tutorial_started', base);
    }
    const doneKey = `th_onb_home_done:${data.journey.journeyId}`;
    const before = storageGet(doneKey);
    const now = data.checklist.filter(i => i.done).map(i => i.key);
    if (Array.isArray(before)) {
      for (const key of now) if (!before.includes(key)) trackOnboarding('tutorial_step_completed', { ...base, step: key });
    }
    storageSet(doneKey, now);
  }, [data]);

  if (!data?.show) return null;

  async function dismiss() {
    setData({ show: false });
    try { await api.post('/api/app-onboarding/home/dismiss', {}); } catch { /* hidden locally either way */ }
  }

  function onHiveState(id, joinState) {
    setData(d => ({ ...d, savedHives: d.savedHives.map(h => (h.id === id ? { ...h, joinState } : h)) }));
  }

  const { journey, identity, purposes, savedHives, draft, checklist, tip } = data;
  const lit = purposes.filter(p => p !== 'explore');
  const rise = risen ? ' onb-home-rise' : '';

  if (journey.status === 'active') {
    return (
      <section className={`th-panel onb-home onb-home-active${rise}`} aria-labelledby="onb-home-title">
        <Universe lit={lit} size="mini" soft={!lit.length} />
        <div className="onb-home-active-text">
          <h2 id="onb-home-title" className="onb-home-eyebrow">Your TrueHive</h2>
          <p className="onb-home-active-line">Finish your welcome · about {journey.minutesLeft} min left</p>
        </div>
        <Link className="onb-home-continue" to="/onboarding">Continue</Link>
      </section>
    );
  }

  const done = checklist.filter(i => i.done).length;
  const second = secondaryParts(identity?.secondary);
  return (
    <section className={`th-panel onb-home${rise}`} aria-labelledby="onb-home-title">
      <div className="onb-home-head">
        <h2 id="onb-home-title" className="onb-home-eyebrow">Your TrueHive</h2>
        <button type="button" className="onb-home-dismiss" onClick={dismiss}>Dismiss</button>
      </div>
      <div className="onb-home-grid">
        <div className="onb-home-identity">
          <Universe lit={lit} size="mini" soft={!lit.length} />
          {identity?.primary && (
            <div>
              <p className="onb-home-name">{identityName(identity.primary)}</p>
              {second && <p className="onb-home-second">with {second.article} {second.name} side</p>}
            </div>
          )}
        </div>
        <div className="onb-home-checklist">
          <p className="onb-home-progress-label">Getting started · {done} of {checklist.length}</p>
          <div className="onb-home-bar" role="progressbar" aria-valuemin={0} aria-valuemax={checklist.length} aria-valuenow={done}
            aria-label="Getting started">
            <div className="onb-home-bar-fill" style={{ width: `${(done / Math.max(checklist.length, 1)) * 100}%` }} />
          </div>
          <ul className="onb-home-items">
            {checklist.map(item => <ChecklistItem key={item.key} item={item} onCompose={onCompose} hasPicks={savedHives.length > 0} />)}
          </ul>
        </div>
      </div>
      {tip?.text && (
        <div className="onb-home-tip">
          <p><span className="onb-home-tip-lead">Tip for your first week</span> {tip.text}</p>
          <div className="onb-home-tip-foot">
            <span className="onb-home-tip-private">Only you see this</span>
            {tip.link && <Link className="onb-home-draft-link" to={tip.link}>{tip.cta}</Link>}
          </div>
        </div>
      )}
      {savedHives.length > 0 && (
        <div id={PICKS_ID} className="onb-home-picks">
          <h3 className="onb-home-sub">Picked for you</h3>
          <div className="onb-home-hives">
            {savedHives.map(h => <SavedHiveCard key={h.id} hive={h} onState={onHiveState} />)}
          </div>
        </div>
      )}
      {draft?.name && (
        <div className="onb-home-draft">
          <p><span className="onb-home-draft-lead">Your Hive draft</span> · {draft.name}</p>
          <Link className="onb-home-draft-link" to="/create-hive?fromDraft=onboarding">Finish and publish</Link>
        </div>
      )}
    </section>
  );
}
