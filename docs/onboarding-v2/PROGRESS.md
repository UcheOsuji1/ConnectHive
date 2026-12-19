# Onboarding v2 — build progress log

**Resume protocol:** the full Prompt 111 execution document (context,
decisions, shared visual spec, all 11 phases, Appendices A-E) is saved
verbatim at `docs/onboarding-v2/PROMPT_111.md`. On any context reset or
restart, read that file and this one before doing anything else — the
appendices are the approved copy; use them exactly, never reconstruct
them from memory.

Branch: `prompt-111`, based on `origin/prompt-110` (`ba4e3ea` — not yet merged
to `main` as of this phase). Working tree: `C:\Users\osuji\ConnectHive1-prompt111`
(a separate git worktree; `node_modules` for `client/` and `server/` are
Windows junctions into the sibling `ConnectHive1-prompt110` worktree's copies,
since their `package-lock.json`s are byte-identical).

Per the prompt's own instruction: ambiguous calls are decided here and the
build keeps going; only production data, billing/checkout code, or the
locked landing page would stop it outright. None of those were touched.

## Phase 0 — foundation fixes + flag (done)

- **`app_onboarding_v2` site setting** (`'off' | 'testers' | 'everyone'`,
  default `'testers'`) replaces Prompt 110's env-only flag.
  `server/src/lib/appOnboardingAccess.js`: `isPrivilegedTester(user)` (site
  admin / `+alias` of a site admin / `exclude_from_stats` account) and
  `appOnboardingV2For(user)` (env override → setting → tester bypass under
  `'testers'`). `APP_ONBOARDING_V2=true` env still hard-overrides everything,
  same convention as other env flags in this codebase.
- **`onboarding.needed`** replaces Prompt 110's `!hasProfile` redirect
  trigger. Real waitlist sign-ups write a `profiles.full_name` row immediately
  on joining, so `hasProfile` was true almost right away and the old redirect
  rarely fired. `needed` is now server-computed in `authController.js`'s
  `getMe`: `appOnboardingV2 && accessStatus !== 'waiting' && journeyStatus !==
  'completed' && !profileFinished`. `client/src/components/RequireAuth.jsx`
  and `client/src/lib/firstRunPath.js` both switched from `!hasProfile` to
  `onboarding.needed`.
- **Decision:** `profileFinishedSql(alias)` (new `server/src/lib/
  profileFinished.js`) is shared between `getMe` and the signup funnel
  (`funnelController.js`), and drops the `skills` requirement that the
  funnel's old inline copy had — onboarding v2 defers skills entirely to the
  homepage checklist (Phase 9), so "finished" can't require something
  onboarding itself never asks for.
- **Schema**: 14 new `app_onboarding_journeys` columns (route/step
  tracking, identity, saved Hives/drafts, plan choice, rec count, alert
  opt-in, stories shown, preview flag, home-dismissed timestamp), all via
  idempotent `ADD COLUMN IF NOT EXISTS`; `community_alerts` table (Phase 6,
  added early since it colocated cleanly); `app_onboarding_v2` site-setting
  seed row. `schemaGuard.js` updated to check all 14 new columns at boot.
- **Preview mode** (`GET /api/app-onboarding?preview=1`): silently ignored
  for anyone who isn't a privileged tester, so the query param itself never
  leaks who's privileged. Sticky once set (`is_preview = is_preview OR
  $2::boolean`).
- **`DELETE /api/app-onboarding`**: own journey + responses, tester/admin
  only — 403 (not 404) for anyone else, since this endpoint's existence
  isn't sensitive the way a disabled tool or a pair-chat is.
- **Removed**: `POST /app-onboarding/complete-handoff` and its route/
  controller — v2 users never leave the journey after `life_chapter` into
  `/profile-setup`; that hand-off only existed because Prompt 110 stopped at
  screen 03. `prompt110-onboarding.mjs` updated to drop its now-dead
  complete-handoff test block and the stale path from its 403-sweep.

## Phase 1 — question bank + adaptive route + screen 04 (done)

- **`QUESTIONS`** (`server/src/lib/appOnboarding.js`) expanded to the full
  Appendix A bank (`U2, L1, S1-S3, N1-N3, T1-T3, P1-P3, E1-E3, X1-X3`).
  **Decision:** only `U2, S1, S3, N2, N3, T1, T2, P1, P2, E1, E2, X1, X2`
  are wired into `buildRoute` (`ROUTED_QUESTION_IDS`) per the spec's "at
  launch the route uses..." list; `S2, N1, T3, P3, E3, X3` stay registered
  (validated, available to the future admin Question Manager) without being
  routed yet.
- **`buildRoute`/`resolvePrimaryPurpose`** (new `server/src/lib/
  appOnboardingRoute.js`, mirrored at `client/src/pages/onboarding/
  route.js` — display-only on the client, never trusted for writes): 1-2
  purposes skip U2 entirely (primary = canonical-first); 3+ purposes ask U2,
  and an answered/selected U2 wins over canonical-first. Verified the
  7-question-screen budget holds for 1/2/6-purpose and `explore` routes
  (max observed: 5, for 6 purposes).
  `server/src/controllers/appOnboardingController.js`'s `putState`/
  `putAnswer` recompute `route`/`primary_purpose` server-side on every
  purpose change or U2 answer, prune stale responses outside the new route
  (`questionsForRoute`), and reject any answer for a question outside the
  current route.
- **Screen 04** (`client/src/pages/onboarding/screens/QuestionScreen.jsx`)
  is a real implementation: single-choice (`role="radio"`) vs. multi-select
  (`role="checkbox"`) rows, U2's dynamic purpose-based options, a "Then one
  question about X" hint computed from the remaining route.
- **Decision:** screens 05–12 (`StoryScreen`, `DemoScreen`,
  `EssentialsScreen`, `UniverseScreen`, `DiscoverScreen`,
  `MembershipScreen`, `ShareScreen`, `FinalWelcomeScreen`) are placeholder
  components for this phase only — a heading plus one `ctx.advance`-wired
  button — purely to keep `OnboardingFlow.jsx`'s route-aware shell
  buildable while later phases replace them one at a time. Each carries a
  `// Placeholder pending Phase N` comment.

