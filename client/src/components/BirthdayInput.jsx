import { useEffect, useRef, useState } from 'react';
import '../styles/birthday-input.css';

// TrueHive date-of-birth control. Replaces the native <input type="date">,
// whose browser calendar ignores the design and makes you scroll for years.
// Emits 'YYYY-MM-DD' when month/day/year form a real date, otherwise ''.

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function daysIn(month, year) {
  // month is 1-12; use a leap year when the year isn't known yet
  return new Date(year || 2000, month, 0).getDate();
}

function parse(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
  if (!m) return { month: 0, day: '', year: '' };
  return { month: Number(m[2]), day: String(Number(m[3])), year: m[1] };
}

export default function BirthdayInput({ id, value, onChange, invalid = false }) {
  const initial = parse(value);
  const [month, setMonth] = useState(initial.month);
  const [day, setDay] = useState(initial.day);
  const [year, setYear] = useState(initial.year);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [touched, setTouched] = useState(false);

  const rootRef = useRef(null);
  const btnRef = useRef(null);
  const listRef = useRef(null);
  const dayRef = useRef(null);
  const yearRef = useRef(null);

  const thisYear = new Date().getFullYear();
  const minYear = thisYear - 100;

  // Work out problem + emitted value
  let problem = '';
  let next = '';
  if (month && day && year) {
    const d = Number(day);
    const y = Number(year);
    if (year.length < 4) problem = 'Enter a 4-digit year.';
    else if (y < minYear || y > thisYear) problem = `Enter a year between ${minYear} and ${thisYear}.`;
    else if (d < 1 || d > daysIn(month, y)) problem = "That date doesn't exist.";
    else next = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  } else if (touched && year && year.length < 4) {
    problem = 'Enter a 4-digit year.';
  }

  // Resync only when the parent sets a value we didn't produce ourselves
  useEffect(() => {
    if (!value || value === next) return;
    const p = parse(value);
    setMonth(p.month); setDay(p.day); setYear(p.year);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  useEffect(() => {
    if (next !== (value || '')) onChange(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [next]);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    function onDoc(e) {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  // Keep the active option in view
  useEffect(() => {
    if (!open || !listRef.current) return;
    const el = listRef.current.children[active];
    if (el) el.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  function openMenu() {
    setActive(month ? month - 1 : 0);
    setOpen(true);
  }

  function choose(i) {
    setMonth(i + 1);
    setOpen(false);
    btnRef.current?.focus();
    if (!day) setTimeout(() => dayRef.current?.focus(), 0);
  }

  function onButtonKey(e) {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        openMenu();
      } else if (/^[a-z]$/i.test(e.key)) {
        const i = MONTHS.findIndex(m => m[0].toLowerCase() === e.key.toLowerCase());
        if (i >= 0) setMonth(i + 1);
      }
      return;
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(11, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(0, a - 1)); }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0); }
    else if (e.key === 'End') { e.preventDefault(); setActive(11); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(active); }
    else if (e.key === 'Escape') { e.preventDefault(); setOpen(false); }
    else if (e.key === 'Tab') { setOpen(false); }
    else if (/^[a-z]$/i.test(e.key)) {
      const key = e.key.toLowerCase();
      const start = (active + 1) % 12;
      for (let k = 0; k < 12; k++) {
        const i = (start + k) % 12;
        if (MONTHS[i][0].toLowerCase() === key) { setActive(i); break; }
      }
    }
  }

  function onDay(e) {
    const v = e.target.value.replace(/\D/g, '').slice(0, 2);
    setDay(v);
    if (v.length === 2) yearRef.current?.focus();
  }

  function onYear(e) {
    setYear(e.target.value.replace(/\D/g, '').slice(0, 4));
  }

  function onYearKey(e) {
    if (e.key === 'Backspace' && !year) dayRef.current?.focus();
  }

  const showProblem = problem && (touched || (month && day && year.length === 4));
  const bad = invalid || !!showProblem;
  const listId = `${id || 'bday'}-months`;

  return (
    <div className="bd" ref={rootRef}>
      <div className="bd-row">
        <div className="bd-month">
          <button
            id={id}
            ref={btnRef}
            type="button"
            className={`bd-box bd-select${bad ? ' bd-box--bad' : ''}${open ? ' bd-box--open' : ''}`}
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => (open ? setOpen(false) : openMenu())}
            onKeyDown={onButtonKey}
          >
            <span className={month ? '' : 'bd-placeholder'}>{month ? MONTHS[month - 1] : 'Month'}</span>
            <svg className="bd-chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>
          {open && (
            <ul id={listId} ref={listRef} className="bd-menu" role="listbox" aria-label="Month">
              {MONTHS.map((m, i) => (
                <li
                  key={m}
                  role="option"
                  aria-selected={month === i + 1}
                  className={`bd-opt${i === active ? ' bd-opt--active' : ''}${month === i + 1 ? ' bd-opt--sel' : ''}`}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={e => { e.preventDefault(); choose(i); }}
                >
                  {m}
                  {month === i + 1 && (
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <input
          ref={dayRef}
          type="text"
          inputMode="numeric"
          className={`bd-box bd-day${bad ? ' bd-box--bad' : ''}`}
          placeholder="DD"
          aria-label="Day"
          autoComplete="bday-day"
          value={day}
          onChange={onDay}
        />

        <input
          ref={yearRef}
          type="text"
          inputMode="numeric"
          className={`bd-box bd-year${bad ? ' bd-box--bad' : ''}`}
          placeholder="YYYY"
          aria-label="Year"
          autoComplete="bday-year"
          value={year}
          onChange={onYear}
          onKeyDown={onYearKey}
          onBlur={() => setTouched(true)}
        />
      </div>
      {showProblem && <span className="bd-hint" role="alert">{problem}</span>}
    </div>
  );
}
