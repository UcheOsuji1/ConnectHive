/**
 * Prompt 90 — Hive invite links: one reusable, resettable link per Hive that
 * skips the site waitlist (up to a cap), owned by the Hive's owner/admins.
 *
 * acceptInvite() assumes the caller (userId) is already an active account —
 * getting a waiting user TO active (trySkipSpot + letIn) is the route's job
 * (server/src/routes/hiveInvites.js), since that step differs for a brand
 * new sign-up vs. an already-waiting user spending a spot. This module only
 * covers "make this active user a member of this Hive via its invite link."
 */
import crypto from 'crypto';
import { query } from '../db/index.js';
import { fits, forbiddenBody } from './genderPolicy.js';
import { isBlockedEitherWay } from './blocks.js';
import { validateUrl } from './validateUrl.js';
import { excludeSystemClause } from './systemUser.js';
import { acceptMember } from '../controllers/hivesController.js';
import { billingGuardError } from './billingGuardErrors.js';

// Same alphabet as siteWaitlist.js's personal codes (drops 0/O, 1/I/l) —
// its own generator, not shared, since the two code namespaces (personal
// vs. per-Hive) are unrelated and never need to agree on anything but shape.
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function _randomCode(len = 8) {
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
}

async function _uniqueCode(db) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const code = _randomCode(8);
    const { rows } = await db('SELECT 1 FROM hive_invite_links WHERE code = $1', [code]);
    if (!rows.length) return code;
  }
  throw new Error('Could not generate a unique Hive invite code after 10 attempts.');
}

function _shape(row) {
  if (!row) return null;
  return {
    code: row.code,
    link: `${(process.env.CLIENT_URL || '').replace(/\/$/, '')}/i/${row.code}`,
    skipCap: row.skip_cap,
    skipUsed: row.skip_used,
  };
}

// Creates the link on first call — every Hive gets exactly one row, lazily.
export async function getOrCreateLink(hiveId, actorUserId) {
  const { rows: [existing] } = await query('SELECT * FROM hive_invite_links WHERE hive_id = $1', [hiveId]);
  if (existing) return { ...existing, _joinedCount: await _joinedCount(hiveId) };

  const code = await _uniqueCode(query);
  const { rows: [created] } = await query(
    `INSERT INTO hive_invite_links (hive_id, code, created_by) VALUES ($1, $2, $3)
     ON CONFLICT (hive_id) DO UPDATE SET hive_id = EXCLUDED.hive_id
     RETURNING *`,
    [hiveId, code, actorUserId],
  );
  return { ...created, _joinedCount: 0 };
}

async function _joinedCount(hiveId) {
  const { rows: [{ n }] } = await query(
    `SELECT COUNT(*)::int AS n FROM hive_invite_joins WHERE hive_id = $1 AND joined_at IS NOT NULL`,
    [hiveId],
  );
  return n;
}

export async function getLinkView(hiveId, actorUserId) {
  const link = await getOrCreateLink(hiveId, actorUserId);
  return { ..._shape(link), joinedCount: link._joinedCount };
}

// Old code stops working the instant this commits — skip_used and the
// joined count (hive_invite_joins) are untouched, so they carry over.
export async function resetLink(hiveId) {
  const code = await _uniqueCode(query);
  const { rows: [updated] } = await query(
    `UPDATE hive_invite_links SET code = $2, reset_at = NOW() WHERE hive_id = $1 RETURNING *`,
    [hiveId, code],
  );
  if (!updated) return null;
  return { ..._shape(updated), joinedCount: await _joinedCount(hiveId) };
}

export async function setCap(hiveId, cap) {
  if (!Number.isInteger(cap) || cap < 0 || cap > 500) return { error: 'Spots must be a whole number between 0 and 500.' };
  const { rows: [updated] } = await query(
    `UPDATE hive_invite_links SET skip_cap = $2 WHERE hive_id = $1 RETURNING *`,
    [hiveId, cap],
  );
  if (!updated) return { error: 'not_found' };
  return { ..._shape(updated), joinedCount: await _joinedCount(hiveId) };
}

// Only the current code resolves — a reset code is simply gone from this
// row (UNIQUE on code), so an old one just matches nothing.
export async function resolveCode(code) {
  const { rows: [row] } = await query(
    `SELECT hil.hive_id, hil.skip_cap, hil.skip_used, hil.created_by, h.hive_name, h.hive_status
       FROM hive_invite_links hil JOIN hives h ON h.hive_id = hil.hive_id
      WHERE hil.code = $1`,
    [code],
  );
  return row ?? null;
}

