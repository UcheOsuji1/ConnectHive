// Prompt 90 — the Invite friends page (/invite), personal links for everyone.
import { query } from '../db/index.js';
import { getInviteStats, getOrCreateReferralCode, isWaitlistOn } from '../lib/siteWaitlist.js';
import { getLinkView } from '../lib/hiveInvites.js';

function _friendStatus(accessStatus, emailVerified) {
  if (!emailVerified) return "Hasn't verified email";
  return accessStatus === 'waiting' ? 'Waiting in line' : 'On TrueHive';
}

function _displayName(fullName) {
  if (!fullName) return 'A friend';
  const parts = fullName.trim().split(/\s+/);
  const lastInitial = parts.length > 1 ? `${parts[parts.length - 1][0]}.` : '';
  return lastInitial ? `${parts[0]} ${lastInitial}` : parts[0];
}

export async function getMyInvites(req, res) {
  try {
    const userId = req.userId;

    const [stats, { rows: friendRows }, { rows: hiveRows }, waitlistOn] = await Promise.all([
      getInviteStats(userId),
      query(
        `SELECT p.full_name, u.access_status, u.email_verified, sr.created_at
           FROM site_referrals sr
           JOIN users u ON u.user_id = sr.referred_user_id
           LEFT JOIN profiles p ON p.user_id = sr.referred_user_id
          WHERE sr.referrer_user_id = $1
          ORDER BY sr.created_at DESC`,
        [userId],
      ),
      query(
        `SELECT h.hive_id, h.hive_name, hm.role
           FROM hive_members hm JOIN hives h ON h.hive_id = hm.hive_id
          WHERE hm.user_id = $1 AND hm.membership_status = 'active' AND hm.role IN ('owner','admin')
          ORDER BY h.hive_name`,
        [userId],
      ),
      isWaitlistOn(),
    ]);

    const hives = [];
    for (const h of hiveRows) {
      const link = await getLinkView(h.hive_id, userId);
      hives.push({ hiveId: h.hive_id, name: h.hive_name, role: h.role, ...link });
    }

    res.json({
      referralLink: stats.referralLink,
      credits: stats.credits,
      freeMonth: stats.freeMonth,
      friends: friendRows.map(f => ({
        name: _displayName(f.full_name),
        status: _friendStatus(f.access_status, f.email_verified),
      })),
      hives,
      leaderboard: stats.leaderboard,
      showOnLeaderboard: stats.showOnLeaderboard,
      waitlistOn: waitlistOn === true,
    });
  } catch (err) {
    console.error('[invites/getMyInvites]', err);
    res.status(500).json({ error: 'Failed to load your invites.' });
  }
}

export async function updateLeaderboardVisibility(req, res) {
  try {
    const { show } = req.body ?? {};
    if (typeof show !== 'boolean') return res.status(400).json({ error: 'show must be a boolean.' });

    // Guarantees the row exists (lazy create, same as getMyInvites) before
    // updating it — never assumes the client already visited GET /me first.
    await getOrCreateReferralCode(query, req.userId);
    await query(`UPDATE referral_codes SET show_on_leaderboard = $2 WHERE user_id = $1`, [req.userId, show]);
    res.json({ show });
  } catch (err) {
    console.error('[invites/updateLeaderboardVisibility]', err);
    res.status(500).json({ error: 'Failed to save.' });
  }
}
