import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { searchPlacesApi, getCachedMetros, nearestMetro } from '../lib/geo.js';
import '../styles/area-location-input.css';

// Prompt 105 — the one shared city/area combobox, promoted from Prompt 71's
// AreaLocationInput. Reuses its exact look (area-location-* CSS, already
// dark-mode tokenized in 102d) and portal-positioning behavior; adds:
// AbortController-based cancellation (so a slow stale request can never
// overwrite a newer one), a distinct no-matches vs. request-failed message
// with a Retry link, and an optional built-in "Use my location" control so
// callers stop hand-rolling the same getCurrentPosition/nearestMetro flow.
// Venue/address fields deliberately do not use this component.
export default function PlaceInput({
  value = '', onChange, onSelect, inputClassName = '', inputStyle, inputRef,
  placeholder = 'City or neighborhood, state', id, label = 'Location', disabled = false, maxLength = 200,
  allowGeolocation = false, noMatchHint = 'You can still type your city.', onGeolocationStatusChange,
}) {
  const generatedId = useId();
  const inputId = id || `place-${generatedId}`;
  const listId = `${inputId}-suggestions`;
  const ref = useRef(null);
  const request = useRef(0);
  const abortRef = useRef(null);
  const [suggestions, setSuggestions] = useState([]);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState('idle'); // idle | loading | ready | error
  const [active, setActive] = useState(-1);
  const [position, setPosition] = useState(null);
  const [present, setPresent] = useState(false);
  const [geoStatus, setGeoStatus] = useState('idle'); // idle | locating | failed
  const close = () => { request.current++; setOpen(false); setActive(-1); };

  function runSearch(q) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const current = ++request.current;
    setStatus('loading');
    setSuggestions([]);
    setActive(-1);
    searchPlacesApi(q, { signal: controller.signal })
      .then(results => {
        if (current !== request.current) return;
        setSuggestions(Array.isArray(results) ? results : []);
        setStatus('ready');
      })
      .catch(err => {
        if (err?.name === 'AbortError') return; // superseded by a newer keystroke, not a failure
        if (import.meta.env.DEV && err?.status === 403) {
          // Prompt 105 made /api/metros/places public — a 403 here means the
          // gate regressed, not an expected outcome. Dev-only, so it doesn't
          // spam production consoles.
          console.warn('[PlaceInput] unexpected 403 from /api/metros/places — the public-access fix may have regressed', err);
        }
        if (current === request.current) { setSuggestions([]); setStatus('error'); }
      });
  }

  useEffect(() => {
    if (!open || !value.trim() || disabled) {
      abortRef.current?.abort();
      request.current++;
      setSuggestions([]);
      setStatus('idle');
      return;
    }
    const timer = setTimeout(() => runSearch(value), 200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, open, disabled]);

  useEffect(() => () => { abortRef.current?.abort(); }, []);

  useLayoutEffect(() => {
    if (!open || disabled) return;
    function place() {
      const rect = ref.current?.getBoundingClientRect();
      if (!rect) return;
      const below = innerHeight - rect.bottom - 12;
      const above = rect.top - 12;
      const height = Math.min(272, Math.max(below, above));
      setPosition({ left: Math.max(8, Math.min(rect.left, innerWidth - rect.width - 8)),
        width: Math.min(rect.width, innerWidth - 16), maxHeight: Math.max(80, height),
        ...(below >= 180 || below >= above ? { top: rect.bottom + 5 } : { bottom: innerHeight - rect.top + 5 }) });
    }
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open, disabled]);

  useEffect(() => {
    if (active >= 0) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, listId]);

  function select(place) {
    const placeLabel = [place.display_name, place.state_code].filter(Boolean).join(', ');
    close();
    setSuggestions([]);
    onChange(placeLabel);
    onSelect?.({
      placeLabel, metroKey: place.metro_key ?? null, stateCode: place.state_code ?? null, metroName: place.metro_name ?? null,
      label: placeLabel, place, // back-compat with the pre-Prompt-105 AreaLocationInput onSelect shape
    });
    ref.current?.focus();
    // focus above does not reopen an already-focused input.
  }
  function keyDown(e) {
    if (e.key === 'Escape') { if (open) { e.preventDefault(); e.stopPropagation(); } close(); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); setOpen(true);
      if (suggestions.length) setActive(i => e.key === 'ArrowDown' ? (i + 1) % suggestions.length : (i <= 0 ? suggestions.length - 1 : i - 1));
    }
    if (e.key === 'Enter' && open && active >= 0 && suggestions[active]) { e.preventDefault(); select(suggestions[active]); }
  }

  function setGeo(next) {
    setGeoStatus(next);
    onGeolocationStatusChange?.(next);
  }

  async function useMyLocation() {
    setGeo('locating');
    try {
      if (!navigator.geolocation || !window.isSecureContext) { setGeo('failed'); return; }
      const pos = await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 8000, maximumAge: 600_000 });
      });
      const metros = await getCachedMetros();
      const nearest = nearestMetro(pos.coords.latitude, pos.coords.longitude, metros);
      if (!nearest) { setGeo('failed'); return; }
      close();
      onChange(nearest.name);
      onSelect?.({
        placeLabel: nearest.name, metroKey: nearest.metro_key, stateCode: null, metroName: nearest.name,
        label: nearest.name, place: { display_name: nearest.name, metro_key: nearest.metro_key },
      });
      setGeo('idle');
    } catch {
      setGeo('failed');
    }
  }

  const showGeoLink = allowGeolocation && typeof navigator !== 'undefined' && navigator.geolocation && (typeof window === 'undefined' || window.isSecureContext);
  const visible = open && !disabled && value.trim().length > 0;
  useEffect(() => {
    if (visible) { setPresent(true); return; }
    const timer = setTimeout(() => setPresent(false), 120);
    return () => clearTimeout(timer);
  }, [visible]);

  return (
    <div className="area-location-input">
      <input ref={node => { ref.current = node; if (inputRef) inputRef.current = node; }} id={inputId}
        type="text" role="combobox" aria-label={label} autoComplete="off" className={inputClassName}
        style={inputStyle} placeholder={placeholder} value={value} disabled={disabled} maxLength={maxLength}
        aria-autocomplete="list" aria-haspopup="listbox" aria-expanded={Boolean(visible)}
        aria-controls={visible ? listId : undefined} aria-activedescendant={visible && active >= 0 ? `${listId}-${active}` : undefined}
        onChange={e => { abortRef.current?.abort(); request.current++; setActive(-1); setSuggestions([]); setStatus('loading'); onChange(e.target.value); setOpen(true); }}
        onFocus={() => { if (value.trim()) setOpen(true); }} onBlur={close} onKeyDown={keyDown}
      />
      {(visible || present) && position && createPortal(
        <div className={`area-location-popup${visible ? '' : ' is-closing'}`} style={position} aria-hidden={!visible}>
          <div id={listId} role="listbox" aria-label="Location suggestions" aria-busy={status === 'loading'}>
            {suggestions.map((place, i) => (
              <button id={`${listId}-${i}`} type="button" role="option" aria-selected={active === i} tabIndex={-1}
                className={`area-location-option${active === i ? ' is-active' : ''}`}
                key={`${place.display_name}-${place.state_code}-${place.metro_key}`}
                onPointerDown={e => e.preventDefault()} onMouseDown={e => e.preventDefault()}
                onMouseEnter={() => setActive(i)} onClick={() => select(place)}>
                <span>{[place.display_name, place.state_code].filter(Boolean).join(', ')}</span>
                {place.metro_name && place.metro_name !== place.display_name && <small>{place.metro_name}</small>}
              </button>
            ))}
          </div>
          {status === 'loading' && <div className="area-location-message" role="status">Finding your area…</div>}
          {status === 'error' && (
            <div className="area-location-message" role="status">
              Suggestions unavailable. You can still type your city.{' '}
              <button type="button" className="area-location-retry" onPointerDown={e => e.preventDefault()} onClick={() => runSearch(value)}>Retry</button>
            </div>
          )}
          {status === 'ready' && suggestions.length === 0 && <div className="area-location-message" role="status">No matches. {noMatchHint}</div>}
        </div>, document.body
      )}
      {showGeoLink && (
        <button type="button" className="area-location-geo" onClick={useMyLocation} disabled={geoStatus === 'locating'}>
          {geoStatus === 'locating' ? 'Finding you…' : '📍 Use my location'}
        </button>
      )}
      {showGeoLink && geoStatus === 'failed' && (
        <p className="area-location-geo-failed" role="status">We couldn't find your area. Type your city instead.</p>
      )}
    </div>
  );
}
