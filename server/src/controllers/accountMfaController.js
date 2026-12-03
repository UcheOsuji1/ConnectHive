import { randomBytes } from 'node:crypto';
import QRCode from 'qrcode';
import { query } from '../db/index.js';
import {
  accountDevice, accountTransaction, createAccountSession, recentlyAuthenticated, securityEvent, setAccountSession,
} from '../lib/accountSessions.js';
import { base32, decryptSecret, encryptSecret, hashSecurityToken, matchingStep, mfaKey, recoveryCodes } from '../lib/accountMfa.js';
import { disconnectUserSockets } from '../realtime/socket.js';
import { lockAccount, confirmPassword, notify } from './accountSecurityController.js';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

export async function checkFactor(client, userId, code, allowRecovery = true) {
  const { rows: [factor] } = await client.query('SELECT * FROM account_mfa WHERE user_id = $1 FOR UPDATE', [userId]);
  if (!factor) return false;
  if (new Date(factor.blocked_until).getTime() > Date.now()) return false;
  const step = matchingStep(decryptSecret(factor.encrypted_secret, userId), code, Number(factor.last_step));
  const normalized = typeof code === 'string' ? code.trim().toLowerCase() : '';
  const recoveryHash = allowRecovery && /^[a-f0-9]{8}(?:-[a-f0-9]{8}){3}$/.test(normalized)
    ? hashSecurityToken(normalized) : null;
  if (step === null && (!recoveryHash || !factor.recovery_hashes.includes(recoveryHash))) {
    await client.query(
      `UPDATE account_mfa SET failed_attempts = CASE WHEN blocked_until <= NOW() THEN 1 ELSE failed_attempts + 1 END,
       blocked_until = CASE WHEN (blocked_until IS NULL AND failed_attempts >= 7) THEN NOW() + interval '15 minutes' END
       WHERE user_id = $1`, [userId],
    );
    return false;
  }
  await client.query(
    'UPDATE account_mfa SET last_step = COALESCE($2, last_step), recovery_hashes = array_remove(recovery_hashes, $3), failed_attempts = 0, blocked_until = NULL WHERE user_id = $1',
    [userId, step, recoveryHash],
  );
  return true;
}

async function requireRecent(req, user) {
  if (!req.accountSession.sid || !(recentlyAuthenticated(req.accountSession) || await confirmPassword(user, req.body?.password))) {
    throw fail('Confirm your password or sign in again to continue.', 403);
  }
}

export async function setupMfa(req, res) {
  if (!mfaKey()) throw fail('Authenticator setup is temporarily unavailable.', 503);
  const secret = randomBytes(20);
  const key = base32(secret);
  const result = await accountTransaction(async client => {
    const user = await lockAccount(client, req);
    await requireRecent(req, user);
    if (!user.email_verified) throw fail('Verify your email before setting up an authenticator.', 403);
    const active = await client.query('SELECT 1 FROM account_mfa WHERE user_id = $1', [req.userId]);
    if (active.rowCount && !(await checkFactor(client, req.userId, req.body?.code))) return null;
    await client.query(
      `INSERT INTO account_mfa_setup (user_id, session_id, encrypted_secret, expires_at)
       VALUES ($1, $2, $3, NOW() + interval '10 minutes')
       ON CONFLICT (user_id) DO UPDATE SET session_id = EXCLUDED.session_id, encrypted_secret = EXCLUDED.encrypted_secret,
       expires_at = EXCLUDED.expires_at, verified_step = NULL, recovery_hashes = NULL`,
      [req.userId, req.accountSession.sid, encryptSecret(secret, req.userId)],
    );
    return user.email;
  });
  if (!result) throw fail('The authenticator or recovery code was not accepted.', 403);
  const uri = 'otpauth://totp/' + encodeURIComponent('TrueHive:' + result) + '?secret=' + key + '&issuer=TrueHive';
  res.json({ key, qr: await QRCode.toDataURL(uri, { margin: 2, width: 256 }) });
}

export async function verifyMfaSetup(req, res) {
  const codes = recoveryCodes();
  await accountTransaction(async client => {
    await lockAccount(client, req);
    const { rows: [setup] } = await client.query(
      'SELECT encrypted_secret FROM account_mfa_setup WHERE user_id = $1 AND session_id = $2 AND expires_at > NOW() AND verified_step IS NULL FOR UPDATE',
      [req.userId, req.accountSession.sid],
    );
    if (!setup) throw fail('Start authenticator setup again.');
    const step = matchingStep(decryptSecret(setup.encrypted_secret, req.userId), req.body?.code, -1);
    if (step === null) throw fail('Enter the current six-digit code from your authenticator.');
    await client.query('UPDATE account_mfa_setup SET verified_step = $2, recovery_hashes = $3 WHERE user_id = $1',
      [req.userId, step, codes.map(hashSecurityToken)]);
  });
  res.json({ codes });
}

async function rotate(client, userId, req, kind) {
  const { rows: [user] } = await client.query(
    'UPDATE users SET token_version = token_version + 1 WHERE user_id = $1 RETURNING token_version', [userId],
  );
  await client.query('DELETE FROM account_sessions WHERE user_id = $1', [userId]);
  await client.query('DELETE FROM pending_account_emails WHERE user_id = $1', [userId]);
  const device = accountDevice(req);
  await securityEvent(client, userId, kind, device);
  return createAccountSession(client, userId, user.token_version, device, false);
}

