import { allowsMobileCommunityRoute } from './mobileCommunityScope.js';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { query, getClient } from '../db/index.js';
import { hashToken, generateToken } from './authTokens.js';
import { POLICY_VERSION, MIN_AGE, ageFromDob } from './policy.js';

export const MOBILE_ISSUER = 'https://api.truehive.app/mobile';
export const MOBILE_AUDIENCE = 'truehive-mobile';
export const enabled = () => process.env.MOBILE_AUTH_ENABLED === 'true';
export class SessionError extends Error {
  constructor(status = 401, code = 'session_expired') {
    super(status === 409 ? 'Session refresh is already complete. Please sign in again.' : 'Session expired. Please sign in again.');
    this.status = status; this.code = code;
  }
}
// Domain-separated signing key: a mobile JWT cannot validate as a legacy cookie.
function key() {
  if (!process.env.JWT_SECRET) throw new Error('Signing unavailable');
  return crypto.createHmac('sha256', process.env.JWT_SECRET).update('truehive.mobile.access.v1').digest();
}
function access(root) {
  const remaining = Math.floor((new Date(root.expires_at).getTime() - Date.now()) / 1000);
  if (remaining <= 0) throw new SessionError();
  return jwt.sign({ userId: root.user_id, sid: root.id, tokenVersion: root.token_version, purpose: 'mobile-access', scope: 'stage-a' }, key(), {
    algorithm: 'HS256', issuer: MOBILE_ISSUER, audience: MOBILE_AUDIENCE, expiresIn: Math.min(300, remaining),
  });
}
function operationId(refreshToken) {
  return crypto.createHmac('sha256', key()).update(`operation:${refreshToken}`).digest('hex').slice(0, 32);
}
function response(root, refreshToken) {
  const rotationId = operationId(refreshToken);
  return { accessToken: access(root), refreshToken, rotationId, tokenType: 'Bearer', expiresIn: Math.min(300, Math.floor((new Date(root.expires_at).getTime() - Date.now()) / 1000)), sessionExpiresAt: new Date(root.expires_at).toISOString() };
}
const validRefresh = token => typeof token === 'string' && /^[a-f0-9]{64}$/.test(token);
export async function createSession(user) {
  const id = crypto.randomUUID(), raw = generateToken();
  // INSERT ... SELECT rechecks the account/version after shared credential verification.
  const { rows: [root] } = await query(`INSERT INTO mobile_auth_sessions
    (id, session_id, user_id, token_version, refresh_hash, expires_at)
    SELECT $1,$1,user_id,token_version,$2,NOW()+INTERVAL '30 days' FROM users
    WHERE user_id=$3 AND account_status='active' AND token_version=$4 RETURNING *`,
  [id, hashToken(raw), user.user_id, user.token_version]);
  if (!root) throw new SessionError();
  return response(root, raw);
}

export async function rotateSession(raw, rotationId) {
  if (!validRefresh(raw) || typeof rotationId !== 'string' || !/^[a-zA-Z0-9-]{16,100}$/.test(rotationId)) throw new SessionError();
  // Every client receives the same server-issued operation ID for a credential.
  // A competing arbitrary operation must not consume the legitimate credential.
  if (hashToken(rotationId) !== hashToken(operationId(raw))) throw new SessionError(409, 'refresh_conflict');
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const { rows: [old] } = await client.query('SELECT * FROM mobile_auth_sessions WHERE refresh_hash=$1', [hashToken(raw)]);
    if (!old) throw new SessionError();
    // All operations lock root before touching a generation. Share-lock the user
    // so reset/suspension cannot race a successful rotation commit.
    const { rows: [root] } = await client.query('SELECT * FROM mobile_auth_sessions WHERE id=$1 FOR UPDATE', [old.session_id]);
    const { rows: [user] } = await client.query('SELECT account_status,token_version FROM users WHERE user_id=$1 FOR SHARE', [root.user_id]);
    if (root.revoked_at || new Date(root.expires_at) <= new Date() || !user || user.account_status !== 'active' || user.token_version !== root.token_version) throw new SessionError();
    const { rows: [current] } = await client.query('SELECT * FROM mobile_auth_sessions WHERE id=$1', [old.id]);
    const rotationHash = hashToken(rotationId);
    // Deterministic retry credential, never stored plaintext. Only a caller with
    // BOTH original credential and the original operation ID can recover it.
    const nextRaw = crypto.createHmac('sha256', key()).update(`refresh:${raw}:${rotationId}`).digest('hex');
    if (current.consumed_at) {
      if (current.rotation_hash !== rotationHash) throw new SessionError(409, 'refresh_conflict');
      if (Date.now() - new Date(current.consumed_at).getTime() > 60_000) throw new SessionError(409, 'refresh_conflict');
      const { rows: [next] } = await client.query('SELECT * FROM mobile_auth_sessions WHERE id=$1', [current.successor_id]);
      if (!next || next.consumed_at || next.revoked_at || next.refresh_hash !== hashToken(nextRaw)) throw new SessionError(409, 'refresh_conflict');
    } else {
      const id = crypto.randomUUID();
      await client.query(`INSERT INTO mobile_auth_sessions (id,session_id,user_id,token_version,refresh_hash,expires_at)
        VALUES ($1,$2,$3,$4,$5,$6)`, [id, root.id, root.user_id, root.token_version, hashToken(nextRaw), root.expires_at]);
      await client.query('UPDATE mobile_auth_sessions SET consumed_at=NOW(),rotation_hash=$2,successor_id=$3 WHERE id=$1', [current.id, rotationHash, id]);
    }
    const result = response(root, nextRaw);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK'); throw error;
  } finally { client.release(); }
}

