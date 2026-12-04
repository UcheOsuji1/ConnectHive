import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { query } from '../db/index.js';
import {
  accountDevice, accountTransaction, createAccountSession, recentlyAuthenticated, securityEvent, setAccountSession,
} from '../lib/accountSessions.js';
import { sendAccountSecurityEmail } from '../lib/email.js';
import { mfaKey } from '../lib/accountMfa.js';
import { disconnectAccountSession, disconnectUserSockets } from '../realtime/socket.js';

const invalid = (message, status = 400) => Object.assign(new Error(message), { status });
const tokenHash = token => createHash('sha256').update(token).digest('hex');
const commonPasswords = new Set([
  'passwordpassword', 'password12345678', '123456789012345', '1234567890123456',
  'qwertyuiopasdfgh', 'correcthorsebatterystaple', 'iloveyouiloveyou', 'letmeinletmein123',
]);

export function passwordProblem(password) {
  if (typeof password !== 'string' || [...password].length < 15 || Buffer.byteLength(password) > 72) {
    return 'Use at least 15 characters and at most 72 UTF-8 bytes.';
  }
  if (commonPasswords.has(password.toLowerCase())) return 'Choose a less common password.';
  return null;
}

export function normalizeEmail(value) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) ? email : null;
}

export async function lockAccount(client, req) {
  const { rows: [user] } = await client.query(
    "SELECT user_id, email, password_hash, token_version, email_verified FROM users WHERE user_id = $1 AND token_version = $2 AND account_status = 'active' FOR UPDATE",
    [req.userId, req.accountSession.tokenVersion],
  );
  if (!user) throw invalid('Please sign in again.', 401);
  if (req.accountSession.sid) {
    const { rowCount } = await client.query(
      'SELECT session_id FROM account_sessions WHERE session_id = $1 AND user_id = $2 AND expires_at > NOW() FOR UPDATE',
      [req.accountSession.sid, req.userId],
    );
    if (!rowCount) throw invalid('Please sign in again.', 401);
  }
  return user;
}

export async function confirmPassword(user, password) {
  return user.password_hash && typeof password === 'string' && password.length <= 4096
    && await bcrypt.compare(password, user.password_hash);
}

export function notify(email, title, message, action) {
  return sendAccountSecurityEmail(email, title, message, action).catch(() => {
    console.error('[account security] notification delivery failed');
  });
}

export async function overview(req, res) {
  const { rows: [summary] } = await query(
    `SELECT email, email_verified, password_hash IS NOT NULL AS has_password,
      EXISTS (SELECT 1 FROM auth_identities a WHERE a.user_id = u.user_id AND provider = 'google') AS has_google,
      (SELECT email FROM pending_account_emails p WHERE p.user_id = u.user_id AND expires_at > NOW()) AS pending_email,
      EXISTS (SELECT 1 FROM account_mfa m WHERE m.user_id = u.user_id) AS mfa_enabled,
      (SELECT COUNT(*)::int FROM account_sessions s WHERE s.user_id = u.user_id AND s.token_version = u.token_version AND expires_at > NOW()) AS session_count
     FROM users u WHERE user_id = $1`, [req.userId],
  );
  res.json({ ...summary, mfa_available: Boolean(mfaKey()), recent: recentlyAuthenticated(req.accountSession), tracked: Boolean(req.accountSession.sid) });
}