export async function enableMfa(req, res) {
  if (req.body?.saved !== true) throw fail('Confirm that you saved your recovery codes.');
  const result = await accountTransaction(async client => {
    const user = await lockAccount(client, req);
    const { rows: [setup] } = await client.query(
      'SELECT encrypted_secret, verified_step, recovery_hashes FROM account_mfa_setup WHERE user_id = $1 AND session_id = $2 AND expires_at > NOW() AND verified_step IS NOT NULL FOR UPDATE',
      [req.userId, req.accountSession.sid],
    );
    if (!setup) throw fail('Verify the authenticator first.');
    if (!mfaKey()) throw fail('Authenticator setup is temporarily unavailable.', 503);
    const wasEnabled = await client.query('SELECT 1 FROM account_mfa WHERE user_id = $1', [req.userId]);
    await client.query(
      `INSERT INTO account_mfa (user_id, encrypted_secret, last_step, recovery_hashes) VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id) DO UPDATE SET encrypted_secret = EXCLUDED.encrypted_secret, last_step = EXCLUDED.last_step,
       recovery_hashes = EXCLUDED.recovery_hashes, failed_attempts = 0, blocked_until = NULL`,
      [req.userId, setup.encrypted_secret, setup.verified_step, setup.recovery_hashes],
    );
    return { email: user.email, session: await rotate(client, req.userId, req, wasEnabled.rowCount ? 'mfa_replaced' : 'mfa_enabled') };
  });
  disconnectUserSockets(req.userId);
  setAccountSession(res, result.session);
  await notify(result.email, 'Authenticator updated', 'Two-factor authentication is enabled on your TrueHive account.');
  res.json({ message: 'Two-factor authentication is enabled.' });
}

export async function disableMfa(req, res) {
  const result = await accountTransaction(async client => {
    const user = await lockAccount(client, req);
    await requireRecent(req, user);
    if (!(await checkFactor(client, req.userId, req.body?.code))) return null;
    await client.query('DELETE FROM account_mfa WHERE user_id = $1', [req.userId]);
    return { email: user.email, session: await rotate(client, req.userId, req, 'mfa_disabled') };
  });
  if (!result) throw fail('The authenticator or recovery code was not accepted.', 403);
  disconnectUserSockets(req.userId);
  setAccountSession(res, result.session);
  await notify(result.email, 'Two-factor authentication disabled', 'Two-factor authentication was disabled for your TrueHive account.');
  res.json({ message: 'Two-factor authentication is disabled.' });
}

export async function regenerateRecoveryCodes(req, res) {
  const codes = recoveryCodes();
  const email = await accountTransaction(async client => {
    const user = await lockAccount(client, req);
    await requireRecent(req, user);
    if (!(await checkFactor(client, req.userId, req.body?.code, false))) return null;
    await client.query('UPDATE account_mfa SET recovery_hashes = $2 WHERE user_id = $1', [req.userId, codes.map(hashSecurityToken)]);
    await securityEvent(client, req.userId, 'mfa_recovery_regenerated', accountDevice(req));
    return user.email;
  });
  if (!email) throw fail('Enter an unused code from your authenticator.', 403);
  await notify(email, 'Recovery codes updated', 'New TrueHive recovery codes were generated. Your previous recovery codes can no longer be used.');
  res.json({ codes });
}

const challengeCookie = { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/api/auth/mfa' };

export async function requireMfaChallenge(res, userId, version, method, destination) {
  const { rowCount } = await query('SELECT 1 FROM account_mfa WHERE user_id = $1', [userId]);
  if (!rowCount) return false;
  const token = randomBytes(32).toString('hex');
  await query(
    `INSERT INTO account_mfa_challenges (token_hash, user_id, token_version, method, destination, expires_at)
     VALUES ($1, $2, $3, $4, $5, NOW() + interval '5 minutes')`,
    [hashSecurityToken(token), userId, version, method, destination],
  );
  res.cookie('mfa_challenge', token, { ...challengeCookie, maxAge: 5 * 60 * 1000 });
  return true;
}

export async function consumeMfaChallenge(req, res) {
  const token = req.cookies?.mfa_challenge;
  if (!/^[a-f0-9]{64}$/.test(token ?? '')) return null;
  const hash = hashSecurityToken(token);
  const result = await accountTransaction(async client => {
    const { rows: [user] } = await client.query(
      `SELECT u.user_id, u.token_version, c.method, c.destination
       FROM users u JOIN account_mfa_challenges c USING (user_id)
       WHERE c.token_hash = $1 AND c.token_version = u.token_version AND c.expires_at > NOW()
         AND u.account_status IN ('active', 'pending_deletion') FOR UPDATE OF u`,
      [hash],
    );
    if (!user) return null;
    const { rowCount } = await client.query('SELECT 1 FROM account_mfa_challenges WHERE token_hash = $1 FOR UPDATE', [hash]);
    if (!rowCount || !(await checkFactor(client, user.user_id, req.body?.code))) return null;
    await client.query('DELETE FROM account_mfa_challenges WHERE token_hash = $1', [hash]);
    return user;
  });
  if (result) res.clearCookie('mfa_challenge', challengeCookie);
  return result;
}
