# TrueHive Phase 10B.4 release preparation

[Local acceptance](http://localhost:5199/login) runs from the `ConnectHive1-integration-9` checkout with the existing launch script. Use the existing local acceptance account and open **Owner Acceptance Workshop → Chat**. The local API passes the schema guard. Hive Live and billing remain disabled in acceptance.

## Candidate changes

- Hive Chat and Direct Messages recognize multiple distinct internal resource references in a single message. Formatted shares retain their text styling and link labels. Repeated references to the same destination produce one card, and code text remains readable.
- Each card has independent loading, retry and unavailable states. Restricted, missing and deleted resources share the same unavailable presentation. Authorization checks cover the message, requested reference and destination, and the card reveals metadata only after those checks pass.
- Card controls share themed surfaces and keyboard focus styling. Availability and sign-up cards explain when there are no options. The previous mobile message containment and composer behavior remain covered by regression checks.
- External previews retain the existing first-link, opt-in behavior. Internal cards also stay opt-in.

[Before](./screenshots/phase10b3/dark-1440x900-plan.png) · [After captures](./screenshots/phase10b4/)

## Deployment gates

- [ ] Freeze the candidate and record the prior deployed frontend/API artifacts and configuration. Record the database target, active schema, migration ledger and API/worker compatibility. Disable automatic rollout while approvals are pending.
- [ ] Obtain an approved sanitized snapshot and isolated staging target. Verify that credentials, payment integrations, outbound jobs and notifications are isolated or disabled. Keep Hive Live disabled. Rehearse the migration and restore before scheduling rollout.
- [ ] Validate the staging build and dependency lockfiles, frontend API URL, allowed origins and cookie settings, database and storage connectivity, worker topology and alert routing. Use the existing environment templates and secret store. Preserve existing production billing settings and release controls.
- [ ] After explicit owner authorization, back up the verified target, run the guarded migration, deploy the compatible API and worker, deploy the frontend, and confirm schema health and authenticated smoke tests. Watch authentication, message writes, attachment access and job failures before closing the release window.

## Migration and rollback

Phase 10B.4 adds no SQL migration. For the complete modernization candidate, compare the verified staging migration ledger with the exact candidate. Take a consistent encrypted backup, record the restore point and rehearse restoring it into a separate isolated database. Apply baseline and pending numbered migrations through the existing guarded runner, then verify the active-schema guard, historical rows and permissions. Re-run the migration on staging to check safe reapplication. The local structural upgrade test uses synthetic data and does not substitute for a sanitized snapshot rehearsal.

If smoke checks fail, pause rollout and restore the last compatible frontend, API and worker artifacts. Keep compatible additive schema changes in place. If a schema change prevents application rollback, restore the verified backup into a separate target and reconcile post-backup writes before an authorized cutover. Do not reverse financial records or run ad hoc destructive DDL. Use the existing runbook for deployment controls and billing boundaries. [Existing release runbook](../../ConnectHive1-integration-9/server/release/README.md)

## Owner acceptance checklist

1. From a physical phone, sign in to the approved staging URL once it is available and open a test room. Check composer visibility with the keyboard open, room and member navigation, and message actions with VoiceOver or TalkBack if available.
2. In local acceptance or approved staging, switch between light and dark modes, open resource previews, send and play a short voice message, and check attachment and sticker handling. Sign in as a regular fixture member and confirm restricted room content stays unavailable.
3. Approve the sanitized snapshot and isolated staging target through the normal access process. After rehearsal and review, authorize any production push, migration or deployment separately.

## Verification results

- The integrated local PostgreSQL, Socket.IO and Chromium suite passed 41 checkpoints, including a formatted message with multiple links, independent retry, and a restricted card with no metadata or destination link.
- Authenticated Chromium passed the two-theme, six-size matrix with member and outsider authorization and the Phase 10B.1 mobile checks. The browser checks include Escape, focus return, reduced motion and keyboard entry to the resource preview.
- Five text samples in each theme passed the 4.5:1 contrast check against their measured surfaces. The lowest sampled ratios were 5.56:1 in light mode and 8.08:1 in dark mode. This was a targeted check.
- Billing security passed 31 checks with synthetic delivery. All seven offline billing gates passed. The static theme-token check passed for its six files. The legacy light-mode comparison reports 181 differences against its historical baseline. The candidate HEAD already reports 180. The sole additional difference is the prior Phase 10B.1 Direct Messages action spacing change from 2px to 4px.
- The synthetic structural upgrade, historical row and migration reapplication checks passed. The approved sanitized snapshot and staging target were unavailable, so the production rehearsal and restore remain release gates.
- Physical-device and assistive-technology validation remain open. The client build reports its existing large-chunk warning.

The separate built-client regression passed seven role and viewport scenarios with RTC disabled. It caught a message-action overflow that could open behind the Chat header. The menu now chooses the side with usable space and scrolls within the message pane when needed. [Multi-resource screenshot](./screenshots/phase10b4/multi-resource.png)