export async function changePassword(req, res) {
  const { currentPassword, newPassword } = req.body ?? {};
  const problem = passwordProblem(newPassword);
  if (problem) throw invalid(problem);
  const result = await accountTransaction(async client => {
    const user = await lockAccount(client, req);
    if (!user.password_hash) throw invalid('This account signs in with Google.', 409);
    if (!(await confirmPassword(user, currentPassword))) throw invalid('The current password is incorrect.', 403);
    if (currentPassword === newPassword) throw invalid('Choose a different password.');
    const passwordHash = await bcrypt.hash(newPassword, 12);
    const { rows: [updated] } = await client.query(
      'UPDATE users SET password_hash = $1, token_version = token_version + 1 WHERE user_id = $2 RETURNING token_version',
      [passwordHash, req.userId],
    );
    await client.query("DELETE FROM auth_tokens WHERE user_id = $1 AND type = 'password_reset'", [req.userId]);
    await client.query('DELETE FROM pending_account_emails WHERE user_id = $1', [req.userId]);
    await client.query('DELETE FROM account_sessions WHERE user_id = $1', [req.userId]);
    const device = accountDevice(req);
    await securityEvent(client, req.userId, 'password_changed', device);
    const session = await createAccountSession(client, req.userId, updated.token_version, device);
    return { session, email: user.email };
  });
  disconnectUserSockets(req.userId);
  setAccountSession(res, result.session);
  await notify(result.email, 'Password changed', 'Your TrueHive password changed and other sessions were signed out.');
  res.json({ message: 'Password changed. Other sessions were signed out.' });
}

export async function requestEmailChange(req, res) {
  const email = normalizeEmail(req.body?.email);
  if (!email) throw invalid('Enter a valid email address.');
  if (!process.env.RESEND_API_KEY) throw invalid('Email delivery is temporarily unavailable.', 503);
  const token = randomBytes(32).toString('hex');
  const oldEmail = await accountTransaction(async client => {
    const user = await lockAccount(client, req);
    if (user.password_hash ? !(await confirmPassword(user, req.body?.password)) : !recentlyAuthenticated(req.accountSession)) {
      throw invalid(user.password_hash ? 'The current password is incorrect.' : 'Sign in with Google again to continue.', 403);
    }
    if (!user.email_verified) throw invalid('Verify your current email address first.', 403);
    if (email === user.email) throw invalid('Enter a different email address.');
    // Keep the response and pending state independent of account availability.
    await client.query(
      `INSERT INTO pending_account_emails (user_id, email, token_hash, expires_at)
       VALUES ($1, $2, $3, NOW() + interval '30 minutes')
       ON CONFLICT (user_id) DO UPDATE SET email = EXCLUDED.email, token_hash = EXCLUDED.token_hash, expires_at = EXCLUDED.expires_at`,
      [req.userId, email, tokenHash(token)],
    );
    await securityEvent(client, req.userId, 'email_change_requested', accountDevice(req));
    return user.email;
  });
  const url = new URL('/settings/security', process.env.CLIENT_URL);
  url.searchParams.set('view', 'email');
  url.hash = 'verify-email-change=' + token;
  try {
    await sendAccountSecurityEmail(email, 'Confirm your new email address',
      'To confirm this address, open the link while signed in to the TrueHive account that requested it.', url.href);
  } catch {
    await query('DELETE FROM pending_account_emails WHERE user_id = $1 AND token_hash = $2', [req.userId, tokenHash(token)]);
    throw invalid('Could not send confirmation. Please try again.', 503);
  }
  await notify(oldEmail, 'Email address change requested',
    'A request was made to change the email address on your TrueHive account. Your current address stays active until confirmation.');
  res.json({ message: 'Check the new address for a confirmation link.' });
}

