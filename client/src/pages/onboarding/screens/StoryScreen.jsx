import { useEffect, useRef } from 'react';
import { SCREEN_ENTER_MS, SCREEN_SETTLE_MS } from '../screenReady.js';
import HoneycombStory from '../../../components/onboarding/stories/HoneycombStory.jsx';
import ChatStory, { chatTimeline } from '../../../components/onboarding/stories/ChatStory.jsx';
import StatisticStory, { COUNT_MS } from '../../../components/onboarding/stories/StatisticStory.jsx';
import AspirationalStory from '../../../components/onboarding/stories/AspirationalStory.jsx';
import InsightStory from '../../../components/onboarding/stories/InsightStory.jsx';
import { BackIcon } from '../../../components/onboarding/icons.jsx';

// Prompt 114: when each text line rises, in seconds after the screen is
// ready, so the text follows the visual instead of arriving with it.
//   honeycomb   line 1 at 1.8, line 2 at 2.2, body at 2.6
//   chat        0.4s after the last message starts, then +0.4 per line
//   statistic   0.3s after the 1.2s count finishes
//   aspirational once the Universe has assembled (~1.9s)
//   insight     no build-up of its own, so shortly after the screen settles
export function storyTextTimes(story) {
  let line1;
  if (story.format === 'honeycomb') return { line1: 1.8, line2: 2.2, body: 2.6 };
  if (story.format === 'chat') line1 = chatTimeline(story.chat?.messages).lastStart + 0.4;
  else if (story.format === 'statistic') line1 = story.figure == null ? 0.3 : COUNT_MS / 1000 + 0.3;
  else if (story.format === 'insight') line1 = 0.6;
  else line1 = 2.2;
  const r = n => Number(n.toFixed(2));
  return { line1: r(line1), line2: r(line1 + 0.4), body: r(line1 + 0.8) };
}

// Screen 05 — one of five interchangeable formats, resolved by OnboardingFlow
// (selectStory) and passed in as `story` so "which story" has one source of
// truth shared by the Continue and Skip paths (both must mark it shown).
export default function StoryScreen({ ctx, story }) {
  const { purposes, chapters, fire, advance, goBack, markStoryShown, headingRef } = ctx;
  const animTimerRef = useRef(null);
  const animDoneRef = useRef(false);

  useEffect(() => {
    if (!story) return;
    animDoneRef.current = false;
    fire('story_viewed', { story_id: story.id, format: story.format });
    if (story.format === 'statistic') fire('statistic_viewed', { story_id: story.id });
    if (story.format === 'insight') fire('personalized_insight_viewed');

    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Done = the screen has settled and the body text has finished rising.
    const delay = reduced ? 0 : SCREEN_ENTER_MS + SCREEN_SETTLE_MS + (storyTextTimes(story).body + 0.5) * 1000;
    animTimerRef.current = setTimeout(() => {
      animDoneRef.current = true;
      fire('animation_completed', { story_id: story.id });
    }, delay);
    return () => clearTimeout(animTimerRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story?.id]);

  function finishAnimationTracking() {
    clearTimeout(animTimerRef.current);
    if (!animDoneRef.current) fire('animation_skipped', { story_id: story.id });
  }

  async function handleContinue() {
    finishAnimationTracking();
    fire('story_completed', { story_id: story.id, format: story.format });
    fire('screen_completed');
    await markStoryShown(story.id);
    await advance();
  }

  if (!story) return null;

  const [headlineLine1, headlineLine2] = Array.isArray(story.headline) ? story.headline : [null, null];
  const times = storyTextTimes(story);

  return (
    <div className="onb-content onb-content-desktop-split onb-story-content">
      <div className="onb-screen onb-story-screen">
        <div className="onb-split onb-story-split">
          <div className={`onb-split-left onb-story-visual-panel onb-story-visual-${story.format}`}>
            <StoryVisual
              story={story} purposes={purposes} chapters={chapters}
              onSourceOpened={() => fire('statistic_source_opened', { story_id: story.id })}
            />
          </div>
          <div className="onb-split-right onb-story-text-panel">
            <div className="onb-content onb-story-text">
              {story.because && (
                <p className="onb-because-chip">
                  {story.because.lead} <strong>{story.because.value}</strong>
                </p>
              )}
              <h1 ref={headingRef} tabIndex={-1} className="onb-h1 onb-story-h1" style={{ outline: 'none' }}>
                {story.headlineGoldPhrase ? (
                  <span className="onb-h1-line onb-rise" style={{ animationDelay: `${times.line1}s` }}>
                    {story.headlineText.split(story.headlineGoldPhrase)[0]}
                    <span className="onb-h1-gold">{story.headlineGoldPhrase}</span>
                    {story.headlineText.split(story.headlineGoldPhrase)[1]}
                  </span>
                ) : (
                  <>
                    <span className="onb-h1-line onb-rise" style={{ animationDelay: `${times.line1}s` }}>{headlineLine1}</span>
                    {headlineLine2 && (
                      <span className="onb-h1-line onb-h1-gold onb-rise" style={{ animationDelay: `${times.line2}s` }}>{headlineLine2}</span>
                    )}
                  </>
                )}
              </h1>
              {story.body && (
                <p className="onb-body-text onb-story-body onb-rise" style={{ animationDelay: `${times.body}s` }}>{story.body}</p>
              )}
              {/* Desktop: Back + a 220px Continue under the text (Prompt 114). */}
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

function StoryVisual({ story, purposes, chapters, onSourceOpened }) {
  if (story.format === 'honeycomb') return <HoneycombStory labels={story.honeycomb?.labels} />;
  if (story.format === 'chat') return <ChatStory name={story.chat?.name} messages={story.chat?.messages} />;
  if (story.format === 'statistic') {
    return (
      <StatisticStory
        figure={story.figure} caption={story.caption} sourceName={story.sourceName}
        sourceYear={story.sourceYear} sourceUrl={story.sourceUrl} verified={story.verified}
        onSourceOpened={onSourceOpened}
      />
    );
  }
  if (story.format === 'insight') return <InsightStory purposes={purposes} lifeChapter={chapters} />;
  return <AspirationalStory />;
}
