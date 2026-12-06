import jwt from 'jsonwebtoken';
import { query } from '../db/index.js';
import { canPostInChannel, requireChannelAccess } from '../lib/hiveChannels.js';
import { requireCanPost, requireMembership } from '../lib/hiveMembership.js';
import { TrackSource, ParticipantInfo_State } from 'livekit-server-sdk';
import { hiveLiveRevocationEnabled, liveModerationPolicy, mediaService, runLiveModerationJob } from '../lib/hiveLiveRevocation.js';
import { isUuid } from '../lib/isUuid.js';
import { getIO } from '../realtime/socket.js';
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
    let policy = await liveModerationPolicy({ query }, channelId, req.userId, channel.channel_type);
    if (policy.removed) return res.status(403).json({ error: 'You were removed from this conversation.' });
    const mayPublish = dedicated || canPostInChannel(channel, member.role);
    if (mayPublish && policy.sources.length > 0) await requireCanPost(hiveId, req.userId);
    let reservationId;
    if (dedicated) {
      await requireChannelAccess(hiveId, channelId, req.userId);
      const { rows: [reservation] } = await query(
        `INSERT INTO hive_live_join_reservations (user_id, channel_id, reservation_id, expires_at)
         VALUES ($1, $2, gen_random_uuid(), NOW() + INTERVAL '65 seconds')
         ON CONFLICT (user_id) DO UPDATE SET channel_id = EXCLUDED.channel_id,
           reservation_id = EXCLUDED.reservation_id, expires_at = EXCLUDED.expires_at
         WHERE hive_live_join_reservations.expires_at <= NOW()
         RETURNING reservation_id`, [req.userId, channelId],
      );
      if (!reservation) return res.status(409).json({ error: 'You already have a call joining in another tab. Try again shortly.' });
      reservationId = reservation.reservation_id;
      try {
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
        if (occupied.includes(true)) throw Object.assign(new Error('Leave your existing call, including in other tabs, before joining.'), { status: 409 });
        await requireChannelAccess(hiveId, channelId, req.userId);
        policy = await liveModerationPolicy({ query }, channelId, req.userId, channel.channel_type);
        if (policy.removed) throw Object.assign(new Error('You were removed from this conversation.'), { status: 403 });
      } catch (error) {
        await query('DELETE FROM hive_live_join_reservations WHERE user_id = $1 AND reservation_id = $2',
          [req.userId, reservationId]);
        if (error.code || !error.status) return res.status(503).json({ error: 'Could not check call availability.' });
        throw error;
      }
    }
    const canPublish = mayPublish && policy.sources.length > 0;
    const video = {
      roomJoin: true, room, canSubscribe: true, canPublish, canPublishData: false,
      canPublishSources: policy.sources,
    };
    const token = jwt.sign({ video }, LIVEKIT_API_SECRET, {
      algorithm: 'HS256', issuer: LIVEKIT_API_KEY, subject: req.userId, expiresIn: 60,
    });
    return res.set('Cache-Control', 'no-store').json({ url: LIVEKIT_URL, token, canPublish, reservationId,
      moderationRole: channel.kind === 'room' && ['owner', 'admin'].includes(member.role) ? member.role : null });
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
         AND archived_at IS NULL AND hive_room_can_access(channel_id, $2)
         AND NOT EXISTS (SELECT 1 FROM hive_live_moderation m WHERE m.channel_id = hive_channels.channel_id
           AND m.target_id = $2 AND m.action = 'remove')`;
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
            WHERE u.user_id = ANY($2::uuid[]) AND hive_room_can_access($1, u.user_id)
              AND NOT EXISTS (SELECT 1 FROM hive_live_moderation m WHERE m.channel_id = $1
                AND m.target_id = u.user_id AND m.action = 'remove')`,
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
    if ((await liveModerationPolicy({ query }, channelId, req.userId, channel.channel_type)).removed) {
      return res.status(403).json({ error: 'You were removed from this conversation.' });
    }
    await requireCanPost(hiveId, req.userId);
    return res.set('Cache-Control', 'no-store').json({ allowed: true });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    return next(error);
  }
}

