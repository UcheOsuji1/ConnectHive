import { endHostedGroup, findHostedGroup, groupMediaRoom, resolveHostedGroup, runHostedGroupMaintenance } from '../lib/hiveLiveGroups.js';
import { reserveLiveJoin } from '../lib/hiveLiveAdmission.js';
import jwt from 'jsonwebtoken';
import { getClient, query } from '../db/index.js';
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
    const dedicated = ['voice', 'video'].includes(channel.channel_type);
    let policy = await liveModerationPolicy({ query }, channelId, req.userId, channel.channel_type);
    if (policy.removed) return res.status(403).json({ error: 'You were removed from this conversation.' });
    const mayPublish = dedicated || canPostInChannel(channel, member.role);
    if (mayPublish && policy.sources.length > 0) await requireCanPost(hiveId, req.userId);
    let hostedGroup;
    const reservationId = await reserveLiveJoin(req.userId, { channelId }, async () => {
      const current = await requireChannelAccess(hiveId, channelId, req.userId);
      if (current.archived_at || (current.kind === 'pair' && await isPairChannelBlocked(channelId))) {
        throw Object.assign(new Error('Room not found.'), { status: 404 });
      }
      policy = await liveModerationPolicy({ query }, channelId, req.userId, channel.channel_type);
      if (policy.removed) throw Object.assign(new Error('You were removed from this conversation.'), { status: 403 });
      if (!dedicated && current.kind === 'room') {
        const canStart = req.body?.hosted === true && ['owner', 'admin'].includes(member.role);
        hostedGroup = await resolveHostedGroup(channelId, req.userId, canStart);
        if (req.body?.hosted && !hostedGroup) throw Object.assign(new Error('No hosted call is available.'), { status: 404 });
        if (hostedGroup) {
          policy = await liveModerationPolicy({ query }, channelId, req.userId, channel.channel_type, hostedGroup.session_id);
          if (policy.removed) throw Object.assign(new Error('You were removed from this conversation.'), { status: 403 });
        }
      }
    });
    const room = hostedGroup ? groupMediaRoom(hiveId, channelId, hostedGroup.session_id)
      : 'hive-' + hiveId + '-' + channelId;
    const canPublish = mayPublish && policy.sources.length > 0;
    const video = {
      roomJoin: true, room, canSubscribe: true, canPublish, canPublishData: false,
      canPublishSources: policy.sources,
    };
    const token = jwt.sign({ video }, LIVEKIT_API_SECRET, {
      algorithm: 'HS256', issuer: LIVEKIT_API_KEY, subject: req.userId, expiresIn: 60,
    });
    return res.set('Cache-Control', 'no-store').json({ url: LIVEKIT_URL, token, canPublish, reservationId,
      hostedGroup: hostedGroup ? { id: hostedGroup.session_id, hostId: hostedGroup.host_id, channelId } : null,
      moderationRole: !hostedGroup && channel.kind === 'room' && ['owner', 'admin'].includes(member.role) ? member.role : null });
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
  const { action, targetId, reason, groupId } = req.body ?? {};
  if (!isUuid(targetId) || targetId === req.userId || (groupId != null && !isUuid(groupId)) ||
      !['mute', 'restrict-microphone', 'restrict-camera', 'restrict-screen', 'remove', 'restore-microphone', 'restore-camera', 'restore-screen'].includes(action) ||
      (reason != null && (typeof reason !== 'string' || reason.length > 240))) {
    return res.status(400).json({ error: 'Choose a valid participant action.' });
  }
  try {
    const member = await requireMembership(hiveId, req.userId);
    const channel = await requireChannelAccess(hiveId, channelId, req.userId);
    if (channel.kind !== 'room' || channel.archived_at) return res.status(404).json({ error: 'Room not found.' });
    const group = groupId ? await findHostedGroup(channelId) : null;
    if (groupId ? group?.session_id !== groupId || group.host_id !== req.userId : !['owner', 'admin'].includes(member.role)) {
      return res.status(403).json({ error: 'Room moderation is unavailable.' });
    }
    const target = await requireMembership(hiveId, targetId);
    if (target.role === 'owner' || (member.role === 'admin' && target.role === 'admin')) {
      return res.status(403).json({ error: 'You cannot moderate this member.' });
    }
    if (channel.channel_type === 'voice' && ['restrict-camera', 'restrict-screen', 'restore-camera', 'restore-screen'].includes(action)) {
      return res.status(400).json({ error: 'This room allows microphone publication only.' });
    }
    const room = group ? groupMediaRoom(hiveId, channelId, groupId) : 'hive-' + hiveId + '-' + channelId;
    const [, participant] = await Promise.all([
      service.getParticipant(room, req.userId),
      service.getParticipant(room, targetId),
    ]);
    const { rows: [item] } = await query(
      `INSERT INTO hive_live_moderation (channel_id, actor_id, target_id, action, reason, target_sid, group_session_id)
       SELECT $1, $2, $3, $4, $5, $6, $7 FROM hive_channels c
       JOIN hive_members actor ON actor.hive_id = c.hive_id AND actor.user_id = $2
       JOIN hive_members target ON target.hive_id = c.hive_id AND target.user_id = $3
       WHERE c.channel_id = $1 AND c.kind = 'room' AND c.archived_at IS NULL
         AND ($7::uuid IS NULL AND actor.role IN ('owner', 'admin') OR EXISTS (
           SELECT 1 FROM hive_live_group_sessions s WHERE s.session_id = $7 AND s.channel_id = c.channel_id
              AND s.host_id = actor.user_id AND s.ended_at IS NULL))
         AND target.role <> 'owner'
         AND (actor.role = 'owner' OR target.role <> 'admin')
         AND hive_room_can_access(c.channel_id, actor.user_id) AND hive_room_can_access(c.channel_id, target.user_id)
       RETURNING action_id`, [channelId, req.userId, targetId, action, reason?.trim() || null, participant.sid, groupId ?? null],
    );
    if (!item) return res.status(403).json({ error: 'Moderation permissions changed.' });
    await runLiveModerationJob(item.action_id);
    if (action === 'remove') {
      try {
        getIO().to('user:' + targetId).emit('live_room_removed', { hive_id: hiveId, channel_id: channelId, group_id: groupId ?? null });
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

export async function manageHostedGroup(req, res, next) {
  const service = mediaService();
  if (!service) return res.status(404).json({ error: 'Hive Live is unavailable.' });
  const { id: hiveId, channelId, sessionId } = req.params;
  const { action, targetId } = req.body ?? {};
  if (![hiveId, channelId, sessionId].every(isUuid) || !['transfer', 'end'].includes(action) ||
      (action === 'transfer' && (!isUuid(targetId) || targetId === req.userId))) {
    return res.status(400).json({ error: 'Choose a valid host action.' });
  }
  const client = await getClient();
  try {
    await requireMembership(hiveId, req.userId);
    await requireChannelAccess(hiveId, channelId, req.userId);
    await client.query('BEGIN');
    const group = await findHostedGroup(channelId, client);
    if (!group || group.session_id !== sessionId || group.host_id !== req.userId) {
      return res.status(403).json({ error: 'Only the current host can manage this call.' });
    }
    const { rowCount } = await client.query(
      `SELECT 1 FROM hive_live_group_sessions WHERE session_id = $1 AND host_id = $2 AND ended_at IS NULL FOR UPDATE`,
      [sessionId, req.userId],
    );
    if (!rowCount) return res.status(409).json({ error: 'The host or call has changed.' });
    if (action === 'transfer') {
      await requireChannelAccess(hiveId, channelId, targetId);
      await service.getParticipant(groupMediaRoom(hiveId, channelId, sessionId), targetId);
      await client.query('UPDATE hive_live_group_sessions SET host_id = $2, host_absent_since = NULL WHERE session_id = $1',
        [sessionId, targetId]);
      await client.query(
        "INSERT INTO hive_live_host_actions (session_id, actor_id, target_id, action) VALUES ($1, $2, $3, 'transfer')",
        [sessionId, req.userId, targetId],
      );
    } else await endHostedGroup(client, sessionId, req.userId, 'end');
    await client.query('COMMIT');
    if (action === 'end') void runHostedGroupMaintenance(service, sessionId).catch(() => {});
    return res.json({ ended: action === 'end', hostId: action === 'transfer' ? targetId : null });
  } catch (error) {
    if (error.code === 'not_found') return res.status(409).json({ error: 'The new host must be connected.' });
    if (error.status) return res.status(error.status).json({ error: error.message });
    return next(error);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

export async function getHostedGroup(req, res, next) {
  if (!hiveLiveRevocationEnabled()) return res.status(404).json({ error: 'Hive Live is unavailable.' });
  const { id: hiveId, channelId, sessionId } = req.params;
  try {
    const channel = await requireChannelAccess(hiveId, channelId, req.userId);
    const group = !channel.archived_at && await findHostedGroup(channelId);
    if (!group || group.session_id !== sessionId) return res.status(404).json({ error: 'This call has ended.' });
    return res.set('Cache-Control', 'no-store').json({ hostId: group.host_id });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    return next(error);
  }
}
