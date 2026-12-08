# Hive modernization release candidate

The local release branch starts at acceptance commit 3fc880b, which already contains fetched main d9cb893. It includes the uncommitted acceptance corrections and an updated dependency lockfile for each app. The original feature and acceptance worktrees were left intact. Local prototypes, captures and audit evidence stay in the owner workspace.

## Evidence

- The client built from the updated lockfile, and the client and server npm audits reported zero vulnerabilities. The build still reports the existing large-chunk warning.
- Isolated PostgreSQL, Socket.IO and Chromium passed 41 modernization checkpoints. The built-client browser suite passed seven role and viewport scenarios. Authentication security passed with browser coverage, including password, email, MFA, sessions, recovery, CSRF and account boundaries.
- The isolated billing-security suite passed 31 checks, the entitlement suite passed 33, seven offline billing gates passed, and eight additional offline billing suites passed. Existing production billing controls, Stripe integration, login handlers and numbered migration files have no source diff from fetched main.
- An isolated schema initialized from main passed the actual migration runner twice, with historical user and post rows intact, an unchanged second-pass migration ledger and a passing active-schema guard. The existing structural upgrade check separately covered a retained historical Memory row.
- The local RTC fixture was used only by the regression harness. The candidate is configured for release with Hive Live off. Legacy light-mode differences documented in Phase 10B.4 remain on the visual review list.

## Staging and production gates

1. Restore the approved sanitized snapshot into a separate staging database. Keep billing and Hive Live off and disable external email, notifications and workers until validation. Compare the restored source revision, installed extensions, migration ledger and representative data counts with the sanitized manifest.
2. Take an encrypted custom-format backup or a provider restore point before the rehearsal. Verify recovery by restoring to a second isolated target. Record version, timestamp and restore evidence. Run the existing migration command twice on the rehearsal copy and record duration, locks, ledger and health. Compare historical accounts, memberships, chat, protected media, scheduled jobs and synthetic subscription/entitlement rows. Confirm delivery and cancellation with outbound integrations isolated.
3. Verify the existing production Render API and worker, Vercel SPA, Neon target and active namespace, approved Stripe platform, callback origins, cookie configuration and deployment order against the production release runbook. Keep authentication secrets, cookie settings, catalog, prices, webhooks and entitlement definitions in place. Any temporary purchase pause required by the guarded predeploy needs explicit approval and a recorded prior flag value. Keep billing event processing available and reconcile queues before resuming authorized purchases.
4. After owner authorization, record the production backup and restore point. Use the guarded predeploy and verified target with the approved backup and migration references. Wait for API schema health, then verify worker, frontend and signed-in checks. Confirm Hive Live remains off in the backend and client. Use existing billing readiness diagnostics and entitlement checks. A fresh production login or payment is outside the offline test results.
5. Roll back the frontend, API and worker to the recorded compatible artifacts if acceptance fails. Keep compatible additive schema changes in place. If an incompatible database change forces restore, pause writes and jobs, restore to a separate target, reconcile writes since the restore point and obtain approval before cutover. Avoid destructive in-place rollback or changing billing records to match an older restore.

## Owner actions

1. Authorize or provide the isolated staging target and an approved sanitized snapshot. Provide access through the existing secure process. This is required for a representative migration and backup restore rehearsal and for verified external staging acceptance.
2. Complete the short staging acceptance pass on a physical phone and the assistive technology used by members. Check login, typing and the composer, protected attachment and voice playback, and access from regular and restricted member accounts.
3. After rehearsal, authorize the exact candidate for main integration and production deployment, including the migration references and any guarded billing purchase pause. Confirm the operator responsible for backup, release checks and rollback.

No approved staging snapshot or hosted staging target was available for this run. The local schema exercise verifies migration mechanics. It does not establish production data parity, backup restoration, provider identity or production entitlement health. The full sandbox-only billing matrix still requires its designated verified sandbox, and financial operations remain outside this preparation.

The sanitizer dependency also passed 27 real-browser checks across Chromium, Firefox and WebKit.

## Final recheck

- Fetched main again and confirmed it is an ancestor of the candidate. All 18 local acceptance files match the release tree after line-ending normalization. Both npm audits still report zero vulnerabilities, the client build passes, and local acceptance health returns HTTP 200.
- Seven additional isolated billing suites passed 110 checks across fees, concurrency, system exemptions, durable inbox, lifecycle, worker and Connect callbacks. Two fixtures needed corrections. The system-exemption test now checks the existing owner-facing approval error contract. The inbox child process explicitly inherits the isolated database schema. These corrections affect test code only.
- A checksummed logical snapshot of synthetic historical account, Hive, post and billing-binding records restored into separate local migration and rollback schemas. The actual migration runner reapplied cleanly and all sampled records matched the original digest after migration. This was a selected-row exercise. The complete backup restore and migration rehearsal still require an approved sanitized snapshot and isolated staging target.
