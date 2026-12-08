# TrueHive modernization owner acceptance

## Open the prepared Windows fixture

Open http://localhost:5199/login and use the owner row in `%LOCALAPPDATA%\TrueHive-3fc880b-local-accounts.txt`. The prepared accounts also include an administrator, member and outsider. This handoff uses the existing candidate worktree with the local active-schema guard correction preserved.

If services are stopped, run one command from PowerShell.

```powershell
& 'C:\Users\osuji\ConnectHive1\scripts\Start-TrueHiveAcceptance.ps1'
```

The launcher reuses healthy services and starts missing ones using the prepared local fixture. Logs go to `%LOCALAPPDATA%\TrueHive\acceptance-3fc880b`. It requires the installed dependencies, local PostgreSQL fixture and synthetic credentials already prepared on this machine. The running services and verify-only path were tested. The cold-start branch was not exercised because stopping the available acceptance services would interrupt access.

Run acceptance on an isolated local PostgreSQL database or an explicitly approved staging database with nonproduction accounts. Use the combined integration candidate identified in the release report when verifying the merge. Test the modernization branch separately if evaluating its commits in isolation.

## Local startup

1. In a PowerShell terminal at the repository root, install the locked dependencies with `npm.cmd ci --prefix server` and `npm.cmd ci --prefix client` if they are absent.
2. Create a disposable PostgreSQL database through your existing local PostgreSQL administration tool. Use a local database account and connection string assigned to this fixture. Use the backend environment below with a fresh random JWT secret and no real billing or media credentials.

```powershell
$env:DATABASE_URL = '<disposable local PostgreSQL connection string>'
$env:JWT_SECRET = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
$env:CLIENT_URL = 'http://localhost:5173'
$env:PORT = '5000'
$env:NODE_ENV = 'development'
$env:BILLING_ENABLED = 'off'
$env:HIVE_LIVE_DEV = '0'
$env:LIVEKIT_URL = ''
$env:LIVEKIT_API_KEY = ''
$env:LIVEKIT_API_SECRET = ''
npm.cmd run db:migrate --prefix server
npm.cmd run dev --prefix server
```

3. In another root terminal, start the client using the existing Vite API proxy. Open http://localhost:5173 and confirm http://localhost:5000/api/health responds before signing in.

```powershell
$env:VITE_HIVE_LIVE_DEV = '0'
$env:VITE_API_URL = ''
$env:SENTRY_AUTH_TOKEN = ''
npm.cmd run dev --prefix client
```

4. Register or provision four authorized nonproduction accounts for owner, administrator, member and outsider. Complete consent and email verification through the configured approved development email path. Use separate browser profiles for each role. Create an invitation-only fixture Hive, invite the admin and member, assign the admin role, and create General, Announcements, a staff room and a selected-member room. Keep the outsider outside the Hive. For automated authenticated coverage without email provisioning, use the disposable PostgreSQL and Chromium fixture command in the release report. Physical testing requires the ordinary browser flow with real test accounts.

## Pass criteria

| Area | Owner test and expected behavior |
|---|---|
| Theme and navigation | Open Home, Chat, Plans, Members, Tools, Media & Files, About and each Manage destination at 390px, 768px, 1024px and 1440px in light and dark. Tab through the navigation. Every destination is reachable and the selected route is clear. The Chat title and controls stay visible. |
| Account and onboarding | Finish sign-in, profile, consent and onboarding with a new test user. Visit account Settings, notifications, appearance and billing. Check that onboarding grants the expected access and that no prompt is automatically posted. |
| Chat and private messages | Send plain and formatted text, reply, react, bookmark and search. Verify that old text stays readable after refresh. Private bookmarks and restricted conversations appear only to their intended users. |
| Recording and scheduling | Record, cancel, preview and send a short clip. Schedule a WAV into an accepted DM. Confirm the recipient cannot retrieve it until delivery. Cancel a second job and confirm it never appears. Block before a third delivery and verify subsequent protected media access fails. |
| Reminders and notifications | Create and receive a private reminder. Delete or revoke access to a second source. The reminder should disclose no restricted text. Confirm room, thread and global settings suppress only the intended notices. |
| Appearance | Upload a room wallpaper, switch preset and accent, then reset to Hive appearance. Turn wallpapers off and increase text size in a second profile. Personal changes stay local. An excluded user must fail future private wallpaper requests. |
| Emoji and stickers | Upload safe static images as manager, send them as a member, and verify picker history after reopening. Disable an emoji and check its historical placeholder. Reject an unauthorized or invalid upload. |
| Plans and Tools | RSVP and vote from Chat and verify the original Plan or poll. Attempt the last sign-up slot with two users. Check independently authorized Docs and costs and verify no financial or document payload leaks in the card. |
| Memories and Challenges | Publish a Hive-only Memory as an eligible member and verify outsider denial. Include an authorized Plan photo only if its visibility is appropriate. Join a Challenge and save private progress. A second member sees aggregate participation and their own progress only. |
| Billing and calling | Verify billing screens, plan eligibility and disabled checkout behavior using nonproduction configuration. Ordinary messaging works while RTC is disabled. Run the dedicated development-only media checklist in a separate session if locally configured. |

