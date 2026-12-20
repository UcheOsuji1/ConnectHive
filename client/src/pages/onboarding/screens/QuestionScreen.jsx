import { useState } from 'react';
import Universe from '../../../components/onboarding/Universe.jsx';
import { QUESTIONS, PURPOSES } from '../onboardingData.js';

function CheckIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">
      <path d="M2 7l3.5 3.5L11 3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const PURPOSE_LABEL = Object.fromEntries(PURPOSES.map(p => [p.id, p.label]));

// Screen 04 — one adaptive question per step. U2's options are the user's
// own selected purposes (dynamicOptions), not a fixed list; everything else
// reads straight from the registry. Single-choice renders as radio rows,
// multi-select as checkbox rows — same shape, the check badge replaces the
// ring (Prompt 111 shared visual spec).
export default function QuestionScreen({ ctx, step }) {
  const { purposes, fire, advance, saveAnswer, responses, headingRef, saving, route, stepIndex } = ctx;
  const questionId = step.questionId;
  const question = QUESTIONS[questionId];
  const isU2 = question?.dynamicOptions === 'purposes';
  const options = isU2
    ? purposes.filter(p => p !== 'explore').map(id => ({ id, label: PURPOSE_LABEL[id] }))
    : (question?.options ?? []);

  const existing = responses[questionId];
  const initial = !existing?.skipped && existing?.answer != null
    ? (question.multi ? existing.answer : existing.answer)
    : (question.multi ? [] : null);
  const [selected, setSelected] = useState(initial);
  const [submitting, setSubmitting] = useState(false);

  function toggle(optId) {
    if (question.multi) {
      setSelected(s => (Array.isArray(s) && s.includes(optId) ? s.filter(x => x !== optId) : [...(Array.isArray(s) ? s : []), optId]));
    } else {
      setSelected(optId);
    }
  }

  const hasSelection = question.multi ? Array.isArray(selected) && selected.length > 0 : selected != null;

  async function handleContinue() {
    if (!hasSelection || submitting) return;
    setSubmitting(true);
    try {
      fire('question_answered', { question_id: questionId, option_count: question.multi ? selected.length : 1, category: question.category });
      await saveAnswer(questionId, selected);
      fire('screen_completed');
      await advance();
    } finally {
      setSubmitting(false);
    }
  }

  // "Then one question about X" / "Last question about X" hint, from the
  // remaining question steps in the route.
  const remainingQuestionSteps = route.slice(stepIndex + 1).filter(s => s.screen === 'question');
  let hint = null;
  if (remainingQuestionSteps.length === 1) {
    const nextCat = QUESTIONS[remainingQuestionSteps[0].questionId]?.category;
    if (nextCat) hint = `Then one question about ${categoryShortLabel(nextCat)}`;
  } else if (remainingQuestionSteps.length === 0 && question.category) {
    hint = `Last question about ${categoryShortLabel(question.category)}`;
  }

  return (
    <div className="onb-content">
      <div className="onb-screen">
        {!isU2 && question.category && (
          <div className="onb-question-context">
            <Universe lit={purposes} size="mini" />
            <div className="onb-question-context-text">
              <p className="onb-question-category">{categoryShortLabel(question.category)}</p>
              {hint && <p className="onb-question-hint">{hint}</p>}
            </div>
          </div>
        )}
        {isU2 && <p className="onb-eyebrow">Your focus</p>}

        <h1 ref={headingRef} tabIndex={-1} className="onb-h1" style={{ fontSize: 32, outline: 'none' }}>
          {question.prompt}
        </h1>
        <p className="onb-body-text">
          {question.multi ? 'Pick any that fit.' : "Pick one. There’s no wrong answer."}
        </p>

        <div className="onb-option-rows" role={question.multi ? 'group' : 'radiogroup'} aria-label={question.prompt}>
          {options.map(opt => {
            const isSelected = question.multi ? Array.isArray(selected) && selected.includes(opt.id) : selected === opt.id;
            return (
              <button
                key={opt.id} type="button" className="onb-option-row"
                role={question.multi ? 'checkbox' : 'radio'} aria-checked={isSelected}
                onClick={() => toggle(opt.id)}
              >
                <span className={`onb-option-indicator ${question.multi ? 'onb-option-check' : 'onb-option-radio'}`} aria-hidden="true">
                  {question.multi ? (isSelected && <CheckIcon />) : <span className="onb-option-radio-dot" data-on={isSelected} />}
                </span>
                <span className="onb-option-label">{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="onb-sticky-actions">
        <button type="button" className="onb-primary-btn" disabled={!hasSelection || submitting || saving} onClick={handleContinue}>
          Continue
        </button>
      </div>
    </div>
  );
}

function categoryShortLabel(category) {
  const map = { friends: 'Friends', career: 'Career', travel: 'Travel', projects: 'Projects', events: 'Events', passions: 'Passions' };
  return map[category] ?? category;
}
