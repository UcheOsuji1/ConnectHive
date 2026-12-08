# TrueHive Mobile Stage B device test

Stage B uses the existing mobile access and rotating refresh sessions. Google is verified with Google's OAuth client library and the configured iOS audience. Apple validates the signature with Apple's public keys and binds the signed token to a server-issued nonce. The app reuses the same secure storage for social and password sign-in. It keeps provider proofs in memory while the eligibility form is open.

## Local settings

| Location | Variable | Purpose |
|---|---|---|
| Backend | `DATABASE_URL` | Approved Neon **development** connection used by the existing mobile test launcher |
| Backend | `JWT_SECRET` | Existing development signing key used by mobile sessions and domain-separated challenge claims |
| Backend | `MOBILE_AUTH_ENABLED` | Existing mobile API switch. The isolated development launcher enables it. |
| Backend | `MOBILE_GOOGLE_IOS_CLIENT_ID` | Native Google iOS OAuth client associated with the bundle and reversed client URL scheme already set in app.json |
| Backend | `MOBILE_APPLE_CLIENT_ID` | Native iOS app bundle identifier and expected Apple audience |
| Backend and mobile, optional | `MOBILE_GOOGLE_SERVER_CLIENT_ID` and `EXPO_PUBLIC_MOBILE_GOOGLE_SERVER_CLIENT_ID` | Matching Google web/server client ID if using a server audience. The backend also requires Google to attest that the authorized party is the configured iOS client. |
| Mobile | `EXPO_PUBLIC_API_URL` | Approved HTTPS tunnel origin pointing to the local mobile dev launcher |
| Launcher, optional | `MOBILE_AUTH_DEV_ENV_FILE` | Absolute path to the existing ignored development env file |

The Google Original iOS SDK used here does not expose a request nonce. It uses the verified provider-signed token with the native audience, or the explicitly configured server audience with the native authorized party. Apple challenges expire in ten minutes, are bound to sign-in or the authenticated account being linked, and are consumed once transactionally. The Apple token's own expiry is also enforced. No Apple private key or client secret is required for this identity-token flow.

## Prepare the development API

1. In the backend worktree, install the server dependencies. Set `MOBILE_AUTH_DEV_ENV_FILE` to the ignored development config and supply the provider values above in that file or the process environment. Keep the existing development-only database and signing key.
2. Apply `server/src/db/mobile/002_mobile_social_auth.sql` to the approved development database after the Stage A migration. The guarded database integration command below also applies those two standalone migrations on the exact approved Neon host. It creates and cleans up synthetic test accounts.
3. From the backend worktree, start `node server/src/checks/mobile-dev-server.mjs`. Keep the ordinary email-delivery switch off unless development email is already separately approved. Start the approved HTTPS tunnel to port 5001 with provider request inspection disabled. For the existing ngrok workflow use `ngrok http 5001 --inspect=false`. Verify `/api/health` reports `mobile-dev-only`. Use the exact HTTPS origin in the app.

The migration adds a hashed nonce ledger and an expiration index. Existing users, identity links and sessions need no backfill. To roll back Stage B code, retain that additive table and use the previous server and app builds. Retaining the ledger avoids invalidating replay bookkeeping if Stage B is re-enabled. Website redirects and cookie authentication use their existing implementation.

## Run on a physical iPhone

1. On a Mac with Xcode and an Apple development team authorized for the existing bundle ID, connect the iPhone by USB. Trust the Mac and enable Developer Mode on the phone. The provisioning profile must include the Sign in with Apple capability for that bundle. [Expo iOS Developer Mode](https://docs.expo.dev/guides/ios-developer-mode/)
2. In `truehive-mobile`, use the repository's existing native plugin settings. Run `npm ci`, set the mobile public variables in ignored `.env.local`, then run `npx expo run:ios --device` and select the iPhone. Use the signed development app on the phone. These native provider modules and the native bundle identity require that app. Subsequent JavaScript updates can use `npx expo start --dev-client`. [Expo local iOS builds](https://docs.expo.dev/guides/local-app-development/) · [Expo SDK 58 Apple authentication](https://docs.expo.dev/versions/v58.0.0/sdk/apple-authentication/)
3. Open Sign In and tap Google using a development test Google account. For a new email, cancel the age/consent form once, then repeat, enter an adult date of birth and explicitly accept the current policies. Also verify a rejected under-18 attempt with a separate new provider identity. Confirm Account shows the expected identity. Relaunch the app, then sign out and confirm Account is no longer accessible.
4. Repeat with Apple. Try the relay email option if offered. Return to the signed-out screen and sign in again with the same Apple identity to verify subject-based sign-in. For an existing TrueHive email without a provider link, make sure sign-in prompts you to authenticate to the existing account. Sign in by the original method, explicitly link the provider from Account, sign out and retry that provider. Repeat email/password login and logout as a regression.

Google accounts with a verified third-party address but no Google Workspace hosted-domain claim still require TrueHive email verification. The app's existing Account verification action remains available. A suspended or pending-deletion account cannot be activated by social sign-in.

## Automated checks

Backend, from the worktree root on Windows PowerShell:

```powershell
$env:MOBILE_AUTH_DEV_TESTS = '1'
Push-Location server
node --experimental-test-module-mocks --test src/checks/mobile-auth-dev.test.mjs src/checks/mobile-auth.test.mjs src/checks/mobile-social-providers.test.mjs
Pop-Location
```

The provider suite exercises real JWT signature and claim verification using fixture keys. The approved Neon test injects provider identities to exercise account behavior, consent, linking, suspension, nonce consumption, token issuance and logout against real PostgreSQL and HTTP endpoints. It also regresses website cookie flows. From the mobile root, run `node --test scripts/session-core.test.mjs` and `npx tsc --noEmit`.

Physical provider sign-in, entitlements and live audience delivery still need the iPhone check. No Expo cloud build or backend deployment is needed for the local steps above.