Record the account role, browser, device, viewport, theme, steps, expected behavior and actual result for each issue. Capture permission failures without including secrets or private content. Test physical microphones, cameras, keyboard-only navigation and screen readers separately. Synthetic audio and fixture tests do not complete owner acceptance.

## Increment 10 local acceptance handoff

Use the clean detached candidate **3fc880b5a75cd961b1d0e9472b300d2a208c33c2** at **C:/Users/osuji/ConnectHive1-integration-9**. It contains origin/main d9cb893 and has no subsequent code changes. The original ConnectHive1 directory is the modernization feature branch and is where this handoff lives.

### Start the acceptance backend

The loopback PostgreSQL fixture on port 55475 is running. The isolated schema is `owner_acceptance_3fc880b`. The repository migration ran successfully with 17 tracked migrations and six reference categories. Do not reuse these settings for a hosted database.

```powershell
Set-Location 'C:\Users\osuji\ConnectHive1-integration-9'
$env:DATABASE_URL = 'postgresql://truehive73a@127.0.0.1:55475/truehive_73a_staging'
$env:PGOPTIONS = '-c search_path=owner_acceptance_3fc880b,public'
$env:P73A_LOCAL_POSTGRES = '1'
$env:NODE_ENV = 'development'
$env:JWT_SECRET = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
$env:CLIENT_URL = 'http://localhost:5199'
$env:PORT = '5000'
$env:BILLING_ENABLED = 'off'
$env:HIVE_LIVE_DEV = '0'
$env:WAITLIST_ENABLED = 'off'
$env:EXTRA_CLIENT_ORIGINS = ''
$env:LIVEKIT_URL = ''
$env:LIVEKIT_API_KEY = ''
$env:LIVEKIT_API_SECRET = ''
$env:RESEND_API_KEY = ''
$env:STRIPE_SECRET_KEY = ''
$env:CLOUDINARY_CLOUD_NAME = ''
$env:CLOUDINARY_API_KEY = ''
$env:CLOUDINARY_API_SECRET = ''
$env:ANTHROPIC_API_KEY = ''
$env:SENTRY_DSN = ''
npm.cmd start --prefix server
```

The API prints `TrueHive API → http://localhost:5000` and the health URL at startup. The worker that delivers scheduled messages and the Socket.IO server start with this command. There is no separate scheduler to launch. Socket.IO uses the same API origin and the allowed browser origin is localhost:5199. The client uses Vite's existing API proxy. A local firewall or equivalent isolation should keep this synthetic test API off shared networks. Do not open a firewall port for it.

The checkout has existing dependencies. If they are absent later, run `npm.cmd ci --prefix server` and `npm.cmd ci --prefix client` first. The candidate Vite process already answered at localhost:5199. Reuse it. Run the following client commands only if that process is no longer listening.

```powershell
Set-Location 'C:\Users\osuji\ConnectHive1-integration-9'
$env:VITE_API_URL = ''
$env:VITE_HIVE_LIVE_DEV = '0'
$env:SENTRY_AUTH_TOKEN = ''
npm.cmd run dev --prefix client -- --host 127.0.0.1 --port 5199 --strictPort
```

Confirm health at http://localhost:5000/api/health before opening http://localhost:5199/login. The standalone API start was blocked by automatic execution review in this session. The live health request did not succeed before handoff. The separate disposable application integration still exercised scheduled delivery, protected attachments and normal Chat with Hive Live disabled. It did not verify the persistent startup used by the owner.

### Ready-to-use local accounts and data

Open the local credential file with `notepad "$env:LOCALAPPDATA\TrueHive-3fc880b-local-accounts.txt"`. It contains unique random passwords for owner, admin, member and outsider using `@owner-acceptance.invalid`. These are synthetic accounts with fixture verification and consent state. Do not share the file or use its passwords elsewhere.

The fixture is **Owner Acceptance Workshop**, code **OWNER3FC**. Open http://localhost:5199/hive/4696524e-dc73-451d-80f4-8542144f2a5f after login. General includes Plan, availability, sign-up and Challenge links. Member Workshop contains the protected WebP test attachment. Staff Workshop and Announcements exercise role and posting restrictions. Owner and member share a populated standalone DM. The Hive also has a dated Memory, a regular Goal, wallpaper, an emoji and a sticker. Protected bytes are stored in PostgreSQL. Public Cloudinary uploads and email are outside this local fixture. Use the browser recorder to create synthetic-purpose local audio if needed.

### Report any defect

Use this template and attach a screenshot when it adds evidence. Crop credentials and private content before sharing.

```text
Candidate: 3fc880b
Page / feature:
Role:
Browser / device:
Theme / viewport:
Steps to reproduce:
Expected:
Actual:
Screenshot:
Severity:
```

- **P0** Security, data loss, or major application failure.
- **P1** Essential functionality or a serious usability defect.
- **P2** Minor visual or usability issue.
- **P3** Optional improvement.

The original checklist above covers feature-by-feature testing. Run the light and dark and mobile rows before evaluating polish. Test keyboard navigation, focus, large text, reduced motion and permission denials. Physical microphone, camera and assistive-technology results need separate owner observations.

[Theme triage and staging migration rehearsal](./truehive-modernization-increment10-gates.md)