export async function revokeSession(raw) {
  if (!validRefresh(raw)) throw new SessionError();
  // A consumed credential still proves family ownership for idempotent logout.
  // Updating the root takes the same lock as rotation; successors cannot revive it.
  await query(`UPDATE mobile_auth_sessions SET revoked_at=COALESCE(revoked_at,NOW())
    WHERE id=(SELECT session_id FROM mobile_auth_sessions WHERE refresh_hash=$1)`, [hashToken(raw)]);
}

const allowed = new Set(['GET /api/auth/me', 'POST /api/auth/consent', 'POST /api/auth/mobile/social/link', 'POST /api/auth/mobile/social/challenge', 'POST /api/auth/resend-verification', 'GET /api/users/profile', 'POST /api/users/profile/setup']);
export async function mobileIdentity(req) {
  if (!req.headers.authorization) return null;
  if (!enabled()) throw new SessionError();
  if (req.cookies?.token || (!allowed.has(`${req.method} ${req.originalUrl.split('?')[0]}`) &&
    !allowsMobileCommunityRoute(req.method, req.originalUrl))) throw new SessionError(403, 'mobile_scope');
  if (req.mobileIdentity) return req.mobileIdentity;
  const match = /^Bearer ([^\s]+)$/.exec(req.headers.authorization);
  if (!match) throw new SessionError();
  let payload;
  try { payload = jwt.verify(match[1], key(), { algorithms: ['HS256'], issuer: MOBILE_ISSUER, audience: MOBILE_AUDIENCE }); }
  catch { throw new SessionError(); }
  if (payload.purpose !== 'mobile-access' || payload.scope !== 'stage-a' || typeof payload.sid !== 'string' || typeof payload.userId !== 'string' || !Number.isInteger(payload.tokenVersion)) throw new SessionError();
  const { rows: [row] } = await query(`SELECT u.user_id,u.token_version,u.account_status,u.date_of_birth,u.terms_policy_version
    FROM mobile_auth_sessions s JOIN users u ON u.user_id=s.user_id
    WHERE s.id=$1 AND s.id=s.session_id AND s.user_id=$2 AND s.revoked_at IS NULL AND s.expires_at>NOW() AND s.token_version=$3`,
  [payload.sid, payload.userId, payload.tokenVersion]);
  if (!row || row.account_status !== 'active' || row.token_version !== payload.tokenVersion) throw new SessionError();
  if (row.date_of_birth && (!Number.isFinite(ageFromDob(row.date_of_birth)) || ageFromDob(row.date_of_birth) < MIN_AGE)) throw new SessionError(403, 'age_restricted');
  req.mobileIdentity = { sessionId: payload.sid, userId: row.user_id, tokenVersion: row.token_version, needsConsent: row.date_of_birth == null || row.terms_policy_version !== POLICY_VERSION };
  return req.mobileIdentity;
}
