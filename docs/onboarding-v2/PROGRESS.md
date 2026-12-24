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
- **Decision (revised in Phase 8):** the +1 community-builder point for a
  saved draft is applied whenever `POST /identity` runs with a draft on the
  journey and the identity isn't overridden. Screen 11 calls it again, which
  is the "re-evaluated at the share step" Appendix D asks for. With X3 not
  routed, community builder can reach at most 1 point, so in practice this
  never changes what was revealed on 08.
- New `client/src/pages/onboarding/labels.js` → `interestLabel` (only strips
  a leading non-letter token, so a free-text interest from an older profile
  isn't cut).
- Checks: `prompt111-onboarding.mjs` 132/132 (14 new: the five Appendix D
  cases, the 3-point secondary threshold, the minor rules, skipped answers,
  POST/PUT /identity storage, validation, no rescoring after an override,
  404 without a journey); build passes; `check:theme` 0.

## Phase 6 — Hive picks, fallback, drafts, alerts, screen 09 (done)

- **Ranking extraction (§6.1):** `server/src/lib/hiveRanking.js` holds
  getSuggestions' candidate query, distance filter and scoring, moved
  verbatim. `getSuggestions` is now: `rankHivesForUser` (top 15) → sample 3
  → `presentRankedHives` → `withPaidOffers`. The new options
  (`categoryKeys`, `radius: 'none'`, `areaMetroKeys`, `onlineOnly`,
  `limit: null`) are no-ops at their defaults. No scoring function, weight or
  sampling rule changed.
- **Decision:** `rankHivesForUser` returns the scored entries; the display
  rows (members loaded, rescored, reasons, collab) come from
  `presentRankedHives`, only for the Hives actually shown, exactly as before.
  Building full rows for all 15 would add a member query per Hive.
- **Decision:** `hiveRanking.js` imports `CATEGORY_KEY_FOR_NAME`,
  `resolveCollabAnswers`, `loadRolesByHive` and `buildCollabCardData` (now
  exported, unchanged) from `hivesController.js`, which imports it back. The
  cycle is safe because neither module uses the other's exports while it's
  being evaluated; moving those helpers would have meant a much larger diff
  in a 3,600-line controller.
- **Equivalence check:** a frozen copy of the pre-extraction getSuggestions
  lives in the check; both run with the same seeded `Math.random` on a
  6-Hive fixture, with and without a refine query, and the JSON must match
  byte for byte. `prompt71b.mjs` (30/30) also still passes.
- **Recommendations (§6.2):** top 3 sorted by score with a hive_id
  tie-break (deterministic). Response carries display fields only
  (`toDisplayHive`); reasons go through `sanitizeReasons` (drops anything
  mentioning a score or a percentage, max 3). `?scope=widen|online` serves
  "Widen your area" / "Meet online" in place.
- **Decision:** a person whose profile location is "Online" (chose online
  only on 07) gets online Hives only, and no widen/online fallback rows.
- **Decision:** purpose → Hive category key uses `event` for events (the
  Hive category key), while `connection_purposes` keeps `events` (the
  profile key), as each existing table already does.
- **Decision:** area short names: "Long Beach" for Long Beach, "OC" for a
  small list of Orange County cities, "LA" for the rest of the
  `los-angeles` metro (the metros table has no short names or counties).
  "Widen your area" names the launch metro "LA, Orange County and Long
  Beach".
- **Draft names (§6.4):** emoji stripped, the part after " / " dropped,
  filler words dropped (culture, scene, lovers, trying, new, …), first two
  words kept, title-cased with acronyms kept. "☕ Coffee culture" in LA →
  "LA Coffee Club"; "🤖 AI / Machine Learning" in OC → "OC AI Network";
  online-only → "Online … Circle" with "online every week". Explore with no
  primary purpose → a Social "Club". A saved draft replaces the suggestion.
- `CreateHivePage.jsx`: one `useEffect`, only when `?fromDraft=onboarding`
  is present, fills name, category, description, tags and meeting type from
  `GET /api/app-onboarding` (which now also returns `hiveDraft`,
  `savedHiveIds`, `identity`, `planChoice`, `alertOptIn`). Nothing else in
  Create Hive changed.
- **Alerts (§6.5):** `server/src/lib/communityAlerts.js`.
  `fireCommunityAlerts(hiveId)` is called after `createHive` commits and when
  `updateHive` sets `discoverable = true`; it never awaits and never throws,
  and a failure is logged at error level with the Hive id. Each alert is
  claimed (`notified_at`) before its notification is sent, so two firings
  can't both notify. Title uses short labels: "A new Travel Hive just opened
  near you".
- **Not wired (follow-up):** paid-Hive publish. A paid Hive becomes
  discoverable when its `hive_monetization.state` turns `active`, which
  happens in the billing webhook/`billingService.js` path this prompt
  forbids changing. Such a Hive will notify alerts the next time the owner
  saves it as discoverable, but not at the moment it publishes.
- **Decision:** in preview, `PUT /alerts` only flips `alert_opt_in` on the
  journey; no `community_alerts` rows are written (they're outside the
  journey row). Off deletes all of the person's onboarding-source alerts.
- **Decision:** the alert switch is shown in `partial` and `none` modes (on
  by default in `none`, committed on Continue); `matches` mode doesn't show
  it. The draft card is shown in `none` mode only; `partial` shows the
  fallback rows under "Want more options?".
- **Decision:** "Related communities" opens `/find-your-hive?cat=<key>` in a
  new tab, the convention `FindHivePage` already uses. `FindYourHivePage`
  doesn't read `?cat` today, so it opens unfiltered (follow-up). Hive names
  open `/hive/:id` in a new tab.
- **Fix:** desktop split screens (05, 08, 09) were capped at the 440px
  mobile column, which would clip screen 05's 560px visual panel. They now
  get up to 1120px on desktop.
- Deferred per the lean run: the "Hive alerts" row in notification settings.
- Checks: `prompt111-onboarding.mjs` 174/174 (42 new: draft names and
  area names, reason sanitising, getSuggestions equivalence ×2, recommendation
  modes and fields, no score fields in the JSON, fallback counts for widen /
  online / related, determinism, rec_count, scopes, profile_required,
  saves incl. >10 / hidden / malformed ids and "not a join request", draft
  validation and GET round-trip, alerts on/off/no duplicates, firing for the
  same category+metro, blocks, 24h cap, owner exclusion, online alerts,
  fire-once, a throwing notifier, and `createHive` succeeding while the
  alerts table is missing); `prompt71b.mjs` 30/30; build passes;
  `check:theme` 0.

## Phase 7 — membership, screen 10 (done)

- `client/src/lib/planCopy.js`: the Free and Plus card copy (names,
  taglines, perks as `{ strong, text }`), `money`, `annualSavings`.
  `SubscriptionsPage.jsx` now renders its cards and the two numeric rows of
  its comparison table from it; the DOM it produces is unchanged (same
  `<b>` + trailing text). The client check asserts every perk, name and
  tagline matches the old strings word for word.
- `GET /api/billing/plan` gains `planLimits: { free, plus }` straight from
  `PLAN_LIMITS` (read-only; the only change to `routes/billing.js`).
  `billingService.js`, checkout, webhooks and prices are untouched.
  `prompt92-plan` 33/33 and `prompt93-trial` 49/49 still pass.
- `MembershipScreen.jsx`: Monthly/Annual (percentage rounded down, as
  specified; Subscriptions keeps its own rounding), Plus card first on
  mobile, Free left / Plus right on desktop, trial pill, notes, terms,
  "What's a paid Hive?" disclosure, founding line. Already on Plus → "You're
  on TrueHive Plus" + perks + Continue, no checkout events.
- `PUT /state` accepts `planChoice` (`free` | `plus_checkout`), validated
  against the column's CHECK values. Plus saves `plan_choice`,
  `current_screen = 'share'` and the share step index before calling the
  existing `startPlusCheckout`, so the journey resumes at 11.
- New `GET /api/app-onboarding/summary` (first name, area short name,
  identity, 3 interests, still-visible saved Hive names, draft name, plan
  choice) shared by screens 10–12.
- `SettingsBillingPage.jsx`: when `user.onboarding.status === 'active'` and
  `?billing=activating`, a `bill-notice` line "Plus is activating. Continue
  setting up your TrueHive →" links to `/onboarding`. Display only.
- **Decision:** the banner lives on `SettingsBillingPage` (where
  `/settings?billing=activating` lands), not inside `BillingPanel`, to keep
  the billing component itself untouched.
- **Decision:** in preview both buttons just continue; `plan_choice` isn't
  written (nothing to record for a preview run).
- **Decision:** the terms keep "One trial per account." in the no-trial
  variant too, since the prompt only drops the first two sentences.
- Checks: `prompt111-onboarding.mjs` 178/178 (4 new); client check 38/38
  (7 new); build passes; `check:theme` 0. The screenshot comparison of
  Subscriptions is replaced by the word-for-word copy check (lean run:
  Subscriptions isn't in the reduced screenshot set).

## Phase 8 — share and invite, screen 11 (done)

- `ShareScreen.jsx`: the always-dark 200×356 identity card (fixed colours in
  `app-onboarding.css`, each marked `dm-fixed`), the "Show my first name"
  switch (off by default), "Share card", "Copy invite link", the 25-friend
  reward panel only, and the privacy line.
- "Share card" draws a 1080×1920 PNG with the canvas 2D API (no new
  dependency): waits for the fonts, draws the hexagon motif, the champagne
  logo from `/brand/truehive-symbol-512.png`, the identity, the optional
  first name, up to 3 interest chips (labels without emoji), and the
  wordmark + "truehive.app". Uses `navigator.share({ files })` when
  `canShare` allows it, otherwise downloads `truehive-identity.png`. A
  cancelled share sheet isn't counted as shared.
- "Copy invite link" copies `referralLink` from `GET /api/invites/me` (with
  a `execCommand('copy')` fallback) and shows "Link copied".
- Reward: "{credits} of 25 friends have joined with your link." from
  `credits`; "You've earned a free paid-Hive month." once
  `freeMonth.earned` (or reached). The 3/10 tiers aren't shown.
- From 08's "Share my card", Back / Continue / "Not now" return to 09 (shell
  logic from Phase 5); otherwise Continue goes on and "Not now" goes to 12.
- Deferred per the lean run: the "More sizes" menu (1080×1350).
- Checks: build passes; `check:theme` 0. No server change in this phase.

## Phase 9 — completion and homepage module, screen 12 (done)

- `POST /api/app-onboarding/complete`: `status = 'completed'`,
  `completed_at = COALESCE(completed_at, NOW())` (idempotent),
  `current_screen = 'welcome_final'`, step index on that step. Returns
  `durationMs` (completed − started) for the `onboarding_completed` event.
  Preview marks only the journey (nothing else is written here).
- `FinalWelcomeScreen.jsx`: glow + 120px `TrueHiveMark` scaling in, "Welcome
  to TrueHive, {first}.", the body line, and the summary list (saved Hives,
  plan, draft). "Enter TrueHive" completes, fires `onboarding_completed`
  (`duration_ms`, `route_length`, `purpose_count`) and `homepage_entered`,
  refreshes the user (so `onboarding.needed` turns off), then goes to
  `/i/{code}` for an invite user or `/home?welcome=1`.
