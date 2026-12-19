# Prompt 111: Onboarding v2, complete build (screens 04–12, homepage, analytics, admin)

Paste everything below into Claude Code.

---

## How to run this prompt

This is a long, multi-phase build. It is expected to take hours. Work through every phase in order, without stopping to ask questions.

- **Don't stop for decisions.** Uche has approved every screen and asked for this to be built end to end. When something is ambiguous, pick the option that best fits the approved design and this prompt, write the choice down in the progress log, and keep going. Only stop if continuing would touch production data, billing/checkout code, or the locked landing page.
- **Keep a progress log** at `docs/onboarding-v2/PROGRESS.md`, committed with the code. After each phase, record what was built, what was checked, every decision you made, and anything left over. If your context gets compacted or you restart, read that file first and continue from the first unfinished phase.
- **Commit and push after every phase** to branch `prompt-111`. Use messages like `Onboarding v2 phase 3: product demo`. Partial work must never be lost.
- If you can use subagents, use them for wide searches and for reviewing screenshots. Do the edits yourself.
- If a phase can't be finished (something in the code is very different from what this prompt assumes), finish everything around it, log exactly what blocked it, and move on.

## Context

TrueHive is replacing its first-run experience with a short, adaptive onboarding journey. Uche approved the design for all twelve screens on Dec 15–16, 2026. **Prompt 110** (branch `prompt-110`, commit `ba4e3ea`) built the foundation and screens 01 Welcome, 02 Purpose and 03 Life chapter, behind a flag that only site admins pass. It currently hands off to the old `/profile-setup` wizard after screen 03.

**This prompt finishes the journey:**

| Screen | id | What it is |
|---|---|---|
| 04 | `question` | Adaptive questions, 1–3 depending on purposes (plus a "what matters most" pick for 3+ purposes) |
| 05 | `story` | One story screen with five interchangeable formats, chosen from the answers |
| 06 | `demo` | One interactive example of how a Hive works, for the person's main purpose |
| 07 | `essentials` | Name, area, how to meet, 3–5 interests, industry if Career. **Writes the profile.** |
| 08 | `universe` | Universe reveal and identity ("The Social Connector with an Ambitious Networker side") |
| 09 | `discover` | Real Hive picks with reasons, or the no-match fallback (wider area, online, related, a Hive draft, an alert) |
| 10 | `membership` | Free vs Plus, from live billing data |
| 11 | `share` | Optional: shareable identity card and invite link with the approved referral reward |
| 12 | `welcome` | "Welcome to TrueHive, {first}." Marks the journey complete. |

It also covers: the homepage "Your TrueHive" module and checklist, the Universe on the profile, Hive drafts, "tell me when a Hive opens" alerts, full analytics, a founder-dashboard Onboarding section with an on/off switch, a preview and reset mode for admins, and removing the old `/profile-setup` hand-off for v2 users.

### Decisions already made (don't revisit)

1. **Waitlist first.** Onboarding runs only after someone is let in from the waitlist, or joins through a Hive invite that skips the line.
2. **Referrals:** use the already-approved waitlist referral system as it is. People who reach screen 11 are already let in, so they only see the 25-friend reward (a free paid-Hive month). Don't show the 3/10 tiers there.
3. **Analytics:** extend the existing PostHog setup. No new vendor.
4. **Look:** TrueHive's existing `--th-*` tokens (Notebook light / Workshop dark), Cormorant Garamond headings, DM Sans body, the real logo through `TrueHiveMark`, and the wordmark through `TrueHiveWordmark`. Prompt 110 added `--th-select-bg` and `--th-hex-off`; add any new token to both theme blocks. `npm run check:theme` stays at 0.
5. **No free-choice city during beta.** Screen 07 shows the area people gave on the waitlist. Anyone without one picks a place inside the launch area (LA County, Orange County, Long Beach) or chooses online only.
6. **Private answers stay private.** Every onboarding answer lives in `app_onboarding_responses`, is never shown on a profile, and its values never go to PostHog (only question ids, counts, skipped/answered).
7. **No match percentages anywhere in onboarding.** Reasons in plain language only. The Tiering / Match Strength idea was rejected; don't add labels like "Strong match".
8. **No fake social proof.** No invented testimonials, members or activity. Example content in the demo and in chat stories is always labelled "Example". Counts always come from real data.
9. **Statistics are drafts until verified.** The statistic story format ships, but every statistic is marked `verified: false`. Unverified statistics are never shown to real users, only in admin preview with a visible "Draft · verify source before launch" badge.
10. **Skills are no longer required for a "finished" profile.** Onboarding defers skills to the homepage checklist (see Phase 0).

## Before you start

