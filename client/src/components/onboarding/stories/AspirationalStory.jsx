import Universe from '../Universe.jsx';
import { CANONICAL_PURPOSE_ORDER } from '../../../pages/onboarding/onboardingData.js';

// Format 4: the large Universe with every cell lit gold, assembling with
// the same stagger Universe.jsx already uses for the welcome screen.
export default function AspirationalStory() {
  return (
    <div className="onb-story-visual onb-aspirational">
      <Universe lit={CANONICAL_PURPOSE_ORDER} size="large" animate />
    </div>
  );
}
