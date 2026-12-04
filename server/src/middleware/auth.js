import {ensureDatabaseNamespace} from '../lib/billingRuntime.js';
import { readAccountSession } from '../lib/accountSessions.js';
import * as Sentry from '@sentry/node';
import { query } from '../db/index.js';
import { touchLastActive, touchActiveDay } from '../lib/activity.js';
import { expireEntitlements } from '../lib/billingStore.js';

export async function requireAuth(req, res, next) {
  const token = req.cookies?.token;
  if (!token) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  try {
    const session = req.accountSession ?? await readAccountSession(token);
    if (!session) return res.status(401).json({ error: 'Session expired. Please log in again.' });
    req.accountSession = session;
    req.userId = session.userId;
    Sentry.setUser({ id: session.userId });
    if (session.sid && Date.now() - new Date(session.last_active).getTime() > 5 * 60 * 1000) {
      void query(`UPDATE account_sessions SET last_active = NOW()
        WHERE session_id = $1 AND last_active < NOW() - interval '5 minutes'`, [session.sid])
        .catch(() => console.error('[auth] session activity update failed'));
    }

    if(process.env.BILLING_ENABLED==='live'){try{await ensureDatabaseNamespace();}catch{return res.status(503).json({error:'Billing environment verification is pending.'});}}
    touchLastActive(req.userId);
    touchActiveDay(req.userId);
    // Existing controllers also read hive_members directly; expire before ANY
    // authenticated API can use a stale active row.
    await expireEntitlements(req.userId);
    next();
  } catch {
    return res.status(401).json({ error: 'Session expired — please log in again' });
  }
}

// Alias kept for any file importing authenticate
export const authenticate = requireAuth;

// Must chain after requireAuth (relies on req.userId being set).
// Returns 403 if the account's email is unverified.
export function requireVerifiedEmail(req, res, next) {
  query('SELECT email_verified FROM users WHERE user_id = $1', [req.userId])
    .then(({ rows }) => {
      if (!rows.length) return res.status(401).json({ error: 'User not found.' });
      if (!rows[0].email_verified) {
        return res.status(403).json({
          error: 'Please verify your email address before joining or creating a Hive.',
        });
      }
      next();
    })
    .catch(err => {
      console.error('[requireVerifiedEmail]', err);
      return res.status(500).json({ error: 'Authorization check failed.' });
    });
}