export async function verifyEmailChange(req, res) {
  const token = req.body?.token;
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw invalid('This link is invalid or has expired.');
  let result;
  try {
    result = await accountTransaction(async client => {
      const user = await lockAccount(client, req);
      const { rows: [pending] } = await client.query(
        'DELETE FROM pending_account_emails WHERE user_id = $1 AND token_hash = $2 AND expires_at > NOW() RETURNING email',
        [req.userId, tokenHash(token)],
      );
      if (!pending) throw invalid('This link is invalid or has expired.');
      const { rows: [updated] } = await client.query(
        'UPDATE users SET email = $1, email_verified = TRUE, token_version = token_version + 1 WHERE user_id = $2 RETURNING token_version',
        [pending.email, req.userId],
      );
      await client.query("DELETE FROM auth_tokens WHERE user_id = $1 AND type IN ('password_reset', 'email_verification')", [req.userId]);
      await client.query('DELETE FROM account_sessions WHERE user_id = $1', [req.userId]);
      const device = accountDevice(req);
      await securityEvent(client, req.userId, 'email_changed', device);
      const session = await createAccountSession(client, req.userId, updated.token_version, device, false);
      return { oldEmail: user.email, email: pending.email, session };
    });
  } catch (error) {
    if (error.code === '23505') throw invalid('This email change could not be completed. Request a different address.', 409);
    throw error;
  }
  disconnectUserSockets(req.userId);
  setAccountSession(res, result.session);
  await Promise.all([result.oldEmail, result.email].map(email => notify(
    email, 'Email address changed', 'Your primary TrueHive email changed and other sessions were signed out.',
  )));
  res.json({ message: 'Email address updated.' });
}

export async function cancelEmailChange(req, res) {
  await accountTransaction(async client => {
    await lockAccount(client, req);
    await client.query('DELETE FROM pending_account_emails WHERE user_id = $1', [req.userId]);
  });
  res.json({ message: 'Pending email change canceled.' });
}

export async function listSessions(req, res) {
  const { rows } = await query(
    `SELECT session_id, device, created_at, last_active, COALESCE(session_id = $2, FALSE) AS current
     FROM account_sessions WHERE user_id = $1 AND expires_at > NOW() AND token_version = $3 ORDER BY current DESC, last_active DESC`,
    [req.userId, req.accountSession.sid ?? null, req.accountSession.tokenVersion],
  );
  res.json({ sessions: rows });
}

export async function revokeSession(req, res) {
  const { sessionId } = req.params;
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(sessionId)) throw invalid('Session not found.', 404);
  if (sessionId.toLowerCase() === req.accountSession.sid) throw invalid('Use Log out to end this session.');
  await accountTransaction(async client => {
    await lockAccount(client, req);
    const { rowCount } = await client.query(
      'DELETE FROM account_sessions WHERE user_id = $1 AND session_id = $2 AND expires_at > NOW() AND token_version = $3',
      [req.userId, sessionId, req.accountSession.tokenVersion],
    );
    if (!rowCount) throw invalid('Session not found.', 404);
    await securityEvent(client, req.userId, 'session_revoked', accountDevice(req));
  });
  disconnectAccountSession(sessionId.toLowerCase());
  res.json({ message: 'Session signed out.' });
}

export async function revokeOtherSessions(req, res) {
  const session = await accountTransaction(async client => {
    const user = await lockAccount(client, req);
    const { rows: [updated] } = await client.query(
      'UPDATE users SET token_version = token_version + 1 WHERE user_id = $1 RETURNING token_version', [user.user_id],
    );
    await client.query('DELETE FROM account_sessions WHERE user_id = $1', [req.userId]);
    const device = accountDevice(req);
    await securityEvent(client, req.userId, 'other_sessions_revoked', device);
    return createAccountSession(client, req.userId, updated.token_version, device, false);
  });
  disconnectUserSockets(req.userId);
  setAccountSession(res, session);
  res.json({ message: 'Other sessions signed out.' });
}

export async function securityActivity(req, res) {
  const before = req.query.before ?? null;
  if (before !== null && (typeof before !== 'string' || !/^\d{1,18}$/.test(before))) throw invalid('Invalid activity cursor.');
  const { rows } = await query(
    `SELECT id, kind, device, created_at FROM account_security_events
     WHERE user_id = $1 AND ($2::bigint IS NULL OR id < $2)
       AND created_at > NOW() - interval '90 days' ORDER BY id DESC LIMIT 21`,
    [req.userId, before],
  );
  const events = rows.slice(0, 20);
  res.json({ events, next: rows.length > 20 ? events.at(-1).id : null });
}
