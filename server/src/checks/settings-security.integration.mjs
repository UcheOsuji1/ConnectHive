import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

if (!process.env.P71B_ISOLATED) throw new Error('Run with the isolated PostgreSQL preload.');
process.env.BILLING_ENABLED = 'off';
process.env.JWT_SECRET = randomBytes(64).toString('hex');
process.env.ACCOUNT_MFA_KEY = randomBytes(32).toString('hex');
process.env.RESEND_API_KEY = 'test_only';
process.env.GOOGLE_CLIENT_ID = 'fixture-client';
process.env.GOOGLE_CLIENT_SECRET = 'fixture-only';

const { default: express } = await import('express');
const { default: cookieParser } = await import('cookie-parser');
const { default: bcrypt } = await import('bcryptjs');
const mail = [];
const app = express();
app.use(express.json(), cookieParser());
const server = app.listen(0, '127.0.0.1');
await new Promise(resolve => server.once('listening', resolve));
const base = 'http://127.0.0.1:' + server.address().port;
process.env.CLIENT_URL = base;
process.env.RESEND_BASE_URL = base;
process.env.GOOGLE_REDIRECT_URI = base + '/api/auth/google/callback';
app.post('/emails', (req, res) => { mail.push(req.body); res.json({ id: 'fixture' }); });

const { pool } = await import('../db/index.js');
const { default: auth } = await import('../routes/auth.js');
const { default: account } = await import('../routes/account.js');
const { base32, hotp, matchingStep, hashSecurityToken } = await import('../lib/accountMfa.js');
const { normalizeEmail, passwordProblem } = await import('../controllers/accountSecurityController.js');
app.use('/api/auth', auth);
app.use('/api/account', account);
app.get('/api/*', (_req, res) => res.json({ notifications: [], unreadCount: 0 }));

const password = 'fictional account password';
const changed = 'different fictional password';
const hash = await bcrypt.hash(password, 4);
async function makeUser(email) {
  const { rows: [user] } = await pool.query(
    "INSERT INTO users (email, password_hash, email_verified, date_of_birth) VALUES ($1, $2, TRUE, '1990-01-01') RETURNING user_id",
    [email, hash],
  );
  return user.user_id;
}

