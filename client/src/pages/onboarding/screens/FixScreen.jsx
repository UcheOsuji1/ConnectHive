import { useEffect } from 'react';
import FixDemo from '../../../components/onboarding/fix/FixDemo.jsx';
import { BackIcon } from '../../../components/onboarding/icons.jsx';
import { QUESTIONS } from '../onboardingData.js';
import { fixFor, FIX, FRIENDS_STAT } from '../fixContent.js';
import '../../../styles/onboarding-fix.css';

// Screen 'fix' (Prompt 120): straight after "What usually gets in the way?",
// show how TrueHive handles exactly that, with a live demo on the left and
// the answer said back on the right. Friends pickers also get the Pew figure.
// Nothing here is saved; the answer itself stays private.
const B1_LABEL = Object.fromEntries(QUESTIONS.B1.options.map(o => [o.id, o.label.toLowerCase()]));

export default function FixScreen({ ctx }) {
  const { purposes, responses, fire, advance, goBack, headingRef } = ctx;
  const { first, second, content } = fixFor(responses.B1);
  const showStat = purposes.includes('friends');

  useEffect(() => {
    if (showStat) fire('statistic_viewed', { story_id: 'fix.friends_stat' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleContinue() {
    fire('screen_completed');
    await advance();
  }

  return (
    <div className="onb-content onb-content-desktop-split onb-story-content onb-fix-content">
      <div className="onb-screen onb-story-screen">
        <div className="onb-split onb-story-split onb-fix-split">
          <div className="onb-fix-visual">
            <FixDemo demo={content.demo} />
          </div>
          <div className="onb-split-right onb-story-text-panel">
            <div className="onb-content onb-story-text">
              {first && (
                <p className="onb-because-chip onb-rise" style={{ animationDelay: '0.2s' }}>
                  Because you said: <strong>{B1_LABEL[first]}</strong>
                </p>
              )}
              <h1 ref={headingRef} tabIndex={-1} className="onb-h1 onb-story-h1 onb-fix-h1" style={{ outline: 'none' }}>
                <span className="onb-h1-line onb-rise" style={{ animationDelay: '0.45s' }}>{content.headline[0]}</span>
                <span className="onb-h1-line onb-h1-gold onb-rise" style={{ animationDelay: '0.75s' }}>{content.headline[1]}</span>
              </h1>
              <p className="onb-body-text onb-story-body onb-rise" style={{ animationDelay: '1.05s' }}>{content.body}</p>
              {second && (
                <p className="onb-fix-also onb-rise" style={{ animationDelay: '1.3s' }}>
                  <strong>Also on your list:</strong> {B1_LABEL[second]}. {FIX[second].also}
                </p>
              )}
              {showStat && (
                <a className="onb-fix-stat onb-rise" style={{ animationDelay: '1.5s' }} href={FRIENDS_STAT.url}
                  target="_blank" rel="noopener noreferrer"
                  onClick={() => fire('statistic_source_opened', { story_id: 'fix.friends_stat' })}>
                  <span className="onb-fix-stat-figure">{FRIENDS_STAT.figure}%</span>
                  <span className="onb-fix-stat-text">
                    {FRIENDS_STAT.caption}
                    <span className="onb-fix-stat-source">{FRIENDS_STAT.source}</span>
                  </span>
                </a>
              )}
              <div className="onb-story-actions-desktop">
                <button type="button" className="onb-back-btn" aria-label="Back" onClick={goBack}><BackIcon /></button>
                <button type="button" className="onb-primary-btn" onClick={handleContinue}>Continue</button>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="onb-sticky-actions onb-story-actions-mobile">
        <button type="button" className="onb-primary-btn" onClick={handleContinue}>Continue</button>
      </div>
    </div>
  );
}
