import { useEffect, useRef } from 'react';
import HoneycombStory from '../../../components/onboarding/stories/HoneycombStory.jsx';
import ChatStory from '../../../components/onboarding/stories/ChatStory.jsx';
import StatisticStory from '../../../components/onboarding/stories/StatisticStory.jsx';
import AspirationalStory from '../../../components/onboarding/stories/AspirationalStory.jsx';
import InsightStory from '../../../components/onboarding/stories/InsightStory.jsx';

// Screen 05 — one of five interchangeable formats, resolved by OnboardingFlow
// (selectStory) and passed in as `story` so "which story" has one source of
// truth shared by the Continue and Skip paths (both must mark it shown).
export default function StoryScreen({ ctx, story }) {
  const { purposes, chapters, fire, advance, markStoryShown, headingRef } = ctx;
  const animTimerRef = useRef(null);
  const animDoneRef = useRef(false);

  useEffect(() => {
    if (!story) return;
    animDoneRef.current = false;
    fire('story_viewed', { story_id: story.id, format: story.format });
    if (story.format === 'statistic') fire('statistic_viewed', { story_id: story.id });
    if (story.format === 'insight') fire('personalized_insight_viewed');

    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const delay = reduced ? 0 : 2500;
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

  return (
    <div className="onb-content onb-content-desktop-split">
      <div className="onb-screen onb-story-screen">
        <div className="onb-split onb-story-split">
          <div className="onb-split-left onb-story-visual-panel">
            <StoryVisual
              story={story} purposes={purposes} chapters={chapters}
              onSourceOpened={() => fire('statistic_source_opened', { story_id: story.id })}
            />
          </div>
          <div className="onb-split-right onb-story-text-panel">
            <div className="onb-content" style={{ padding: '24px 0 0', maxWidth: 480 }}>
              {story.because && (
                <p className="onb-because-chip">
                  {story.because.lead} <strong>{story.because.value}</strong>
                </p>
              )}
              <h1 ref={headingRef} tabIndex={-1} className="onb-h1 onb-rise" style={{ fontSize: 32, outline: 'none', animationDelay: '0.3s' }}>
                {story.headlineGoldPhrase ? (
                  <>
                    {story.headlineText.split(story.headlineGoldPhrase)[0]}
                    <span className="onb-h1-gold">{story.headlineGoldPhrase}</span>
                    {story.headlineText.split(story.headlineGoldPhrase)[1]}
                  </>
                ) : (
                  <>
                    {headlineLine1}
                    {headlineLine2 && <><br /><span className="onb-h1-gold">{headlineLine2}</span></>}
                  </>
                )}
              </h1>
              {story.body && (
                <p className="onb-body-text onb-rise" style={{ maxWidth: 400, animationDelay: '0.6s' }}>{story.body}</p>
              )}
            </div>
          </div>
        </div>
      </div>
      <div className="onb-sticky-actions">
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
