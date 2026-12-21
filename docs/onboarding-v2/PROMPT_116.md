# Prompt 116: Story screen skips by itself, and no more dashes

## First

Branch from `origin/main` into `prompt-116` in a fresh worktree; don't touch the uncommitted files in the main `ConnectHive1` folder. Save this prompt as `docs/onboarding-v2/PROMPT_116.md`, then commit and push it.

Don't ask Uche anything. Decide, log the decision in `docs/onboarding-v2/PROGRESS.md`, and keep going. Use one agent and keep to `client/src/`, plus `server/src/lib/appOnboarding.js` for one option label. Commit and push after each part.

## 1. Screen 05 moves on by itself

Uche ran the preview twice on desktop. Both times, the "Different interests. Different circles." story appeared and then moved on to the next screen without him clicking anything. Earlier in the same run, a different story showed instead of the one his answer should have picked.

**Prove it first** (see `CLAUDE.md`, "Prove the failure"). In Playwright, against a mocked API, run screens 01 → 05 with Friends + Career picked and S1 answered "Some interests, but not everything". Log which screen and which story id is showing every 250ms for 8 seconds after screen 05 appears. Do this for each of these cases:
- clicking Continue on screen 04
- pressing Enter on screen 04's Continue
- double-clicking screen 04's Continue
- the same run a second time without Restart, on a journey that already has `stories_shown`

Report which cases reproduce it.

**Likely causes to check:**
- **The story is recomputed while it's on screen.** In `OnboardingFlow.jsx`, `currentStory` is recalculated from `storiesShown` on every render. When `markStoryShown` updates `storiesShown`, the step re-picks a different story, or none. A journey that already has the story in `stories_shown` (a second pass, Back, or resume) never shows the story its answer should pick.
- **Click-through.** A second click or keypress from screen 04 lands on screen 05's Continue, which sits in the same place on phones.
- **Something else calls `advance()`** without a user action.

**Fix all of these, whichever actually reproduces:**
- **Freeze the story per step.** The first time a story step is reached, choose its story once and save it on the journey: a `story_by_step` JSONB map keyed by step index, saved through `PUT /state`. Add the column idempotently and add it to `schemaGuard.js`. While that step is on screen, and every time it's revisited through Back or resume, show the same story. `selectStory` only excludes stories chosen for *other* steps. Clear a step's entry when the purposes or that step's question answer change.
- **Click-through guard.** For 400ms after a screen enters, ignore clicks and Enter/Space on that screen's primary and Skip buttons. Hide this from screen readers. Don't disable the buttons visually.
- **One advance per step.** Keep a ref that stops `advance()` from running twice for the same step index.
- Make sure nothing calls `advance()` except an explicit Continue, Skip or Back.

Re-run the reproduction cases afterwards. In every case the story stays on screen until Continue or Skip.

## 2. Remove the dashes

Uche doesn't want em dashes (—) or spaced en dashes (–) used as punctuation in any onboarding text people see. That covers the onboarding screens, the homepage "Your TrueHive" module, the identity sheet, the Universe panel and the share card. Rewrite each sentence with a period or a comma. Don't swap in another kind of dash. Comments and code are fine as they are. Known ones:

- Screen 01: "Tell us what you want more of. In about two minutes we’ll show you real Hives worth joining. No long forms."
- Screen 02 desktop panel: "Each part of your life can have its own circle. Pick what matters now and change it any time."
- E3 option in `server/src/lib/appOnboarding.js` (and its client mirror): "Nothing, I attend regularly"

Grep for the rest in `client/src/pages/onboarding/`, `client/src/components/onboarding/` and the onboarding strings in `stories.js` and `onboardingData.js`, and fix each one. Middle dots (·) as separators stay.

## Verify

- `npm run build`, `npm run check:theme` = 0, and `prompt111-onboarding`, `prompt111-stories` and `prompt114-onboarding` pass. Add the reproduction from Part 1 as a Playwright check file under `client/scripts/` so it can be re-run.
- Grep the built client for "—" inside onboarding strings: 0.
- Screenshots at 1440×900 of screens 01 and 02, and screen 05 three seconds after arrival, saved to `docs/onboarding-v2/screenshots/p116-*.png`.

## Finish

Push `prompt-116` and open a PR titled **Onboarding: story screen stays put, no dashes**. Don't merge. Report:
- which reproduction cases failed before the fix, and the cause you found
- the commits and the PR link
- the files changed
- the screenshot paths