## Verification run after Phase 0 + 1

- `node --check` clean on all touched/new server files.
- `server/src/checks/prompt110-onboarding.mjs`: 26/26 (updated for the
  removed hand-off).
- `server/src/checks/prompt111-onboarding.mjs` (new): 84/84 — flag matrix
  (setting × admin/+alias/excluded/normal), `onboarding.needed`
  transitions, `DELETE /` tester-only, route building for 1/2/6 purposes +
  explore, question-budget cap, pruning on purpose/U2 change, out-of-route
  rejection, option validation (including U2's dynamic options and E3's
  exclusive-option combination rule).
- `prompt92-plan.mjs` (33/33) and `prompt93-trial.mjs` (49/49) still pass —
  confirms Phase 0/1 didn't touch billing/trial code paths.
- Client: `npm run build` succeeds (only the pre-existing chunk-size
  warning); `node scripts/check-theme.mjs` passes across 70 files.

## Lean-run overrides (from Uche's "Resume Prompt 111 (lean run)" header)

These override `PROMPT_111.md` wherever they differ:

- One agent only: no subagents or background agents. Narrow reads. One
  fix pass per phase: build, check once, fix, check once more, commit.
- **Phase 11 screenshots (reduced):** every new screen at 390×844 in
  Notebook (light); screens 05, 09 and 10 also at 1440×900 and in Workshop
  (dark); the homepage module once per theme. Review once, fix real
  problems only.
