// Prompt 90 — Hive invite links: the public preview/accept endpoints
// (/api/hive-invites/*) and the owner/admin management endpoints that hang
// off the Hives routes (/api/hives/:id/invite-link*).
import { readAccountSession } from '../lib/accountSessions.js';
import { query, getClient } from '../db/index.js';
import {
  resolveCode, acceptInvite, trySkipSpot, recordArrival, rememberInvite,
  clearPendingInvite, getLinkView, resetLink, setCap,
} from '../lib/hiveInvites.js';
import { fits } from '../lib/genderPolicy.js';
import { isBlockedEitherWay } from '../lib/blocks.js';
import { isWaitlistOn, letIn } from '../lib/siteWaitlist.js';
import { excludeSystemClause } from '../lib/systemUser.js';

const INVALID_CODE = { error: "This invite link isn't valid anymore. Ask the Hive for a new one." };

async function _viewerUserId(req) {
  const token = req.cookies?.token;
  if (!token) return null;
  try { return (await readAccountSession(token))?.userId ?? null; } catch { return null; }
}

async function _myRole(hiveId, userId) {
  const { rows: [row] } = await query(
    `SELECT role FROM hive_members WHERE hive_id = $1 AND user_id = $2 AND membership_status = 'active'`,
    [hiveId, userId],
  );
  return row?.role ?? null;
}

// ── GET /api/hive-invites/:code — public, no auth required ────────────────────
export async function getHiveInvitePreview(req, res) {
  try {
    const link = await resolveCode(req.params.code);
    if (!link) return res.status(404).json(INVALID_CODE);

    const { rows: [hive] } = await query(
      `SELECT h.hive_id, h.hive_name, h.description, h.logo_url, h.gender_policy, h.location, h.category_id,
              c.category_name,
              EXISTS(SELECT 1 FROM hive_monetization WHERE hive_id = h.hive_id) AS is_paid,
              COUNT(hm.user_id) FILTER (WHERE hm.membership_status = 'active' AND ${excludeSystemClause('hm')})::int AS member_count
         FROM hives h
         LEFT JOIN categories c ON c.category_id = h.category_id
         LEFT JOIN hive_members hm ON hm.hive_id = h.hive_id
        WHERE h.hive_id = $1
        GROUP BY h.hive_id, c.category_name`,
      [link.hive_id],
    );
    if (!hive) return res.status(404).json(INVALID_CODE);

    // Inviter shown is the link's own creator if still an active member,
    // otherwise the current owner — same fallback acceptInvite's actor uses.
    let inviter = null;
    if (link.created_by) {
      const { rows: [p] } = await query(
        `SELECT p.full_name, hm.role FROM hive_members hm JOIN profiles p ON p.user_id = hm.user_id
          WHERE hm.hive_id = $1 AND hm.user_id = $2 AND hm.membership_status = 'active'`,
        [hive.hive_id, link.created_by],
      );
      if (p) inviter = { firstName: p.full_name?.trim().split(/\s+/)[0] ?? 'A member', role: p.role };
    }
    if (!inviter) {
      const { rows: [p] } = await query(
        `SELECT p.full_name, hm.role FROM hive_members hm JOIN profiles p ON p.user_id = hm.user_id
          WHERE hm.hive_id = $1 AND hm.role = 'owner' AND hm.membership_status = 'active'`,
        [hive.hive_id],
      );
      if (p) inviter = { firstName: p.full_name?.trim().split(/\s+/)[0] ?? 'The owner', role: p.role };
    }

    let joinForm = null;
    if (['Project Collaboration', 'Professional Networking'].includes(hive.category_name)) {
      const { rows: roles } = await query(
        `SELECT hr.role_id, hr.title, hr.slots,
                COUNT(hm.user_id) FILTER (WHERE hm.membership_status = 'active' AND ${excludeSystemClause('hm')})::int AS filled
           FROM hive_roles hr LEFT JOIN hive_members hm ON hm.collab_role_id = hr.role_id
          WHERE hr.hive_id = $1 AND hr.status = 'open'
          GROUP BY hr.role_id, hr.title, hr.slots, hr.position
          ORDER BY hr.position`,
        [hive.hive_id],
      );
      const openRoles = roles.filter(r => Number(r.filled) < Number(r.slots))
        .map(r => ({ roleId: r.role_id, title: r.title }));
      if (openRoles.length) joinForm = { openRoles };
    }

    const viewerUserId = await _viewerUserId(req);
    let viewer = null;
    if (viewerUserId) {
      const [{ rows: [acct] }, { rows: [member] }, { rows: [profile] }, { rows: [owner] }] = await Promise.all([
        query('SELECT access_status FROM users WHERE user_id = $1', [viewerUserId]),
        query(`SELECT 1 FROM hive_members WHERE hive_id = $1 AND user_id = $2 AND membership_status = 'active'`, [hive.hive_id, viewerUserId]),
        query('SELECT gender FROM profiles WHERE user_id = $1', [viewerUserId]),
        query(`SELECT user_id FROM hive_members WHERE hive_id = $1 AND role = 'owner' AND membership_status = 'active'`, [hive.hive_id]),
      ]);
      viewer = {
        accessStatus: acct?.access_status ?? null,
        isMember: Boolean(member),
        fits: fits(hive.gender_policy, profile?.gender ?? null),
        genderSet: profile?.gender != null,
        blocked: owner ? await isBlockedEitherWay(owner.user_id, viewerUserId) : false,
      };
    }

    res.json({
      hive: {
        hiveId: hive.hive_id, name: hive.hive_name, categoryName: hive.category_name,
        location: hive.location, memberCount: hive.member_count, description: hive.description,
        logoUrl: hive.logo_url, genderPolicy: hive.gender_policy, isPaid: hive.is_paid, joinForm,
      },
      inviter,
      skipAvailable: link.skip_used < link.skip_cap,
      viewer,
      waitlistOn: await isWaitlistOn(),
    });
  } catch (err) {
    console.error('[hiveInvites/getHiveInvitePreview]', err);
    res.status(500).json({ error: 'Failed to load this invite.' });
  }
}

