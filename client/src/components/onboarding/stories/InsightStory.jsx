import Universe from '../Universe.jsx';
import { LIFE_CHAPTER_OPTIONS } from '../../../pages/onboarding/onboardingData.js';

const CATEGORY_SHORT_LABEL = {
  friends: 'Friends', career: 'Career', travel: 'Travel',
  projects: 'Projects', events: 'Events', passions: 'Passions',
};

// Format 5: a card quoting the person's own answers back to them — private,
// never shown anywhere else. The headline/body that follow it are rendered
// generically by StoryScreen (same as every other format), using the
// headlineText/headlineGoldPhrase selectStory already resolved.
export default function InsightStory({ purposes = [], lifeChapter = [] }) {
  const categoryChips = purposes.filter(p => p !== 'explore').map(p => CATEGORY_SHORT_LABEL[p] ?? p);
  const chapterChips = lifeChapter.map(id => LIFE_CHAPTER_OPTIONS.find(o => o.id === id)?.label).filter(Boolean);

  return (
    <div className="onb-story-visual onb-insight-card">
      <Universe lit={purposes} size="mini" />
      <div className="onb-insight-card-text">
        <p className="onb-eyebrow" style={{ textAlign: 'left' }}>Your insight</p>
        <p className="onb-insight-lead">From what you’ve told us so far</p>
        <div className="onb-insight-chips">
          {[...categoryChips, ...chapterChips].map((label, i) => (
            <span key={i} className="onb-insight-chip">{label}</span>
          ))}
        </div>
      </div>
    </div>
  );
}
