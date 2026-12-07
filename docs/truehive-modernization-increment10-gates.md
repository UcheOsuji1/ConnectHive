# TrueHive Increment 10 theme triage and staging rehearsal

The candidate worktree at C:/Users/osuji/ConnectHive1-integration-9 remains clean and detached at 3fc880b. No application code changed in this increment.

## Historical light comparison

The line-by-line CSV is in `%LOCALAPPDATA%\TrueHive-Increment10-theme-triage.csv`, which records all 180 original findings. The comparison uses pre-102 commit 18db144. It reports a declaration difference and cannot establish a rendered defect. The scoped theme lint remains separate.

| Triage class | Count | Disposition |
|---|---:|---|
| Intentional design choice | 4 | Mobile navigation wrap, sizing and border changes made for accessibility and clipping. |
| False positive as a color regression | 7 | Geometry, layout or transition changes classified separately from color. Layout still belongs in responsive acceptance. |
| Historical unresolved issue | 120 | Differences in discovery, profile and related legacy surfaces. Keep them open for targeted visual review. |
| Requires manual visual verification | 49 | Unresolved color and surface changes in workspace and shared styles. Prioritize contrast, forms and dialogs. |
| Confirmed visible defect among the historical comparison rows | 0 verified here | This review did not reproduce a defect against a live owner session. |
| Newly introduced regression | 0 identified | No app code changed. |

The 390px dark Chat capture shows the composer on a dark surface, wrapped navigation and separate room heading and action rows. The browser fixture and authenticated integration cover representative data and protected media. They do not replace an owner session or establish all states of Online Now, gender-policy controls, forms, modals or contrast. Independently inspect those states after the persistent API starts. No linter rules or exclusions were changed.

## Staging migration rehearsal

1. Obtain explicit authorization for an isolated staging target and an approved representative restored database or sanitized snapshot. Require the source schema revision, PostgreSQL version, table sizes and representative old messages, job states, memberships, protected attachments and entitlement rows. No production connection or live credentials are needed.
2. Take a staging backup and test its restore in a separate isolated namespace. Sanitize emails, phone numbers, authentication and receipt data, billing identifiers, external media links, comments and messages. Preserve relational IDs, constraints, attachment dimensions and ranges, and job states needed for verification. Document counts and sanitized checksums before migration.
3. Disable billing, calling, email, and other external integrations in the rehearsal. Keep workers paused until schema and sampled records are verified. Apply the candidate structural schema and then outstanding ordered SQL migrations with the repository migration command. Rerun to confirm readiness and record timing, locks and index sizes on representative data.
4. Verify schema guard, historical messages and memories, membership and privacy reads, protected bytes and range requests, pending and completed jobs, and synthetic entitlement behavior. With notifications and billing disabled, start workers and prove one scheduled job delivers once, one cancels, and a revoked recipient receives no protected media.
5. Check health, logs and queue progress. Compare sampled counts and checksums to the pre-migration baseline. Rehearse forward remediation first. Preserve additive schema and media. Freeze new jobs and writes before any incompatible application rollback. Restore only into an approved isolated target, never over live data.
6. Record the restore evidence, migration timing, data-preservation checks and owner sign-off. The available database here is a disposable fixture, not a representative restored snapshot. An approved sanitized snapshot and staging target remain required.

## Release decisions

- **Release gates** include successful owner acceptance, approved restored-database rehearsal, disposition of any P0 or P1 defects, and sufficient loaded-data, contrast and keyboard coverage. Physical microphones, cameras and assistive technology remain unverified.
- **Candidate deferrals for explicit owner approval** include scheduled private attachments beyond WAV, Shared Media sticker indexing, inline milestone actions, the general Memories media picker, and unsupported PDF, Office, video and archive formats.
- **Hive Live** remains separately blocked for production. Managed staging, cached-token replay, media confidentiality after revocation and physical network testing require separate approval and evidence.
