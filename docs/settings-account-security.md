# TrueHive Account Security Phase 2

The existing Sign-In & Security category now provides password and email management, authenticator-based two-factor authentication, recorded sessions, connected-method status, and security activity. The Phase 1 layout, category routes, and shared navigation remain in use. All account security controls are available independently of subscription tier.

## Deployment and rollback

1. In a disposable database, run the migration and integration checks before promoting the application. Apply the structural schema with the existing server migration command before deploying the application revision. The six additive tables are `account_sessions`, `pending_account_emails`, `account_security_events`, `account_mfa`, `account_mfa_setup`, and `account_mfa_challenges`. Existing user IDs, Google subjects, profiles, memberships, and billing relationships are preserved. Existing accounts start without an authenticator.
2. Keep the existing `JWT_SECRET`, `DATABASE_URL`, `CLIENT_URL`, `EXTRA_CLIENT_ORIGINS`, Google OAuth variables, and Resend settings. Set `ACCOUNT_MFA_KEY` to a cryptographically generated 32-byte key encoded as 64 hexadecimal characters. Keep it in the secret store and consistent across API instances. Without this key, the app disables enrollment and rejects authenticator verification for enrolled accounts. Changing the key requires re-encrypting enrolled secrets or restoring the previously configured key.
3. Use the canonical frontend origin in `CLIENT_URL`. The account mutations in this phase check the browser's Origin against that configured origin or `EXTRA_CLIENT_ORIGINS`. The Google redirect URI stays on the API callback and uses the existing OAuth state cookie.
4. Deploy authentication readers and writers together. After enrollment, rolling back to an older API would remove enforcement of the authenticator and session records. A safe rollback needs a forward fix or a rollback build that still enforces both controls. Keep the additive tables and encryption key. Rolling back application code cannot restore old passwords, email addresses, invalidated recovery codes, or sessions.

## Authentication behavior

New sign-ins receive a seven-day signed HttpOnly cookie tied to a PostgreSQL session. Authorization verifies the session, account status, and account-wide token version. Prior versioned cookies remain valid through their original expiry and appear in the device list after a fresh sign-in. Bulk revocation, sensitive account changes, password reset, and account deletion invalidate those older cookies too. Socket authorization is checked on connection and before inbound activity. Open sockets also revalidate every 15 seconds across API instances. Device labels are derived from browser and OS strings. Location is unavailable.

Passwords are verified using the existing bcrypt format. Settings changes use cost 12, require the current password, invalidate outstanding recovery tokens, and rotate the caller's session. The settings form requires 15 characters, preserves bcrypt's 72-byte limit, and rejects a small list of commonly guessed passwords. The existing reset path remains email-based for accounts with a local password. Resetting a password retains MFA. Recent authentication follows the current session for ten minutes. Google reauthentication requires the matching linked Google subject and passes through MFA when enabled.

Email changes remain pending for up to 30 minutes. The confirmation token is random, hashed in PostgreSQL, usable once, and bound to the signed-in account that requested it. PostgreSQL's unique email constraint resolves concurrent assignment. Transactional notices go to the current and destination addresses as appropriate. The existing provider identity and financial records stay bound to the user ID.

TOTP uses 30-second, six-digit codes and a one-step clock tolerance. Accepted time steps cannot be reused. A challenge lasts five minutes and does not issue an application session until a second factor is consumed. Authenticator secrets are encrypted with AES-256-GCM and bound to the user ID. Recovery codes are randomly generated, hashed, and consumed atomically. Enrollment requires confirmation after authenticator verification and recovery code display. The API rate-limits mutations and stores a per-account factor-attempt limit in PostgreSQL. HTTP throttles are per process. [RFC 6238](https://www.rfc-editor.org/rfc/rfc6238) · [NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b.html) · [OWASP CSRF guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)

The security activity feed records account-scoped events with timestamps and limited device metadata. It uses cursor pagination and retains events for 90 days. Expired session, email change, and MFA records are removed by the existing purge job. Security notification email is independent of marketing. A successful login triggers an email when it uses a recognized browser and OS combination that the account has not recorded in the previous 90 days. This rule does not attempt to identify a physical device.

Existing Google connections continue to use their stored subject. Matching an existing account's email alone no longer links a new Google identity. Settings exposes connection status. Explicit Google linking and unlinking, adding a password to OAuth-only accounts, passkeys, and suspicious-activity detection remain separate work. Passkeys would need WebAuthn credential records, single-use registration and authentication challenges, verified relying-party configuration, and recovery tests.

## HTTP routes

| Route | Behavior |
|---|---|
| `GET /api/account/security` | Account protection summary and method status |
| `GET /api/account/security/activity` | Paginated account security events |
| `GET /api/account/sessions` | Recorded active sessions |
| `DELETE /api/account/sessions/:sessionId` | Revoke an owned session |
| `POST /api/account/sessions/revoke-others` | End other sessions and rotate the current cookie |
| `POST /api/account/password/change` | Verify and change the local password |
| `POST /api/account/email/change`, `/email/verify`, `/email/cancel` | Request, confirm, or cancel an email change |
| `POST /api/account/mfa/setup`, `/mfa/verify`, `/mfa/enable` | Start setup, verify the authenticator, and enable it |
| `POST /api/account/mfa/disable`, `/mfa/recovery/regenerate` | Manage the enrolled authenticator and recovery codes |
| `POST /api/auth/mfa` | Complete a pending MFA sign-in |
| Existing login, Google, logout, password reset, and deletion routes | Apply session lifecycle, MFA checks, or stronger account deletion proof |

## Verification

Run the integration suite against the loopback PostgreSQL fixture accepted by the existing preload. Set `STAGING_DATABASE_URL` to the disposable test database and optionally set `SETTINGS_SECURITY_BROWSER=1` for Chromium coverage and screenshots. The test runs the real account routes and captures email through a loopback HTTP fixture.

```powershell
node --import ./server/src/checks/prompt73a-postgres-preload.mjs ./server/src/checks/settings-security.integration.mjs
npm run build --prefix client
```

Verify Google OAuth end to end against a staging OAuth app before enabling a production rollout. Browser checks exercise password sign-in and MFA through the real application routes. Transactional email acceptance is checked against a local fixture.

The PostgreSQL suite exercises the Google callback with a synthetic provider response. It checks that a linked Google identity still requires MFA and that a different Google subject with the same email cannot link itself. It also verifies that concurrent password reset submissions can consume the same token only once.
