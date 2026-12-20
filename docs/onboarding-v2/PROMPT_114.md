# Prompt 114: Onboarding v2 polish (desktop layouts, animation timing, interests)

Paste everything below into Claude Code.

---

## First

1. Branch from `origin/main` (PRs #18–#20 are merged; onboarding v2 is live for testers only) into `prompt-114`, in a fresh worktree (for example `../ConnectHive1-prompt114`). Never touch, stash or commit the uncommitted files in the main `ConnectHive1` folder.
2. Save this prompt, word for word, as `docs/onboarding-v2/PROMPT_114.md`. Commit and push it. If your context is summarized or you restart, re-read it and `docs/onboarding-v2/PROGRESS.md` before anything else. `docs/onboarding-v2/PROMPT_111.md` is the full onboarding spec; its "Shared visual spec" and screen sections are the approved design.
3. Add a "Prompt 114" section to `PROGRESS.md` and keep it current.

## How to run

- **Don't ask Uche anything.** Decide from `PROMPT_111.md`, log decisions in `PROGRESS.md`, and keep going.
- **Keep usage down:** one agent (no subagents or background agents); one fix pass per part.
- **Scope:** client changes, plus the one small server change in Part 1. Same repo rules as before:
  - only `server/src/`, `client/src/` and `docs/onboarding-v2/`
  - no database commands
  - no billing, checkout or matching changes
  - landing page untouched
  - `npm run check:theme` stays at 0
- Commit and push after each part.

## What Uche saw when he tested it on truehive.app

1. **Interests were already picked on screen 07.** His preview showed 5 of his existing profile interests pre-selected. New people should always start with nothing picked.
2. **The animations skip past too quickly.** The honeycomb and story animations are over before the screen has really appeared, and text shows up at the same time as the visuals.
3. **Desktop doesn't match the approved design:**
   - On screen 02, the left panel stops partway down the page and leaves a blank strip under it. The question and cards float far to the right with a big empty gap, and the Back button and progress bar sit top-left over the panel instead of in the right column.
   - On screen 05, there's no header row and no Back button, and Continue is a wide button centred under everything instead of sitting under the text.

## Part 1: never pre-select interests

- `GET /api/app-onboarding/essentials` must stop returning the profile's existing interests as `selectedInterests`. Add `essentials_interests JSONB` to `app_onboarding_journeys` (idempotent, plus `schemaGuard.js`). Save the chosen list there in `POST /essentials`, including in preview, where nothing else is written. Return `selectedInterests` only from that column, so going Back to screen 07 shows what they picked in this journey, and a first visit shows nothing picked.
- Keep the name and area prefill as they are.
- Keep the profile merge in `POST /essentials` exactly as it is: earlier profile interests are still kept on the profile; they just aren't pre-selected on screen.
- Add a PGlite check: a user whose profile already has interests gets `selectedInterests: []` on the first `GET`, and their own list after a `POST`.

## Part 2: animation timing

Timings to use (all still skipped under `prefers-reduced-motion: reduce`):

- **Start only once the screen is in place.** Visual animations on a screen start 0.3s after the screen's own enter transition finishes, and never while a loading state shows. Use a small `useScreenReady()` hook in the flow shell that flips after the transition plus 300ms, and add the animating classes only once it's true.
- **Honeycomb story (05):**
  - Clusters stagger 0.45s apart, each taking 0.6s.
  - The dashed lines draw in over 0.5s (stroke-dashoffset) just before their cluster.
  - The "You" hexagon appears first.
  - Text follows: headline line 1 at 1.8s, line 2 at 2.2s, body at 2.6s.
- **Group chat story:** messages 0.6s apart. The divider gets a 0.3s pause before it. The headline comes 0.4s after the last message.
- **Statistic story:** count up over 1.2s. Headline 0.3s after the count finishes.
- **Aspirational story** and **screen 01 / 08 Universe:**
  - Cells stagger 0.22s apart, each taking 0.6s, so the whole assembly takes about 2.2s.
  - Screen 01's text rises at 2.4s.
  - Screen 08's identity text rises at 2.6s; chips and the "Change it" link at 3.3s.
- **Screen 12:** the logo scales in over 0.8s with a soft glow pulse. The headline follows at 1.0s.
- **Buttons stay clickable the whole time** (they can fade in, but never block). Skip and Continue work immediately.
- Re-check that the `.onb-shell * { animation: none !important }` rule exists only inside the reduced-motion media query.
- Record a short screen video (Playwright video) of screens 01, 05 (honeycomb and chat) and 08 at 1440×900, saved under `docs/onboarding-v2/videos/`, and confirm the timings by watching it. Screenshots can't show motion.

## Part 3: desktop layouts (≥1024px) to match the approved design

Check every screen at 1440×900 **and** 1920×1080. No blank strips, no panels that stop short, and no content stranded far from its controls.

**Shared desktop frame** for every screen except 02 and 05 (they have their own below):
- Page padding 40px 72px 36px. Height at least 100vh; flex column.
- Header row:
  - left: the Back button (44px; omitted on 01, 08 and 12) followed by the logo (30px `TrueHiveMark`) + wordmark (26px)
  - right: the progress bar (280px) with its time label, and the screen's Skip link if it has one
- Main content: a centred column with max width 560px, vertically centred in the space between the header and the bottom.
- Actions sit inline at the bottom of that column, full column width, not sticky.
- Discover (09) uses a 1080px-wide grid instead, and Membership (10) a 900px-wide two-column grid, as `PROMPT_111.md` says.

**Screen 02 (Purpose), desktop split:**
- The left panel is 500px wide and **full viewport height** (`min-height: 100vh`, sticky top if the right side scrolls), `--th-raised`, with a 1px `--th-border` right border and 40px 56px padding. From the top it holds:
  - logo + wordmark
  - the large labelled Universe, centred in the free space
  - the eyebrow "Your Universe", "One life. Many communities." and the supporting line
- The right column has 40px 72px 36px padding, as a flex column:
  - **top row:** Back + the 280px progress bar (inside the right column, not over the panel)
  - **middle:** a content block, max width 880px, centred horizontally and vertically in the remaining space, holding the H1 (44px), the subline, the 3-column card grid, and the 280px "I'm just exploring" pill
  - **bottom row**, pushed down with `margin-top: auto`, right-aligned: "Your progress saves as you go" + a 220px Continue
- Remove the mini Universe beside the H1 on desktop; the left panel already shows it.

**Screen 05 (Story), desktop split:**
- Page padding 40px 72px 36px, full height.
- Header row: logo + wordmark on the left; the progress bar (280px) + Skip on the right.
- Body, vertically centred in the remaining space, max width 1180px, centred: a row with a 72px gap:
  - **left:** the visual panel, 560×480, `--th-raised`, 1px `--th-border`, 28px radius, the visual centred (honeycomb scaled about 1.45; chat and insight panels at natural size)
  - **right**, left-aligned: the because-chip, the H1 at 60px (second line gold), the body at 17px (max 460px), then a row with the **Back** button + a **220px Continue**
- No full-width Continue under everything.

**Screens 01, 03, 08 and 12** on desktop follow the shared frame, but their content stays centred text, as on mobile. **Screen 08** uses its split (Universe left about 1.4×, identity text and buttons right), as `PROMPT_111.md` says.

## Part 4: tiny copy fix

In `MessageNotificationSettings.jsx`, change "Private Messages badge" to "Private messages badge", to match "Private message reminders".

## Verify

1. `npm run build`; `npm run check:theme` is 0; `prompt111-onboarding`, `prompt112-onboarding` and the new Part 1 check pass.
2. Screenshots at **1440×900 and 1920×1080**, light mode, of screens 01–12, plus 02, 05 and 09 in dark, saved to `docs/onboarding-v2/screenshots/p114-*.png`. Also 390×844 of 02, 05 and 07, to confirm mobile didn't change apart from the interests.
3. Review every screenshot once. Fix:
   - empty strips or panels that stop short
   - content far from its controls
   - overflow, checked by element bounds
   - anything that doesn't match the layout above
4. The videos from Part 2.

## Finish

Push `prompt-114` and open a PR titled **Onboarding v2 polish: desktop, animation timing, interests**. Don't merge. Report:
- the commits
- the PR link
- the files changed
- the check results
- the screenshot and video paths
- the decisions you logged