function browserAgent(initial = {}) {
  const cookies = new Map(Object.entries(initial));
  return {
    cookies,
    async call(path, { method = 'GET', body, origin = base } = {}) {
      const response = await fetch(base + '/api/' + path, {
        method,
        redirect: 'manual',
        headers: { origin, 'content-type': 'application/json', cookie: [...cookies.values()].join('; ') },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      for (const header of response.headers.getSetCookie()) {
        const value = header.split(';')[0];
        const name = value.split('=')[0];
        if (value.endsWith('=')) cookies.delete(name);
        else cookies.set(name, value);
      }
      return {
        status: response.status, location: response.headers.get('location'),
        data: response.headers.get('content-type')?.includes('application/json') ? await response.json() : null,
      };
    },
  };
}

const signIn = (agent, email, value = password) => agent.call('auth/login', { method: 'POST', body: { email, password: value } });
const post = (agent, path, body) => agent.call(path, { method: 'POST', body });
const address = 'security-owner@example.invalid';
const updatedAddress = 'security-updated@example.invalid';
const second = 'security-other@example.invalid';
const first = browserAgent();
const otherDevice = browserAgent();
const outsider = browserAgent();
const anonymous = browserAgent();
const recovery = browserAgent();
const id = await makeUser(address);
await makeUser(second);

try {
  assert.equal(passwordProblem('short'), 'Use at least 15 characters and at most 72 UTF-8 bytes.');
  assert.ok(passwordProblem('correcthorsebatterystaple'));
  assert.equal(passwordProblem(password), null);
  assert.equal(normalizeEmail(' USER@Example.Invalid '), 'user@example.invalid');
  assert.equal(normalizeEmail('invalid'), null);
  const rfcSecret = Buffer.from('12345678901234567890');
  assert.equal(base32(rfcSecret), 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.equal(hotp(rfcSecret, 1), '287082');
  assert.equal(matchingStep(rfcSecret, '287082', -1, 59000), 1);
  assert.equal(matchingStep(rfcSecret, '287082', 1, 59000), null);

  assert.equal((await anonymous.call('account/security')).status, 401);
  assert.equal((await signIn(first, address)).status, 200);
  assert.equal((await signIn(outsider, second)).status, 200);
  assert.equal((await signIn(otherDevice, address)).status, 200);
  let result = await first.call('account/sessions');
  assert.equal(result.data.sessions.length, 2);
  const previous = result.data.sessions.find(session => !session.current).session_id;
  assert.equal((await outsider.call('account/sessions/' + previous, { method: 'DELETE' })).status, 404);
  assert.equal((await first.call('account/sessions/' + previous, { method: 'DELETE', origin: 'https://other.invalid' })).status, 403);
  assert.equal((await first.call('account/sessions/' + previous, { method: 'DELETE' })).status, 200);
  assert.equal((await otherDevice.call('account/security')).status, 401);
  assert.equal((await signIn(otherDevice, address)).status, 200);
  assert.equal((await post(first, 'account/password/change', { currentPassword: password, newPassword: changed })).status, 200);
  assert.equal((await otherDevice.call('account/security')).status, 401);
  assert.equal((await signIn(otherDevice, address)).status, 401);
  assert.equal((await signIn(otherDevice, address, changed)).status, 200);
  assert.equal((await first.call('account/security')).status, 200);

  result = await post(first, 'account/email/change', { email: ' SECURITY-UPDATED@EXAMPLE.INVALID ', password: changed });
  assert.equal(result.status, 200, JSON.stringify(result));
  assert.equal((await first.call('account/security')).data.email, address);
  const message = mail.findLast(entry => entry.subject.includes('Confirm your new email address'));
  const verifyToken = message.text.match(/verify-email-change=([a-f0-9]{64})/)[1];
  assert.equal((await post(outsider, 'account/email/verify', { token: verifyToken })).status, 400);
  assert.equal((await post(first, 'account/email/verify', { token: verifyToken })).status, 200);
  assert.equal((await post(first, 'account/email/verify', { token: verifyToken })).status, 400);
  assert.equal((await first.call('account/security')).data.email, updatedAddress);
  assert.equal((await post(first, 'account/email/change', { email: second, password: changed })).status, 200);
  const conflict = mail.findLast(entry => entry.subject.includes('Confirm your new email address')).text.match(/verify-email-change=([a-f0-9]{64})/)[1];
  assert.equal((await post(first, 'account/email/verify', { token: conflict })).status, 409);
  await pool.query("UPDATE pending_account_emails SET expires_at = NOW() - interval '1 minute' WHERE user_id = $1", [id]);
  assert.equal((await post(first, 'account/email/verify', { token: conflict })).status, 400);

  result = await post(first, 'account/mfa/setup', { password: changed });
  assert.equal(result.status, 200, JSON.stringify(result));
  assert.match(result.data.qr, /^data:image\/png/);
  const { rows: [setup] } = await pool.query('SELECT encrypted_secret FROM account_mfa_setup WHERE user_id=$1', [id]);
  assert.ok(!setup.encrypted_secret.includes(result.data.key));
  const { decryptSecret } = await import('../lib/accountMfa.js');
  const secret = decryptSecret(setup.encrypted_secret, id);
  const setupStep = Math.floor(Date.now() / 30000);
  result = await post(first, 'account/mfa/verify', { code: hotp(secret, setupStep) });
  assert.equal(result.status, 200, JSON.stringify(result));
  const codes = result.data.codes;
  assert.equal(codes.length, 8);
  assert.equal((await first.call('account/security')).data.mfa_enabled, false);
  assert.equal((await post(first, 'account/mfa/enable', { saved: false })).status, 400);
  assert.equal((await post(first, 'account/mfa/enable', { saved: true })).status, 200);
  assert.equal((await first.call('account/security')).data.mfa_enabled, true);

  result = await signIn(recovery, updatedAddress, changed);
  assert.equal(result.status, 202);
  assert.equal(recovery.cookies.has('token'), false);
  assert.equal((await recovery.call('account/security')).status, 401);
  assert.equal((await post(recovery, 'auth/mfa', { code: hotp(secret, setupStep) })).status, 401);
  assert.equal((await post(recovery, 'auth/mfa', { code: codes[0] })).status, 200);
  assert.equal((await recovery.call('account/security')).status, 200);
  const secondChallenge = browserAgent();
  assert.equal((await signIn(secondChallenge, updatedAddress, changed)).status, 202);
  assert.equal((await post(secondChallenge, 'auth/mfa', { code: codes[0] })).status, 401);
  assert.equal((await post(secondChallenge, 'auth/mfa', { code: codes[1] })).status, 200);
  const { OAuth2Client } = await import('google-auth-library');
  const savedGoogleMethods = [OAuth2Client.prototype.getToken, OAuth2Client.prototype.verifyIdToken];
  let googleSubject = 'existing-synthetic-subject';
  OAuth2Client.prototype.getToken = async () => ({ tokens: { id_token: 'fixture' } });
  OAuth2Client.prototype.verifyIdToken = async () => ({
    getPayload: () => ({ sub: googleSubject, email: updatedAddress, email_verified: true }),
  });
  async function googleCallback(agent) {
    const start = await agent.call('auth/google');
    const state = new URL(start.location).searchParams.get('state');
    return agent.call('auth/google/callback?code=fixture&state=' + state);
  }
  try {
    await pool.query("INSERT INTO auth_identities (user_id, provider, provider_user_id, email) VALUES ($1, 'google', $2, $3)",
      [id, googleSubject, updatedAddress]);
    const googleBrowser = browserAgent();
    assert.equal((await googleCallback(googleBrowser)).location, base + '/login?mfa=1');
    assert.equal(googleBrowser.cookies.has('token'), false);
    assert.equal((await googleBrowser.call('account/security')).status, 401);
    assert.equal((await post(googleBrowser, 'auth/mfa', { code: codes[3] })).data.next, '/home');
    googleSubject = 'unlinked-synthetic-subject';
    assert.equal((await googleCallback(browserAgent())).location, base + '/login?error=oauth_failed');
  } finally {
    [OAuth2Client.prototype.getToken, OAuth2Client.prototype.verifyIdToken] = savedGoogleMethods;
  }

  const old = browserAgent(Object.fromEntries(recovery.cookies));
  assert.equal((await post(first, 'account/sessions/revoke-others')).status, 200);
  assert.equal((await old.call('account/security')).status, 401);
  assert.equal((await first.call('account/security')).status, 200);
  const activity = (await first.call('account/security/activity')).data.events.map(event => event.kind);
  for (const kind of ['mfa_enabled', 'password_changed', 'email_changed', 'other_sessions_revoked', 'session_revoked']) assert.ok(activity.includes(kind));
  const { rows: [stored] } = await pool.query('SELECT recovery_hashes FROM account_mfa WHERE user_id = $1', [id]);
  assert.ok(!stored.recovery_hashes.includes(codes[2]));
  assert.ok(stored.recovery_hashes.includes(hashSecurityToken(codes[2])));
  assert.equal((await post(first, 'account/mfa/disable', { password: changed, code: codes[2] })).status, 200);
  for (let i = 0; i < 10; i++) await post(first, 'account/email/change', { email: updatedAddress, password: changed });
  assert.equal((await post(first, 'account/email/change', { email: updatedAddress, password: changed })).status, 429);
  await pool.query("UPDATE account_sessions SET expires_at = NOW() - interval '1 minute' WHERE user_id = $1", [id]);
  assert.equal((await first.call('account/security')).status, 401);
  assert.equal((await post(outsider, 'account/delete', {})).status, 400);
  assert.equal((await post(outsider, 'account/delete', { confirm: true })).status, 200);
  assert.equal((await outsider.call('account/security')).status, 401);
  const resetAddress = 'security-reset@example.invalid';
  const resetId = await makeUser(resetAddress);
  const resetToken = randomBytes(32).toString('hex');
  await pool.query(
    "INSERT INTO auth_tokens (user_id, type, token_hash, expires_at) VALUES ($1, 'password_reset', $2, NOW() + interval '5 minutes')",
    [resetId, hashSecurityToken(resetToken)],
  );
  const resetAttempts = await Promise.all(Array.from({ length: 2 }, () =>
    post(browserAgent(), 'auth/reset-password', { token: resetToken, password: changed })));
  assert.deepEqual(resetAttempts.map(result => result.status).sort(), [200, 400]);
  const signedOut = browserAgent();
  const staysSignedIn = browserAgent();
  assert.equal((await signIn(signedOut, resetAddress, changed)).status, 200);
  assert.equal((await signIn(staysSignedIn, resetAddress, changed)).status, 200);
  const signedOutCookie = browserAgent(Object.fromEntries(signedOut.cookies));
  assert.equal((await post(signedOut, 'auth/logout')).status, 200);
  assert.equal((await signedOutCookie.call('account/security')).status, 401);
  assert.equal((await staysSignedIn.call('account/security')).status, 200);
  console.log('PASS password, email, MFA, recovery codes, sessions, account boundaries, CSRF, history and rate limits against isolated PostgreSQL');

  if (process.env.SETTINGS_SECURITY_BROWSER === '1') {
    const clientRequire = createRequire(new URL('../../../client/package.json', import.meta.url));
    const { chromium } = clientRequire('playwright');
    const { build } = await import(pathToFileURL(clientRequire.resolve('vite')).href);
    const clientSource = fileURLToPath(new URL('../../../client/', import.meta.url));
    const output = join(tmpdir(), 'truehive-security-review');
    const clientRoot = join(output, 'fixture-build');
    await build({
      root: clientSource, envFile: false,
      define: { 'import.meta.env.VITE_API_URL': JSON.stringify(base) },
      build: { outDir: clientRoot, emptyOutDir: false },
    });
    const index = await readFile(join(clientRoot, 'index.html'), 'utf8');
    app.use(express.static(clientRoot));
    app.get('*', (_req, res) => res.type('html').send(index));
    await mkdir(output, { recursive: true });
    const browser = await chromium.launch();
    try {
      for (const [name, width, theme] of [
        ['desktop-light', 1440, 'light'], ['desktop-dark', 1440, 'dark'], ['tablet-dark', 820, 'dark'],
        ['mobile-light', 390, 'light'], ['mobile-dark', 390, 'dark'],
      ]) {
        const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: theme });
        const browserEmail = name + '@example.invalid';
        const browserUserId = await makeUser(browserEmail);
        const page = await context.newPage();
        await page.goto(base + '/login?next=/settings/security');
        await page.getByLabel('Email Address').fill(browserEmail);
        await page.getByLabel('Password', { exact: true }).fill(password);
        await page.getByRole('button', { name: 'Sign In to TrueHive' }).click();
        await page.getByRole('heading', { name: 'Account protection' }).waitFor();
        for (const [view, heading] of [['', 'Account protection'], ['password', 'Change password'], ['email', 'Email addresses'], ['mfa', 'Two-factor authentication'], ['sessions', 'Where you’re signed in'], ['methods', 'Connected sign-in methods'], ['activity', 'Security activity']]) {
          await page.goto(base + '/settings/security' + (view ? '?view=' + view : ''));
          await page.getByRole('heading', { name: heading, exact: true }).waitFor();
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
          await page.screenshot({ path: join(output, name + '-' + (view || 'overview') + '.png'), fullPage: true });
        }
        await page.goto(base + '/settings/security?view=password');
        await page.getByLabel('Current password', { exact: true }).fill(password);
        await page.getByLabel('New password', { exact: true }).fill(changed);
        await page.getByLabel('Confirm new password', { exact: true }).fill(changed);
        await page.getByRole('button', { name: 'Save password' }).click();
        await page.getByText('Password changed. Other sessions were signed out.').waitFor();
        await page.goto(base + '/settings/security?view=mfa');
        await page.getByRole('button', { name: 'Set up authenticator' }).click();
        await page.getByRole('img', { name: 'Authenticator setup QR code' }).waitFor();
        await page.screenshot({ path: join(output, name + '-synthetic-authenticator-setup.png'), fullPage: true });
        const { rows: [browserSetup] } = await pool.query('SELECT encrypted_secret FROM account_mfa_setup WHERE user_id = $1', [browserUserId]);
        const browserSecret = decryptSecret(browserSetup.encrypted_secret, browserUserId);
        await page.getByLabel('New authenticator code').fill(hotp(browserSecret, Math.floor(Date.now() / 30000)));
        await page.getByRole('button', { name: 'Verify authenticator' }).click();
        await page.getByRole('heading', { name: 'Recovery codes', exact: true }).waitFor();
        const browserCode = await page.locator('.stn-mfa-codes code').first().innerText();
        await page.screenshot({ path: join(output, name + '-synthetic-recovery-codes.png'), fullPage: true });
        await page.getByLabel('I saved my recovery codes').check();
        await page.getByRole('button', { name: 'Enable two-factor authentication' }).click();
        await page.getByText('Two-factor authentication is enabled.', { exact: true }).waitFor();
        await context.clearCookies();
        await page.goto(base + '/login?next=/settings/security');
        await page.getByLabel('Email Address').fill(browserEmail);
        await page.getByLabel('Password', { exact: true }).fill(changed);
        await page.getByRole('button', { name: 'Sign In to TrueHive' }).click();
        await page.getByRole('heading', { name: 'Two-factor authentication', exact: true }).waitFor();
        await page.screenshot({ path: join(output, name + '-login-challenge.png'), fullPage: true });
        await page.getByLabel('Authentication or recovery code').fill(browserCode);
        await page.getByRole('button', { name: 'Verify and sign in' }).click();
        await page.getByRole('heading', { name: 'Account protection' }).waitFor();
        await page.goto(base + '/settings/security?view=email');
        const newBrowserEmail = 'new-' + browserEmail;
        await page.getByLabel('Current password').fill(changed);
        await page.getByLabel('New email address').fill(newBrowserEmail);
        await page.getByRole('button', { name: 'Send confirmation link' }).click();
        await page.getByText('Check the new address for a confirmation link.').waitFor();
        const confirmation = mail.findLast(entry => entry.subject.includes('Confirm your new email address'));
        await page.goto(confirmation.text.match(/http:\/\/\S+#verify-email-change=[a-f0-9]{64}/)[0]);
        await page.getByRole('button', { name: 'Confirm new email address' }).click();
        await page.getByText('Email address updated.').waitFor();
        await context.close();
      }
    } finally { await browser.close(); }
    console.log('Browser screenshots: ' + output);
  }
} finally {
  await new Promise(resolve => server.close(resolve));
  await pool.end();
}
