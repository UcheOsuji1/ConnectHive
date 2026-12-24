import { useState } from 'react';
import { QUESTIONS } from '../onboardingData.js';
import '../../../styles/onboarding-fix.css';

// Question B1 (Prompt 120): "What usually gets in the way?", asked in every
// route. Up to two picks; a third tap replaces the oldest. "Nothing really"
// stands alone. "Meeting people in my industry" only shows with Career. The
// answer is private: it shapes screen 'fix', the 08 paragraph, 09 and a
// homepage tip, and never reaches a profile or the card.

const ICONS = {
  like: <><circle cx="9" cy="8" r="3.2" /><circle cx="16.5" cy="9.5" r="2.6" /><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5" /><path d="M14.5 14.6c.6-.2 1.3-.3 2-.3 2.2 0 3.8 1.5 4.3 4.2" /></>,
  starting: <><path d="M4 5h16v11H9l-5 4z" /><path d="M8 10h8" /></>,
  time: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  flake: <><rect x="4" y="5.5" width="16" height="14" rx="2" /><path d="M8 3.5v4M16 3.5v4M4 10h16" /><path d="M10 13.5l4 4M14 13.5l-4 4" /></>,
  where: <><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.4" /></>,
  nearby: <><circle cx="12" cy="12" r="2" /><circle cx="12" cy="12" r="5.5" /><circle cx="12" cy="12" r="9" /></>,
  industry: <><rect x="3.5" y="7.5" width="17" height="12" rx="2" /><path d="M9 7.5V5.5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5.5v2M3.5 12.5h17" /></>,
  none: <path d="M12 3.5l2.2 5.3 5.3 2.2-5.3 2.2L12 18.5l-2.2-5.3L4.5 11l5.3-2.2z" />,
};

function CheckIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}
function LockIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">
      <rect x="2.5" y="5.5" width="8" height="6" rx="1.3" stroke="currentColor" strokeWidth="1.3" />
      <path d="M4.3 5.5V4a2.2 2.2 0 1 1 4.4 0v1.5" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

export default function BlockerScreen({ ctx }) {
  const { purposes, fire, advance, saveAnswer, responses, headingRef, saving } = ctx;
  const question = QUESTIONS.B1;
  const max = question.maxSelections;
  const options = question.options.filter(o => !o.onlyWith || purposes.includes(o.onlyWith));
  const allowed = new Set(options.map(o => o.id));

  const existing = responses.B1;
  const [selected, setSelected] = useState(() => (
    !existing?.skipped && Array.isArray(existing?.answer) ? existing.answer.filter(id => allowed.has(id)) : []
  ));
  const [submitting, setSubmitting] = useState(false);

  function toggle(id) {
    const opt = question.options.find(o => o.id === id);
    setSelected(s => {
      if (s.includes(id)) return s.filter(x => x !== id);
      if (opt.exclusive) return [id];
      const rest = s.filter(x => !question.options.find(o => o.id === x)?.exclusive);
      return rest.length >= max ? [...rest.slice(1), id] : [...rest, id];
    });
  }

  async function handleContinue() {
    if (!selected.length || submitting) return;
    setSubmitting(true);
    try {
      fire('question_answered', { question_id: 'B1', option_count: selected.length, category: null });
      await saveAnswer('B1', selected);
      fire('screen_completed');
      await advance();
    } finally {
      setSubmitting(false);
    }
  }

  const count = selected.length;
  return (
    <div className="onb-content onb-blocker-content">
      <div className="onb-screen onb-blocker">
        <p className="onb-eyebrow">One honest question</p>
        <h1 ref={headingRef} tabIndex={-1} className="onb-h1 onb-blocker-h1" style={{ outline: 'none' }}>
          {question.prompt}
        </h1>
        <p className="onb-body-text">Pick up to two. We’ll show you how TrueHive handles it.</p>
        <div className="onb-blocker-grid" role="group" aria-label={question.prompt}>
          {options.map(opt => {
            const on = selected.includes(opt.id);
            return (
              <button key={opt.id} type="button" className="onb-blocker-opt" role="checkbox" aria-checked={on}
                onClick={() => toggle(opt.id)}>
                <span className="onb-blocker-ico" aria-hidden="true">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">{ICONS[opt.id]}</svg>
                </span>
                <span className="onb-blocker-label">
                  {opt.label}
                  {opt.onlyWith === 'career' && <small>Because you picked Career</small>}
                </span>
                <span className="onb-blocker-check" aria-hidden="true">{on && <CheckIcon />}</span>
              </button>
            );
          })}
        </div>
        <p className="onb-private-note"><LockIcon /> Private. It shapes what we suggest and never appears on your profile or card.</p>
      </div>
      <div className="onb-sticky-actions onb-blocker-actions">
        <span className="onb-blocker-count" aria-live="polite">{count ? `${count} of ${max} picked` : `Pick up to ${max === 2 ? 'two' : max}`}</span>
        <button type="button" className="onb-primary-btn" disabled={!count || submitting || saving} onClick={handleContinue}>
          Continue
        </button>
      </div>
    </div>
  );
}