// ── POST /api/hive-invites/:code/accept — requireAuth ──────────────────────────
export async function acceptHiveInvite(req, res) {
  try {
    const link = await resolveCode(req.params.code);
    if (!link) return res.status(404).json(INVALID_CODE);

    const { rows: [acct] } = await query('SELECT access_status FROM users WHERE user_id = $1', [req.userId]);
    if (!acct) return res.status(404).json({ error: 'Account not found.' });

    const { rows: [existingMember] } = await query(
      `SELECT 1 FROM hive_members WHERE hive_id = $1 AND user_id = $2 AND membership_status = 'active'`,
      [link.hive_id, req.userId],
    );
    if (existingMember) {
      await clearPendingInvite(req.userId, link.hive_id);
      return res.json({ alreadyMember: true, hiveId: link.hive_id });
    }

    if (acct.access_status === 'waiting') {
      const client = await getClient();
      let gotSpot = false;
      try {
        await client.query('BEGIN');
        const spot = await trySkipSpot(client, link.hive_id);
        gotSpot = Boolean(spot);
        if (gotSpot) {
          // Same opt-out as the sign-up path: whether this user verified
          // their email days ago or never, a Hive invite isn't gated on it
          // — email verification isn't one of the rules the invite table
          // lists as still applying.
          await letIn(client, [req.userId], { reason: 'hive_invite', batchId: null, requireVerifiedEmail: false });
          // Matches the sign-up path exactly (authController.js): seen now,
          // so /youre-in never shows the "we saved you a spot" screen to
          // someone this link already let straight in.
          await client.query(`UPDATE site_waitlist SET youre_in_seen_at = NOW() WHERE user_id = $1`, [req.userId]);
          await rememberInvite((sql, params) => client.query(sql, params), req.userId, link.hive_id);
        }
        await recordArrival(client, link.hive_id, req.userId, { skippedLine: gotSpot });
        await client.query('COMMIT');
      } catch (txErr) {
        await client.query('ROLLBACK');
        throw txErr;
      } finally {
        client.release();
      }

      if (!gotSpot) {
        await rememberInvite(query, req.userId, link.hive_id);
        return res.json({ waiting: true });
      }

      // They're active now but may have no profile yet — same as a brand
      // new sign-up, profile setup comes first, then they come back here
      // (via the remembered invite) to actually join. A user who somehow
      // already has a profile at this point (re-opening the link) joins now.
      const { rows: [profile] } = await query('SELECT 1 FROM profiles WHERE user_id = $1', [req.userId]);
      if (!profile) return res.json({ letIn: true });
    }

    const result = await acceptInvite(link.hive_id, req.userId, {
      roleId: req.body?.roleId ?? null,
      portfolioUrl: req.body?.portfolioUrl ?? null,
    });
    if (result.error) return res.status(result.status ?? 400).json({ error: result.error, ...(result.code ? { code: result.code } : {}), ...(result.limits ? { limits: result.limits } : {}) });
    res.json(result);
  } catch (err) {
    console.error('[hiveInvites/acceptHiveInvite]', err);
    res.status(500).json({ error: 'Failed to accept this invite.' });
  }
}

// ── Owner/admin management — mounted on the Hives routes ───────────────────────

export async function getInviteLink(req, res) {
  try {
    const role = await _myRole(req.params.id, req.userId);
    if (!['owner', 'admin'].includes(role)) return res.status(403).json({ error: 'Not authorized.' });
    res.json(await getLinkView(req.params.id, req.userId));
  } catch (err) {
    console.error('[hiveInvites/getInviteLink]', err);
    res.status(500).json({ error: 'Failed to load the invite link.' });
  }
}

export async function updateInviteLink(req, res) {
  try {
    const role = await _myRole(req.params.id, req.userId);
    if (!['owner', 'admin'].includes(role)) return res.status(403).json({ error: 'Not authorized.' });

    const result = await setCap(req.params.id, req.body?.skipCap);
    if (result.error === 'not_found') return res.status(404).json({ error: 'Not found.' });
    if (result.error) return res.status(400).json({ error: result.error });
    res.json(result);
  } catch (err) {
    console.error('[hiveInvites/updateInviteLink]', err);
    res.status(500).json({ error: 'Failed to save spots.' });
  }
}

export async function resetInviteLink(req, res) {
  try {
    const role = await _myRole(req.params.id, req.userId);
    if (!['owner', 'admin'].includes(role)) return res.status(403).json({ error: 'Not authorized.' });

    const result = await resetLink(req.params.id);
    if (!result) return res.status(404).json({ error: 'Not found.' });
    res.json(result);
  } catch (err) {
    console.error('[hiveInvites/resetInviteLink]', err);
    res.status(500).json({ error: 'Failed to reset the invite link.' });
  }
}
