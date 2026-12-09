import { useState } from 'react';
import PlaceInput from './PlaceInput.jsx';
import { api } from '../lib/api.js';
import { US_STATES } from '../lib/usStates.js';

const GOLD = '#c49a28';
const INK = '#1e1b18';

const field = { display: 'flex', flexDirection: 'column', gap: 8 };
const label = { fontWeight: 600, fontSize: 14 };
const input = { font: 'inherit', fontSize: 15, padding: '13px 14px', border: '1px solid #d6c8a8', borderRadius: 12, background: '#fbf8f2', color: INK, width: '100%', boxSizing: 'border-box' };
const errorText = { margin: 0, fontSize: 13, color: '#c0512a' };
const linkBtn = { background: 'none', border: 'none', color: '#8a6510', fontWeight: 600, fontSize: 13, cursor: 'pointer', padding: 0, textAlign: 'left' };

// Prompt 95 — the required-city step, shown instead of the rest of
// /waitlist while needsLocation is true. Reuses the shared PlaceInput
// (Prompt 105), including its built-in "Use my location" control, rather
// than a second implementation of either.
export default function WaitlistLocationStep({ initialName, initialPlaceLabel, initialMetroKey, onSaved }) {
  const [fullName, setFullName] = useState(initialName || '');
  const [cityText, setCityText] = useState(initialPlaceLabel || '');
  const [metroKey, setMetroKey] = useState(initialMetroKey || null);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualState, setManualState] = useState('');
  const [manualOutsideUs, setManualOutsideUs] = useState(false);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState('');

  function handleSelect({ placeLabel, metroKey: mk }) {
    setCityText(placeLabel);
    setMetroKey(mk);
  }

  function handleCityTextChange(value) {
    setCityText(value);
    setMetroKey(null);
  }

  function openManual() {
    setManualOpen(true);
    setMetroKey(null);
    setCityText('');
  }
  function closeManual() {
    setManualOpen(false);
    setManualState('');
    setManualOutsideUs(false);
    setCityText('');
  }

  async function handleSubmit() {
    const next = {};
    if (!fullName.trim()) next.name = 'Add your name';
    if (manualOpen) {
      if (!cityText.trim()) next.city = 'Add your city';
      if (!manualOutsideUs && !manualState) next.state = 'Pick your state';
    } else if (!metroKey || !cityText.trim()) {
      next.city = "Pick your city from the list, or choose My city isn't listed";
    }
    setErrors(next);
    if (Object.keys(next).length) return;

    setBusy(true);
    setServerError('');
    try {
      const body = { fullName: fullName.trim(), placeLabel: cityText.trim() };
      if (manualOpen) {
        if (manualOutsideUs) body.outsideUs = true;
        else body.stateCode = manualState;
      } else {
        body.metroKey = metroKey;
      }
      const view = await api.put('/api/waitlist/location', body);
      onSaved(view);
    } catch (e) {
      setServerError(e.data?.error ?? 'Could not save your location.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ maxWidth: 520, margin: '48px auto', background: '#fff', border: '1px solid #e4d9c3', borderRadius: 18, padding: 32, display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div>
        <h1 style={{ margin: 0, fontFamily: "'Cormorant Garamond', serif", fontWeight: 700, fontSize: 32, lineHeight: 1.1, color: INK }}>
          One last thing before your spot
        </h1>
        <p style={{ margin: '8px 0 0', fontSize: 15, color: '#4a443b', lineHeight: 1.5 }}>
          We open TrueHive city by city. Tell us where you are.
        </p>
      </div>

      <div style={field}>
        <label htmlFor="wls-name" style={label}>Your name</label>
        <input id="wls-name" type="text" style={input} value={fullName} onChange={e => setFullName(e.target.value)} />
        {errors.name && <p role="alert" style={errorText}>{errors.name}</p>}
      </div>

      {!manualOpen ? (
        <div style={field}>
          <label htmlFor="wls-city" style={label}>Your city</label>
          <PlaceInput
            id="wls-city"
            label="Your city"
            placeholder="City or neighborhood"
            value={cityText}
            onChange={handleCityTextChange}
            onSelect={handleSelect}
            inputStyle={input}
            allowGeolocation
            noMatchHint="Check the spelling, or choose My city isn't listed."
          />
          {errors.city && <p role="alert" style={errorText}>{errors.city}</p>}
          <button type="button" onClick={openManual} style={{ ...linkBtn, marginTop: 2 }}>My city isn't listed</button>
        </div>
      ) : (
        <div style={field}>
          <label htmlFor="wls-manual-city" style={label}>Your city</label>
          <input id="wls-manual-city" type="text" style={input} value={cityText} onChange={e => setCityText(e.target.value)} placeholder="City" />
          {errors.city && <p role="alert" style={errorText}>{errors.city}</p>}
          <label htmlFor="wls-manual-state" style={{ ...label, marginTop: 6 }}>State</label>
          <select
            id="wls-manual-state"
            style={input}
            value={manualOutsideUs ? 'outside' : manualState}
            onChange={e => {
              if (e.target.value === 'outside') { setManualOutsideUs(true); setManualState(''); }
              else { setManualOutsideUs(false); setManualState(e.target.value); }
            }}
          >
            <option value="" disabled>Choose a state…</option>
            {US_STATES.map(s => <option key={s.code} value={s.code}>{s.name}</option>)}
            <option value="outside">Outside the US</option>
          </select>
          {errors.state && <p role="alert" style={errorText}>{errors.state}</p>}
          <button type="button" onClick={closeManual} style={{ ...linkBtn, marginTop: 2 }}>Back to search</button>
        </div>
      )}

      {serverError && <p role="alert" style={errorText}>{serverError}</p>}

      <button type="button" onClick={handleSubmit} disabled={busy}
        style={{ font: 'inherit', fontWeight: 700, fontSize: 15, padding: 14, border: 'none', borderRadius: 12, background: `linear-gradient(135deg,#e8c84a,${GOLD})`, color: INK, cursor: busy ? 'default' : 'pointer', minHeight: 44 }}>
        {busy ? 'Saving…' : 'See my place in line'}
      </button>
    </div>
  );
}
