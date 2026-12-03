# Hive Dashboard and Chat feature audit

## Phase 0 checkpoint

The working branch is based on the Settings hotfix. The worktree already contains user CSS changes and untracked artifacts. This work uses those changes as the local baseline and keeps them out of the modernization edits. No repository AGENTS.md was found. The installed applications use React/Vite, Express, PostgreSQL, Socket.IO, signed Cloudinary uploads and Stripe. Version requirements and executable scripts come from the package manifests.

| ID | Status at audit | Evidence and implementation paths | Action, dependency and verification |
|---|---|---|---|
| 2.1 | Broken in Chat, partial elsewhere | ThemeContext and globals.css resolve and persist the global mode. hive-chat.css and hive-chat-redesign.css paint light surfaces independently. HiveDashboardLayout and hive-tools-hub.css already use workspace tokens. | Reuse the current theme and tokenize Chat. Capture fixture screenshots in both themes. Other route and overlay coverage remains separate. |
| 2.2 | Partial | HiveChatPage has Rooms controls and legacy Channels heading, hashes and composer placeholder. HiveManageRoomsPage already manages Rooms. | Fix presentation without changing names, IDs or API contracts. Exercise the existing room URL and real message hashtags. |
| 2.3 | Partial | HiveChatPage ContextRail shows visible online members. socket.js builds presence with invisible members excluded. | Extend the existing panel with deduplicated, searchable member groups. Leave call actions gated on real calling. |
| 3.1 | Partial | channelsController covers creation, rename, ordering, archive, restore and suggested rooms. hive_channels and hive_channel_members support existing private pair rooms. | Enforce Announcements posting rules. Review access before adding role-restricted rooms, sections or new room types. |
| 3.2a | Working paths present | HiveChatPage, messagesController and socket.js implement history, send, replies, edits, deletion, typing, mentions, media, reactions, pins, read tracking and retry. | Retain. Run synthetic browser and isolated database regressions. |
| 3.2b | Partial | hive_polls and the existing chat poll UI coexist with purpose-specific hive_time_polls and hive_ideas. ChatCards already renders internal polls and Plans. | Preserve the three canonical uses. Anonymous and multiple-choice voting, closing policy and poll-to-Plan coverage need individual verification. |
| 3.2c | Partial or missing | Scoped chat history exists. No complete room search, threads, external preview service, bookmarks, scheduled messages, reminders, GIF provider, stickers, spoiler or translation flow was found. | Avoid generic URL-fetching or third-party services without appropriate safeguards. Track each deferred item with its dependency. |
| 3.3 | Partial | hiveMembership and hiveChannels are the access authorities. Members & Roles, reportsController and Socket.IO use existing role and membership checks. Default role policy is owner/admin/member. | Keep existing roles. Verify cross-Hive and private pair access before further ACL expansion. |
| 3.4 | Partial | Reports, onboarding, invite links and per-Hive notification preferences already exist. Archive and restore, tool-specific pair rooms, and join requests have canonical management surfaces. | Preserve. Role ACLs, timed expiry, per-room mute and administrative history need end-to-end coverage. |
| 4 | Partial | HiveManageAppearancePage and HiveDashboardLayout use the existing owner cover/logo upload and Hive tagline/goal mutation. No scoped chat wallpaper or override layer. | Keep shared cover/logo and add safe theme-aware appearance using existing authorization. Arbitrary images need validated upload and delivery. |
| 5 | Blocked | No RTC provider, WebRTC signaling or media-recording flow found in chat or direct messaging. Existing Socket.IO handles messaging and presence. | Keep live features unavailable pending provider choice, scoped token policy, TURN/SFU setup and real media testing. Voice-message capture and playback need an authenticated audio storage path. |
| 6 | Partial | Plans, Find a time, Ideas, Goals, Hive docs, Media & Files, Split costs, Sign-up lists and Coffee Chats have existing routes and tables. Chat already exposes Plans, Polls, Find a time and selected context cards. | Link canonical enabled tools. Extend only where the same authorized data can be reused. No duplicate data models. |
| 7 | Working entitlement infrastructure | billingStore, billingService, billing routes and Hive Monetization already enforce plan and paid-Hive rules. | Retain existing rules. No proposed RTC or storage prices are approved. |
| 8 | Partial | Existing JWT/session auth, membership gates, attachment signatures, realtime listeners, responsive drawers and integration tests. Chat styling and some permission capabilities need further coverage. | Use same services, stage verification, retain existing data. |
| 9 | Partial | Playwright and an isolated PostgreSQL preload exist. No package lint or typecheck scripts. The prebeta suite uses separate QA helpers and must not point at a live database. | Use synthetic client fixtures and explicitly isolated database checks. Record results and remaining test gaps below. |

