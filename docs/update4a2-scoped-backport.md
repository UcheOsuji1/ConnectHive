# Scoped Update 4A.2 integration backport

Target base: 54ca2b2874588724ff68224438dee22499b8b389 on integration/release-candidate-reconciled.
Approved source: 5dc212adcc62afc18ae5c7df0b25191a69237e3f.

## Required prerequisite slices

| Dependency | Source | Backport |
| --- | --- | --- |
| Account- and room-scoped Hive drafts | c0e0769, Update 4A.1 | Hive-only storage, hydration, retention and logout cleanup, plus composer and room rail integration. Excludes standalone DM draft support. |
| Pin and message navigation | c0e0769, Update 4A.1 | Pin row and panel activation, message URL construction and copy controls. Reuses the target's existing around-message API and deep-link behavior. |
| Mention destinations | Existing target message controller and the 4A.1 link convention | Target already anchors ordinary room mentions. The pair notification path now includes the message query parameter. Excludes mention edit reconciliation and its editor UI. |
| Unread state and delivery | 5dc212a, Update 4A.2 | Per-viewer read model and SQL artifacts, guarded endpoints, targeted socket events, unread/draft indicators, room actions, fixtures. Conflict resolution preserves target room notifications and search buttons, editor and target theme/layout. |

No marketing, discovery, Workbench redesign, DM changes, scratch scripts, source-branch screenshots or dependency manifest changes are included. The source branch's Workbench variants do not exist on the target. The target acceptance matrix covers its existing light/dark themes at 1440, 360 and 390 pixels with Social and Project category fixtures. Twelve combinations passed. The browser fixture passed background visibility simulation, upward-scroll suppression, manual unread and resume, pin and mention links. The authenticated loopback website fixture and in-memory PGlite regression both passed using synthetic data. Build and theme lint across 67 files passed. The build reported a bundle-size advisory.

Synthetic website fixture execution used the existing authorized loopback scope. No hosted database, production launch, deployment or database migration was run. The SQL migration is present as a code artifact only. This backport is prepared for final merge authorization. The integration target and remote refs were left untouched.
