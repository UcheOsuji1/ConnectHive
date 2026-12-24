# Prompt 120: "What usually gets in the way?" for everyone, and the answer back

Built directly from the approved canvas frames "04b What gets in the way" and "04c How TrueHive fixes it" (TrueHive onboarding screens canvas, row "The pain point, redone").

## What changed
1. **B1, asked in every route** right after the first story. Up to two picks, private. "Meeting people in my industry" shows only with Career. S3 and N3 are no longer routed; Friends asks S2 and Career asks N1 as their second question.
2. **The `fix` screen** follows B1 and answers it: a live demo of the Hive feature that handles that problem, the answer said back, a second pick in one line, and the Pew 61% figure for Friends pickers.
3. **Carry-through, private:** a closing line in the screen 08 paragraph (onboarding only), a nudge and a first reason on screen 09 from real Hive data, a first-week tip on the homepage, and per-option counts on the founder dashboard.

## Privacy
B1 never reaches the card front, the profile card, a share image, another member or PostHog. The paragraph line uses the same `context=onboarding` door as the life chapter. Screen 09 reasons describe the Hive, never the answer.

## Files
- Server: `lib/appOnboarding.js` (B1, routing, validation, `fix` screen), `lib/appOnboardingRoute.js`, `lib/blockerCopy.js`, `lib/blockers.js`, `lib/identityCard.js`, `lib/onboardingStats.js`, `controllers/appOnboardingStepsController.js`, `checks/prompt120-blockers.mjs`, `checks/prompt111-onboarding.mjs` (route expectations).
- Client: `pages/onboarding/screens/BlockerScreen.jsx`, `screens/FixScreen.jsx`, `fixContent.js`, `components/onboarding/fix/FixDemo.jsx`, `styles/onboarding-fix.css`, `OnboardingFlow.jsx`, `onboardingData.js`, `route.js`, `stories.js`, `components/onboarding/HomeOnboardingModule.jsx`, `styles/app-onboarding.css`, `pages/AdminDashboardPage.jsx`, `scripts/check-theme.mjs`.

## No schema change
B1 is a row in `app_onboarding_responses` like every other answer. Nothing to migrate.
