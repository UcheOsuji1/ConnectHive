import posthog, { isPostHogEnabled } from './posthog';

// Prompt 110 — app onboarding v2 analytics. A no-op when PostHog is
// disabled, and never throws: analytics must never block the flow. The
// frozen event list below is the only thing trackOnboarding will send —
// an unlisted name is refused (and warned about in dev) so aliases can't
// creep in over the four-part rollout.
export const ONBOARDING_EVENTS = Object.freeze([
  'onboarding_started',
  'onboarding_resumed',
  'screen_viewed',
  'screen_completed',
  'screen_skipped',
  'back_navigation_used',
  'purpose_selected',
  'purpose_changed',
  'question_viewed',
  'question_answered',
  'question_skipped',
  'onboarding_error',
]);
const EVENT_SET = new Set(ONBOARDING_EVENTS);

export function trackOnboarding(eventName, props = {}) {
  try {
    if (!EVENT_SET.has(eventName)) {
      if (import.meta.env.DEV) console.warn(`[onboardingEvents] "${eventName}" is not in ONBOARDING_EVENTS — dropped.`);
      return;
    }
    if (!isPostHogEnabled) return;
    posthog.capture(eventName, { onboarding_version: 'v1', ...props });
  } catch { /* analytics must never block the onboarding flow */ }
}