- Read `CLAUDE.md` first, then `docs/onboarding-v2/PROGRESS.md` if it exists.
- Work in a fresh worktree (the main `ConnectHive1` folder has about 190 uncommitted files of Uche's; never touch, stash or commit them). Example: `git worktree add ../ConnectHive1-prompt111 -b prompt-111 <base>`.
  - **Base:** if `prompt-110` has been merged into `origin/main`, branch from `origin/main`. Otherwise branch from `origin/prompt-110`, so this branch contains 110's commit and merges cleanly either way.
  - If `prompt-109` exists, check whether it touches the same files (Home, Subscriptions copy, billing plan route, profile-finished condition). If it does, build on top of it and list the shared files in the report.
- Edit only `server/src/` and `client/src/` (plus `docs/onboarding-v2/`). Never touch the dead duplicates under `server/` outside `src/`. The landing page and other pre-login pages are locked.
- `server/.env` points at the Neon **dev** branch. Don't run `db:migrate`, seeds or anything that queries or writes a real database. Production migrates through Render's Pre-Deploy Command on push. Schema changes go in `server/src/db/schema.sql`, idempotent (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`). Add every new table and column to `schemaGuard.js`. Test server logic on a throwaway PGlite, as the Prompt 89–93 and 110 checks do.
- **Billing is live with real money.** Don't change checkout, webhooks, reconciliation, refunds, Stripe prices or `billingService.js`. Read billing data only through existing functions (`getPlan`, `PLUS_PRICES`, `PLAN_LIMITS`, `hasPlus`).
- Don't change match scoring weights or the scoring functions in `compatibility.js`, `pairScoreCache.js` or `collab*.js`. Phase 6 extracts and reuses existing ranking code; it must not change what "Might suit you" or Discovery return.
- Never touch the "Luu and Chuu" Hive or anything Lauren Como created.

## Shared visual spec (applies to every screen)

Prompt 110 already built most of these. Reuse them, and extend them where needed.

- **Shell:** full viewport on `--th-bg`, no signed-in navbar. Mobile content column max 440px with 20px side padding, and a sticky bottom action bar (`--th-card`, 1px `--th-border` top border, safe-area padding). Desktop (≥1024px): screens with a split or multi-column layout described below use it; every other screen centres the mobile layout in a 560px column with the actions inline at the bottom (not sticky).
- **Top row:** 44×44 round Back button (`--th-card`, 1px `--th-border`, chevron, `aria-label="Back"`) + the progress bar (4px, `--th-chip-bg` track, `--th-gold-fill` fill) with the time label under it (12px `--th-muted`: "About 2 min left", then "About 1 min left" after two-thirds, "Almost done" from screen 09) + an optional right-side text link ("Skip", "Skip demo", "Not now"; 14px/600 `--th-gold`). On desktop the bar sits inline in the top row at 280px wide (fix 110's full-width bar on desktop).
- **Primary button:** 52px tall, fully rounded, full width on mobile, `--th-gold-fill` background with `--th-on-gold-fill` text, 16px/600. **Disabled:** `--th-chip-bg` background with `--th-muted` text and a label that says what's missing ("Pick at least one", "Pick 2 more").
- **Secondary button:** 44–48px, fully rounded, 1.5px `--th-border` (or `--th-text` for "Continue with Free"), transparent or `--th-card` fill.
- **Option cards and pills:** unselected `--th-card` with 1.5px `--th-border`; selected `--th-select-bg` with 1.5px `--th-gold-fill`. Cards get the 20px gold check badge top-right. Pills get a small gold check before the label. Radio rows show a 20px ring (`--th-input-border`, or `--th-gold-fill` with a 10px gold dot when selected).
- **Eyebrow:** 12px/600, letter-spacing .14em, uppercase, `--th-gold`.
- **Headlines:** Cormorant Garamond 700, line-height 1.08. Body text in DM Sans.
- **"Because you said" chip:** centred pill, `--th-chip-bg`, 12px `--th-muted` lead text + 600-weight `--th-text` value, e.g. "Because you said: **some interests, but not everything**". It quotes the person's own answer back to them, which is fine. It never appears anywhere else.
- **"Example" badge:** 11px/600 uppercase, letter-spacing .08em, `--th-gold`, 1px **dashed** `--th-gold-fill` border, 10px radius, 4×9px padding.
- **Numbers:** add `font-variant-numeric: lining-nums` to the onboarding stylesheet. Cormorant's old-style figures make "61%" read as "6I%".
- **Icons:** inline stroke SVGs (1.7–1.8px stroke, round caps). No emoji in onboarding UI. Interest chips display the taxonomy label **without** its leading emoji, but store the exact taxonomy string (see Phase 4).
- **Motion:** transitions 300–500ms; selection feedback 150–250ms; honeycomb assembly 1–2.5s; staggered text "rise" (fade + 10px up). Everything respects `prefers-reduced-motion: reduce`. No control waits for an animation.
- **Accessibility:** real `<button>` / `<a>` / `<input>` / `<label>`, `aria-pressed` on toggles, visible focus (2px `--th-gold-fill`, 3px offset), the heading takes focus on screen change, text contrast at least 4.5:1, touch targets at least 44px.
- **Structure:** split `OnboardingFlow.jsx` into a shell plus one file per screen under `client/src/pages/onboarding/screens/` (`WelcomeScreen.jsx`, `PurposeScreen.jsx`, `LifeChapterScreen.jsx`, `QuestionScreen.jsx`, `StoryScreen.jsx`, `DemoScreen.jsx`, `EssentialsScreen.jsx`, `UniverseScreen.jsx`, `DiscoverScreen.jsx`, `MembershipScreen.jsx`, `ShareScreen.jsx`, `FinalWelcomeScreen.jsx`) and shared pieces under `client/src/components/onboarding/`. Keep 01–03 behaving exactly as 110 built them, apart from the fixes in Phase 0.

---

## Phase 0: Fixes to Prompt 110, and foundations

### 0.1 Who sees v2: a site setting with an admin switch

Today v2 is "env var on, or site admin". That leaves no way to test with a fresh account (fresh accounts aren't admins) and no way to switch it on without a Render env change.

- Add site setting `app_onboarding_v2` (use `getSetting`/`setSetting` from `lib/siteWaitlist.js`) with values `"off"`, `"testers"` (default, seeded in `schema.sql` with `ON CONFLICT DO NOTHING`) and `"everyone"`.
- New helper `server/src/lib/appOnboardingAccess.js` → `async appOnboardingV2For(user)`, true when any of these holds:
  - `APP_ONBOARDING_V2=true` in env
  - the setting is `"everyone"`
  - the setting is `"testers"` and the user is a site admin, or the user's email is a plus-alias of a site admin email (`uche+anything@truehive.app` counts when `uche@truehive.app` is an admin: same domain, same local part before `+`), or the user is marked `exclude_from_stats` (Prompt 91 test accounts).
  - `"off"` (and no env override): false for everyone, admins included.
- `/api/auth/me` uses it for `appOnboardingV2`.

### 0.2 A real "needs onboarding" signal

Waitlist sign-ups already have a `profiles` row (the waitlist saves `full_name` into it), so `hasProfile` is true for almost everyone who's let in. That means 110's "no profile → /onboarding" rule never fires for them, and anyone who leaves mid-journey is never brought back.

- New shared SQL helper `server/src/lib/profileFinished.js` exporting `profileFinishedSql(alias = 'p')`, the "profile finished" condition. Today it's inline in `funnelController.js` (full_name, age, location, interests, skills, connection_purposes). **Drop the skills requirement** (decision 10): finished = `full_name` non-empty, `age` not null, `location` non-empty, at least one interest, at least one `connection_purposes` entry. Switch `funnelController.js` to the helper. Also switch any other place that copies that condition: grep for `jsonb_array_length(p.skills)` and `profile_finished` (and Prompt 109's pool if it's on this branch). Record in the progress log that the funnel's "Profile finished" step no longer needs skills.
- `/api/auth/me` adds:
  - `profileFinished: boolean`
  - `onboarding: { status: 'none' | 'active' | 'completed', currentScreen, needed }`, where `needed = appOnboardingV2 && accessStatus !== 'waiting' && status !== 'completed' && !profileFinished`
- `RequireAuth.jsx`: keep the waitlist rule first and unchanged. Then:
  - `youreInPending` → `/onboarding` when `appOnboardingV2` (as 110 does), else `/youre-in`.
  - `onboarding.needed` → `/onboarding`, except on `/onboarding`, `/settings…`, `/i/…`, `/confirm-details`, `/logout` and the billing return page.
  - Remove 110's `!hasProfile` rule; `needed` replaces it.
- `firstRunPath(user)` returns `/onboarding` when `user.onboarding?.needed`, else `/profile-setup`.
- After screen 07 writes a finished profile, `needed` turns false, so people who leave during 08–12 aren't forced back. The homepage module (Phase 9) offers "Finish your welcome" instead.
- **Remove the 110 hand-off for v2.** Screen 03 now continues to the next screen of the route. Delete `POST /complete-handoff` and its client call. Keep `GET /prefill` and the `?from=onboarding` code in `ProfileSetupPage.jsx`, harmless and still used if anyone opens profile setup from the homepage.

### 0.3 Journey storage additions

Add to `app_onboarding_journeys` (idempotent `ADD COLUMN IF NOT EXISTS`, and in `schemaGuard.js`):

```sql
route              JSONB NOT NULL DEFAULT '[]',   -- planned screen/question steps (Phase 1)
step_index         INT   NOT NULL DEFAULT 0,      -- position in route
primary_purpose    TEXT,
identity_primary   TEXT,
identity_secondary TEXT,
identity_overridden BOOLEAN NOT NULL DEFAULT FALSE,
saved_hive_ids     JSONB NOT NULL DEFAULT '[]',
hive_draft         JSONB,
plan_choice        TEXT CHECK (plan_choice IS NULL OR plan_choice IN ('free','plus_checkout')),
rec_count          INT,
alert_opt_in       BOOLEAN NOT NULL DEFAULT FALSE,
stories_shown      JSONB NOT NULL DEFAULT '[]',
is_preview         BOOLEAN NOT NULL DEFAULT FALSE,
home_dismissed_at  TIMESTAMPTZ
```

`current_screen` keeps working as before. Valid screen ids are now `welcome`, `purpose`, `life_chapter`, `question`, `story`, `demo`, `essentials`, `universe`, `discover`, `membership`, `share`, `welcome_final`. Update `SCREENS` in `server/src/lib/appOnboarding.js` and the client mirror. **Fix the server's `/state` validation so `current_screen` can be any of these** and `step_index` must be within `route`.

### 0.4 Admin preview and reset

- `/onboarding?preview=1` for site admins (and testers): runs the whole journey even when the user's profile is already finished. It sets `is_preview = true` on the journey. In preview:
  - screen 07 **does not write the profile** (the server returns `{ preview: true }` and the client continues)
  - screen 10 doesn't start checkout (the buttons just continue)
  - screen 12 doesn't change anything outside the journey row
  - a slim banner at the very top reads "Preview mode · nothing on your profile changes" with a "Restart" link
- `DELETE /api/app-onboarding` (own journey only) deletes the journey row and responses, so a tester can run the flow again. Available to testers and admins. Regular users get 403.
- Unverified statistic stories appear only in preview (Phase 2).

**Phase 0 checks** (add to `server/src/checks/prompt111-onboarding.mjs`, PGlite): setting off/testers/everyone × admin/plus-alias/excluded/normal user; `needed` true for a let-in user with only a name in `profiles`, false once the profile is finished, false for a completed journey, false for waitlisted users; `profileFinishedSql` no longer requires skills; `/state` accepts every new screen id; preview never writes `profiles`; `DELETE /` works for testers only.

---

## Phase 1: Question bank, the adaptive route, and screen 04

### 1.1 Registry (server source of truth, client mirror)

Add every question in **Appendix A** to `QUESTIONS` in `server/src/lib/appOnboarding.js`, each with: `id`, `category` (purpose id, or `null` for universal), `prompt` text, `multi`, `optional: true`, `firstChoice` flag, `private` flag, and options with stable ids. Options marked *exclusive* clear the others when picked. Mirror it in `client/src/pages/onboarding/onboardingData.js`. Validation (`validateAnswer`) checks every id, single vs multi, and exclusivity.

### 1.2 The route (pure function, shared)

Write `buildRoute({ purposes, primaryPurpose })` in a module both server and client can use. Put it in `server/src/lib/appOnboardingRoute.js` and mirror it in `client/src/pages/onboarding/route.js`, both with the same unit tests. It returns an ordered list of steps like `{ screen: 'question', questionId: 'S1' }`, `{ screen: 'story', slot: 'primary' }`, `{ screen: 'demo' }`.

Categories in canonical order: friends, career, travel, projects, events, passions.

- **Always:** `welcome`, `purpose`, `life_chapter` first; `demo`, `essentials`, `universe`, `discover`, `membership`, `share`, `welcome_final` last.
- **Just exploring:** no category questions. One story (slot `explore`) before `demo`.
- **One purpose (A):** first-choice question of A → story (slot `primary`) → A's second question. Second questions: friends S3, career N3, travel T2, projects P2, events E2, passions X2.
- **Two purposes (A, B):** first-choice of A → story (`primary`) → first-choice of B → story (`insight`).
- **Three or more:** `U2` ("Which of these matters most to you right now?", options = the selected purposes) → first-choice of the primary → story (`primary`) → first-choice of the next selected purpose in canonical order → story (`insight`).
- Primary purpose = the U2 answer for 3+ purposes (canonical first if U2 is skipped), else the first selected in canonical order.
- At most 7 question screens in total, counting purpose and life chapter. The rules above never exceed it; assert it in tests.
- **Changing purposes** (Back to 02, new selection) rebuilds the route, keeps answers that still apply, and deletes responses for questions no longer in the route (110's prune helper, now driven by `questionsForRoute(route)`).
- The server stores `route`, `step_index` and `primary_purpose` through `PUT /state`. It rejects a `step_index` outside the route, and answers to questions that aren't in the route.
- **Progress bar:** fraction = (step_index + 1) / route.length.

### 1.3 Screen 04: adaptive question (`QuestionScreen.jsx`)

Approved layout (mobile):
- Top row: Back, progress, "Skip" link.
- Context row: mini Universe (lit = selected purposes, scaled ~0.8) beside a two-line label: the category eyebrow with its 15px icon ("Friends" with the two-people icon), and under it, 13px `--th-muted`, what's next: "Then one question about Career" (2 purposes, first question), "Last question about Friends" (1 purpose, second question), or nothing.
- H1 32px: the question prompt.
- Helper 14px `--th-muted`: single-choice → "Pick one. There's no wrong answer." Multi → "Pick any that fit."
- Options: single-choice as full-width radio rows (min-height 58px, radius 16px, 16px/500, radio ring left). Multi-select as full-width checkbox rows of the same shape, using the check badge instead of a ring. Exclusive options clear the rest.
- Sticky "Continue" (enabled only once something is picked; Skip covers the empty case).
- **U2** uses the same screen: eyebrow "Your focus", H1 "Which of these matters most to you right now?", options = the selected purposes with their icons and labels.
- On Continue/Skip: `PUT /answers/:id`, then advance `step_index`. Fire `question_viewed`, `question_answered` / `question_skipped` with `question_id`, `option_count` and `category`. **Never** send option values.

---

## Phase 2: Story engine and screen 05 (five formats)

### 2.1 Library and selection

- `client/src/pages/onboarding/stories.js` holds the story library from **Appendix B**. Each story: `id`, `format` (`honeycomb` | `chat` | `statistic` | `aspirational` | `insight`), `category`, `trigger` (question id + answer option ids, or `explore` / `insight`), `because` (lead + value template, or none), `headline` (with an optional gold second line), `body`, plus format data. Statistics also carry `verified`, `figure`, `caption`, `sourceName`, `sourceYear`, `sourceUrl`.
- `selectStory({ slot, purposes, primaryPurpose, responses, lifeChapter, shown, preview })` is a pure function with tests:
  - `primary` slot: the story whose trigger matches the primary purpose's first-choice answer; for multi-select first-choice questions (N2), the first matching option in option order; skipped or no match → that category's default story.
  - `insight` slot: the insight story.
  - `explore` slot: the explore story (life-chapter-aware).
  - Never return a story already in `shown`. Never return a `verified: false` statistic unless `preview`. Never show two statistics in one journey.
- Store shown story ids in `stories_shown` (through `PUT /state`) so resume doesn't repeat them.

### 2.2 Screen 05 (`StoryScreen.jsx`) and the five formats

Top row: Back, progress, "Skip". Under it, the because-chip when the story has one. Then the format body, the headline, the body text, and the sticky "Continue". Text rises in after the visual (headline ~1.3s / 1.7s, body ~2s; immediate with reduced motion). Each format is its own component in `components/onboarding/stories/`:

1. **Honeycomb** (`HoneycombStory`): an SVG about 342×290. A "You" hexagon in the centre (r≈34, `--th-card` fill, 1.6px gold stroke, "You" in Cormorant 19px/700). Three Hive clusters at angles −150°, −30° and 90° from the centre, about 112px away. Each cluster is a solid gold hexagon (r≈25) with two small member hexagons (r≈10, `--th-select-bg` fill, gold stroke) on either side, perpendicular to the line from the centre. A dashed gold line (3/5) joins each cluster to "You". Cluster labels (12px/600 `--th-text`) sit **above** the two upper clusters (clear of the member hexagons) and **below** the bottom one. Labels come from the story (default "Film nights", "Startup talk", "Weekend hikes"). Lines and clusters fade/scale in, staggered 0.35s.
2. **Group chat** (`ChatStory`): a `--th-card` panel with a 1px `--th-border` border and 20px radius. A header row with the chat name (14px/600) and "Example chat" on the right in the eyebrow style. Messages: a 30px initial avatar (`--th-chip-bg`), a name (11px `--th-muted`), and a bubble (`--th-raised`, radius 14/14/14/4, 14px). A divider row "3 months later" (12px `--th-muted`, lines either side). Messages rise in one by one (~0.4–0.5s apart). Headline below, with its second clause in gold.
3. **Statistic** (`StatisticStory`): a big Cormorant 700 number (~128px, `--th-gold`) that counts up from 0 to the figure over about 1s (instant with reduced motion; the accessible label always has the final value). A 260×8px bar filling to the percentage. The caption (16px, centred, max 320px). The source line as a link: "{sourceName}, {sourceYear} · View source" (13px `--th-gold`; plain text if there's no URL). For `verified: false` (preview only), the dashed "Draft · verify source before launch" badge. Headline and body below.
4. **Aspirational** (`AspirationalStory`): the large Universe (r=46) with every cell lit (`--th-gold-fill`), assembling with the stagger, then a two-line headline (second line gold), then the body.
5. **Insight** (`InsightStory`): a card (1px `--th-gold-fill` border, `--th-card`, radius 20, padding 20) holding a mini Universe (lit = purposes) beside the eyebrow "Your insight" and the line "From what you've told us so far", then chips for each selected category's short name plus the life-chapter label if one was answered (the person's own answer, shown only to them). Below the card, the headline ("You're building **two circles** at once.", number-word from the count, "two circles" in gold) and the body.

**Desktop (≥1024px):** split. Left: a 560×480 panel (`--th-raised`, 1px `--th-border`, radius 28) holding the visual scaled up ~1.45 (chat and insight panels just centred at natural size). Right: because-chip (left-aligned), the headline at 60px, the body (17px, max 460px), then Back + a 220px Continue. Header row: logo + wordmark left; progress (280px) + Skip right.

Events: `story_viewed` (with `story_id` and `format`), `story_completed`, `story_skipped`, `statistic_viewed`, `statistic_source_opened`, `animation_completed`, `animation_skipped`, `personalized_insight_viewed`.

---

## Phase 3: Screen 06, product demo (`DemoScreen.jsx`)

Approved layout (mobile):
- Top row: Back, progress, "Skip demo".
- Eyebrow "See how it works", H1 32px "Here's how a Hive works."
- A segmented control (`--th-chip-bg` track, 4px padding, 24px radius) with three tabs: **Match · Chat · Plan**. The active tab is `--th-card` with `--th-text`; inactive is transparent with `--th-muted`; 40px tall, 14px/600. Real buttons with `aria-pressed`.
- A card about 420px tall (`--th-card`, 1px `--th-border`, radius 20, padding 46/18/18, overflow hidden) with the **Example** badge top-left (14px, 18px). Tab content:
  - **Match:** a Hive header (40px gold hexagon, name in Cormorant 21px/700, "{Category} · {Area}" 12px `--th-muted`), 3 tag chips, a "Why it could fit" panel (`--th-raised`, radius 14: eyebrow + 3 lines), and at the bottom "{n} members" plus a non-functional gold "Request to join" pill.
  - **Chat:** a header (Hive name + "Group chat"), three messages (avatar + name + bubble), and a fake input "Message the Hive…" at the bottom.
  - **Plan:** eyebrow "Plan · voting open", the plan title (Cormorant 24px/700), a date line and a place line with icons, three avatars + "3 going · 2 maybe", and two buttons ("I'm in" gold, "Maybe" outlined) that do nothing.
- Under the card, the caption for the active tab (14px `--th-muted`, min-height 42px), then "Example Hive. The names and messages are made up." (12px `--th-muted`).
- Sticky button: "Next: build your TrueHive".
- Content comes from **Appendix C**, picked by primary purpose (explore → friends). Nothing here may look like a real Hive or real people: no photos, initials only, and the Example badge is always visible.
- Desktop: the centred 560px column.
- Events: `product_demo_started`, `demo_interacted` (with `tab`), `product_demo_completed`, plus the screen events.

---

## Phase 4: Screen 07, essentials, and the profile write

### 4.1 Server

`GET /api/app-onboarding/essentials` returns the prefill:
- `fullName`: from `profiles.full_name`
- `area`: `{ placeLabel, metroKey, metroName, inLaunchArea }` from `site_waitlist` (`place_label`, `metro_key`), with the metro name from `metros` and `inLaunchArea` from `getOpenMetros()`. Use `null` when there's no row (Hive-invite users).
- `meetPref`: from `site_waitlist.meet_pref`
- `purposes`, `primaryPurpose`
- `needsIndustry` (career selected)
- `suggestedInterests`: 12 taxonomy strings, see 4.2
- `industries`: `PRO_INDUSTRIES` keys and labels

`POST /api/app-onboarding/essentials` with `{ fullName, place: { placeLabel, metroKey } | null, onlineOnly: bool, meetPref: 'in_person'|'online'|'both', interests: [taxonomy strings], industry: key|null }`:
- Validate: name 1–80 chars after trimming; 3–5 interests, each an exact string from the interest taxonomy (move or mirror `INTEREST_CATS` server-side so it can validate); `meetPref` in the list; `industry` in `PRO_INDUSTRIES` keys (required when career is selected, otherwise ignored); `place` resolved with the existing metro/place helpers (`resolveMetro`, `metroByKey`, the `metro_places` lookup used by Prompt 105's `PlaceInput`). The place must be inside the open metros, unless `onlineOnly`.
- **Merge, never wipe.** Write with a dedicated `UPDATE … SET` (insert if missing) that touches only these profile fields and leaves photo, bio, skills, cover, quote, links, gender etc. alone:
  - `full_name`
  - `age`: computed from `users.date_of_birth`. If that's missing, return 409 `{ code: 'needs_birthday' }`; the client then shows the existing `BirthdayInput` inline, posts it through the existing consent/birthday route, and retries. Enforce `MIN_AGE`.
  - `location` = `placeLabel` (or keep the existing location if `onlineOnly` and one exists; otherwise the string "Online"), then `latitude` / `longitude` through the same `geocode` path `setupProfile` uses, only when `location` changed.
  - `interests`: replace with the chosen list, **plus** any existing interests not in the suggestion set, so nothing someone picked earlier is lost.
  - `connection_purposes` = mapped keys (friends→social, career→professional, travel→travel, projects→project, events→events, passions→specialized). For "just exploring", all six keys.
  - `social_preferences.meetPref`: in_person→`inperson`, online→`online`, both→`hybrid`, merged into the existing JSON.
  - `deep_dive_answers.professional.industries = [industry]` when career, merged through the existing normalizer (`normalizeDeepDive` or equivalent) so it's the same shape the Deep Dive writes.
  - `updated_at = NOW()`
- Also write `site_waitlist.meet_pref` if there's a row and it's null, so the admin waitlist view stays accurate.
- In preview (`is_preview` and the profile was already finished before the journey started): validate, but write nothing; return `{ preview: true }`.
- Return `{ ok: true, profileFinished }`. Invalidate the "Who matches you" snapshot if Prompt 109's cache exists on this branch.

### 4.2 Interest suggestions

Deterministic: map purposes to taxonomy categories, then take chips round-robin (2 per category per round) until there are 12, skipping duplicates.
- friends → food, music, fitness, film, gaming, art
- career → tech, art, film
- travel → travel, food, fitness
- projects → tech, film, art, music
- events → music, sports, art, film, food
- passions → art, gaming, fitness, fashion, music, film
- explore → food, music, fitness, travel, tech, art

Multiple purposes: interleave their category lists in canonical purpose order.

### 4.3 Screen 07 (`EssentialsScreen.jsx`), approved layout

- Top row: Back + progress (no skip).
- H1 34px "Let's build your world."
- **Name:** label "What should we call you?" (14px/600); a 48px input, radius 12, 1.5px `--th-input-border`, `--th-card`, 16px; prefilled.
- **Area card** (`--th-raised`, radius 14, padding 12/14): a gold pin icon; "{placeLabel}" (15px/600), or "{metroName} area" when there's no place label; "From your waitlist sign-up" (12px `--th-muted`); a "Change" link (13px/600 gold). Change (and the no-area case) opens an inline picker using the existing `PlaceInput`, restricted to the open metros, with the note "TrueHive is in beta in Los Angeles, Orange County and Long Beach." and a secondary option "I'm not nearby · show me online Hives" (`onlineOnly`).
- **How to meet:** label "How do you want to meet people?" and a segmented control "In person · Online · Both" (same style as the demo tabs), prefilled from the waitlist (default Both).
- **Interests:** a row with "Pick 3 to 5 interests" (14px/600) and, right-aligned, "{n} of 5" in 13px/600 gold. Under it, 12px `--th-muted`: "Suggested from what you picked. " plus a "See all interests" link. The 12 suggestions as wrapping pills (40px, 14px/500). The limit is 5: once 5 are picked, unpicked pills become disabled (`aria-disabled`, muted) with a polite live-region message "You can pick up to 5." "See all interests" opens a bottom sheet (desktop: a modal) listing every taxonomy category as a section with its chips, sharing the same selection state.
- **Industry** (only when career is selected): label "Your industry · because you picked Career" (the second half 400-weight `--th-muted`), and a 48px native select of `PRO_INDUSTRIES` labels.
- Sticky button: "Reveal my Universe" once there are 3+ interests and a name and an area (or online only); otherwise disabled "Pick {n} more" / "Add your name" / "Choose your area".
- Events: `personalization_saved` (with `interest_count`, `meet_pref`, `has_industry`), `validation_failed` (with `field`), plus the screen events.

---

## Phase 5: Screen 08, Universe and identity

### 5.1 Identity rules (server, deterministic)

`server/src/lib/appOnboardingIdentity.js` → `computeIdentity({ purposes, responses, interests, lifeChapter })` returns `{ primary, secondary, scores }`, using the rules and copy in **Appendix D**. Pure function, with tests for every rule, tie-break and the explore / multidimensional cases.

`POST /api/app-onboarding/identity` computes it and stores `identity_primary` and `identity_secondary`. `PUT /api/app-onboarding/identity` with `{ primary, secondary|null }` lets the person change it (`identity_overridden = true`). Validate the ids.

### 5.2 Screen 08 (`UniverseScreen.jsx`), approved layout

- No Back. The top row is the logo + wordmark (left) and "Skip" (right, goes to 09).
- The large Universe (labels on, lit = purposes; "just exploring" lights all six softly), scale ~1.08, assembling (1–2.5s).
- Then, rising in at about 2.5s: eyebrow "Meet your next chapter"; H1 40px "The {Primary}"; the line "with {a/an} **{Secondary}** side" (secondary bold in gold; the whole line hidden when there's no secondary); the description sentence (14px `--th-muted`, max 320px) built from Appendix D; up to 3 of their interests as chips (labels without emoji); a link "Not quite you? Change it" (13px `--th-muted`, underlined).
- "Change it" opens a sheet listing the 9 identities (name + one-line phrase), choosing the main one and optionally a second; saves through `PUT`.
- Bottom area (fades in last, but usable at once): a primary button "See Hives picked for you" and a secondary "Share my card" (share icon) that jumps to screen 11 and then returns to 09.
- Desktop: split. Left half has the large Universe at ~1.4. Right half has the text block left-aligned and the two buttons inline.
- Events: `universe_viewed`, `universe_interacted` (when "Change it" opens), `identity_revealed` (with `identity_primary` and `identity_secondary`; these are labels, not private answers, so they're allowed), `magic_moment_viewed`.

---

## Phase 6: Screen 09, Hive picks, fallback, drafts and alerts

### 6.1 Extract the ranking (no behaviour change)

`getSuggestions` in `hivesController.js` ("Might suit you") scores every eligible Hive and samples 3 of the top 15. Move the candidate query, distance filter and scoring into `server/src/lib/hiveRanking.js` → `rankHivesForUser(userId, { categoryKeys = null, limit = 15, radius = 'saved' | 'none', areaMetroKeys = null, onlineOnly = false })`, returning the scored, sorted list with the same fields `getSuggestions` builds (including `reasons` and `collab`).

`getSuggestions` must call it and keep its exact behaviour (top 15, sample 3, same output). Add a check that compares the old and new results on a fixture (same Hive set, same fields).

### 6.2 Recommendations

`GET /api/app-onboarding/recommendations`:
- Requires a profile with interests (after 07). Category keys = the mapped purposes (all, for explore).
- Calls `rankHivesForUser` with the saved radius and returns the **top 3 deterministically** (no sampling): `{ hives: [...], mode: 'matches' | 'partial' | 'none', fallback }`. `partial` means 1–2 Hives.
- Each Hive in the response carries only display fields: id, name, category, location label, `location_type`, member count, distance, logo/banner, tags, `collab` summary, `reasons` (max 3, in plain language; drop any that mention a score), `viewer_fits`. **No `match_score`, `purpose_score` or `people_score` in the response.**
- `fallback` (always computed, from real counts):
  - `widen`: Hives in those categories across all open metros, ignoring the radius. Count plus area names ("LA and Orange County", from open metro names).
  - `online`: count of online Hives in those categories.
  - `related`: the other category with the most active, discoverable Hives near them: `{ categoryKey, label, count }`.
  - `draft`: a suggested Hive draft (6.4).
  - Any count of 0 → that option is omitted.
- Stores `rec_count` on the journey. The client fires `hive_recommendations_viewed` (with `count` and `mode`) or `no_exact_match_found`.

### 6.3 Saving

`PUT /api/app-onboarding/saved-hives` with `{ hiveIds }`, max 10. Validate that each id is an active, discoverable Hive the user can see. Store in `saved_hive_ids`. Saving is private: it's not a follow and not a join request.

### 6.4 Hive drafts

Template, deterministic, no AI:
- Name: `{areaShort} {interestWord} {noun}`
  - `areaShort`: "LA" for the Los Angeles metro, "OC" for Orange County, "Long Beach" for Long Beach (use the metro's short name if the metros table has one, otherwise a small map)
  - `interestWord`: the first chosen interest without its emoji, shortened to its first two words
  - `noun`: friends→"Club", career→"Network", travel→"Crew", projects→"Builders", events→"Crew", passions→"Circle"
  - Example: "LA Coffee culture Club" reads badly, so title-case and trim: "LA Coffee Club". Write the helper with tests for several interests.
- Category = primary purpose's category. Tags = up to 3 chosen interests. Description: "{Category label} · {tags joined with ', '} · weekly meetups around {areaShort}" (online-only users: "online every week").

`POST /api/app-onboarding/draft` saves the (possibly edited) draft to `hive_draft`. **Edit draft** goes to `/create-hive?fromDraft=onboarding`: add a small prefill hook to `CreateHivePage.jsx` that, only when that param is present, loads `hive_draft` from `GET /api/app-onboarding` and fills name, category, description, tags and location type. Change nothing else in Create Hive; creation keeps every existing rule (identity/email checks, plan limits).

### 6.5 Alerts: "Tell me when a matching Hive opens near me"

New table:

```sql
CREATE TABLE IF NOT EXISTS community_alerts (
  alert_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  category_key TEXT NOT NULL,
  metro_key    TEXT REFERENCES metros(metro_key),
  online_ok    BOOLEAN NOT NULL DEFAULT TRUE,
  interests    JSONB NOT NULL DEFAULT '[]',
  source       TEXT NOT NULL DEFAULT 'onboarding',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notified_at  TIMESTAMPTZ,
  UNIQUE (user_id, category_key, metro_key)
);
```

- `PUT /api/app-onboarding/alerts` with `{ on: bool }` creates or deletes one alert per selected category for the user's metro, and sets `alert_opt_in`.
- **Firing:** after a Hive is created, or becomes discoverable and active (find the existing points: `createHive`, discoverability or status changes, paid Hive publish), call `notifyCommunityAlerts(hive)` without awaiting it and without ever breaking the caller. It notifies alerts with the same category and (same metro, or the Hive is online and `online_ok`), excluding the Hive's owner, alerts already notified, blocked pairs, and any user who already got a community alert in the last 24 hours. It calls `createNotification({ userId, type: 'community_alert', category: 'system', title: 'A new {Category} Hive just opened near you', body: hive name, link: '/hive/{id}' })` and sets `notified_at`. A notified alert stays notified (one alert, one notification).
- Settings: add a "Hive alerts" row in the existing notification settings showing the person's alerts with a remove button. If that's more than a small change, put it on the homepage module instead and log it.
- Events: `community_alert_opted_in`.

### 6.6 Screen 09 (`DiscoverScreen.jsx`), approved layout

- Top row: Back + progress ("Almost done").
- **Matches / partial:**
  - eyebrow "{n} Hive{s} fit you"; H1 34px "Your people. Your possibilities."; the line "Save any you like. They'll be waiting on your homepage, and you can request to join there." (14px `--th-muted`)
  - Hive cards (`--th-card`, 1px `--th-border`, radius 18, padding 16):
    - the Hive logo (or a 40px gold hexagon)
    - category eyebrow (11px)
    - name in Cormorant 21px/700
    - "{location} · {n} members" (12px `--th-muted`)
    - a 40px round Save button top-right: a bookmark icon; saved state is a gold fill with an `--th-on-gold-fill` icon; `aria-pressed`; `aria-label="Save {name}"`
    - up to 3 reasons, each with a small gold check
    - Collab cards show open roles in one line if `collab` has them ("Looking for: Designer, iOS developer")
  - Then "See more Hives" (link to `/find-your-hive`).
  - In `partial` mode, add a "Want more options?" section after the cards with the fallback rows.
  - Sticky button: "Continue · {n} saved", or "Continue" when nothing is saved.
- **None:**
  - eyebrow "No exact match yet"; H1 32px "Your Hive might not exist yet. Here's what's close."; the line "TrueHive is new in {areaShort}, so some Hives are still forming."
  - Fallback rows (`--th-card`, radius 16, padding 14): a 36px icon circle, a title (15px/600) and a subline (13px `--th-muted`) with the real count, and a chevron.
    - "Widen your area": opens the recommendations again with `radius: 'none'` across open metros, shown in place
    - "Meet online": the same with `onlineOnly`
    - "Related communities": links to Find Your Hive for that category
  - The draft card: 1.5px **dashed** gold border, `--th-select-bg`, radius 18. It shows eyebrow "Or start your own · draft", the draft name (Cormorant 22px/700, editable inline with a pencil button), the description line, two buttons ("Edit draft" gold → Create Hive prefill; "Save for later" outlined → saves the draft), and the note "Free includes 1 active Hive." taken from the live plan limit.
  - The alert switch row: a 44×26 switch (gold when on) plus "Tell me when a matching Hive opens near me". Default on in `none` mode, off otherwise.
- Desktop: header, then the cards in a 3-column grid (max 1080px). The fallback rows and draft card go in a 2-column grid under them. Inline buttons.
- Events: `hive_recommendations_viewed`, `recommended_hive_clicked` (opens the Hive page in a new tab), `recommended_hive_saved`, `no_exact_match_found`, `hive_draft_generated`, `hive_draft_saved`, `community_alert_opted_in`.

---

## Phase 7: Screen 10, membership (`MembershipScreen.jsx`)

### 7.1 Data

- Read prices, trial and availability from `GET /api/billing/plan` (`prices.month`, `prices.year` in cents, `trial.available`, `trial.days`, `purchasesEnabled`, `plan`).
- Plan perks and limits: move the Free and Plus card copy that `SubscriptionsPage.jsx` renders into one shared module, `client/src/lib/planCopy.js`. Both pages read from it, and the numbers come from the server's `PLAN_LIMITS` (expose them on `GET /api/billing/plan` as `planLimits: { free, plus }` if they aren't already exposed; that's a read-only addition to the plan route, allowed). Subscriptions must look exactly the same afterwards; compare screenshots.
- If the user is already on Plus (trialing or paid), screen 10 shows "You're on TrueHive Plus" with their perks and a Continue button, and fires nothing about checkout.

### 7.2 Layout (approved)

**Mobile:**
- Top row: Back + progress.
- H1 34px "Choose how you want to grow.", centred; the line "Free is a full membership. Plus is for running more."
- A Monthly / Annual segmented control ("Annual · save {pct}%", with the percentage computed from the live prices and rounded down).
- **Plus card first** (`--th-select-bg`, 1.5px gold border, radius 20, padding 20):
  - a "{days} days free" gold pill on the top border (only when `trial.available`)
  - eyebrow "Organizer · TrueHive Plus"
  - the price (Cormorant 40px/700) with "/ month" or "/ year" (14px `--th-muted`)
  - a 13px/600 gold note:
    - monthly: "Billed monthly. Switch to annual anytime and save {pct}%."
    - annual: "About ${monthly equivalent} a month, billed yearly. You save ${difference}."
  - the tagline, the perk list (gold checks), and the gold button:
    - "Start {days}-day free trial" when the trial is available
    - "Get Plus" otherwise
    - when `purchasesEnabled` is false, a link "See Plus" to `/subscriptions`
  - terms (12px `--th-muted`): "No charge today. We'll remind you 2 days before your {days}-day trial ends. Then ${price} a {month|year} plus any tax, renewing automatically until you cancel in Settings › Billing. One trial per account. US billing address required." Without a trial, drop the first two sentences and start with "${price} a {month|year}…".
- **Free card** (`--th-card`, 1px `--th-border`): eyebrow "Member · Free"; "$0" + "forever"; the tagline; the perks; an outlined "Continue with Free" (1.5px `--th-text`).
- "What's a paid Hive?" as a `<details>` disclosure (`--th-raised`, radius 16): "Some Hives charge a monthly membership for workshops, coaching or members-only resources. The owner sets the price. You don't need Plus to join one, and it doesn't count toward your {n} free Hives. Cancel anytime and keep access through the month."
- The founding line with the small logo: "You're one of TrueHive's founding members in {areaShort}." Online-only users get "…founding members."

**Desktop:** H1 50px centred, toggle, then **Free left and Plus right** in a 2-column grid (max 900px, equal heights), with the disclosure and founding line under them.

### 7.3 Actions

- **Continue with Free:** `plan_choice = 'free'`, then go to `share`. Event `free_plan_selected`.
- **Plus:** save `plan_choice = 'plus_checkout'` and `current_screen = 'share'` first, then call the existing `startPlusCheckout(interval)`. Events `plus_plan_selected` (with `interval`), `checkout_started`.
- Billing returns to `/settings?billing=activating` (don't change billing). On that settings page, when `user.onboarding.status === 'active'`, show a small banner: "Plus is activating. Continue setting up your TrueHive →" linking to `/onboarding`. The journey resumes at `share`.
- `paywall_viewed`, `billing_period_selected` (with `interval`), `paywall_dismissed` (on Back).
- In preview, the buttons just continue.

---

## Phase 8: Screen 11, share and invite (`ShareScreen.jsx`)

- Top row: Back, and "Not now" on the right (goes to `welcome_final`).
- Eyebrow "Optional", H1 34px "Good things are better together."
- **Identity card preview**, about 200×356 on screen (a 9:16 story card): always dark, whatever the theme. It uses the Workshop canvas `#191611` and the champagne logo (`TrueHiveMark` in its dark-surface variant; add a `dm-fixed` comment so the theme check accepts it). Contents:
  - eyebrow "My TrueHive identity" (10px, `#B9AB93`)
  - "The {Primary}" (Cormorant 28px/700, `#DDB46A`)
  - "with {a/an} {Secondary} side" (12px)
  - the first name, only when the switch is on
  - up to 3 interest chips (`#30271D`)
  - at the bottom, the wordmark and "truehive.app"
  - Never age, exact location or private answers.
- Switch: "Show my first name on the card" (off by default).
- Two buttons: "Share card" (gold) and "Copy invite link" (outlined).
  - **Share card** renders the card to a 1080×1920 PNG on a `<canvas>`, drawn directly with the 2D API, no new dependency. Wait for `document.fonts.ready`. Draw the logo PNG from `/brand/` and the hexagon motif. Then use `navigator.share({ files })` when `navigator.canShare` allows it; otherwise download `truehive-identity.png`. Also offer the 1080×1350 feed size as a second option in a small "More sizes" menu.
  - **Copy invite link** copies `referralLink` from `GET /api/invites/me` and shows "Link copied".
- Reward panel (`--th-raised`, radius 16): "Invite friends, earn a free paid-Hive month"; a 6px progress bar (credits ÷ 25); "{credits} of 25 friends have joined with your link." (from `freeMonth` in `/api/invites/me`). Once earned: "You've earned a free paid-Hive month." Don't show the 3/10 tiers.
- The line "Your card never shows your age, exact location or private answers." (12px `--th-muted`).
- Sticky button: "Continue".
- When reached from screen 08's "Share my card", Back and Continue return to 09.
- Events: `referral_offer_viewed`, `identity_card_created`, `identity_card_shared` (with `method: 'share' | 'download'`), `referral_link_created` (on copy), `content_shared`.

---

## Phase 9: Screen 12, completion, homepage and profile

### 9.1 Screen 12 (`FinalWelcomeScreen.jsx`)

- A centred column: a 168px glow (radial gold, 38% → 0) behind a 120px `TrueHiveMark` that scales in.
- H1 44px "Welcome to TrueHive, {first name}." Body (16px `--th-muted`, max 310px): "Your Universe, your saved Hives and your next steps are waiting on your homepage."
- A short summary list from real data: "{n} Hive{s} saved · {first saved name}" (hidden when none), "Plan: Member · Free" / "Plan: TrueHive Plus (trial)" / "Plan: TrueHive Plus", and "Hive draft saved · {name}" when there is one.
- Gold "Enter TrueHive" → `POST /api/app-onboarding/complete`, then `/home?welcome=1`.
- `POST /complete`: sets `status = 'completed'`, `completed_at`, `current_screen = 'welcome_final'`. It's idempotent. In preview it marks only the journey. Fire `onboarding_completed` (with `duration_ms` from `started_at`, `route_length` and `purpose_count`) and `homepage_entered`.

### 9.2 Homepage module "Your TrueHive" (`components/onboarding/HomeOnboardingModule.jsx`)

`GET /api/app-onboarding/home` returns:
- `show`: true when v2 is enabled for the user, the journey exists, `home_dismissed_at` is null, and either the journey is still active or the checklist is incomplete and the journey finished within the last 30 days
- `journey`: status, `currentScreen`, minutes left (estimated from the remaining route steps × 15s)
- `identity`, `purposes`
- `savedHives`: display fields, the same as on screen 09, and whether a join request is pending or they're already a member
- `draft`
- `checklist`

Checklist items, each computed from **real data** (never a ticked box):
1. Personalize your experience: journey completed.
2. Add a photo: `profile_photo_url` set. Link to profile edit, photo section.
3. Add a short bio: `bio` not empty. Link to profile edit.
4. Add your skills: `skills` not empty. Shown only for career/projects purposes. Link to profile edit, skills section.
5. Explore Hives picked for you: a pending join request or an active membership exists. Link scrolls to the saved Hives row.
6. Join or create your first Hive: an active membership.
7. Introduce yourself: the user has authored at least one post (Hive post or personal post; use the existing tables).

`POST /api/app-onboarding/home/dismiss` sets `home_dismissed_at`.

**Placement:** at the top of `.th-main` on `HomePage.jsx`, after `CheckInCard` and before the welcome header. Hide the existing "Complete your profile to improve your matches" line while this module shows.

**Layout:** a `th-panel` card:
- **Active journey:** the mini Universe and "Finish your welcome · about {n} min left" with a gold "Continue" → `/onboarding`.
- **Completed:**
  - left: the mini Universe (lit = purposes) with "The {Primary}" (Cormorant 22px) and "with {a/an} {Secondary} side" (13px)
  - right: "Getting started · {done} of {total}" with a thin progress bar and the checklist (a check circle when done, a muted circle otherwise; each undone item is a link)
  - below: "Picked for you" with the saved Hives as compact cards (name, category, location, a "Request to join" button using the **existing** join flow, which shows "Requested" or "Member" when that already applies)
  - the draft card ("Your Hive draft · {name}" + "Finish and publish" → Create Hive prefill)
  - a small "Dismiss" text button top-right
  - On `?welcome=1`, the module rises in once
- Mobile: stacks.

Events: `personalized_homepage_viewed`, `tutorial_started` (first time shown), `tutorial_step_completed` (fired client-side when a checklist item flips to done between loads, with `step`).

### 9.3 Universe and identity on the profile

On the person's **own** profile page (`ProfilePage.jsx`, own-profile view only), add a compact "Your Universe" panel: the mini Universe, the identity line, and "Change" (the same sheet as screen 08). Don't show it on other people's profiles in this prompt.

### 9.4 Clean-up

- With v2 on, nothing sends first-run users to `/profile-setup` anymore. Keep the page for editing.
- `YoureInPage` stays for v2-off users only.
- Make sure the pending-Hive-invite redirect still fires after onboarding completes: an invite user lands on `/i/:code` after "Enter TrueHive" instead of `/home`.

---

## Phase 10: Analytics and the founder dashboard

### 10.1 Events

- `ONBOARDING_EVENTS` in `client/src/lib/onboardingEvents.js` must contain exactly the names this prompt fires (**Appendix E**) and no aliases. The wrapper keeps refusing unknown names.
- Every event carries `journey_id`, `onboarding_version: 'v1'`, `screen_id`, `elapsed_ms` and `step_index`, plus `is_preview` when previewing.
- Never names, emails, free text, interest strings or answer values.
- Fire `onboarding_paused` when the tab is hidden for more than 30s mid-journey (once per journey), and `onboarding_restarted` when a tester resets.

### 10.2 Founder dashboard "Onboarding" section

Add this to `AdminDashboardPage.jsx` (site admins), backed by `GET /api/admin/onboarding` and `PUT /api/admin/onboarding/settings`.

- **Switch:** "Onboarding v2" with three choices (Off / Testers only / Everyone) bound to the `app_onboarding_v2` setting. Selecting "Everyone" shows a confirm dialog built in the page (not `window.confirm`): "Every newly let-in person will go through the new onboarding."
- **Numbers** (exclude `exclude_from_stats` accounts, site admins and preview journeys; small cohorts under 5 show "fewer than 5"):
  - journeys started, completed, completion rate, median time to complete
  - active now: last seen within 30 min
  - paused: 30 min–24 h
  - incomplete: 24 h–7 d
  - abandoned: over 7 d and not completed
  - drop-off: where incomplete and abandoned journeys stopped (count by `current_screen`, as a simple bar list)
  - purposes chosen (share of journeys picking each)
  - life chapter answers (aggregate, suppressed under 5)
  - plan choice: Free vs Plus checkout started
  - recommendation coverage: share of journeys with `rec_count ≥ 1`, and the no-match count
  - alert opt-ins
  - drafts saved
  - checklist completion: share of completed journeys with each item done
- **Unmet demand:** a table by metro × category: active alerts, plus journeys with `rec_count = 0` that picked that category; next to it, the active discoverable Hives in that metro and category. Sorted by unmet demand. This is the Community Demand Intelligence list.
- **Tools for Uche:** "Preview onboarding" (opens `/onboarding?preview=1` in a new tab) and "Reset my journey" (calls `DELETE /api/app-onboarding`).

---

## Phase 11: Final verification and report

1. `node --check` on every changed server file; the server boots with the dev env (no DB writes); `cd client && npm run build` passes; `npm run check:theme` is 0; `npm run check:light-regressions` shows only the expected new tokens.
2. Existing checks that run without fixtures still pass: `prompt92-plan.mjs`, `prompt93-trial.mjs`, `prompt110-onboarding.mjs` (updated for the removed hand-off), the collab checks.
3. `server/src/checks/prompt111-onboarding.mjs` on PGlite, with all results pasted, covering at least:
   - Phase 0 checks
   - route building for 1, 2, 3 and 6 purposes and explore; the 7-question cap; pruning on purpose change; rejecting out-of-route answers
   - every question's option validation, single/multi and exclusivity
   - story selection for every trigger, no repeats, no unverified statistic outside preview, at most one statistic
   - essentials: validation; merge keeps photo, bio, skills and links; age from DOB; `needs_birthday`; place outside open metros rejected unless online-only; purposes mapping; meet-pref mapping; industry stored in `deep_dive_answers`; preview writes nothing
   - identity rules (Appendix D cases)
   - `rankHivesForUser` equivalence with the old `getSuggestions` on a fixture
   - recommendations never include score fields (grep the JSON); fallback counts on a fixture
   - drafts name helper cases
   - alerts fire once, respect blocks, the 24h cap and owner exclusion, and never break `createHive` when they throw
   - completion is idempotent; the home endpoint's checklist is computed from data
   - admin endpoints: site-admin only; small-cohort suppression
4. **Playwright** with a mocked API, at 390×844 and 1440×900, Notebook and Workshop, screenshots in the report:
   - every screen 04–12
   - all five story formats
   - question screens for single, multi and U2
   - demo on each tab
   - essentials with 2 and 5 interests, the area picker open, and the industry select
   - identity "Change it" sheet
   - discover in matches, partial and none modes
   - membership monthly and annual, with and without a trial, and the Plus-user state
   - share with the name on and off
   - final welcome
   - homepage module in active, completed and dismissed states
   - the own-profile Universe panel
   - the founder dashboard Onboarding section
   - preview banner
   - reduced motion
   - a full click-through from 01 to 12 for 1, 2 and 3 purposes and explore

   **Look at every screenshot yourself.** Fix overflow at 390px (check element bounds, not just `scrollWidth`), overlapping hexagons or labels, clipped text, contrast under 4.5:1, and dark-mode panels that turn pure black or grey.
5. Grep the built client: no onboarding event sends an answer value, interest string, name or email.
6. Update `docs/onboarding-v2/PROGRESS.md` with the final state and every decision made.

## Finish

Push branch `prompt-111` and open a PR to `main` titled **Onboarding v2: complete build (screens 04–12, homepage, admin)**. **Don't merge.** Uche reviews it first. Merging deploys through Render, and the Pre-Deploy Command runs the migration. The `app_onboarding_v2` setting starts as "testers", so after merge only admins, plus-alias test accounts and test-marked accounts see v2 until Uche switches it to "Everyone" on the founder dashboard.

Report:
- the commit list and PR link
- every file changed, grouped by phase
- the check output and screenshots
- everything in the progress log's decisions list
- anything that didn't match this prompt and what you did instead
- a click-through for Uche after merge:
  - how to make a test account that sees v2 (sign up with a plus-alias of his admin email and let it in from the admin waitlist page)
  - how to preview with his own account
  - how to reset
  - where the switch is

---

## Appendix A: Question bank

`*` = first-choice question for its category. "multi" = multi-select. "private" = a pain-point answer, only ever reported in aggregate. Option ids in brackets.

**U2, universal, single:** "Which of these matters most to you right now?" Options: the selected purposes (ids = purpose ids, labels = the screen 02 labels).

**Friends (Social Groups)**
- **S1\*** single: "Do your current friends share all of your interests?" [most] Yes, most of them · [some] Some interests, but not everything · [few] Very few of my interests · [new] I'm looking to build a new circle
- **S2** single: "Do your current friendships reflect who you are becoming?" [yes] Yes, definitely · [some] Some of them do · [apart] We've grown in different directions · [new] I'm looking for new connections · [unsure] I'm not sure
- **S3** single, private: "What's your biggest challenge when making new friends?" [like_minded] Finding like-minded people · [time] Finding time · [where] Knowing where to meet people · [starting] Starting conversations · [nearby] Finding people nearby · [none] I don't have difficulty

**Career (Professional Networking)**
- **N1** single: "How satisfied are you with your current professional network?" [very] Very satisfied · [somewhat] Somewhat satisfied · [expand] I'd like to expand it · [starting] I'm just getting started
- **N2\*** multi: "What would you like your professional network to help you achieve?" [opportunities] Discover career opportunities · [industry] Meet people in my industry · [mentors] Find mentors · [business] Build business relationships · [ambitious] Meet ambitious people · [skills] Learn and develop new skills
- **N3** single, private: "What's your biggest challenge when expanding your professional network?" [industry] Meeting people in my industry · [where] Knowing where to network · [opportunities] Finding networking opportunities · [meaningful] Building meaningful relationships · [time] Finding time · [none] I don't have difficulty

**Travel (Travel Buddies)**
- **T1\*** single: "Have you ever postponed a trip because you had nobody to go with?" [many] Many times · [few] Once or twice · [never] Never · [solo] I usually enjoy traveling alone
- **T2** multi: "What kinds of adventures would you love to experience more often?" [international] International travel · [road_trips] Road trips · [beach] Beach vacations · [outdoor] Outdoor adventures · [cities] Exploring new cities · [luxury] Luxury travel · [weekend] Local weekend adventures
- **T3** single, private: "What's your biggest challenge when planning trips with others?" [companions] Finding travel companions · [schedules] Conflicting schedules · [budgets] Different budgets · [interests] Different travel interests · [styles] Different travel styles · [none] I don't have difficulty

**Projects (Project Collaboration)**
- **P1\*** single: "Have you ever had an idea but struggled to find people to build it with?" [many] Many times · [few] Once or twice · [now] I'm experiencing this right now · [not_yet] Not yet
- **P2** multi: "What would you love to build with the right people?" [startup] A startup or business · [software] Software or an application · [film] A film or creative project · [music] Music · [content] Content or a personal brand · [school] A school or research project · [undiscovered] Something I haven't discovered yet
- **P3** multi: "What is missing from your ideal team?" [complementary] People with complementary skills · [vision] People who share my vision · [reliable] Committed and reliable teammates · [creative] Creative partners · [cofounders] Business partners or co-founders · [exploring] I'm exploring new projects

**Events (Event Buddies)**
- **E1\*** single: "Have you ever missed an event because nobody could go with you?" [many] Many times · [occasionally] Occasionally · [rarely] Rarely · [never] Never
- **E2** multi: "What experiences would you love to say yes to more often?" [concerts] Concerts and music festivals · [sports] Sports events · [nightlife] Nightlife and social events · [networking] Networking events · [conventions] Conventions · [cultural] Cultural events · [local] Local activities
- **E3** multi, private: "What's usually stopping you from attending more events?" [busy] My friends aren't available · [tastes] My friends have different interests · [no_one] I struggle to find people to go with · [unaware] I don't know what's happening nearby · [limits] Time or budget limitations · [none] Nothing — I attend regularly *(exclusive)*

**Passions (Specialized Groups)**
- **X1\*** single: "Is there a passion or interest you wish you had more people to share with?" [definitely] Yes, definitely · [several] I have several · [discovering] I'm discovering new interests · [happy] I'm happy with my current community
- **X2** multi: "What kind of community would you love to be part of?" [fitness] Fitness and wellness · [music_arts] Music and performing arts · [gaming] Gaming · [creative] Creative arts · [study] Study and learning · [entrepreneurship] Entrepreneurship · [growth] Personal development · [else] Something else
- **X3** multi: "What would your ideal community help you achieve?" [accountable] Stay accountable · [skills] Improve my skills · [friendships] Build meaningful friendships · [create] Create something together · [share] Share experiences · [grow] Grow personally

At launch the route uses S1, S3, N2, N3, T1, T2, P1, P2, E1, E2, X1, X2 and U2. S2, N1, T3, P3, E3 and X3 are in the registry for later experiments but aren't routed.

## Appendix B: Story library

"Because" values quote the answer label in lower case. Headline lines separated by " / " are two lines; the second is gold.

**Friends**
- `social.circles`: honeycomb. Trigger S1 = some | few. Because "Because you said:" + answer. Labels Film nights / Startup talk / Weekend hikes. Headline "Different interests. / Different circles." Body: "Your friends don't have to share every part of you. On TrueHive each interest can have its own Hive, and your current friends stay your friends."
- `social.hangout`: chat. Trigger S1 = most. Because "Because you said:" + answer. Chat "College friends". Messages:
  - Sam: "We need to hang out soon!!"
  - Priya: "YES. Let's plan something"
  - Leo: "I'm free whenever"
  - divider "3 months later"
  - Sam: "We need to hang out soon!!"

  Headline "Everyone says "let's hang out." / Nobody makes the plan." Body: "In a Hive, someone suggests a plan, everyone votes, and it actually happens."
- `social.begin`: aspirational. Trigger S1 = new; also the Friends default. Because "Because you said:" + answer (none when it's the default). Headline "Every friendship / starts somewhere." Body: "The people you'll call close friends a year from now might be strangers today. Let's go meet them."
- `social.stat`: statistic, `verified: false`. Figure 61, caption "of U.S. adults say close friendships are very or extremely important to a fulfilling life.", source "Pew Research Center", 2023, URL null. Headline "Friendship isn't a side quest." Body: "Close friends matter, and adult life rarely makes room to meet them. That's what Hives are for."

**Career**
- `career.conversation`: aspirational. Trigger N2 = any option; also the Career default. Because "Because you want to:" + the first chosen option. Headline "Your next opportunity could / begin with a conversation." Body by first chosen option:
  - mentors: "Find people a few steps ahead of you who are glad to help."
  - industry: "Meet people in your industry who are building the same kind of career."
  - opportunities: "Opportunities move through people. Hives help you meet the right ones."
  - business: "Build relationships with people who could become partners, clients or collaborators."
  - ambitious: "Surround yourself with people who are going somewhere."
  - skills: "Learn from people who already do what you want to do."
- `career.stat`: statistic, `verified: false`. Caption "A study of 20 million LinkedIn users found that looser connections can matter when people change jobs.", source "Science (Rajkumar et al.)", 2022, no figure (text-only variant: render the caption large in Cormorant 26px instead of a number). Headline "Weak ties, strong outcomes." Body: "The people you barely know yet can open doors your close circle can't."

**Travel**
- `travel.bucket`: chat. Trigger T1 = many | few. Because "Because you said:" + answer. Chat "Trip planning". Messages:
  - Maya: "Tulum this summer??"
  - Chris: "I'm SO in"
  - Dani: "Let me check my dates"
  - divider "6 months later"
  - Maya: "Okay but Tulum NEXT summer??"

  Headline "Your bucket list deserves / more than a screenshot." Body: "Find people who actually want to go, on dates and budgets that work."
- `travel.solo`: aspirational. Trigger T1 = never | solo; also the Travel default. Headline "Travel your way. / Company optional." Body: "Plan solo trips, or find people for the parts that are better together."

**Projects**
- `projects.teammates`: aspirational. Trigger P1 = many | few | now; also the Projects default. Because "Because you said:" + answer. Headline "Great ideas deserve / great teammates." Body: "That idea sitting in your Notes app needs people with skills you don't have. Hives help you find them."
- `projects.who`: aspirational. Trigger P1 = not_yet. Headline "Not sure what to build yet? / Start with who." Body: "Join a project that needs your skills. Your own idea can come later."

**Events**
- `events.tour`: chat. Trigger E1 = many | occasionally. Because "Because you said:" + answer. Chat "The group chat". Messages:
  - Jordan: "My favorite artist just announced a tour!!"
  - Sam: "Not really my thing"
  - Lee: "I'm working that weekend"
  - divider "Show night"
  - Jordan: "Guess I'm staying home."

  Headline "Say yes to / more of life." Body: "Find people who love the same shows, so you never miss one for lack of company."
- `events.together`: aspirational. Trigger E1 = rarely | never; also the Events default. Headline "Good things are / better together." Body: "You already go out. Now bring people who love it as much as you do."

**Passions**
- `passions.community`: aspirational. Trigger X1 = definitely | several | discovering; also the Passions default. Because "Because you said:" + answer. Headline "Your passion deserves / a community." Body: "Whatever you're into, a Hive can bring together the people who love it too."
- `passions.grow`: aspirational. Trigger X1 = happy. Headline "Your community / can always grow." Body: "Keep the people you have, and add a few who share your newest interests."

**Universal**
- `insight.circles`: insight. Slot `insight`. Headline "You're building **{n} circles** at once." Body: when the first two selected purposes are friends + career, "You don't have to choose. Keep a social Hive for weekends and a professional one for your career, side by side in one place."; otherwise "You don't have to choose. Each part of your life can have its own Hive, side by side in one place."
- `explore.chapter`: aspirational. Slot `explore` when L1 was answered. Because "Because you're:" + the first L1 option in lower case (e.g. "recently graduated"). Headline "Your next chapter / starts with a connection." Body: "New routine, new goals. The people you meet now can shape the next few years. Let's find them."
- `explore.many`: aspirational. Slot `explore` when L1 was skipped. Headline "One life. / Many communities." Body: "Friends, career, travel, projects, events and passions. Each part of your life can have its own circle."

## Appendix C: Demo content (by primary purpose)

Every item is example data, always with the Example badge. Captions for every category:
- Match: "We suggest real Hives that fit what you want, and say why. No made-up match scores."
- Chat: "Every Hive has its own group chat, so plans don't get lost in your texts."
- Plan: "Members suggest plans and decide together. You just show up."

- **friends:** "Sunday Sunrise Hikers" · Social Groups · Los Angeles · 8 members.
  - Tags: Hiking, Coffee, Photography
  - Why: You want more meaningful friendships / Meets around Los Angeles on weekends / Small group, so it's easy to get to know people
  - Chat:
    - Ana: "Anyone up for Griffith Park this Sunday?"
    - Marcus: "I'm in. 7:30 at the Fern Dell entrance?"
    - Jordan: "Works for me. I'll bring coffee for everyone."
  - Plan: "Griffith Park sunrise hike", Sunday · 7:30 AM, Fern Dell entrance, 3 going · 2 maybe.
- **career:** "LA Product People" · Professional Networking · Santa Monica · 14 members.
  - Tags: Product, Startups, Mentorship
  - Why: You want career opportunities / Meets monthly in Santa Monica / A mix of new and experienced people
  - Chat:
    - Priya: "Anyone going to the design meetup Thursday?"
    - Marcus: "Yes. Happy to intro you to the speaker."
    - Lena: "Posting my notes from last month here."
  - Plan: "Coffee chats & portfolio reviews", Thursday · 6:30 PM, a coffee shop on Main St, 6 going · 3 maybe.
- **travel:** "Weekend Road Trippers" · Travel Buddies · Los Angeles · 11 members.
  - Tags: Road trips, Camping, Photography
  - Why: You want new adventures / Trips most weekends, split costs / People at your travel pace
  - Chat:
    - Dani: "Joshua Tree overnight next month?"
    - Chris: "I can drive, 4 seats."
    - Maya: "I'll handle the campsite."
  - Plan: "Joshua Tree overnight", Saturday · 8:00 AM, meet at Union Station, 4 going · 1 maybe.
- **projects:** "Indie App Builders" · Project Collaboration · Online + Los Angeles · 6 members.
  - Tags: Startups, Mobile apps, Design
  - Why: You want people to build with / Looking for: Designer / Weekly build nights
  - Chat:
    - Sam: "MVP demo is live on TestFlight."
    - Rina: "Nice. I'll redo the onboarding screens."
    - Ade: "Pushing the payments fix tonight."
  - Plan: "Weekly build night", Wednesday · 7:00 PM, online, 5 going · 1 maybe.
- **events:** "Live Music Crew LA" · Event Buddies · Los Angeles · 23 members.
  - Tags: Concerts, Festivals, Afrobeats
  - Why: You want exciting experiences / People who love the same shows / Tickets planned together
  - Chat:
    - Jordan: "Who's going to the Friday show at the Bowl?"
    - Lee: "Me! Section F."
    - Kemi: "Let's grab food before."
  - Plan: "Friday night at the Hollywood Bowl", Friday · 7:30 PM, Hollywood Bowl, 7 going · 3 maybe.
- **passions:** "LA Film Photography Club" · Specialized Groups · Los Angeles · 17 members.
  - Tags: Photography, Film cameras, Darkroom
  - Why: You want people who share your passions / Monthly photo walks / All levels welcome
  - Chat:
    - Noor: "Shot a full roll in Little Tokyo today."
    - Theo: "Share the scans!"
    - Ana: "Darkroom session Saturday?"
  - Plan: "Photo walk in Little Tokyo", Sunday · 10:00 AM, Japanese Village Plaza, 6 going · 2 maybe.

## Appendix D: Identity rules and copy

Identities (id → name → phrase):
- `social_connector` → The Social Connector → "real friendships"
- `ambitious_networker` → The Ambitious Networker → "a network that moves your career forward"
- `adventurer` → The Adventurer → "people to explore the world with"
- `visionary` → The Visionary → "teammates to build something real"
- `experience_seeker` → The Experience Seeker → "company for the moments worth showing up for"
- `passionate_pursuer` → The Passionate Pursuer → "people who love what you love"
- `community_builder` → The Community Builder → "a community you help shape"
- `explorer` → The Explorer → "room to discover what fits"
- `multidimensional` → The Multidimensional → "circles for every part of your life"

Scoring:
- **+5** for each selected purpose: friends → social_connector, career → ambitious_networker, travel → adventurer, projects → visionary, events → experience_seeker, passions → passionate_pursuer.
- **+3** visionary if P2 includes `startup`.
- **+2** visionary if interests include the taxonomy "Startups" chip.
- **+2** visionary if L1 includes `business`.
- **+1** visionary if P1 = `now`.
- **+2** ambitious_networker if N2 includes `mentors`.
- **+1** ambitious_networker for each of N2 `opportunities` / `business` / `ambitious`.
- **+1** adventurer if T2 has any answer.
- **+1** experience_seeker if E2 has any answer.
- **+1** passionate_pursuer if X2 has any answer.
- **+2** community_builder if X3 includes `create` (if X3 was routed; otherwise skipped).
- **+1** community_builder if the person saved a Hive draft (re-evaluated at the share step only; don't rescore after reveal unless the identity wasn't overridden).
- **+1** social_connector if S1 = `new`.
- **+1** social_connector if L1 includes `moved`.

Results:
- **Primary** = highest score; ties break in canonical purpose order (social_connector, ambitious_networker, adventurer, visionary, experience_seeker, passionate_pursuer, then community_builder).
- **Secondary** = the next highest, only when it scores at least 3.
- **Just exploring:** primary explorer, no secondary.
- **4 or more purposes:** primary multidimensional, secondary = the top scorer.

Copy:
- Line under the name: "with {a/an} **{Secondary name without "The"}** side" ("with an Ambitious Networker side", "with a Visionary side").
- Description: "You want {primary phrase} and {secondary phrase}." or, without a secondary, "You want {primary phrase}."

Test cases:
1. friends + career → Social Connector / Ambitious Networker
2. projects with P2 startup + "Startups" interest → Visionary, no secondary
3. friends + career + travel + events → Multidimensional / Social Connector
4. explore → Explorer
5. career with N2 mentors + friends → Ambitious Networker (7) beats Social Connector (5): primary Ambitious Networker, secondary Social Connector

## Appendix E: Event registry (canonical names)

`onboarding_started`, `onboarding_resumed`, `onboarding_paused`, `onboarding_restarted`, `onboarding_completed`, `onboarding_error`, `screen_viewed`, `screen_completed`, `screen_skipped`, `back_navigation_used`, `purpose_selected`, `purpose_changed`, `question_viewed`, `question_answered`, `question_skipped`, `personalization_saved`, `validation_failed`, `story_viewed`, `story_completed`, `story_skipped`, `statistic_viewed`, `statistic_source_opened`, `animation_completed`, `animation_skipped`, `personalized_insight_viewed`, `product_demo_started`, `demo_interacted`, `product_demo_completed`, `universe_viewed`, `universe_interacted`, `identity_revealed`, `identity_card_created`, `identity_card_shared`, `magic_moment_viewed`, `hive_recommendations_viewed`, `recommended_hive_clicked`, `recommended_hive_saved`, `no_exact_match_found`, `hive_draft_generated`, `hive_draft_saved`, `community_alert_opted_in`, `paywall_viewed`, `paywall_dismissed`, `billing_period_selected`, `free_plan_selected`, `plus_plan_selected`, `checkout_started`, `referral_offer_viewed`, `referral_link_created`, `content_shared`, `homepage_entered`, `personalized_homepage_viewed`, `tutorial_started`, `tutorial_step_completed`.