## Verification log

Phase 0 browser and production build evidence will be recorded alongside the subsequent checkpoints. Source review is distinguished from runtime verification.

### Phase 4 checkpoint — Hive Live

No RTC provider, signing credentials, TURN endpoint, sandbox or live media test setup is configured in the application. Existing Socket.IO remains responsible for chat and presence. Calling, device control, scheduled/live rooms, recording, participant counts and voice-message capture remain unavailable.

LiveKit is a candidate for the first isolated spike because its SFU can be hosted or managed. A self-hosted deployment needs a routable endpoint, TLS, UDP/TCP media connectivity and TURN fallback. A token service would require a server-only API key and secret plus a client endpoint. Self-hosted participant removal requires short token lifetimes and a server-side renewal denial policy. Agora is a managed alternative with provider-bound channel tokens. A managed service reduces TURN/SFU operations and adds dependency on provider regions, quotas and usage terms. A selection needs an approved test environment and cost constraints for participant minutes, bitrate, relay bandwidth, concurrency and regional coverage. No provider or credential was provisioned. [LiveKit deployment](https://docs.livekit.io/transport/self-hosting/deployment/) · [LiveKit token grants](https://docs.livekit.io/frontends/reference/tokens-grants/) · [Agora token deployment](https://docs.agora.io/en/realtime-media/rtc/build/authenticate-users/deploy-token-server)

### Phase 1 to 3 checkpoints

| ID | Outcome | Evidence and remaining scope |
|---|---|---|
| 2.1 | Fixed for Chat and its covered panels | Chat canvas, rails, menu and room dialog now follow the global tokens. Both themes and representative Tools, Appearance, Rooms and Reports pages were captured. A full contrast and overlay inventory across all Hive routes remains open. |
| 2.2 | Fixed in Chat and related room presentation | General is presentation-normalized. Room lists, headers, poll/pin labels, composer, management and new chat notification text omit decorative hashes. Existing IDs, history and literal message hashtags are preserved. |
| 2.3 | Extended | Existing status picker, presence channel and collapse behavior remain. The panel groups leadership, online and offline members, supports search, and uses the existing member links. Status comes from the server-filtered presence feed. Custom status and call invitations remain open. |
| 3.1 | Extended | Announcements accept messages and posting cards from owners/admins. Members can read. Existing room types, order, archive and restore are retained. Discussion/media types, sections, room notifications, general role ACLs and timed rooms remain open. |
| 3.2a | Fixed and retained | Typing is sent only to the authorized room socket. The active room is rejoined after reconnect and stale history responses are ignored. Existing text, emoji, retry, reactions, pins, replies, mentions, uploads and read state remain in their current pipeline. The suite does not exercise all mutation/retry combinations or media delivery. |
| 3.2b | Retained | Chat Poll and Find a time already support canonical voting and time-poll posting, and the existing Plans suggestion flow accepts a selected availability slot. Added posting checks to each card creation path. General poll conversion, anonymous voting and option-policy changes remain open. |
| 3.2c | Deferred | Full room/Hive search, discussion threads, rich-text composition, external link previews, bookmarks, scheduled sends, reminders, GIFs, stickers, spoilers and translation remain open. Preview fetching needs SSRF protection and a privacy review. Scheduling needs durable idempotency and cancellation. Provider-mediated content requires scope and cost decisions. |
| 3.3 | Verified in part | PostgreSQL and real Socket.IO tests cover owner, admin, member and outsider roles, private pair read/join denial, and private typing/message delivery. Independent moderator membership is not supported by the existing schema. Cross-Hive permission revocation, attachments and generalized private-room ACL tests remain open. |
| 3.4 | Retained in this increment | Existing Reports, onboarding, invites, moderation, member removal and per-Hive preferences remain in use. Per-room muting, automated moderation policy, administrative history and scheduled archiving remain open. |
| 4 | Added in part | Manage Hive > Appearance saves a validated Classic, Gold glow or Noir preset through the existing Hive PATCH route. The value is persisted per Hive and shared to joined sockets. Members can use Classic independently in each browser profile. Cover, logo, tagline and pinned goal remain. Custom uploads, image decoding/cleanup, per-room overrides, accent controls, badges, emojis, animation, density and text size remain open. |

### Phase 5 checkpoint — Plans and Tools

- Added an owner/admin message action that opens the existing Plan editor with the selected text in the description. It is restricted to standard rooms and confirmed messages. The resulting chat card attempts to reply to the source through the existing same-room reply check. It creates no new draft store or event records beyond those already created by Plans. The browser verified the prefilled draft. End-to-end Plan submission and the resulting source link were not independently verified.
- Added composer links to enabled canonical Split costs, Sign-up lists, Hive docs, Goals, Meet someone new, and Ideas board pages. Find a time retains its existing composer flow. The browser verified navigation to Goals. Normal tool permissions still govern each destination.
- Context cards already surface upcoming Plans, recent media, pins and pinned docs. Hive Memories, general poll-to-Plan, expanded icebreakers, challenges, and additional live resource/goal cards remain open. The existing time-poll-to-plan path and Ideas-to-plan integrations were identified in source and were not replaced.

### Phase 6 checkpoint — tests, rollout and entitlement review

The preset is available independently of Plus. No subscription prices, Stripe namespace, paid-Hive rules, quotas or existing entitlements changed. Any premium appearance, RTC or storage offering still requires a separate policy and cost decision.

| Command | Result |
|---|---|
| `npm run build --prefix client` | Passed before and after implementation. Vite reports the existing large-chunk warning. |
| `HIVE_CHAT_BEFORE=1 node client/src/checks/hive-chat-modernization.mjs` | Five baseline fixture scenarios passed across owner, administrator, member and outsider access. Captures use the pre-existing working tree theme edits. |
| `node client/src/checks/hive-chat-modernization.mjs` | Five fixture scenarios passed. Checks include room URLs and literal hashtags, Announcement member state, member search, local appearance persistence, Plan prefill and canonical Goals navigation. Browser fixtures do not establish production Socket.IO or media behavior. |
| `node --import ./server/src/checks/prompt73a-postgres-preload.mjs ./server/src/checks/hive-chat-modernization.integration.mjs` | Three integration groups passed against native isolated PostgreSQL and loopback Socket.IO. Covered announcement writes and reads, private pair denial/delivery and appearance persistence/reset. The preload applied the structural schema and numbered migrations in a new fixture schema. |
| `node --experimental-vm-modules --test server/src/checks/accountMfa.check.mjs server/src/checks/collabVocabulary.check.mjs server/src/checks/collabMatching.check.mjs server/src/checks/genderPolicy.check.mjs server/src/checks/homeFeed.check.mjs server/src/checks/homeControllers.check.mjs` | 8 tests passed. |
| `node client/src/checks/prompt73-browser.mjs` | 84 fixture-based billing and Hive monetization assertions passed. The fixture made no Stripe transactions. |
| `git diff --check` | Passed. No lint or typecheck script is configured. |

The application has one additive structural column, `hives.chat_background`, with the Classic default and a value constraint. Apply the existing server migration runner to a backed-up staging database before deploying matching server and client builds. The previous build can ignore the additive column on rollback. A server rollback also restores the previous Announcement and typing policies. Keep the column and existing records through rollback. There are no new API routes, environment variables, packages, external services or billing rules.

The broad QA suite requires a separately seeded, approved QA instance. Full route-by-route real-account regression, custom role permissions, attachment delivery, and real audio/video were not run. There was no production migration, deployment, commit or push. No unrelated files were edited for this work.
