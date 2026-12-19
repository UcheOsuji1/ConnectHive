import { useEffect, useState } from 'react';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import PlaceInput from '../../../components/PlaceInput.jsx';
import BirthdayInput from '../../../components/BirthdayInput.jsx';
import Segmented from '../../../components/onboarding/Segmented.jsx';
import { INTEREST_CATS } from '../../../data/interestTaxonomy.js';
import { CheckIcon, PinIcon } from '../../../components/onboarding/icons.jsx';

const MAX_INTERESTS = 5;
const MIN_INTERESTS = 3;
const MEET_OPTIONS = [
  { value: 'in_person', label: 'In person' },
  { value: 'online', label: 'Online' },
  { value: 'both', label: 'Both' },
];

// "☕ Coffee culture" → "Coffee culture"; the stored value keeps the emoji.
export function interestLabel(chip) {
  return String(chip).replace(/^\S+\s+/, '');
}

function InterestPill({ chip, selected, disabled, onToggle }) {
  return (
    <button
      type="button"
      className={`onb-pill onb-interest-pill${selected ? ' is-selected' : ''}`}
      aria-pressed={selected}
      aria-disabled={disabled || undefined}
      onClick={() => { if (!disabled) onToggle(chip); }}
    >
      {selected && <span className="onb-pill-check"><CheckIcon /></span>}
      {interestLabel(chip)}
    </button>
  );
}

