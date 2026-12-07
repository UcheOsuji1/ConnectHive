# TrueHive modernization owner acceptance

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