// Atomic: two concurrent sign-ups can never both take the last spot.
export async function trySkipSpot(client, hiveId) {
  const { rows: [row] } = await client.query(
    `UPDATE hive_invite_links SET skip_used = skip_used + 1
      WHERE hive_id = $1 AND skip_used < skip_cap
      RETURNING skip_used`,
    [hiveId],
  );
  return row ?? null;
}

// Records that someone arrived through this Hive's link (sign-up, or a
// waiting user about to spend a spot). joined_at is set later by
// acceptInvite, once they actually become a member.
export async function recordArrival(client, hiveId, userId, { skippedLine }) {
  await client.query(
    `INSERT INTO hive_invite_joins (hive_id, user_id, skipped_line)
     VALUES ($1, $2, $3)
     ON CONFLICT (hive_id, user_id) DO UPDATE SET skipped_line = EXCLUDED.skipped_line`,
    [hiveId, userId, skippedLine],
  );
}

const RULE_ERRORS = {
  blocked: "You can't join this Hive.",
  full: 'This Hive is full.',
  inactive: "This Hive isn't open right now.",
  roleFilled: 'That role is no longer open.',
};

// Makes an already-active user a member of hiveId via its invite link.
// Check order: Hive active -> already a member -> gender -> blocked -> paid
// -> capacity -> role -> acceptMember. Member and blocked both come before
// paid deliberately: an existing member must get alreadyMember rather than
// a checkout redirect, and a blocked user must never be sent to checkout
// either — paid only ever applies to someone who could otherwise join.
// Then through the identical accept path an owner's accept uses. The actor
// credited for notifications/audit is the link's own created_by, or the
// Hive's current owner if that user is gone (left/removed/deleted).
export async function acceptInvite(hiveId, userId, { roleId, portfolioUrl } = {}) {
  // Format-checked, never persisted — matches requestToJoin's own instant
  // ('open' policy) join path, the only other case where a join happens
  // with no join_requests row to hold a portfolio_url.
  const { error: urlError } = validateUrl(portfolioUrl);
  if (urlError) return { error: urlError, status: 400 };

  const { rows: [hive] } = await query(
    `SELECT h.*,
            COUNT(hm.user_id) FILTER (WHERE hm.membership_status = 'active' AND ${excludeSystemClause('hm')})::int AS member_count
       FROM hives h LEFT JOIN hive_members hm ON hm.hive_id = h.hive_id
      WHERE h.hive_id = $1 GROUP BY h.hive_id`,
    [hiveId],
  );
  if (!hive) return { error: 'Hive not found.', status: 404 };
  if (hive.hive_status !== 'active') return { error: RULE_ERRORS.inactive, status: 400 };

  const { rows: [existingMember] } = await query(
    `SELECT 1 FROM hive_members WHERE hive_id = $1 AND user_id = $2 AND membership_status = 'active'`,
    [hiveId, userId],
  );
  if (existingMember) {
    await clearPendingInvite(userId, hiveId);
    return { alreadyMember: true, hiveId };
  }

  const { rows: [profile] } = await query('SELECT gender FROM profiles WHERE user_id = $1', [userId]);
  if (!fits(hive.gender_policy, profile?.gender ?? null)) return { ...forbiddenBody(hive.gender_policy), status: 403 };

  const { rows: [owner] } = await query(
    `SELECT user_id FROM hive_members WHERE hive_id = $1 AND role = 'owner' AND membership_status = 'active'`,
    [hiveId],
  );
  if (owner && await isBlockedEitherWay(owner.user_id, userId)) {
    return { error: RULE_ERRORS.blocked, status: 403 };
  }

  if ((await query('SELECT 1 FROM hive_monetization WHERE hive_id = $1', [hiveId])).rows.length) {
    await query(
      `INSERT INTO hive_invite_joins (hive_id, user_id, skipped_line)
       VALUES ($1, $2, FALSE) ON CONFLICT (hive_id, user_id) DO NOTHING`,
      [hiveId, userId],
    );
    return { paid: true, membershipUrl: `/paid-hive/${hiveId}`, status: 402 };
  }

  if (hive.max_members && Number(hive.member_count) >= Number(hive.max_members)) {
    return { error: RULE_ERRORS.full, status: 400 };
  }

  let validatedRoleId = null;
  if (roleId) {
    const { rows: [role] } = await query(
      `SELECT hr.role_id,
              COUNT(hm.user_id) FILTER (WHERE hm.membership_status = 'active' AND ${excludeSystemClause('hm')})::int AS filled,
              hr.slots
         FROM hive_roles hr LEFT JOIN hive_members hm ON hm.collab_role_id = hr.role_id
        WHERE hr.role_id = $1 AND hr.hive_id = $2 AND hr.status = 'open'
        GROUP BY hr.role_id, hr.slots`,
      [roleId, hiveId],
    );
    if (!role || Number(role.filled) >= Number(role.slots)) {
      return { error: RULE_ERRORS.roleFilled, status: 400 };
    }
    validatedRoleId = role.role_id;
  }

  const { rows: [link] } = await query('SELECT created_by FROM hive_invite_links WHERE hive_id = $1', [hiveId]);
  const actorUserId = (link?.created_by && await _isActiveMember(hiveId, link.created_by))
    ? link.created_by
    : owner?.user_id ?? userId;

  let result;
  try {
    result = await acceptMember(hiveId, userId, { actorUserId, roleId: validatedRoleId });
  } catch (err) {
    // acceptMember's hive_members INSERT runs through the same plan-limit
    // trigger requestToJoin does — a free-Hive invite link can hit it too,
    // and without this the accept just 500s instead of offering the same
    // upgrade sheet the Hive-pages join flow does.
    const guard = await billingGuardError(err, userId);
    if (guard) return { error: guard.body.error, code: guard.body.code, status: guard.status, limits: guard.body.limits };
    throw err;
  }
  if (result.error === 'full') return { error: RULE_ERRORS.full, status: 400 };

  await query(
    `INSERT INTO hive_invite_joins (hive_id, user_id, joined_at)
     VALUES ($1, $2, NOW())
     ON CONFLICT (hive_id, user_id) DO UPDATE SET joined_at = NOW()`,
    [hiveId, userId],
  );
  await query('DELETE FROM pending_hive_invites WHERE user_id = $1', [userId]);

  return { joined: true, hiveId, ...result };
}