- **Decision:** the plan line reads the live plan (`usePlan`), not
  `plan_choice`: someone who opened checkout and backed out is still Free.
- **Fix (§9.4):** `RequireAuth`'s pending-Hive-invite redirect now skips
  `/onboarding`. Screen 07 writes the profile, so `hasProfile` turned true
  mid-journey and an invite user would have been pulled out at 08. Screen 12
  sends them to the invite and sets the same once-per-session flag.
- **Fix:** `OnboardingFlow.jsx` called `useMemo` (the current story) after
  the `if (loading) return` early exit, so the hook count changed once
  loading finished, which React rejects. Moved above the early return.
- `GET /api/app-onboarding/home` + `POST /home/dismiss`, and
  `components/onboarding/HomeOnboardingModule.jsx` placed after
  `CheckInCard` on `HomePage.jsx`; the "Complete your profile" line is hidden
  while the module shows. Active journey → mini Universe + "Finish your
  welcome · about {n} min left" + Continue. Completed → identity, "Getting
  started · {done} of {total}" with the checklist, "Picked for you" cards
  using the existing `POST /api/hives/:id/request` (UpgradeSheet on
  `plan_limit_joins`), the draft card, Dismiss. Rises in once on `?welcome=1`.
- Checklist from data: photo/bio (`/profile/edit#ps-s1`), skills only for
  career/projects (`#ps-s4`), explore = a pending request or an active
  membership, join = an active membership, introduce = any `hive_posts` row
  authored by the person.
- **Decision:** personal posts are `hive_posts` rows with `hive_id IS NULL`
  (`visibility = 'personal'`), so one `hive_posts.author_user_id` check covers
  both "Hive post or personal post".
- **Decision:** "Introduce yourself" opens the homepage composer; "Explore
  Hives picked for you" scrolls to the module's picks row, or opens Find Your
  Hive when nothing was saved; "Join or create" opens Find Your Hive.
- **Decision:** saved Hives on the homepage are shown when still discoverable
  and published, or when the person is already a member (a Hive that went
  private after being saved is hidden from non-members).
- **Decision:** preview journeys also get the module, so Uche can review it
  after a preview run; Dismiss or "Reset my journey" clears it.
