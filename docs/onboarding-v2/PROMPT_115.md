# Prompt 115: Onboarding numbers and apostrophes

Paste everything below into Claude Code.

---

## First

Branch from `origin/main` into `prompt-115` in a fresh worktree (don't touch the uncommitted files in the main `ConnectHive1` folder). Save this prompt as `docs/onboarding-v2/PROMPT_115.md`, commit and push it. Don't ask Uche anything; decide, log in `docs/onboarding-v2/PROGRESS.md`, and keep going. One agent, client only (`client/src/`), one fix pass.

## 1. Numbers in Cormorant Garamond look wrong

The Google Fonts build of Cormorant Garamond only has old-style figures, and `font-variant-numeric: lining-nums` has no effect on it. On screen 05's statistic, "61%" reads as "6I%". The same font draws the prices on screen 10 (`$7.99`, `$69.99`), where the figures drop below the line.

Fix it for onboarding:
- Load the **Cormorant** family (weights 600 and 700) next to the existing fonts, the same way Cormorant Garamond is loaded. Its figures are lining by default and it looks almost the same. Use it only for big numbers:
  - `.onb-statistic-figure`
  - the plan price on screen 10 (`.onb-plan-price` and whatever renders the amount)
  - any other onboarding element whose text is mainly digits in a serif (grep `app-onboarding.css` for Cormorant rules and check each one that can show a number)
- If Cormorant turns out to have the same problem when you screenshot it, use DM Sans 700 for those numbers instead, and log that.
- Leave headings that are words alone.

## 2. Straight apostrophes in onboarding copy

Some onboarding copy uses straight apostrophes and quotes (`isn't`, `don't`, `I'm`, `"let's hang out."`), and in Cormorant they look like typewriter marks. In `client/src/pages/onboarding/stories.js`, `onboardingData.js` and the onboarding screen components, change every apostrophe in visible copy to `’`, and quotes to `“ ”`. Change only text strings people see, never keys, ids or code. Check that `prompt111-stories` still passes, and update its expected strings if it compares copy.

## Verify

- `npm run build`, `npm run check:theme` is 0, and `prompt111-stories` passes.
- Screenshots at 1440×900, light, saved to `docs/onboarding-v2/screenshots/p115-*.png`:
  - screen 05 statistic (preview mode, so the draft statistic shows)
  - screen 05 group chat
  - screen 10 monthly and annual
  - screen 06 demo
- Check that "61%" reads as sixty-one, and that the prices sit on the line.

## Finish

Push `prompt-115` and open a PR titled **Onboarding: lining numbers and curly apostrophes**. Don't merge. Report the commit, the PR link, the files changed and the screenshot paths.
