# Stage A development email

Leave mail disabled until the sender, exact recipient, and HTTPS tunnel origin are approved. Use the isolated `mobile-dev-server.mjs` launcher on port 5001 and the verified Neon dev database.

Set `MOBILE_AUTH_DEV_ENV_FILE` to an ignored local server config such as `server/.env.mobile-dev`. The launcher reads these settings from that file.

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Existing verified Neon dev connection |
| `JWT_SECRET` | Existing development signing secret |
| `RESEND_API_KEY` | Approved development Sending access key scoped to the sender domain |
| `EMAIL_FROM` | Explicitly approved address on a verified Resend domain, optionally with a display name |
| `MOBILE_DEV_EMAIL_RECIPIENT` | One approved lowercase inbox or exact alias |
| `MOBILE_DEV_EMAIL_CLIENT_URL` | Exact HTTPS ngrok origin for port 5001, without a trailing slash, path, or query |

Keep credentials in the local server config and out of source control, Expo variables, and shell history. The recipient guard checks every outbound message and rejects additional recipients. Registration and Resend Verification use the same guard. Generated verification links use the configured tunnel origin.

Before testing on the phone, run the API tunnel with `ngrok http 5001 --inspect=false` and verify local request inspection and ngrok cloud full capture are off. Confirm `/api/health` reports `mobile-dev-only` and that the tunnel serves the development `/verify-email` page. If the tunnel address changes, update the approved origin and Expo public origins before testing. Keep provider click tracking disabled for the development sender so the verification URL goes directly to the dev tunnel.

After approval, set `MOBILE_DEV_SEND_EMAIL=1` only in the isolated launcher's shell and restart that launcher. Leave the flag unset for ordinary development. To test the guard without delivery, run `node --test server/src/checks/mobile-dev-email.test.mjs` from the worktree root.
