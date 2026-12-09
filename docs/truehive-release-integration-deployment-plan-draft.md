# Production deployment + rollback plan — DRAFT (not executed)

For owner go/no-go review only. Nothing in this document has been run against production. Candidate: `integration/release-candidate-reconciled`, worktree `C:\Users\osuji\ConnectHive1-release-integration`.

## Candidate identity

- **Candidate SHA (as of this draft):** `c449194`
- **Supersedes:** `release/hive-modernization-candidate` @ `bd84087`, `feature/hive-dashboard-chat-modernization` @ `4728844`, and `origin/main` @ `d8f5f98` — this candidate is their reconciled union; do not deploy any of those three directly, they are each missing something the other has (see `docs/truehive-release-integration-regression-reconciliation.md` and the reconciliation commit history `72219c6`..`8b4f6d9` for what was merged from where).
- **Target `main` revision:** `origin/main` @ `d8f5f98` (confirmed up to date with remote as of this draft; re-confirm with `git fetch && git log origin/main -1` immediately before any merge, since darkmode work on other branches may have landed since).

## What's verified vs. not, going into this decision

Verified this pass: client production build; `check:theme` (0 raw-literal violations, 67/67 files); full 69-finding light-mode regression reconciliation (0 genuine regressions); `check:profile-appearance` (7/7); static review for merge artifacts, duplicate implementations, route/schema wiring (clean). Schema guard and default-channel data check passed against a live database before that connection was intentionally terminated (see the incident note in the session report — this is real signal the merged `schema.sql`/`schemaGuard.js`/migrations are internally consistent, but it is not a substitute for a proper isolated rehearsal).

**Not verified this pass** (carried over as open blockers, not newly introduced by reconciliation): representative sanitized-snapshot migration/restore rehearsal; the four browser-driven acceptance scripts (`hive-customization-app.mjs`, `hive-messaging-app.mjs`, `hive-chat-modernization.mjs`, `hive-mobile-message-layout.mjs`) against this specific reconciled candidate; physical phone/VoiceOver pass; Neon production endpoint identity confirmation; current validity of the Stripe sandbox evidence against this candidate's billing code paths (the evidence that exists predates the reconciliation merges — the merges did not touch billing-specific files per the diff stat, so it likely still applies, but this is inference, not a rerun).

## Migration scope

Additive only, per existing project convention (`schema.sql` is structural/re-runnable; `migrations/001`-`017` are one-shot data repairs already applied upstream). No new migration was authored during reconciliation. Confirm the production `schema_migrations` ledger already contains 001-017 before deploying this candidate (expected — these predate this branch).

## Backup and restore plan (template — fill in at execution time)

1. Take a provider (Neon) restore point or encrypted logical backup immediately before deploy. Record its identifier/timestamp here: ____.
2. Verify restorability by restoring that same point into a separate isolated target (not production) and confirming it opens and the expected tables/row-counts are present.
3. Only after step 2 succeeds, proceed to deploy.

## Rollback triggers

- `/api/health` fails to return 200 within the normal boot window after deploy.
- `schemaGuard`'s boot check reports missing columns (503 on `/api/health` naming them) and the gap isn't a same-deploy follow-up fix.
- A P0 defect surfaces in the smoke-test pass (sign-in, Hive Home/Chat render, message send/receive, room-permission boundaries).
- Billing webhook/entitlement checks fail post-deploy.

## Rollback procedure

Prefer forward-fix over rollback when the schema change is additive (it is, here). If rollback is required: revert the frontend/API/worker to the last-known-good deployed artifact; do **not** revert the database — additive columns/tables are harmless to leave in place for an older app version to ignore. Never restore over live data to "undo" new user writes made after the deploy; if an incompatible rollback is unavoidable, pause writes/jobs first and get explicit owner approval before any destructive restore.

## Expected downtime

None expected — additive schema, no destructive migration, standard rolling deploy. Confirm Render/Vercel deploy order (API health before frontend cutover) per the existing production runbook referenced in `docs/truehive-hive-release-candidate.md` §"Staging and production gates" item 3.

## Hive Live

Stays disabled (`HIVE_LIVE_DEV=0`, `VITE_HIVE_LIVE_DEV=0`) — out of scope for this release per standing instruction; it has its own separate, still-unmet production blockers documented in `docs/hive-live-release-readiness.md` / `docs/hive-live-production-architecture.md`.

## Explicit owner go/no-go items

This draft recommends **no-go** until, at minimum: (1) the representative sanitized migration/restore rehearsal is run against an approved isolated staging target with real authorization, and (2) a physical-device/accessibility pass is completed by a human. Everything else in this document is prepared and ready to execute once those two land.