- Events: `personalized_homepage_viewed` on each load, `tutorial_started`
  the first time per journey, `tutorial_step_completed` with `step` for each
  item that flipped to done since the last load (previous state kept in
  localStorage per journey). Each carries `journey_id`, `screen_id: 'home'`.
- Deferred per the lean run: 9.3 (own-profile Universe panel).
- Checks: `prompt111-onboarding.mjs` 189/189 (11 new: active module,
  completion idempotent, 404 without a journey, checklist from data incl.
  flips and recomputation, saved-Hive join state, 30-day window, all-done
  hides, dismiss, v2-off hides); client check 38/38; build passes;
  `check:theme` 0.

## Phase 10 — events and the founder-dashboard switch (done)

- `ONBOARDING_EVENTS` already matched Appendix E exactly (54 names, no
  aliases); unchanged. The wrapper still drops unknown names.
- Every event from the flow now carries `journey_id` (a local `track` wrapper
  in `OnboardingFlow.jsx`, fed by `GET /api/app-onboarding`'s `journeyId`),
  plus `onboarding_version`, `screen_id`, `elapsed_ms`, `step_index` and
  `is_preview` in preview (started/resumed now include it too). Homepage
  events carry the journey id from `GET /home`.
- `onboarding_restarted` fires from the preview banner's "Restart" and from
  the dashboard's "Reset my journey".
- **Decision:** `onboarding_paused` was deferred by the lean run, but Prompt
  110 already fires it (tab hidden > 30s mid-journey, once). Left as it is
  rather than removed; nothing new was built for it.
- `GET /api/admin/onboarding` and `PUT /api/admin/onboarding/settings`
  (`server/src/controllers/adminOnboardingController.js`), mounted under
  `/api/admin`, so `requireSiteAdmin` 404s everyone else. Returns `mode` and
  `envOverride` (the dashboard says when `APP_ONBOARDING_V2=true` overrides
  the switch). Each change is logged with the admin's user id.
- `AdminDashboardPage.jsx`: an "Onboarding" section above the stats with the
  Off / Testers only / Everyone switch (`aria-pressed` buttons). "Everyone"
  opens an in-page confirm ("Every newly let-in person will go through the
  new onboarding.") instead of `window.confirm`. "Preview onboarding" opens
  `/onboarding?preview=1` in a new tab; "Reset my journey" calls
  `DELETE /api/app-onboarding`.
- Deferred per the lean run: the numbers and the unmet-demand table (so the
  small-cohort suppression check has nothing to test yet).
- Checks: `prompt111-onboarding.mjs` 195/195 (6 new: 404 for a normal
  account and for a non-admin tester on both endpoints, setting unchanged,
  admin read, admin write + invalid mode, the switch actually changes
  `appOnboardingV2For`); build passes; `check:theme` 0.

## Phase 11 — lean verification (done)

**Checks (all on this branch, no real database touched):**

- `node --check` on every server file changed since `prompt-110`: clean.
- `server/src/checks/prompt111-onboarding.mjs` (PGlite): **195/195**. The
  only error lines in its output are the three deliberate failure cases
  (alerts table renamed, a notifier throwing `boom` / `async boom`).
- `prompt110-onboarding` 26/26, `prompt92-plan` 33/33, `prompt93-trial`
  49/49, `prompt71b` 30/30, `collabMatching.check` 29/29,
  `collabVocabulary.check` 83/83, `prompt81-collab-match.integration`
  passes (0 stray rows).
- `prompt78-collab` fails at "reviewRequest: concurrent accepts for the last
  spot — exactly one wins". **The same failure on the untouched base
  `ba4e3ea`**: it's a concurrency check written for the real dev database,
  and single-connection PGlite can't run two transactions at once. Not
  caused by this branch; not run against the dev DB (forbidden here).
- Client: `npm run build` passes (only the existing chunk-size warning);
  `check:theme` 0 across 70 files; `check:light-regressions` lists 114
  entries on both this branch and the base, none from onboarding files, so
  no new tokens; `prompt111-stories.mjs` 38/38.
- Event payloads: every `fire`/`track` call reviewed. **Fix:**
  `personalization_saved` sent `meet_pref` (the person's answer); it now
  sends `has_meet_pref` (boolean). The rebuilt bundle's only `meet_pref`
  string is that flag. No event sends a name, email, interest string or
  answer value. `purpose_selected`/`purpose_changed` still send the purpose
  ids, as Prompt 110 shipped them (screen 02's selection, not an
  `app_onboarding_responses` answer); left unchanged and listed in the report.

**Screenshots** (`docs/onboarding-v2/screenshots/`, mocked API, Playwright):
screens 04–12 at 390×844 Notebook; 05, 09, 10 also at 1440×900 and in
Workshop (both sizes); the homepage module at 1440×900 Notebook and 390×844
Workshop. One review pass, one re-shoot. No page errors; no element outside
the viewport on any onboarding screen (bounds checked per element, not
`scrollWidth`). The only overflow flagged is the existing navbar hamburger on
mobile Home (`button.hamburger` at x 383–427 in a 390 viewport), which this
branch doesn't touch: follow-up.

**Fixed from the review:**

- The bottom action bar shrank to the button and floated mid-screen as a
  small card-coloured box (a flex child of the centred column, from 110's
  shell). It now stretches to the column edges and sits at the bottom of the
  viewport on mobile; on desktop it's inline, centred, max 440px, not sticky,
  as the shared spec says.
- Desktop progress bar was full width; now 280px inline with the right-side
  link pushed to the edge (the "fix 110's full-width bar" item).
- Homepage module: `.th-home p` and `.th-home button { font: inherit }`
  overrode the module's type (the identity name showed at 13px). Rules are
  now scoped under `.onb-home`. **Decision:** the module title uses the
  homepage's own panel heading style, like "Your Hive Pulse" beside it.
- **Decision:** screen 08's "Change it" link and action buttons now rise in
  at 0.4s instead of 3.2–3.3s, so no control waits for the reveal ("No
  control waits for an animation"). The identity text keeps its staggered
  reveal.

## Final state

Phases 0–11 are done, minus the lean run's deferred items: 9.3 own-profile
Universe panel; 10.2 numbers and unmet-demand table; 8's "More sizes" menu;
6.5's "Hive alerts" settings row; 10.1 `onboarding_paused` (already fired by
110's code, nothing new built). Other follow-ups: paid-Hive publish doesn't
fire alerts (billing path off-limits); `FindYourHivePage` ignores `?cat`;
navbar hamburger overflow on mobile Home; `prompt78-collab`'s concurrency
case can't run on PGlite.

---

# Prompt 112 — follow-ups

Spec: `docs/onboarding-v2/PROMPT_112.md`. Branch `prompt-112` from
`origin/prompt-111` (`0d3289e`; PR #18 not merged yet). Worktree
`C:\Users\osuji\ConnectHive1-prompt112`, `node_modules` junctioned as before.
On a restart: re-read `PROMPT_112.md` and this file, continue from the first
item not marked done.

## Decisions (Prompt 112)

- **§1:** the panel reads a new read-only `GET /api/app-onboarding/identity`
  instead of `GET /api/app-onboarding`, which creates a journey lazily: just
  visiting your profile mustn't start an onboarding journey.
- **§1:** `ProfilePage.jsx` is already own-profile only (`/profile/:id`
  renders `MemberProfilePage`), so the panel is simply never added to
  `MemberProfilePage`. It sits under "I'm here for" in the hero and is
  hidden while editing.
- **§1:** the purposes fallback applies when the journey has no purposes
  (or only `explore`) as well as when there's no journey. In practice a
  panel only shows with an identity, which needs a journey, so the fallback
  mostly covers explore-only journeys.
- **§1:** the screen-08 "Change it" sheet moved, unchanged, into
  `components/onboarding/IdentitySheet.jsx`, used by both screen 08 and the
  panel.

- **§2:** "site admins" is applied through `isPrivilegedTester`, so
  `+alias` test accounts of admin emails are left out too, alongside
  `exclude_from_stats` accounts and preview journeys. (The existing
  dashboard tiles only drop exact admin emails; these numbers are about
  real onboarding behaviour, and the aliases are the test accounts.)
- **§2:** under-5 rule: a count is returned as `null` ("fewer than 5") when
  under 5, including 0. A share is returned only when both the group and its
  base are at least 5, since a share of a known base reveals the count. The
  median needs 5+ completed journeys. Open-Hive counts in the unmet-demand
  table are public data, not cohorts, so they're shown exactly.
- **§2:** recency buckets use `last_seen_at` and only open (not completed)
  journeys. "Recommendation coverage" is out of journeys that reached screen
  09 (`rec_count` set), not all journeys.
- **§2:** "active alerts" = `community_alerts` rows not yet notified. A
  no-match journey's area is resolved the same way screen 09 does it
  (`loadUserArea`: profile location, then the waitlist metro; online-only →
  "Online"). Its categories are its purposes' Hive categories.
- **§2:** checklist completion reuses the homepage module's
  `buildChecklist` per completed journey (2 queries each), so the two can't
  disagree. Fine at beta scale; worth a single SQL pass if completed
  journeys reach the thousands.

- **§3:** "More sizes" is a disclosure button under the share actions with
  one option, "Feed post · 1080 × 1350". It uses the same `renderCard` with a
  layout table (`CARD_SIZES.story` / `.feed`): same fonts, colours, chips and
  wordmark, with tighter vertical positions and a 4-hexagon motif for the
  shorter canvas. It shares or downloads exactly like the main button (file
  `truehive-identity-1080x1350.png`). `identity_card_created` and
  `identity_card_shared` now carry `size` (`1080x1920` | `1080x1350`) for both.

- **§4:** the row lists every alert of the person's, including ones that
  already notified (they stay in the table so they never re-fire); those
  show "already sent" after the area. An alert someone else owns, or a
  malformed id, is a 404 (same "don't confirm it exists" rule as tools and
  pair chats). The row sits under Settings → Notifications, after "Message
  notifications".

- **§5:** Prompt 110 already fired `onboarding_paused`, but on the person's
  *return* after 30s+ hidden, and its flag reset on every screen change (once
  per screen, not per journey). Replaced in place, no second event: a 30s
  timer starts when the tab goes hidden, is cleared if it comes back sooner,
  and fires while still hidden. "Once per journey" is a localStorage flag
  keyed by `journey_id`, so it also survives a reload; a tester reset gets a
  new journey id and can fire again. Skipped on screen 12. Not covered by an
  automated check: with no PostHog key the wrapper sends nothing to observe.

- **§6:** `notifyCommunityAlerts` stamps `hives.alerts_fired_at` only after
  the Hive passes its own open/discoverable/published check. A paid Hive
  still waiting to publish therefore stays unstamped and the sweep picks it
  up once billing publishes it. The stamp is `COALESCE`d, so it keeps the
  first time.
- **§6:** "created or last updated in the past 7 days" also counts the
  Hive's `hive_monetization.updated_at`: publishing a paid Hive changes that
  row, not `hives.updated_at`, so without it a paid Hive created more than a
  week before approval would be missed. Read-only use of the table; no
  billing file changed.
- **§6:** the backfill claims `community_alerts_backfilled` with
  `INSERT … ON CONFLICT DO NOTHING` in the same transaction as the stamp, so
  two server instances can't both run it, and a failed stamp rolls back the
  claim. If the backfill fails, that sweep stops rather than risk alerting
  old Hives. It logs how many Hives it stamped (loud, per CLAUDE.md). It's
  runtime code, not a migration, because the prompt asks for it in the
  sweep; the setting is what makes it run once in effect.
- **§6:** "every existing Hive" at the first sweep includes any paid Hive
  that's still pending at deploy time; it won't alert when it later
  publishes. Accepted as "old".
- **§6:** the job follows `planSuggestionJob`'s pattern (initial run +
  `setInterval`, errors through `reportJobError`) and starts with the other
  jobs in `index.js`. `createHive`/`updateHive` still fire alerts
  immediately; the sweep is the safety net.

- **§7:** `?cat` is read once, as the initial selection, which is the same
  state change a tap makes (`toggleHex` only sets `selected`). Matching is
  case- and whitespace-tolerant; `projects` (the purpose id) isn't on the
  spec's list and is ignored. Screen 09 already linked with the Hive
  category key (`event`, not `events`), so the link itself didn't change;
  the check asserts every key it can produce is understood.

- **§8:** The overflow came from the signed-in app navbar at 390px: the
  logo, search and right-hand icons don't fit at the desktop padding/gaps, and
  `.navbar` clips horizontally, so `scrollWidth` stayed 390 while the menu
  button sat at 357.8–401.8. Fixed with one rule in `globals.css`, scoped to
  `.navbar.app-navbar` at ≤480px (tighter padding and gaps, logo allowed to
  shrink). Signed-out pages render `PublicHeader`, which already fit, so they
  are untouched. Measured by element bounds, not page width: 390 → button at
  337–381, 360 → 307–351, no element past the viewport; 1440 is
  pixel-identical before and after.

- **Review pass:** two real problems from the screenshots, fixed. (1) On a
  390×844 phone the "More sizes" menu opened half under the fold, so the
  menu is now scrolled into view when it opens (`block: 'nearest'`, no
  smooth scroll under reduced motion). (2) In Settings → Notifications the
  alerts list had no heading, because settings controls render their own
  title and the catalog title is never shown for them. `HiveAlertsSettings`
  now uses the same card + heading + sub-line as Blocked members.
- **Check fix:** `prompt111-onboarding.mjs` compared the two interest
  taxonomy files after stripping `//` lines with `.*\n`, which can't match
  CRLF line ends, so it failed on a Windows checkout even though the files
  are identical. It now normalises `\r\n` first. No product code changed.

## Done (Prompt 112)

- **§1 Universe panel on your own profile** — `UniversePanel.jsx`,
  `IdentitySheet.jsx`, `GET /identity`. Checks: build, theme 0,
  `prompt112-onboarding.mjs` 3/3.
- **§2 Dashboard numbers and unmet demand** — `lib/onboardingStats.js`,
  `GET /api/admin/onboarding` now returns `stats`, rendered as text + plain
  bar lists + a table in `AdminDashboardPage.jsx`. Checks: build, theme 0,
  `prompt112-onboarding.mjs` 12/12.
- **§3 "More sizes"** — `ShareScreen.jsx` + styles. Checks: build, theme 0.
- **§4 "Hive alerts" in notification settings** — `GET /alerts`,
  `DELETE /alerts/:alertId`, `HiveAlertsSettings.jsx`, catalog row. Checks:
  build, theme 0, `prompt112-onboarding.mjs` 17/17.
- **§5 `onboarding_paused`** — `OnboardingFlow.jsx`. Checks: build.
- **§6 Alerts for paid Hives** — `hives.alerts_fired_at` (+ `schemaGuard`),
  stamp in `communityAlerts.js`, `jobs/communityAlertJob.js` every 10 min.
  Checks: `prompt112-onboarding.mjs` 24/24 (backfill once, old Hive never,
  paid Hive alerted once after publishing, throwing notifier).
- **§7 Find Your Hive `?cat=`** — `lib/findHiveCategory.js`,
  `FindYourHivePage.jsx`. Checks: build, `prompt112-onboarding.mjs` 28/28.
- **§8 Navbar menu button on mobile** — `globals.css`. Checks: build,
  theme 0, element-bounds measurement at 390/360/1440.
- **Review fixes** — `ShareScreen.jsx` (menu scrolled into view),
  `HiveAlertsSettings.jsx` (own heading). Checks: build, theme 0.

## Final state (Prompt 112)

All eight items done and pushed to `prompt-112`.

- `node --check` on every changed server file: clean.
- Client build: passes. `check:theme`: 0 findings (70 files).
- `check:light-regressions`: 114, same as the baseline, none of them in
  files this prompt touched.
- `prompt112-onboarding.mjs` 28/28, `prompt111-onboarding.mjs` 195/195,
  `prompt110-onboarding.mjs` 26/26, `prompt92-plan` 33/33,
  `prompt93-trial` 49/49, `prompt111-stories.mjs` 38/38.
- Screenshots in `screenshots/p112-*.png` (390×844 light unless named):
  profile panel, dashboard Onboarding section at 390 and 1440, More sizes
  menu and the 1080×1350 card it produces, Hive alerts with alerts and
  empty, Find Your Hive `?cat=travel`, navbar before/after at 390, 360 and
  1440. No page errors and no element past the viewport on any of them.
- Not changed, noted: the "Message notifications" control in Settings →
  Notifications renders as an unstyled fieldset at 390. It predates this
  work and is outside Prompt 112's scope.

# Prompt 114 — polish (desktop layouts, animation timing, interests)

Source: `PROMPT_114.md`. Branch `prompt-114` from `origin/main` at `6b608d0`
(PRs #18–#20 merged). On restart, re-read `PROMPT_114.md` and this section.

## Decisions (Prompt 114)

- **Part 1 — the merge's "offered" set.** The prompt says to keep the
  profile merge exactly as it is *and* that earlier profile interests stay on
  the profile. Those conflict: `mergeInterests` drops any existing interest
  that was among the 12 offered chips but not picked, which made sense only
  while those chips were shown pre-selected (not picking = un-ticking). With
  no prefill, it would silently delete interests the person never saw on
  screen. `mergeInterests` itself is unchanged; its caller now passes this
  journey's previous screen-07 picks (`essentials_interests`, read before the
  POST overwrites it) as the "shown selected" set. Un-ticking a chip picked
  earlier in the same journey still removes it; interests from before the
  journey are always kept. Checked in `prompt114-onboarding.mjs`.
- **Part 1 — where the picks are saved.** After all validation (name, place,
  birthday, age) and before the preview early-return, so a preview journey
  remembers its picks for Back but writes nothing else.

- **Part 2 — "add the animating classes once ready".** Implemented as one
  `onb-ready` class on `.onb-shell`, with every onboarding animation declared
  only under `.onb-ready` (start states always apply). Same effect as adding
  each element's class late, but the screens keep their markup and the delays
  count from the moment the screen settles. `useScreenReady(key, loading)`
  (`pages/onboarding/screenReady.js`) stores readiness against
  `screen:stepIndex`, so a newly mounted screen is never ready for a frame
  on the previous screen's timer. Reduced motion: ready at once, and the
  existing end-state overrides now also cover the screen-12 logo/glow and the
  honeycomb line mask. A `ScreenReadyContext` carries readiness to the one
  JS-driven visual (the statistic count-up).
- **Part 2 — the Universe takes ~1.9s, not 2.2s.** It has 7 cells (6 slots +
  centre); at 0.22s stagger and 0.6s each the assembly ends at 1.92s. The
  specified text times (01 at 2.4s, 08 at 2.6s/3.3s) are kept as written, so
  the text follows the assembly with a short beat. Aspirational story text
  starts at 2.2s for the same reason; insight (no build-up of its own) at
  0.6s.
- **Part 2 — honeycomb lines.** Each dashed line is revealed by an animated
  solid mask (`stroke-dashoffset` on a `pathLength=1` line). Animating the
  dashed line's own dashoffset would slide its `3 5` dash pattern instead of
  drawing it. Timeline: You at 0s; lines at 0.3/0.75/1.2s (+0.5s), each
  ending as its cluster starts at 0.8/1.25/1.7s (+0.6s).
- **Part 2 — chat / statistic headline.** "0.4s after the last message" =
  0.4s after the last row starts rising; line 2 and the body follow at +0.4s
  each, the same rhythm as the honeycomb. Statistic headline at 1.5s (count
  1.2s + 0.3s); a figure-less statistic starts its text at 0.3s.
- **Part 2 — buttons.** Nothing sets `pointer-events`; Skip, Back and
  Continue are never animated on stories, and the 08 actions still fade in at
  0.4s. Screen 01's Begin button fades in at 2.6s, after the text, but is
  clickable from the start.
- **Part 2 — `animation_completed`.** The story's analytics timer was a fixed
  2.5s; it now fires when the body text has finished rising (ready delay +
  body time + 0.5s).

- **Part 3 — one top bar.** The shell renders a single `.onb-topbar` on every
  screen. Phones see exactly what they saw before (hidden on 01 and 12; the
  brand stands in for Back on 08); desktop gets the header row: Back (not on
  01, 05, 08, 12) + a 30/26 logo on the left, the 280px progress + Skip on the
  right. The progress bar shows on desktop 01, 08 and 12 too, because the
  shared frame's header says so; phones still hide it on 08.
- **Part 3 — vertical centring.** The column is centred between the header
  and the bottom with grow-only `::before`/`::after` spacers, not
  `justify-content: center`, so content taller than the space (10, 11) is
  never pushed above the top of the page.
- **Part 3 — 02 panel.** The panel's logo sits top-left; the Universe and its
  three text lines are centred together in the free space below it (Universe
  at 1.15×), which keeps the text attached to the visual instead of pinned to
  the bottom of a 1080px-tall panel.
- **Part 3 — 05 visual sizes.** Honeycomb, aspirational Universe and
  statistic at 1.45×; chat and insight at natural size (PROMPT_111 §05).
- **Part 3 — honeycomb geometry (pre-existing bugs, fixed).** The upper
  labels overlapped their clusters' upper member hexagons, and the bottom
  label ("Weekend hikes") sat at y=310 in a 290-tall SVG, so it never showed.
  Labels now clear the outermost hexagon and the SVG is 320 tall with the
  centre raised (464px at 1.45×, inside the 480px panel).
- **Part 3 — actions on 09/10.** The inline action column stays 560px wide
  under the 1080px grid / 900px plan grid rather than stretching to their
  full width.
- **Part 3 — phones changed on 01–03 (pre-existing overflow, fixed).** At
  390px, 01, 02 and 03 rendered 410px wide: 01 had an empty shell-level
  action bar (a blank strip mid-screen), and on 02 and 03 the bar's negative
  margins cancelled padding their parent didn't have, so the button touched
  the left edge. 01's empty bar is gone, 02's bar margins fit its parent, and
  03's actions moved inside its column like every other screen. 05, 07 and 08
  are pixel-identical to before at 390.
- **Part 3 — `BackIcon`** moved to `components/onboarding/icons.jsx` so the
  05 desktop Back matches the header's.

## Done (Prompt 114)
- **Part 1 — never pre-select interests.** `essentials_interests JSONB` on
  `app_onboarding_journeys` (`schema.sql` + `schemaGuard.js`); `GET
  /essentials` returns `selectedInterests` only from it; `POST` saves it
  (preview included). Checks: `prompt114-onboarding.mjs` 11/11,
  `prompt111-onboarding` 195/195, `prompt112-onboarding` 28/28.
- **Part 2 — animation timing.** `screenReady.js`; `Universe.jsx`,
  `HoneycombStory.jsx`, `ChatStory.jsx`, `StatisticStory.jsx`,
  `StoryScreen.jsx`, `UniverseScreen.jsx`, `FinalWelcomeScreen.jsx`,
  `OnboardingFlow.jsx`, `app-onboarding.css`. Verified from the browser's own
  animation schedule (`document.getAnimations()`) and timed frame strips at
  1440×900; videos are recorded after Part 3 so they show the final layout.
  Checks: build, theme 0, `prompt111-stories` 38/38.
- **Part 3 — desktop layouts.** Shared frame (header row, centred 560px
  column, inline actions), 02 split (full-height sticky panel, Back + progress
  in the right column, 880px block, Continue bottom-right), 05 split (header,
  560×480 panel + text in a 1180px row, Back + 220px Continue). Files:
  `OnboardingFlow.jsx`, `StoryScreen.jsx`, `HoneycombStory.jsx`, `icons.jsx`,
  `app-onboarding.css`. Checked at 1440×900 and 1920×1080 (light; 02/05/09
  dark): no page errors, no element past the viewport, 02 panel 0→900 and
  0→1080. Checks: build, theme 0.
- **Part 4 — copy.** "Private Messages badge" → "Private messages badge" in
  `MessageNotificationSettings.jsx` (the only occurrence). Checks: build.

## Final state (Prompt 114)

All four parts done and pushed to `prompt-114`.

- `node --check` on every changed server file: clean.
- Client build passes. `check:theme`: 0 findings (70 files).
  `check:light-regressions`: 114, same as the baseline.
- `prompt114-onboarding.mjs` 11/11, `prompt112-onboarding` 28/28,
  `prompt111-onboarding` 195/195, `prompt111-stories` 38/38.
- Screenshots `screenshots/p114-*.png` (33): screens 01–12 at 1440×900 and
  1920×1080 light, 02/05/09 at 1440 dark, and 01, 02, 03, 05, 07, 08 at
  390×844. No page errors and no element past the viewport on any of them.
- Videos `videos/p114-01-welcome.webm`, `p114-05-honeycomb.webm`,
  `p114-05-chat.webm`, `p114-08-universe.webm` (1440×900). Timings confirmed
  against the browser's own animation schedule and timed frames; the shell
  turns ready 805–837ms after the screen appears (0.4s enter + 0.3s, plus
  Playwright's polling granularity).
- Schema: one new column, `app_onboarding_journeys.essentials_interests`,
  applied by Render's Pre-Deploy migrate on push to `main`; after deploy,
  confirm it exists and `/api/health` is 200.

# Prompt 115 — lining numbers and curly apostrophes

Source: `PROMPT_115.md`. Branch `prompt-115` from `origin/main` at `3a0451a`.

## Decisions (Prompt 115)
- **Cormorant failed the screenshot check, so big numbers use DM Sans 700.** I loaded Cormorant 600/700 next to Cormorant Garamond and set it on `.onb-statistic-figure` and `.onb-plan-amount`. Both fonts were confirmed in use (`document.fonts.check`). The 1440 screenshots still showed old-style figures: in "61%" the 1 sat short and the 6 rose above it, and the 9s in "$69.99" dropped below the line. As the prompt says, both styles now use `'DM Sans'` 700 (statistic 112px, -0.03em; price 36px, -0.02em; sizes trimmed slightly because DM Sans is wider). I removed the Cormorant link from `client/index.html`, so nothing outside `client/src/` changes.
- **Which elements switched:** only the two whose text is all digits, `.onb-statistic-figure` (screen 05) and `.onb-plan-amount` (screen 10: the Plus price and Free's `$0`). Every other Cormorant Garamond rule in `app-onboarding.css` sets words, so word headings are untouched. The ShareScreen canvas card draws the identity name, not a number, so it stays as it is.
- **Apostrophe scope:** `stories.js`, `onboardingData.js`, plus the screen components that hold copy: `OnboardingFlow.jsx` (welcome, waitlist line, "I’m just exploring"), `screens/QuestionScreen.jsx`, `components/onboarding/stories/InsightStory.jsx`. That is 30 replacements, all inside visible strings. No option `id`, key or code changed. Comments keep straight apostrophes. There were no straight double quotes in visible copy (`stories.js` already used “let’s hang out.”). ShareScreen's quote characters are canvas font strings, i.e. code. `prompt111-stories` checks no copy, so its expected strings needed no change.

## Done (Prompt 115)
- Big serif numbers (screen 05 statistic, screen 10 prices) use DM Sans 700 lining figures; "61%" reads as sixty-one and $7.99 / $69.99 / $0 sit on the line.
- Curly apostrophes across onboarding copy.
- Verified: `npm run build` OK, `check:theme` passed (70 files), `prompt111-stories` 38/38. Screenshots at 1440×900 light: `docs/onboarding-v2/screenshots/p115-05-story-statistic-1440.png`, `p115-05-story-chat-1440.png`, `p115-06-demo-1440.png`, `p115-10-membership-monthly-1440.png`, `p115-10-membership-annual-1440.png`. No page errors, no element overflow.

# Prompt 116 — story screen stays put, no dashes
Source: `PROMPT_116.md`. Branch `prompt-116` from `origin/main` at `53279d4`.
## Decisions (Prompt 116)
- **Reproduction first.** `client/scripts/check-story-stays.mjs` drives screens 01 → 05 (Friends + Career, S1 "Some interests, but not everything") in Playwright against a stateful mock of `/api/app-onboarding`. `PUT /state` takes 450ms there, like a real round trip; a zero-latency mock hides the bug. It logs screen + story id every 250ms for 8s after 05 appears, in preview and as a regular member, at 1440 wide plus a 390 wide double-click. Before the fix: 5/12 passed (`p116-repro-before.txt`):
  - click / Enter / double-click Continue on 04: nothing ever advanced by itself in 8s. Preview failed only because it showed `social.stat` instead of `social.circles`.
  - **Continue on 05 rendered a second story before leaving.** Preview: `social.stat` → Continue → `social.circles` ("Different interests. Different circles.") on screen for the length of the save → next screen. Member: `social.circles` → `social.begin` → next screen. This is what Uche saw. `markStoryShown` updated `storiesShown`, `currentStory` re-ran `selectStory` excluding the story just marked, and the next pick rendered while `advance()` was still waiting on its PUT.
  - **Second pass:** a member with `stories_shown = ["social.circles"]` got `social.begin`. The answer's story was excluded because it had already been shown.
  - Click-through didn't reproduce: 04's Continue is disabled while it saves, and on desktop 05's Continue isn't where 04's was. The guard is in anyway, as asked.
  - Nothing else calls `advance()`: every caller is a Continue/Skip handler (checked each screen).
- **Fix: freeze the story per step.** New `app_onboarding_journeys.story_by_step JSONB NOT NULL DEFAULT '{}'` (`schema.sql`, `ADD COLUMN IF NOT EXISTS`) plus `schemaGuard.js`. Returned by `GET /api/app-onboarding`; written through `PUT /state` as `storyByStep`, validated (`{ "<step>": "<storyId>" }`, ≤20). The first visit to a story step picks and saves; every later render, Back, resume or second pass rebuilds that id via `storyById`. A new pick excludes only stories frozen for *other* steps. `storiesShown` is still recorded but no longer feeds selection.
- **Clearing:** the server drops the whole map when the purposes change (the route and its step indexes are rebuilt). Same set in another order is no change. The client mirrors this. A changed answer drops the entries of the story steps it decides (the step right after that question; L1 for an `explore` story). A U2 change clears all, because it can change the primary purpose.
- **Preview order:** preview offered the unverified statistic *before* the answer's story, which is the "different story instead of the one his answer should have picked". Now it's `[answer's story, statistic, default]`, so preview shows the answer's story and the statistic is still reviewable whenever nothing matched (e.g. S1 skipped). Outside preview nothing changes. `prompt111-stories` still passes (its preview checks use no answer).
- **Click-through guard:** for 400ms after a screen enters, a click on its `.onb-primary-btn` or `.onb-skip-link` is swallowed in the capture phase on the shell. Enter/Space are swallowed too. This covers keyboard activation, since that dispatches a click. Nothing is disabled or announced.
- **One advance per step:** `advance()` holds a ref of the step it left from. A second call for the same step is a no-op. The ref resets when the step changes (Back then Continue works) and when the save throws.
- **Scope:** the prompt keeps to `client/src/` + `appOnboarding.js`, but Part 1 explicitly asks for a column, `schemaGuard.js` and `PUT /state`. So `schema.sql`, `schemaGuard.js` and `appOnboardingController.js` changed too, plus a PGlite check `server/src/checks/prompt116-onboarding.mjs` (11 checks). **No database was touched.** Before this deploys, `schema.sql` must be applied in production. Until it is, `/api/health` will report `story_by_step` missing, and onboarding's GET/PUT will fail.
- **After the fix:** 14/14 (`p116-repro-after.txt`), including a new case: a click inside 400ms of 05 entering is ignored, and Back → 04 → Continue shows the same story and still moves on. That case was proven to fail with the guard set to 0ms (12/14).
- **Dashes, scope found.** Every em dash and spaced en dash in `client/src/pages/onboarding/` and `client/src/components/onboarding/` (screens, homepage "Your TrueHive" module, identity sheet, Universe panel, share card, plus `identity.js`, `labels.js`, `stories.js`, `onboardingData.js`) is in a comment except two: screen 01's intro and screen 02's desktop panel. Server text these screens show (`appOnboarding*.js`): only E3's "Nothing — I attend regularly". E3 has no client mirror (it's registered but unrouted, so the client never lists its options). All three rewritten as the prompt gives them. No other dash introduced; middle dots untouched.
- **Built-client check:** onboarding is bundled into the main chunk, so a raw grep counts the landing page and sign-in copy too. I built with source maps and traced every dash in the bundle to its source file. None map to `pages/onboarding/` or `components/onboarding/`. The only onboarding-named hits are the older per-Hive member onboarding (`MemberOnboardingSequence.jsx`, `HiveOnboardingPage.jsx`), a different feature outside this prompt, so they're left alone.

## Done (Prompt 116)
- Part 1: screen 05 keeps its story until Continue/Skip; story frozen per step in `story_by_step`; 400ms click-through guard; one advance per step.
- Part 2: no em or spaced en dashes in onboarding copy (screens 01, 02, E3 option).
- Verified on the final code: `npm run build` OK, `check:theme` passed (70 files), `prompt111-stories` 38, `prompt111-onboarding` 195, `prompt114-onboarding` 11, `prompt116-onboarding` 11, `check-story-stays` 14/14. Screenshots (1440×900, light): `docs/onboarding-v2/screenshots/p116-01-welcome-1440.png`, `p116-02-purpose-1440.png`, `p116-05-story-3s-1440.png` (screen 05 three seconds after arrival, showing `social.circles`).

# Prompt 119: the TrueHive card
Source: `PROMPT_119.md`. Branch `card-119` from `origin/main` at `0cbdd76`.
## Decisions (Prompt 119)
- **One server builder, three places.** `server/src/lib/identityCard.js` turns stored answers into the card (rows, paragraph, six sides, numeral, art path). `GET /api/app-onboarding/card` serves the signed-in person's own card only (never takes a user id), adds the invite link and its QR as a module grid (`qrcode`, already a server dependency), and answers `{ card: null }` with no revealed identity. It never creates a journey. No schema change.
- **Privacy is enforced in the builder, not the UI.** Pain points are never read. L1 reaches the paragraph only with `?context=onboarding` (screen 08); the profile and share screen call without it. Area is a separate field so the shared image can leave it off.
- **Routes ask few questions** (six purposes with career first ask only U2, N2, T1), so "Up for" falls back to the chosen purposes (Live events, New adventures, Shared passions, Side projects) when E2/T2 were never asked.
- **Card component** (`client/src/components/identity-card/`): `IdentityCard.jsx` lays everything out on a 400 x 700 grid scaled by one `width` prop (`--u` in `identity-card.css`), so the same card serves screen 08 (400 desktop / 300 phone), screen 11 (280 / 240) and the profile (96 thumbnail, 360 in the sheet). `renderShareImage.js` draws the same front over its art on a canvas (1080x1920 story, 1080x1350 feed).
- **Share screen:** the old always-dark card and its canvas code are removed (`.onb-idcard*` CSS too). The toggle is now "Show my first name and area on the card", off by default. With it off the front leads with the type and the monogram shows the numeral.
- **Profile:** `ProfileCardPanel.jsx` replaces `UniversePanel.jsx` (deleted): a thumbnail with "Open my card" and "Change"; the sheet holds the flip card, the paragraph, six sides and Share.
- **Art:** `client/public/onboarding/cards/<identity id>.jpg`, 660x990 JPEG (~240 KB each), generated with Higgsfield in the approved style.
- **Analytics:** one new event, `identity_card_flipped` (side only).

## Done (Prompt 119)
- Screen 08 card with flip, paragraph and six sides; screen 11 uses the new card and share image; own profile shows the card.
- Verified: `vite build` OK; `check:theme` passed (71 files, `identity-card.css` added to the list); `prompt119-card` 33/33 (new; the profile privacy check was shown to fail with L1 forced on); `prompt110` 26, `prompt111` 195, `prompt112` 28, `prompt114` 11, `prompt116` 11.
- Screenshots (fonts are fallbacks in the screenshot sandbox): `docs/onboarding-v2/screenshots/p119-08-card-front-1440.png`, `p119-08-card-back-1440.png`, `p119-08-card-390.png`, `p119-11-share-390.png`, `p119-profile-card-1440.png`, `p119-share-image-story.png`. Element bounds checked on both faces: nothing outside the card. Deal-in motion checked on five frames.

## Decisions (Prompt 120)
- **One pain-point question for everyone.** `B1` "What usually gets in the way?" (multi, up to 2, private) is asked in every route right after the first story, followed by the new `fix` screen. Options: finding people who get me, starting the conversation, finding time, plans fall through, knowing where to go, no one nearby, meeting people in my industry (only with Career, `onlyWith`), "Nothing really. I just want more." (exclusive). `validateAnswer` enforces the max, the exclusive option, no duplicates and `onlyWith`.
- **Route changes.** S3 and N3 are no longer routed (B1 asks the pain point). Friends' second question is S2 and Career's is N1. The most question screens in any route is now 6 (limit 7). Journeys already in progress keep their stored route (the server only rebuilds it when purposes change), so nobody's steps move mid-flow.
- **`fix` screen** (`FixScreen.jsx`, `components/onboarding/fix/FixDemo.jsx`, `fixContent.js`, `styles/onboarding-fix.css`): the first pick picks a live demo (chat with a pinned plan, time poll, plan timeline, plans with places, distance map, shared interests, shared career interests), the headline and the body; a second pick gets one "Also on your list" line; "Nothing really" or a skip gets a general version. Every demo carries an "Example" badge. Phones show the text first, then the demo.
- **Pew figure live for Friends pickers.** The 61% card sits on the `fix` screen when Friends is picked, worded as Pew wrote it, linked to the Oct 12, 2023 short read. `social.stat` in `stories.js` is now `verified: true` with the same caption and URL; `selectStory` still offers statistics in preview only.
- **Where the answer goes** (`server/src/lib/blockerCopy.js`, `server/src/lib/blockers.js`):
  - Screen 08: one closing line in the paragraph, only with `?context=onboarding` (same door as L1). Never on the front, rows, profile card or share image.
  - Screen 09: a small nudge (at most 6 points on scorePurpose's 100 scale, so it reorders near-ties only) from real data: upcoming uncancelled plans, plans with a place, Find a time on, shared interest tags, distance, professional category. The matching reason goes first ("Has a plan coming up you can say yes to", "You both love Hiking", "Meets 1.2 miles from you"). Reasons never state the answer.
  - Homepage: `GET /home` adds `tip` once onboarding is completed; shown as "Tip for your first week" with "Only you see this".
  - Founder dashboard: per-option counts under the fewer-than-5 rule, no member ids.
- **Analytics:** no new events. The B1 answer is not sent to PostHog (only `option_count`).

## Done (Prompt 120)
- B1 in every route, the `fix` screen with seven demos, the 08 line, 09 ranking and reasons, the homepage tip and the dashboard counts.
- Verified: `vite build` OK; `check:theme` passed (72 files, `onboarding-fix.css` added); `check-story-stays` 14/14; `prompt120-blockers` 47/47 (new: all 64 purpose sets, client mirror identical, validation, in-flight route kept, privacy on card and profile with a proof that the leak check fails when the line is forced on, 09 order and reasons from real plans, tags and distance, cancelled plans ignored, tip, dashboard cohorts); `prompt110` 26, `prompt111` 200 (route expectations updated for B1), `prompt112` 28, `prompt114` 11, `prompt116` 11, `prompt119` 33.
- Real flow clicked through with the API mocked: a third pick replaces the oldest, "Nothing really" clears the rest, the answer saves in pick order, the `fix` screen shows the first pick with the second as "Also on your list", Continue lands on S2 with nothing pre-selected. Element bounds clean at 1440, 1280 and 390, light and dark.
- Screenshots (fonts are fallbacks in the screenshot sandbox): `p120-b1-question-1440.png`, `p120-b1-question-390.png`, `p120-fix-starting-1440.png`, `p120-fix-nearby-1440.png`, `p120-fix-starting-390.png`, `p120-fix-time-dark-1440.png`, `p120-fix-motion-frames.png` (six frames of the chat demo playing).
