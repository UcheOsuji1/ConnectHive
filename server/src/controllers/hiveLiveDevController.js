import jwt from 'jsonwebtoken';
import { query } from '../db/index.js';
import { canPostInChannel, requireChannelAccess } from '../lib/hiveChannels.js';
import { requireCanPost, requireMembership } from '../lib/hiveMembership.js';
import { isPairChannelBlocked } from '../lib/blocks.js';

// Development-only token issuance until TrueHive can revoke active media sessions.
export async function createHiveLiveDevToken(req, res, next) {
  if (process.env.NODE_ENV === 'production' || process.env.HIVE_LIVE_DEV !== '1') {
    return res.status(404).json({ error: 'Hive Live is unavailable.' });
  }

  const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = process.env;
  if (LIVEKIT_URL !== 'ws://127.0.0.1:7880' || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) {
    return res.status(503).json({ error: 'The local media server is not configured.' });
  }

  try {
    const { id: hiveId, channelId } = req.params;
    const member = await requireMembership(hiveId, req.userId);
    const channel = await requireChannelAccess(hiveId, channelId, req.userId);
    if (channel.archived_at || (channel.kind === 'pair' && await isPairChannelBlocked(channelId))) {
      return res.status(404).json({ error: 'Room not found.' });
    }
    const { rowCount: directBusy } = await query(
      `SELECT 1 FROM dm_call_invitations
        WHERE group_channel_id IS NULL AND $1 IN (caller_id, recipient_id)
          AND ((status = 'pending' AND expires_at > NOW())
            OR (status = 'accepted' AND accepted_at > NOW() - INTERVAL '2 hours'))
        LIMIT 1`, [req.userId],
    );
    if (directBusy) return res.status(409).json({ error: 'Leave or resolve the direct call first.' });
    const canPublish = canPostInChannel(channel, member.role);
    if (canPublish) await requireCanPost(hiveId, req.userId);
    const room = 'hive-' + hiveId + '-' + channelId;
    const video = {
      roomJoin: true, room, canSubscribe: true, canPublish, canPublishData: false,
    };
    const token = jwt.sign({ video }, LIVEKIT_API_SECRET, {
      algorithm: 'HS256', issuer: LIVEKIT_API_KEY, subject: req.userId, expiresIn: 60,
    });
    return res.set('Cache-Control', 'no-store').json({ url: LIVEKIT_URL, token, canPublish });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    return next(error);
  }
}
