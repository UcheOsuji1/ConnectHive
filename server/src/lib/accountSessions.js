import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { query, getClient } from '../db/index.js';

const lifetime = 7 * 24 * 60 * 60 * 1000;
export const sessionCookie = {
  httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/',
};

export async function accountTransaction(callback) {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function accountDevice(req) {
  const agent = req.get('user-agent') ?? '';
  const os = /iPhone|iPad/.test(agent) ? 'iOS' : /Android/.test(agent) ? 'Android'
    : /Windows/.test(agent) ? 'Windows' : /Macintosh/.test(agent) ? 'macOS'
      : /Linux/.test(agent) ? 'Linux' : '';
  const browser = /Edg\//.test(agent) ? 'Edge' : /Firefox\//.test(agent) ? 'Firefox'
    : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : '';
  return [browser, os].filter(Boolean).join(' / ') || 'Unknown device';
}

export function securityEvent(db, userId, kind, device = null) {
  return db.query('INSERT INTO account_security_events (user_id, kind, device) VALUES ($1, $2, $3)', [userId, kind, device]);
}

export async function createAccountSession(db, userId, version, device, fresh = true) {
  const sessionId = randomUUID();
  const expires = Date.now() + lifetime;
  const { rowCount } = await db.query(
    `INSERT INTO account_sessions (session_id, user_id, device, expires_at, reauthenticated_at, token_version)
     SELECT $1, user_id, $2, $3, CASE WHEN $6 THEN NOW() ELSE '-infinity'::timestamptz END, token_version FROM users
     WHERE user_id = $4 AND token_version = $5 AND account_status = 'active'`,
    [sessionId, device, new Date(expires), userId, version, fresh],
  );
  if (!rowCount) throw Object.assign(new Error('Please sign in again.'), { status: 401 });
  return { userId, tokenVersion: version, sid: sessionId, exp: Math.floor(expires / 1000) };
}

export function setAccountSession(res, payload) {
  res.cookie('token', jwt.sign(payload, process.env.JWT_SECRET, { algorithm: 'HS256' }), {
    ...sessionCookie, maxAge: Math.max(0, payload.exp * 1000 - Date.now()),
  });
}

export async function readAccountSession(token) {
  const payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  if (!payload.userId || !Number.isInteger(payload.tokenVersion) || !Number.isInteger(payload.exp)) return null;
  const { rows: [session] } = await query(
    `SELECT s.reauthenticated_at, s.device, s.last_active FROM users u
     LEFT JOIN account_sessions s ON s.user_id = u.user_id AND s.session_id = $3
       AND s.expires_at > NOW() AND s.token_version = u.token_version
     WHERE u.user_id = $1 AND u.token_version = $2 AND u.account_status = 'active'
       AND ($3::uuid IS NULL OR s.session_id IS NOT NULL)`,
    [payload.userId, payload.tokenVersion, payload.sid ?? null],
  );
  return session ? { ...payload, ...session } : null;
}

export function recentlyAuthenticated(session) {
  return Boolean(session?.sid && Date.now() - new Date(session.reauthenticated_at).getTime() < 10 * 60 * 1000);
}