- **PGlite:** one test file (`prompt111-onboarding.mjs`), Phase 11.3 cases.
- **Deferred (report as follow-ups, don't build):** 9.3 profile Universe
  panel; 10.2 founder-dashboard numbers and unmet-demand table (the
  Off/Testers/Everyone switch, "Preview onboarding" and "Reset my journey"
  are still built); 8's "More sizes" menu (1080×1920 only); 6.5's "Hive
  alerts" settings row (table, screen-09 switch and firing still built);
  10.1's `onboarding_paused`.

## Phase 2 — story engine + screen 05 (done)

- `client/src/pages/onboarding/stories.js`: the Appendix B library verbatim
  plus `selectStory({ slot, purposes, primaryPurpose, responses,
  lifeChapter, shown, preview })`. Five format components under
  `client/src/components/onboarding/stories/` (Honeycomb, Chat, Statistic,
  Aspirational, Insight). `StoryScreen.jsx` renders the because-chip, the
  format body, the two-line headline (second line gold) and the body.
- `stories_shown` round-trips through `GET /` and `PUT /state` (validated:
  array of ≤20 strings). A story is marked shown only when the person leaves
  the screen (Continue/Skip), so a refresh mid-screen re-picks the same one.
- **Decision:** Appendix B gives the two statistics (`social.stat`,
  `career.stat`) no trigger. In preview only, the primary slot for
  friends/career surfaces the statistic first so an admin can actually
  review it with its "Draft · verify source" badge; outside preview,
  unverified statistics are never returned. At most one statistic per
  journey either way.
- **Decision:** `travel.solo`, `projects.who`, `events.together` and
  `passions.grow` have no because-chip in Appendix B, so none is invented;
  a default-fallback story drops its chip when the triggering question was
  skipped.
- Checks: `client/src/checks/prompt111-stories.mjs` 31/31; build passes;
  `check:theme` 0 across 70 files.

## Phase 3 — product demo, screen 06 (done)

- `DemoScreen.jsx` with Match · Chat · Plan tabs; Appendix C content
  verbatim in `client/src/pages/onboarding/demoContent.js`, picked by
  primary purpose (explore or none → friends). The Example badge is always
  visible; initials only, no photos; "Request to join", "I'm in" and
  "Maybe" are inert (`aria-hidden`) so nothing looks actionable.
- New shared `components/onboarding/Segmented.jsx` (real buttons,
  `aria-pressed`), reused by screens 07 and 10.
- **Fix:** the progress label's "Almost done" now starts at screen 09
  (`discover`) as the shared spec says; it previously started two steps
  from the end (screen 11).
- **Fix:** `StoryScreen` now fires `screen_completed` on Continue, like
  every other screen.
- Checks: build passes; `check:theme` 0. Visual review is in Phase 11.

## Phase 4 — essentials + profile write, screen 07 (done)

- `GET/POST /api/app-onboarding/essentials` in the new
  `server/src/controllers/appOnboardingStepsController.js` (all Phase 4+
  endpoints live there). Helpers in `server/src/lib/appOnboardingEssentials.js`
  (suggestions, taxonomy set, purpose/meet-pref mappings, interest merge).
- `server/src/lib/interestTaxonomy.js`: a server mirror of
  `client/src/data/interestTaxonomy.js` (same pattern as
  `collabVocabulary.js`); the check asserts the two stay identical.
- Profile write touches only full_name, age, location, latitude/longitude,
  interests, connection_purposes, social_preferences, deep_dive_answers,
  updated_at. Photo, bio, skills, links etc. are never in the statement.
- Place validation reuses `resolveLocationMetro` (rejects a metro key that
  doesn't match the text) plus `getOpenMetros()`.
- **Decision:** preview writes nothing whenever the journey is `is_preview`
  (not only when the profile was already finished at journey start; that
  state isn't stored and preview is tester-only anyway).
- **Decision:** `GET /essentials` also returns `selectedInterests` (the
  person's existing taxonomy interests, max 5) so a re-run starts with them
  picked; otherwise the merge rule would silently drop existing interests
  that happen to be in the suggestion set. It also returns `industry`
  (existing Deep Dive industry) and `openMetroKeys` so the area picker can
  flag an out-of-area place before submitting.
- **Decision:** an existing `deep_dive_answers.professional` keeps every
  other answer and only gets `industries` replaced; with none, the object is
  built through `normalizeDeepDive('professional', …)` so it has the exact
  Deep Dive shape.
- **Decision:** `needs_birthday` is built as specified (409, inline
  `BirthdayInput`, POST `/api/auth/consent`, retry) but is effectively
  unreachable: `requireConsent` already blocks every `/api` call from an
  account with no birth date.
- Prompt 109's "Who matches you" cache isn't on this branch, so there's
  nothing to invalidate.
- New shared `components/onboarding/icons.jsx` (check, pin, chevron,
  bookmark, share, pencil) for screens 07–12.
- Checks: `prompt111-onboarding.mjs` 118/118 (34 new: taxonomy mirror,
  suggestions, validation of every field, merge keeps photo/bio/skills/
  links, age from DOB, geocode via cache, interest merge, purpose and
  meet-pref mapping, industry in Deep Dive with other answers kept, waitlist
  meet_pref, online-only, explore → six keys, needs_birthday, preview writes
  nothing); build passes; `check:theme` 0.

## Phase 5 — Universe and identity, screen 08 (done)

- `server/src/lib/appOnboardingIdentity.js`: `computeIdentity` implements
  every Appendix D rule; ties follow the canonical order through a stable
  sort. `POST /identity` computes and stores it (and returns up to 3 of the
  person's interests for the chips); `PUT /identity` validates both ids,
  rejects secondary = primary, and sets `identity_overridden`. An overridden
  identity is never rescored.
- `UniverseScreen.jsx`: large Universe (soft for explore), staggered reveal,
  "Change it" sheet (main side + optional second side incl. "No second
  side"), "See Hives picked for you" and "Share my card". Desktop split
  with the Universe at 1.4×.
- Shell: the top row on 08 is logo + wordmark and "Skip" (no progress bar).
  "Share my card" jumps to 11 and remembers 09 as the return point; on 11,
  Back, Continue and "Not now" go back to 09 in that case. Otherwise "Not
  now" goes to `welcome_final`. The return point is in memory only: a
  refresh on 11 falls back to the normal order (decision: not worth a new
  column).
- **Decision:** the +1 community-builder point for a saved draft is applied
  whenever `POST /identity` runs with a draft on the journey and the
  identity isn't overridden. In the normal order the draft is saved on 09,
  after 08, so it only counts on a later re-run; no rescoring happens at the
  share step to avoid the identity changing under the person after reveal.
- New `client/src/pages/onboarding/labels.js` → `interestLabel` (only strips
  a leading non-letter token, so a free-text interest from an older profile
  isn't cut).
- Checks: `prompt111-onboarding.mjs` 132/132 (14 new: the five Appendix D
  cases, the 3-point secondary threshold, the minor rules, skipped answers,
  POST/PUT /identity storage, validation, no rescoring after an override,
  404 without a journey); build passes; `check:theme` 0.

## Next

Phase 6 (discovery + ranking extraction +
fallback + drafts + community alerts), Phase 7 (membership from live
billing), Phase 8 (share/referral card), Phase 9 (completion + homepage
module), Phase 10 (event registry + founder-dashboard switch and tools),
Phase 11 (lean verification pass).