// Screen 07 — the essentials. Writes the profile (merge, never wipe) through
// POST /essentials; in a preview journey the server validates and writes nothing.
export default function EssentialsScreen({ ctx }) {
  const { fire, advance, headingRef } = ctx;
  const { refreshUser } = useAuth();
  const [data, setData] = useState(null);
  const [name, setName] = useState('');
  const [area, setArea] = useState(null);
  const [areaFromWaitlist, setAreaFromWaitlist] = useState(false);
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [placeText, setPlaceText] = useState('');
  const [areaError, setAreaError] = useState('');
  const [meetPref, setMeetPref] = useState('both');
  const [selected, setSelected] = useState([]);
  const [industry, setIndustry] = useState('');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [needsBirthday, setNeedsBirthday] = useState(false);
  const [dob, setDob] = useState('');

  useEffect(() => {
    let cancelled = false;
    api.get('/api/app-onboarding/essentials').then(d => {
      if (cancelled) return;
      setData(d);
      setName(d.fullName ?? '');
      setMeetPref(d.meetPref ?? 'both');
      setSelected(d.selectedInterests ?? []);
      setIndustry(d.industry ?? '');
      if (d.onlineOnly) setOnlineOnly(true);
      if (d.area && d.area.inLaunchArea) {
        setArea(d.area);
        setAreaFromWaitlist(true);
      } else if (!d.onlineOnly) {
        setPickerOpen(true);
      }
    }).catch(() => {
      if (!cancelled) setError('We couldn’t load your details. Refresh to try again.');
      fire('onboarding_error', { code: 'essentials_load_failed' });
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!sheetOpen) return undefined;
    const onKey = e => { if (e.key === 'Escape') setSheetOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [sheetOpen]);

  function toggleInterest(chip) {
    setSelected(prev => {
      if (prev.includes(chip)) return prev.filter(c => c !== chip);
      if (prev.length >= MAX_INTERESTS) return prev;
      return [...prev, chip];
    });
  }

  function choosePlace(sel) {
    const openKeys = data?.openMetroKeys ?? [];
    if (!sel.metroKey || !openKeys.includes(sel.metroKey)) {
      setAreaError('That’s outside our beta area. Pick a place in Los Angeles, Orange County or Long Beach, or choose online.');
      return;
    }
    setAreaError('');
    setArea({ placeLabel: sel.placeLabel, metroKey: sel.metroKey, metroName: sel.metroName, inLaunchArea: true });
    setAreaFromWaitlist(false);
    setOnlineOnly(false);
    setPickerOpen(false);
  }

  function chooseOnline() {
    setOnlineOnly(true);
    setAreaError('');
    setPickerOpen(false);
  }

  const needsIndustry = Boolean(data?.needsIndustry);
  const remaining = Math.max(MIN_INTERESTS - selected.length, 0);
  let blocker = null;
  if (!name.trim()) blocker = 'Add your name';
  else if (!onlineOnly && !area) blocker = 'Choose your area';
  else if (remaining > 0) blocker = `Pick ${remaining} more`;
  else if (needsIndustry && !industry) blocker = 'Choose your industry';

  async function submit() {
    if (blocker || saving) return;
    setSaving(true);
    setError('');
    try {
      const res = await api.post('/api/app-onboarding/essentials', {
        fullName: name.trim(),
        place: onlineOnly ? null : { placeLabel: area.placeLabel ?? area.metroName, metroKey: area.metroKey },
        onlineOnly,
        meetPref,
        interests: selected,
        industry: needsIndustry ? industry : null,
      });
      fire('personalization_saved', { interest_count: selected.length, meet_pref: meetPref, has_industry: needsIndustry });
      fire('screen_completed');
      if (!res.preview) await refreshUser?.();
      await advance();
    } catch (err) {
      if (err.status === 409 && err.data?.code === 'needs_birthday') {
        setNeedsBirthday(true);
      } else {
        const field = err.data?.field;
        if (field) fire('validation_failed', { field });
        else fire('onboarding_error', { code: 'essentials_save_failed' });
        setError(err.data?.error ?? 'We couldn’t save that. Try again.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function saveBirthday() {
    if (!dob) return;
    setSaving(true);
    try {
      // requireConsent only lets someone reach onboarding after accepting the
      // current terms, so this just records the missing birth date.
      await api.post('/api/auth/consent', { dateOfBirth: dob, acceptedTerms: true });
      setNeedsBirthday(false);
      setSaving(false);
      await submit();
    } catch (err) {
      setSaving(false);
      setError(err.data?.error ?? 'We couldn’t save your birthday.');
    }
  }

  if (!data) {
    return (
      <div className="onb-content">
        <div className="onb-screen">
          <h1 ref={headingRef} tabIndex={-1} className="onb-h1 onb-ess-h1" style={{ outline: 'none' }}>Let’s build your world.</h1>
          {error && <p className="onb-field-error" role="alert">{error}</p>}
        </div>
      </div>
    );
  }

  const suggested = data.suggestedInterests ?? [];
  const atLimit = selected.length >= MAX_INTERESTS;
  const extraSelected = selected.filter(c => !suggested.includes(c));

  return (
    <div className="onb-content">
      <div className="onb-screen onb-ess-screen">
        <h1 ref={headingRef} tabIndex={-1} className="onb-h1 onb-ess-h1" style={{ outline: 'none' }}>Let’s build your world.</h1>

        <div className="onb-field">
          <label className="onb-field-label" htmlFor="onb-name">What should we call you?</label>
          <input
            id="onb-name" className="onb-input" value={name} maxLength={80} autoComplete="name"
            onChange={e => setName(e.target.value)}
          />
        </div>

        <div className="onb-field">
          {!pickerOpen && (area || onlineOnly) && (
            <div className="onb-area-card">
              <span className="onb-area-pin"><PinIcon /></span>
              <div className="onb-area-text">
                <p className="onb-area-title">
                  {onlineOnly ? 'Online only' : (area.placeLabel || `${area.metroName} area`)}
                </p>
                <p className="onb-area-sub">
                  {onlineOnly ? 'We’ll show you online Hives' : areaFromWaitlist ? 'From your waitlist sign-up' : 'Your area'}
                </p>
              </div>
              <button type="button" className="onb-text-link" onClick={() => { setPickerOpen(true); setPlaceText(''); }}>Change</button>
            </div>
          )}
          {pickerOpen && (
            <div className="onb-area-picker">
              <PlaceInput
                id="onb-place" label="Your area" value={placeText}
                onChange={setPlaceText} onSelect={choosePlace}
                inputClassName="onb-input" placeholder="City or neighborhood"
              />
              <p className="onb-area-note">TrueHive is in beta in Los Angeles, Orange County and Long Beach.</p>
              {areaError && <p className="onb-field-error" role="alert">{areaError}</p>}
              <button type="button" className="onb-secondary-btn onb-online-btn" onClick={chooseOnline}>
                I’m not nearby · show me online Hives
              </button>
              {(area || onlineOnly) && (
                <button type="button" className="onb-text-link onb-area-cancel" onClick={() => setPickerOpen(false)}>Cancel</button>
              )}
            </div>
          )}
        </div>

        <div className="onb-field">
          <p className="onb-field-label" id="onb-meet-label">How do you want to meet people?</p>
          <Segmented options={MEET_OPTIONS} value={meetPref} onChange={setMeetPref} label="How do you want to meet people?" />
        </div>

        <div className="onb-field">
          <div className="onb-interest-head">
            <p className="onb-field-label">Pick 3 to 5 interests</p>
            <span className="onb-interest-count">{selected.length} of {MAX_INTERESTS}</span>
          </div>
          <p className="onb-interest-hint">
            Suggested from what you picked.{' '}
            <button type="button" className="onb-text-link onb-inline-link" onClick={() => setSheetOpen(true)}>See all interests</button>
          </p>
          <div className="onb-pill-wrap onb-interest-wrap">
            {[...extraSelected, ...suggested].map(chip => (
              <InterestPill
                key={chip} chip={chip} selected={selected.includes(chip)}
                disabled={atLimit && !selected.includes(chip)} onToggle={toggleInterest}
              />
            ))}
          </div>
          <p className="onb-sr-live" aria-live="polite">{atLimit ? 'You can pick up to 5.' : ''}</p>
        </div>

        {needsIndustry && (
          <div className="onb-field">
            <label className="onb-field-label" htmlFor="onb-industry">
              Your industry <span className="onb-field-label-soft">· because you picked Career</span>
            </label>
            <select id="onb-industry" className="onb-input onb-select" value={industry} onChange={e => setIndustry(e.target.value)}>
              <option value="">Choose your industry</option>
              {data.industries.map(i => <option key={i.key} value={i.key}>{i.label}</option>)}
            </select>
          </div>
        )}

        {needsBirthday && (
          <div className="onb-field onb-birthday">
            <label className="onb-field-label" htmlFor="onb-dob">Your birthday</label>
            <BirthdayInput id="onb-dob" value={dob} onChange={setDob} />
            <button type="button" className="onb-secondary-btn" onClick={saveBirthday} disabled={!dob || saving}>Save birthday</button>
          </div>
        )}

        {error && <p className="onb-field-error" role="alert">{error}</p>}
      </div>

      <div className="onb-sticky-actions">
        <button type="button" className="onb-primary-btn" onClick={submit} disabled={Boolean(blocker) || saving}>
          {blocker ?? 'Reveal my Universe'}
        </button>
      </div>

      {sheetOpen && (
        <div className="onb-sheet-backdrop" onClick={() => setSheetOpen(false)}>
          <div
            className="onb-sheet" role="dialog" aria-modal="true" aria-labelledby="onb-sheet-title"
            onClick={e => e.stopPropagation()}
          >
            <div className="onb-sheet-head">
              <p className="onb-sheet-title" id="onb-sheet-title">All interests · {selected.length} of {MAX_INTERESTS}</p>
              <button type="button" className="onb-text-link" onClick={() => setSheetOpen(false)} autoFocus>Done</button>
            </div>
            <div className="onb-sheet-body">
              {INTEREST_CATS.map(cat => (
                <section key={cat.key} className="onb-sheet-section">
                  <p className="onb-sheet-cat">{cat.name}</p>
                  <div className="onb-pill-wrap">
                    {cat.chips.map(chip => (
                      <InterestPill
                        key={chip} chip={chip} selected={selected.includes(chip)}
                        disabled={atLimit && !selected.includes(chip)} onToggle={toggleInterest}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
