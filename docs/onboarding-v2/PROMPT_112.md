# Prompt 112: Onboarding v2 follow-ups

Paste everything below into Claude Code.

---

## First, before anything else

1. Base: if PR #18 (`prompt-111`) has been merged into `origin/main`, branch from `origin/main`; otherwise branch from `origin/prompt-111`. Work in a fresh worktree (for example `../ConnectHive1-prompt112`, branch `prompt-112`). Never touch, stash or commit the uncommitted files in the main `ConnectHive1` folder.
2. Save this whole prompt, word for word, as `docs/onboarding-v2/PROMPT_112.md`. Commit and push it ("Save Prompt 112 source").
3. Read `CLAUDE.md`, `docs/onboarding-v2/PROMPT_111.md` (the full onboarding spec; the sections named below are the specs for this work) and `docs/onboarding-v2/PROGRESS.md`. Add a "Prompt 112" section to `PROGRESS.md` and keep it current.
4. If your context is summarized or you restart, re-read `PROMPT_112.md` and `PROGRESS.md` before anything else, and continue from the first unfinished item.

## How to run

- **Don't ask Uche anything:** no questions, option menus or permission requests. If something is unclear, pick what best fits `PROMPT_111.md` and the existing code, log it under "Decisions" in `PROGRESS.md`, and keep going. Stop only before production data, billing/checkout/webhook code, or the locked landing page.
- **Keep usage down:**
  - One agent. No subagents, background agents or parallel workers.
  - Open only the files and parts you need.
  - One fix pass per item: build, check once, fix, check once more, commit and push, move on.
- **Repo rules (same as Prompt 111):**
  - Edit only `server/src/`, `client/src/` and `docs/onboarding-v2/`. Never touch the dead duplicates under `server/` outside `src/`.
  - `server/.env` points at the Neon dev branch: don't run `db:migrate`, seeds or anything that touches a real database.
  - Schema changes go in `schema.sql`, idempotent, and in `schemaGuard.js`. Production migrates through Render's Pre-Deploy Command on push.
  - Test server logic on a throwaway PGlite.
  - Don't change billing code (`billingService.js`, webhooks, checkout, reconciliation), match scoring, or the landing page.
- Commit and push after each item to `prompt-112`.

## The work

### 1. Universe panel on your own profile (`PROMPT_111.md` §9.3)

On the signed-in person's **own** profile view only, add a compact "Your Universe" panel:
- the mini Universe, lit with their onboarding purposes (fall back to `profiles.connection_purposes` mapped back to purpose ids when there's no journey)
- "The {Primary}" plus "with {a/an} {Secondary} side"
- "Change", which opens the same identity sheet as screen 08 and saves through `PUT /api/app-onboarding/identity`

Hide the panel when there's no identity. Don't show it on other people's profiles.

### 2. Founder dashboard numbers and unmet demand (`PROMPT_111.md` §10.2)

Fill in the Onboarding section's numbers and the unmet-demand table exactly as §10.2 lists them, in `GET /api/admin/onboarding`:
- Exclude `exclude_from_stats` accounts, site admins and preview journeys.
- Any cohort under 5 shows "fewer than 5".
- Keep the existing switch and tools as they are.
- Show numbers as text, plus a simple bar list for drop-off and purposes. No chart library.

### 3. "More sizes" for the identity card (`PROMPT_111.md` §8)

On screen 11, add the small "More sizes" menu with a 1080×1350 feed version, drawn with the same canvas code as the 1080×1920 card. Share or download it the same way. Fire `identity_card_shared` with `size`.

### 4. "Hive alerts" in notification settings (`PROMPT_111.md` §6.5)

In the existing notification settings, add a "Hive alerts" row that lists the person's `community_alerts` (category label + area, or "Online") with a Remove button each, and an empty state: "You'll see alerts here when you ask to hear about new Hives." Add `GET` and `DELETE /api/app-onboarding/alerts/:alertId` (own alerts only). Removing the last alert sets the journey's `alert_opt_in` to false.

### 5. `onboarding_paused`

Fire `onboarding_paused` once per journey when the tab stays hidden for more than 30 seconds mid-journey (`visibilitychange`, cleared if they come back sooner). If Prompt 110 already fires something similar, make it match this rule rather than adding a second event.

### 6. Alerts for paid Hives, without touching billing

Paid Hives become active inside billing code, so `fireCommunityAlerts` never runs for them. Add a sweep instead:

- Add `hives.alerts_fired_at TIMESTAMPTZ` (idempotent, plus `schemaGuard.js`). `fireCommunityAlerts` / `notifyCommunityAlerts` set it for the Hive when they run.
- **One-time backfill**, guarded by a site setting `community_alerts_backfilled`: on the sweep's first run, set `alerts_fired_at = NOW()` on every existing Hive where it's null, then set the setting. Old Hives never trigger alerts.
- **Sweep:** every 10 minutes, using the same scheduling mechanism the existing jobs use (find how `billingJob` and the other jobs are scheduled and follow it). It finds Hives that are active and discoverable (and published, for paid Hives; use the same status checks discovery uses), have `alerts_fired_at IS NULL`, and were created or last updated in the past 7 days. For each, it calls `notifyCommunityAlerts`.
- The sweep never throws out of the job. Errors are logged with the Hive id.
- Don't edit any billing file.

### 7. Find Your Hive honours `?cat=`

`/find-your-hive?cat=<categoryKey>` (social, professional, travel, project, events/event, specialized) preselects that category in the selector, exactly as if the person had tapped it. Unknown values are ignored. Make "Related communities" on screen 09 link with the right key.

### 8. Navbar menu button on mobile

At 390px the navbar's menu button sticks out past the right edge of the signed-in homepage. Fix it in the navbar's own styles so it sits inside the viewport. Desktop must look exactly the same. Check element bounds, not just `scrollWidth`.

## Verify

1. `node --check` on changed server files; `cd client && npm run build`; `npm run check:theme` is 0; `npm run check:light-regressions` is unchanged except for anything you list.
2. `prompt111-onboarding.mjs`, `prompt110-onboarding.mjs`, `prompt92-plan.mjs` and `prompt93-trial.mjs` still pass.
3. New `server/src/checks/prompt112-onboarding.mjs` on PGlite:
   - dashboard numbers on a fixture, including exclusions and the under-5 rule
   - alerts list/delete are own-only
   - the backfill runs once and marks old Hives
   - the sweep alerts a new paid-style Hive once and never an old one, and survives a throwing notifier
   - `?cat` mapping for every key
4. Screenshots at 390×844 in light mode:
   - the profile panel
   - the dashboard Onboarding section (also at 1440×900)
   - the "More sizes" menu
   - the Hive alerts settings row (with alerts and empty)
   - Find Your Hive opened with `?cat=travel`
   - the homepage navbar at 390 before and after

   Review them once and fix real problems.

## Finish

Push `prompt-112` and open a PR to `main` titled **Onboarding v2 follow-ups**. Don't merge. Report:
- commits and the PR link
- files changed
- check results
- the decisions you logged
- anything you couldn't do and why