async function _isActiveMember(hiveId, userId) {
  const { rows } = await query(
    `SELECT 1 FROM hive_members WHERE hive_id = $1 AND user_id = $2 AND membership_status = 'active'`,
    [hiveId, userId],
  );
  return rows.length > 0;
}

// db is called as db(sql, params) — pass the module's own `query`, or
// (sql, params) => client.query(sql, params) to stay inside a transaction.
export async function rememberInvite(db, userId, hiveId) {
  await db(
    `INSERT INTO pending_hive_invites (user_id, hive_id) VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET hive_id = EXCLUDED.hive_id, created_at = NOW()`,
    [userId, hiveId],
  );
}

// A remembered invite only ever means "not a member yet." Once someone
// becomes one — through this link, a direct request, or billing checkout —
// the reminder is stale and must go, or RequireAuth bounces them back to
// /i/:code forever.
export async function clearPendingInvite(userId, hiveId) {
  await query('DELETE FROM pending_hive_invites WHERE user_id = $1', [userId]);
  await query(
    `UPDATE hive_invite_joins SET joined_at = NOW()
      WHERE hive_id = $1 AND user_id = $2 AND joined_at IS NULL`,
    [hiveId, userId],
  );
}

export async function getPendingInvite(userId) {
  const { rows: [row] } = await query(
    `SELECT phi.hive_id, h.hive_name, hil.code
       FROM pending_hive_invites phi
       JOIN hives h ON h.hive_id = phi.hive_id
       LEFT JOIN hive_invite_links hil ON hil.hive_id = phi.hive_id
      WHERE phi.user_id = $1`,
    [userId],
  );
  if (!row || !row.code) return null; // Hive gone, or (shouldn't happen) no link

  const { rows: [member] } = await query(
    `SELECT 1 FROM hive_members WHERE hive_id = $1 AND user_id = $2 AND membership_status = 'active'`,
    [row.hive_id, userId],
  );
  if (member) {
    await clearPendingInvite(userId, row.hive_id);
    return null;
  }
  return { code: row.code, hiveId: row.hive_id, hiveName: row.hive_name };
}
