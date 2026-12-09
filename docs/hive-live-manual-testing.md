# Hive Live manual testing

Use the existing disposable PostgreSQL cluster on loopback port 55475 and the local LiveKit binary. Start the following in separate PowerShell terminals from the repository root. Install checkout dependencies with `npm.cmd run install:all` if needed. Reuse an already running local SFU, or start the existing test binary.

```powershell
& "$env:TEMP/truehive-increment3-rtc/livekit-server.exe" --dev --bind 127.0.0.1
```

Use a fresh shell with no inherited cloud, mail, or Stripe credentials. Create a separate ignored dotenv file and point `DOTENV_CONFIG_PATH` at its absolute path. Use the following local configuration. Substitute a freshly generated local `JWT_SECRET` and the disposable SFU's configured key and secret. Do not copy values from a shared environment.

```dotenv
DATABASE_URL=postgresql://truehive73a@127.0.0.1:55475/truehive_73a_staging
P73A_LOCAL_POSTGRES=1
NODE_ENV=development
PORT=5000
CLIENT_URL=http://localhost:5173
BILLING_ENABLED=off
HIVE_LIVE_DEV=1
LIVEKIT_URL=ws://127.0.0.1:7880
LIVEKIT_API_KEY=<local fixture key>
LIVEKIT_API_SECRET=<local fixture secret>
JWT_SECRET=<new local signing key>
```

Make sure `DATABASE_URL` in the environment, if already set, points at the same disposable database. Dotenv defers to process environment values. Run the structural migration and start the API.

```powershell
$env:DOTENV_CONFIG_PATH = Join-Path $env:TEMP 'truehive-5g-manual.env'
npm.cmd run db:migrate --prefix server
if ($LASTEXITCODE -eq 0) { npm.cmd run dev:server }
```

Use a third terminal for the Vite client. Stop the fixture Vite server on port 5173 first if it is still running.

```powershell
$env:VITE_HIVE_LIVE_DEV = '1'
$env:VITE_API_URL = 'http://localhost:5000'
npm.cmd run dev --prefix client -- --host localhost --port 5173 --strictPort
```

1. Check `http://localhost:5000/api/health`. Open `http://localhost:5173` in two separate Chromium or Firefox browser profiles on the same host. Launch normally without fake-media switches.
2. Use two verified, admitted adult synthetic accounts in the disposable database. If the fixture has none, register the test accounts through the UI, verify them through the fixture mail inbox or have the fixture database operator mark those two synthetic accounts verified, and complete their profiles. Use separate test identities and enter their actual test consent through the form. Create a Hive with the first account and join it with the second. Complete Hive onboarding and establish an active Messages conversation. Create a Voice Room and Video Room under Manage Hive → Rooms.
3. Loopback signaling supports two browser profiles on one host. A second physical host resolves loopback to itself. Two-device testing requires an approved nonproduction HTTPS/WSS endpoint, routable media and TURN. This fixture should stay bound to loopback.

## Physical checklist

- [ ] Confirm joining begins with devices off. Place a direct voice call and a video call. Verify speech in both directions and camera-off entry. A Voice Room offers microphone controls only.
- [ ] Deny microphone and camera permissions separately. Read the error, grant the permission in site settings, and retry explicitly. Confirm cameras and microphones stay off until the user activates them.
- [ ] Open Media devices. Switch microphones and cameras, then unplug the active USB device and observe the controls and recovery. Select speaker and headphone output where the browser exposes sink selection. Otherwise test the OS output control and record the browser limitation.
- [ ] Compare echo, clipping, latency and speech quality with headphones and speakers at normal volume. Record browser, OS and device model with each result.
- [ ] Share a window or tab. Confirm the other profile receives it, stop sharing, and confirm it goes away. Cancel another share prompt and verify the call stays connected.
- [ ] Minimize, navigate to Plans or Members, and expand. Attempt to enter a second room and explicitly leave the current call before switching.
- [ ] Interrupt local signaling where practical. With an approved non-loopback test topology, separately interrupt the network for one device and restore it. Record visible connection states, recovery time, participants and whether capture changed. Disabling a network adapter may leave loopback reachable.
- [ ] Refresh, unexpectedly close a tab, and rejoin explicitly. Verify capture indicators stop after leaving, removal and ending a temporary call.
- [ ] Repeat critical controls at desktop, tablet and mobile viewport widths in light and dark mode. Check keyboard focus, Tab and Shift+Tab, Enter and Escape, accessible names, contrast and reduced motion.

Turn off `HIVE_LIVE_DEV` and `VITE_HIVE_LIVE_DEV` and restart both processes to exercise Chat independently. Synthetic-device results do not establish physical-device behavior.
