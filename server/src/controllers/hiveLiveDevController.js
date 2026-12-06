import jwt from 'jsonwebtoken';
import { query } from '../db/index.js';
import { canPostInChannel, requireChannelAccess } from '../lib/hiveChannels.js';
import { requireCanPost, requireMembership } from '../lib/hiveMembership.js';
import { TrackSource, ParticipantInfo_State } from 'livekit-server-sdk';
import { hiveLiveRevocationEnabled, mediaService } from '../lib/hiveLiveRevocation.js';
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
    const room = 'hive-' + hiveId + '-' + channelId;
    const dedicated = ['voice', 'video'].includes(channel.channel_type);
    const canPublish = dedicated || canPostInChannel(channel, member.role);
    if (canPublish) await requireCanPost(hiveId, req.userId);
    if (dedicated) {
      const service = mediaService();
      const rooms = await service.listRooms();
      const occupied = await Promise.all(rooms.filter(item => item.name.startsWith('hive-')).map(async item => {
        try {
          return Boolean(await service.getParticipant(item.name, req.userId));
        } catch (error) {
          if (error.code !== 'not_found') throw error;
          return false;
        }
      }));
      if (occupied.includes(true)) return res.status(409).json({ error: 'Leave your existing call, including in other tabs, before joining.' });
      await requireChannelAccess(hiveId, channelId, req.userId);
    }
    const video = {
      roomJoin: true, room, canSubscribe: true, canPublish, canPublishData: false,
      ...(dedicated ? { canPublishSources: channel.channel_type === 'voice'
        ? ['microphone'] : ['microphone', 'camera', 'screen_share', 'screen_share_audio'] } : {}),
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

export async function listDedicatedLiveActivity(req, res, next) {
  const service = mediaService();
  if (!service) return res.status(404).json({ error: 'Hive Live is unavailable.' });
  const { id: hiveId } = req.params;
  try {
    await requireMembership(hiveId, req.userId);
    const prefix = 'hive-' + hiveId + '-';
    const sql = `SELECT channel_id, channel_type FROM hive_channels
       WHERE hive_id = $1 AND kind = 'room' AND channel_type IN ('voice', 'video')
         AND archived_at IS NULL AND hive_room_can_access(channel_id, $2)`;
    const { rows: allowed } = await query(sql, [hiveId, req.userId]);
    if (!allowed.length) return res.set('Cache-Control', 'no-store').json({ rooms: {} });
    const providerRooms = new Set((await service.listRooms()).map(room => room.name));
    const reports = await Promise.all(allowed.map(async channel => {
      const room = prefix + channel.channel_id;
      if (!providerRooms.has(room)) return [channel.channel_id, []];
      try {
        const connected = (await service.listParticipants(room))
          .filter(person => person.state === ParticipantInfo_State.ACTIVE);
        const identities = connected.map(person => person.identity)
          .filter(id => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id));
        if (!identities.length) return [channel.channel_id, []];
        const { rows } = await query(
          `SELECT u.user_id, p.full_name, p.profile_photo_url FROM users u
             LEFT JOIN profiles p ON p.user_id = u.user_id
            WHERE u.user_id = ANY($2::uuid[]) AND hive_room_can_access($1, u.user_id)`,
          [channel.channel_id, identities],
        );
        const profiles = new Map(rows.map(person => [person.user_id, person]));
        return [channel.channel_id, connected.filter(person => profiles.has(person.identity)).map(person => ({
          ...profiles.get(person.identity),
          microphone: person.tracks.some(track => track.source === TrackSource.MICROPHONE && !track.muted),
          camera: channel.channel_type === 'video' &&
            person.tracks.some(track => track.source === TrackSource.CAMERA && !track.muted),
        }))];
      } catch (error) {
        if (error.code !== 'not_found') throw error;
        return [channel.channel_id, []];
      }
    }));
    const { rows: current } = await query(sql, [hiveId, req.userId]);
    const currentIds = new Set(current.map(channel => channel.channel_id));
    return res.set('Cache-Control', 'no-store').json({
      rooms: Object.fromEntries(reports.filter(([id]) => currentIds.has(id))),
    });
  } catch (error) {
    if (error.code && typeof error.status === 'number') {
      return res.status(503).json({ error: 'Live room activity is temporarily unavailable.' });
    }
    if (error.status) return res.status(error.status).json({ error: error.message });
    return next(error);
  }
}

export async function checkDedicatedLiveAccess(req, res, next) {
  if (!hiveLiveRevocationEnabled()) return res.status(404).json({ error: 'Hive Live is unavailable.' });
  const { id: hiveId, channelId } = req.params;
  try {
    await requireMembership(hiveId, req.userId);
    const channel = await requireChannelAccess(hiveId, channelId, req.userId);
    if (!['voice', 'video'].includes(channel.channel_type)) {
      return res.status(404).json({ error: 'Room not found.' });
    }
    await requireCanPost(hiveId, req.userId);
    return res.set('Cache-Control', 'no-store').json({ allowed: true });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    return next(error);
  }
}