export async function moderateLiveParticipant(req, res, next) {
  const service = mediaService();
  if (!service) return res.status(404).json({ error: 'Hive Live is unavailable.' });
  const { id: hiveId, channelId } = req.params;
  const { action, targetId, reason } = req.body ?? {};
  if (!isUuid(targetId) || targetId === req.userId ||
      !['mute', 'restrict-microphone', 'restrict-camera', 'restrict-screen', 'remove'].includes(action) ||
      (reason != null && (typeof reason !== 'string' || reason.length > 240))) {
    return res.status(400).json({ error: 'Choose a valid participant action.' });
  }
  try {
    const member = await requireMembership(hiveId, req.userId);
    const channel = await requireChannelAccess(hiveId, channelId, req.userId);
    if (channel.kind !== 'room' || channel.archived_at) return res.status(404).json({ error: 'Room not found.' });
    if (!['owner', 'admin'].includes(member.role)) return res.status(403).json({ error: 'Room moderation is unavailable.' });
    const target = await requireMembership(hiveId, targetId);
    if (target.role === 'owner' || (member.role === 'admin' && target.role === 'admin')) {
      return res.status(403).json({ error: 'You cannot moderate this member.' });
    }
    if (channel.channel_type === 'voice' && ['restrict-camera', 'restrict-screen'].includes(action)) {
      return res.status(400).json({ error: 'This room allows microphone publication only.' });
    }
    const room = 'hive-' + hiveId + '-' + channelId;
    const [, participant] = await Promise.all([
      service.getParticipant(room, req.userId),
      service.getParticipant(room, targetId),
    ]);
    const { rows: [item] } = await query(
      `INSERT INTO hive_live_moderation (channel_id, actor_id, target_id, action, reason, target_sid)
       SELECT $1, $2, $3, $4, $5, $6 FROM hive_channels c
       JOIN hive_members actor ON actor.hive_id = c.hive_id AND actor.user_id = $2
       JOIN hive_members target ON target.hive_id = c.hive_id AND target.user_id = $3
       WHERE c.channel_id = $1 AND c.kind = 'room' AND c.archived_at IS NULL
         AND actor.role IN ('owner', 'admin') AND target.role <> 'owner'
         AND (actor.role = 'owner' OR target.role <> 'admin')
         AND hive_room_can_access(c.channel_id, actor.user_id) AND hive_room_can_access(c.channel_id, target.user_id)
       RETURNING action_id`, [channelId, req.userId, targetId, action, reason?.trim() || null, participant.sid],
    );
    if (!item) return res.status(403).json({ error: 'Moderation permissions changed.' });
    await runLiveModerationJob(item.action_id);
    if (action === 'remove') {
      try {
        getIO().to('user:' + targetId).emit('live_room_removed', { hive_id: hiveId, channel_id: channelId });
      } catch { /* The API and media service enforce removal independently. */ }
    }
    return res.status(202).json({ actionId: item.action_id });
  } catch (error) {
    if (error.code === 'not_found') return res.status(409).json({ error: 'Both members must be connected to the call.' });
    if (error.status) return res.status(error.status).json({ error: error.message });
    return next(error);
  }
}

export async function releaseDedicatedLiveJoin(req, res, next) {
  if (!hiveLiveRevocationEnabled()) return res.status(404).json({ error: 'Hive Live is unavailable.' });
  const { id: hiveId, channelId } = req.params;
  const reservationId = req.body?.reservationId;
  if (![hiveId, channelId, reservationId].every(isUuid)) return res.status(400).json({ error: 'Invalid reservation.' });
  try {
    await query(
      `DELETE FROM hive_live_join_reservations r USING hive_channels c
        WHERE r.channel_id = c.channel_id AND c.hive_id = $1 AND r.channel_id = $2
          AND r.user_id = $3 AND r.reservation_id = $4`, [hiveId, channelId, req.userId, reservationId],
    );
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
}
