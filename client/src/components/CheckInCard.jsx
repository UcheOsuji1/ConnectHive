import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import posthog, { isPostHogEnabled } from '../lib/posthog';
import TrueHiveMark from './TrueHiveMark.jsx';

const GOLD = '#c49a28';

const REASONS = [
  { key: 'no_hive_near', label: 'No Hive near me' },
  { key: 'too_quiet',    label: 'Hives are too quiet' },
  { key: 'not_my_kind',  label: 'Not my kind of group' },
  { key: 'no_time',      label: "Haven't had time" },
];

const chipStyle = (pressed) => ({
  font: 'inherit', fontSize: 14, padding: '10px 14px', borderRadius: 999,
  border: `1px solid ${pressed ? GOLD : '#d6c8a8'}`, background: pressed ? '#fbf3dc' : '#fff',
  color: '#1e1b18', fontWeight: pressed ? 600 : 400, cursor: 'pointer',
});

// The 7-day check-in (Prompt 91) — shown once at the top of Home's feed
// column until the person answers or dismisses it. Three steps, one card;
// Yes skips straight to step 3.
export default function CheckInCard() {
  const [show, setShow] = useState(false);
  const [step, setStep] = useState(1);
  const [answer, setAnswer] = useState(null);
  const [reasons, setReasons] = useState([]);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const headingRef = useRef(null);

  useEffect(() => {
    api.get('/api/checkin').then(d => setShow(Boolean(d.show))).catch(() => setShow(false));
  }, []);

  useEffect(() => {
    if (show) headingRef.current?.focus();
  }, [show, step]);

  if (!show) return null;

  async function handleDismiss() {
    setShow(false);
    if (isPostHogEnabled) posthog.capture('checkin_dismissed');
    await api.post('/api/checkin/dismiss').catch(() => {});
  }

  async function handleAnswer(value) {
    setAnswer(value);
    if (value === 'yes') {
      setSending(true);
      if (isPostHogEnabled) posthog.capture('checkin_answered', { answer: value, reasonsCount: 0 });
      await api.post('/api/checkin', { answer: value }).catch(() => {});
      setSending(false);
      setStep(3);
    } else {
      setStep(2);
    }
  }

  function toggleReason(key) {
    setReasons(prev => prev.includes(key) ? prev.filter(r => r !== key) : [...prev, key]);
  }

  async function handleSend() {
    setSending(true);
    if (isPostHogEnabled) posthog.capture('checkin_answered', { answer, reasonsCount: reasons.length });
    await api.post('/api/checkin', { answer, reasons, note: note || undefined }).catch(() => {});
    setSending(false);
    setStep(3);
  }

  return (
    <section aria-labelledby="checkin-heading" style={{ background: '#fff', border: '1px solid #ecd9a0', borderRadius: 18, padding: 24, display: 'flex', flexDirection: 'column', gap: 16, marginBottom: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <TrueHiveMark size={36} />
          <span style={{ fontSize: 13, color: '#5c554a' }}>Your first week</span>
        </div>
        <button type="button" aria-label="Dismiss" onClick={handleDismiss}
          style={{ flex: '0 0 40px', height: 40, borderRadius: '50%', border: '1px solid #e4d9c3', background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#1e1b18" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
        </button>
      </div>

      {step === 1 && (
        <>
          <h2 ref={headingRef} tabIndex={-1} id="checkin-heading" style={{ margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: 28, fontWeight: 700 }}>
            Have you found your people on TrueHive?
          </h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
            {[['yes', 'Yes'], ['somewhat', 'Somewhat'], ['not_yet', 'Not yet']].map(([key, label]) => (
              <button key={key} type="button" disabled={sending} onClick={() => handleAnswer(key)}
                style={{ font: 'inherit', fontWeight: 600, fontSize: 15, padding: '13px 8px', borderRadius: 12, border: `1px solid ${key === 'yes' ? GOLD : '#d6c8a8'}`, background: key === 'yes' ? '#fbf3dc' : '#fff', color: '#1e1b18', cursor: 'pointer' }}>
                {label}
              </button>
            ))}
          </div>
          <p style={{ margin: 0, fontSize: 13, color: '#5c554a' }}>One tap. Only Uche sees your answer.</p>
        </>
      )}

      {step === 2 && (
        <>
          <h2 ref={headingRef} tabIndex={-1} id="checkin-heading" style={{ margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: 26, fontWeight: 700 }}>
            What's been missing?
          </h2>
          <fieldset style={{ border: 'none', margin: 0, padding: 0, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <legend style={{ position: 'absolute', left: -9999 }}>Pick any that apply</legend>
            {REASONS.map(r => (
              <button key={r.key} type="button" aria-pressed={reasons.includes(r.key)} onClick={() => toggleReason(r.key)} style={chipStyle(reasons.includes(r.key))}>
                {r.label}
              </button>
            ))}
          </fieldset>
          <label htmlFor="checkin-note" style={{ fontSize: 14, fontWeight: 600 }}>
            Anything else? <span style={{ fontWeight: 400, color: '#5c554a' }}>Optional</span>
          </label>
          <textarea id="checkin-note" rows={3} maxLength={500} value={note} onChange={e => setNote(e.target.value)}
            placeholder="A Hive for… / I wish…"
            style={{ font: 'inherit', fontSize: 14, padding: 12, border: '1px solid #d6c8a8', borderRadius: 12, background: '#fbf8f2', color: '#1e1b18', resize: 'vertical' }} />
          <button type="button" disabled={sending} onClick={handleSend}
            style={{ alignSelf: 'flex-start', font: 'inherit', fontWeight: 700, fontSize: 15, padding: '12px 22px', border: 'none', borderRadius: 12, background: '#1e1b18', color: '#f5f0e8', cursor: 'pointer' }}>
            {sending ? 'Sending…' : 'Send'}
          </button>
        </>
      )}

      {step === 3 && (
        <>
          <h2 ref={headingRef} tabIndex={-1} id="checkin-heading" style={{ margin: 0, fontFamily: "'Cormorant Garamond', serif", fontSize: 26, fontWeight: 700 }}>
            Thank you, that helps.
          </h2>
          {answer === 'yes' ? (
            <>
              <p style={{ margin: 0, fontSize: 15, color: '#4a443b' }}>Glad you found them.</p>
              <Link to="/invite" style={{ fontSize: 14, fontWeight: 600 }}>Invite friends</Link>
            </>
          ) : (
            <>
              <p style={{ margin: 0, fontSize: 15, color: '#4a443b' }}>Here are Hives that might fit better.</p>
              <Link to="/find-your-hive" style={{ fontSize: 14, fontWeight: 600 }}>Find your Hive</Link>
            </>
          )}
        </>
      )}
    </section>
  );
}
