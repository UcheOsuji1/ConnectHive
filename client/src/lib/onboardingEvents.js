import posthog, { isPostHogEnabled } from './posthog';

// Prompt 110 — app onboarding v2 analytics. A no-op when PostHog is
// disabled, and never throws: analytics must never block the flow. The
// frozen event list below is the only thing trackOnboarding will send —
// an unlisted name is refused (and warned about in dev) so aliases can't
// creep in over the four-part rollout.
// Appendix E (Prompt 111) — the canonical event registry, shared by every
// screen from 01 to 12 plus the homepage module. Nothing here is an alias:
// each name is used by exactly one call site family. trackOnboarding refuses
// anything not on this list, so a typo or an invented name is dropped (with
// a dev-only warning) instead of silently reaching PostHog.
export const ONBOARDING_EVENTS = Object.freeze([
  'onboarding_started', 'onboarding_resumed', 'onboarding_paused', 'onboarding_restarted',
  'onboarding_completed', 'onboarding_error',
  'screen_viewed', 'screen_completed', 'screen_skipped', 'back_navigation_used',
  'purpose_selected', 'purpose_changed',
  'question_viewed', 'question_answered', 'question_skipped',
  'personalization_saved', 'validation_failed',
  'story_viewed', 'story_completed', 'story_skipped',
  'statistic_viewed', 'statistic_source_opened', 'animation_completed', 'animation_skipped',
  'personalized_insight_viewed',
  'product_demo_started', 'demo_interacted', 'product_demo_completed',
  'universe_viewed', 'universe_interacted', 'identity_revealed', 'identity_card_created',
  'identity_card_shared', 'identity_card_flipped', 'magic_moment_viewed',
  'hive_recommendations_viewed', 'recommended_hive_clicked', 'recommended_hive_saved',
  'no_exact_match_found', 'hive_draft_generated', 'hive_draft_saved', 'community_alert_opted_in',
  'paywall_viewed', 'paywall_dismissed', 'billing_period_selected', 'free_plan_selected',
  'plus_plan_selected', 'checkout_started',
  'referral_offer_viewed', 'referral_link_created', 'content_shared',
  'homepage_entered', 'personalized_homepage_viewed', 'tutorial_started', 'tutorial_step_completed',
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
