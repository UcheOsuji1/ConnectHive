import { groupMediaRoom } from '../lib/hiveLiveGroups.js';
import { reserveLiveJoin } from '../lib/hiveLiveAdmission.js';
import jwt from 'jsonwebtoken';
import { getClient, query } from '../db/index.js';
import { getIO } from '../realtime/socket.js';
import { isUuid } from '../lib/isUuid.js';
import { canPostInChannel, requireChannelAccess } from '../lib/hiveChannels.js';
import { requireCanPost, requireMembership } from '../lib/hiveMembership.js';
import { hiveLiveRevocationEnabled, liveModerationPolicy, mediaService, runDirectCallCleanup } from '../lib/hiveLiveRevocation.js';

const deny = (status, message) => { throw Object.assign(new Error(message), { status }); };
const roomName = call => call.group_session_id ? groupMediaRoom(call.hive_id, call.group_channel_id, call.group_session_id)
  : 'hive-' + call.hive_id + '-' + (call.group_channel_id ?? ('direct-' + call.call_id));
async function groupAccess(call, verifyHost = false) {
  if (!call.group_channel_id) return null;
  if (call.group_session_id) {
    const { rowCount } = await query(
      'SELECT 1 FROM hive_live_group_sessions WHERE session_id = $1 AND ended_at IS NULL',
      [call.group_session_id],
    );
    if (!rowCount) deny(404, 'This hosted call has ended.');
  }
  const [channel, recipientChannel] = await Promise.all([
    requireChannelAccess(call.hive_id, call.group_channel_id, call.caller_id),
    requireChannelAccess(call.hive_id, call.group_channel_id, call.recipient_id),
  ]);
  if (channel.kind !== 'room' || ['voice', 'video'].includes(channel.channel_type) ||
      channel.archived_at || recipientChannel.archived_at) deny(404, 'Call is unavailable.');
  if (verifyHost) {
    const host = await mediaService().getParticipant(roomName(call), call.caller_id).catch(() => null);
    if (!host) deny(409, 'The inviter is no longer in the group call.');
  }
  return recipientChannel;
}
const expiry = `(status = 'pending' AND expires_at <= NOW()) OR
  (status = 'accepted' AND accepted_at <= NOW() - INTERVAL '2 hours')`;

async function expire(db, userId) {
  await db.query(`UPDATE dm_call_invitations SET
    status = CASE WHEN status = 'pending' THEN 'missed' ELSE 'ended' END, ended_at = NOW()
    WHERE (caller_id = $1 OR recipient_id = $1) AND (${expiry})`, [userId]);
}

async function requireUsersOutsideGroupCalls(userIds) {
  const service = mediaService();
  let busy;
  try {
    const rooms = (await service.listRooms()).filter(room => room.name.startsWith('hive-') && !room.name.includes('-direct-'));
    const participants = await Promise.all(rooms.map(room => service.listParticipants(room.name)));
    busy = participants.flat().some(participant => userIds.includes(participant.identity));
  } catch {
    deny(503, 'Could not check call availability.');
  }
  if (busy) deny(409, 'Leave the current call before joining another call.');
}

async function eligible(db, conversationId, callerId, hiveId = null) {
  const { rows: [pair] } = await db.query(
    `SELECT CASE WHEN d.user_a = $2 THEN d.user_b ELSE d.user_a END AS recipient_id,
            shared.hive_id
       FROM dm_conversations d
       JOIN users a ON a.user_id = d.user_a AND a.account_status = 'active' AND NOT a.is_system
       JOIN users b ON b.user_id = d.user_b AND b.account_status = 'active' AND NOT b.is_system
       JOIN dm_members ma ON ma.conversation_id = d.conversation_id AND ma.user_id = d.user_a
       JOIN dm_members mb ON mb.conversation_id = d.conversation_id AND mb.user_id = d.user_b
       JOIN LATERAL (
         SELECT x.hive_id FROM hive_members x
         JOIN hive_members y ON y.hive_id = x.hive_id AND y.user_id = d.user_b
         JOIN hives h ON h.hive_id = x.hive_id AND h.hive_status <> 'deleted'
         WHERE x.user_id = d.user_a AND x.membership_status = 'active' AND y.membership_status = 'active'
           AND ($3::uuid IS NULL OR x.hive_id = $3)
           AND NOT EXISTS (SELECT 1 FROM hive_monetization m WHERE m.hive_id = x.hive_id AND EXISTS (
             SELECT 1 FROM hive_members member WHERE member.hive_id = x.hive_id
               AND member.user_id IN (d.user_a, d.user_b) AND member.role <> 'owner'
               AND NOT EXISTS (SELECT 1 FROM billing_subscriptions s WHERE s.hive_id = x.hive_id
                 AND s.user_id = member.user_id AND s.access_until > NOW() AND NOT s.access_revoked)
           ))
         ORDER BY x.hive_id LIMIT 1
       ) shared ON TRUE
       WHERE d.conversation_id = $1 AND d.status = 'active' AND $2 IN (d.user_a, d.user_b)
         AND ma.hidden_at IS NULL AND mb.hidden_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM user_blocks WHERE (blocker_id, blocked_id) IN ((d.user_a,d.user_b),(d.user_b,d.user_a)))`,
    [conversationId, callerId, hiveId],
  );
  if (!pair) deny(404, 'Call is unavailable.');
  return pair;
}

function notify(call) {
  try {
    getIO().to(['user:' + call.caller_id, 'user:' + call.recipient_id]).emit('direct_call_changed');
  } catch { /* Clients reconcile on their next poll. */ }
}

function disconnectCall(call) {
  if (call.group_channel_id) {
    void mediaService().removeParticipant(roomName(call), call.recipient_id).catch(() => {});
    return;
  }
  void runDirectCallCleanup(call.call_id).catch(() =>
    console.error('[hive-live] Direct-call cleanup could not be started; the durable worker will retry.'));
}

function route(handler) {
  return async (req, res, next) => {
    if (!hiveLiveRevocationEnabled()) return res.status(404).json({ error: 'Calling is unavailable.' });
    res.set('Cache-Control', 'no-store');
    try { return await handler(req, res); }
    catch (error) {
      if (error.status) return res.status(error.status).json({ error: error.message });
      return next(error);
    }
  };
}

export const listDirectCalls = route(async (req, res) => {
  await expire({ query }, req.userId);
  const { rows } = await query(
    `SELECT c.*, h.hive_name, p.full_name AS other_name, p.profile_photo_url AS other_avatar
       FROM dm_call_invitations c
       JOIN hives h USING (hive_id)
       LEFT JOIN profiles p ON p.user_id = CASE WHEN c.caller_id = $1 THEN c.recipient_id ELSE c.caller_id END
      WHERE $1 IN (c.caller_id,c.recipient_id) ORDER BY c.created_at DESC LIMIT 20`, [req.userId],
  );
  const active = rows.find(call => call.status === 'accepted');
  if (active) {
    try {
      await eligible({ query }, active.conversation_id, active.caller_id, active.hive_id);
      await groupAccess(active);
    } catch (error) {
      if (![403, 404].includes(error.status)) throw error;
      const { rows: [ended] } = await query(
        `UPDATE dm_call_invitations SET status = 'ended', ended_at = NOW()
          WHERE call_id = $1 AND status = 'accepted' RETURNING *`, [active.call_id],
      );
      if (ended) {
        active.status = ended.status;
        active.ended_at = ended.ended_at;
        notify(ended);
        disconnectCall(ended);
      }
    }
  }
  res.json({ calls: rows });
});

export const startDirectCall = route(async (req, res) => {
  const kind = req.body?.kind;
  if (!['voice', 'video'].includes(kind)) deny(400, 'Choose a voice or video call.');
  const groupChannelId = req.body?.groupChannelId ?? null;
  const groupHiveId = req.body?.groupHiveId ?? null;
  if (Boolean(groupChannelId) !== Boolean(groupHiveId) ||
      (groupChannelId && (!isUuid(groupChannelId) || !isUuid(groupHiveId)))) deny(400, 'Invalid group room.');
  const client = await getClient();
  let call;
  try {
    await client.query('BEGIN');
    const pair = await eligible(client, req.params.id, req.userId, groupHiveId);
    await client.query('SELECT user_id FROM users WHERE user_id = ANY($1) ORDER BY user_id FOR UPDATE',
      [[req.userId, pair.recipient_id]]);
    await eligible(client, req.params.id, req.userId, pair.hive_id);
    let hostedGroup;
    if (groupChannelId) {
      ({ rows: [hostedGroup] } = await client.query(
        'SELECT session_id FROM hive_live_group_sessions WHERE channel_id = $1 AND ended_at IS NULL FOR SHARE', [groupChannelId],
      ));
    }
    await groupAccess({
      hive_id: pair.hive_id, group_channel_id: groupChannelId, group_session_id: hostedGroup?.session_id,
      caller_id: req.userId, recipient_id: pair.recipient_id,
    }, true);
    await requireUsersOutsideGroupCalls(groupChannelId ? [pair.recipient_id] : [req.userId, pair.recipient_id]);
    const { rowCount: muted } = await client.query(
      'SELECT 1 FROM dm_members WHERE conversation_id = $1 AND user_id = $2 AND (muted OR hidden_at IS NOT NULL)',
      [req.params.id, pair.recipient_id],
    );
    if (muted) deny(403, 'This person is unavailable for calls.');
    await expire(client, req.userId);
    await expire(client, pair.recipient_id);
    const { rows: [active] } = await client.query(
      `SELECT * FROM dm_call_invitations WHERE status IN ('pending','accepted')
       AND (caller_id = ANY($1) OR recipient_id = ANY($1)) LIMIT 1`,
      [[req.userId, pair.recipient_id]],
    );
    if (active) {
      if (active.status !== 'pending' || active.caller_id !== req.userId || active.conversation_id !== req.params.id || active.group_channel_id !== groupChannelId || active.group_session_id !== (hostedGroup?.session_id ?? null)) {
        deny(409, 'One of you is already in a call or awaiting an invitation.');
      }
      call = active;
    } else {
      ({ rows: [call] } = await client.query(
        `INSERT INTO dm_call_invitations (conversation_id,hive_id,caller_id,recipient_id,media_kind,group_channel_id,group_session_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [req.params.id, pair.hive_id, req.userId, pair.recipient_id, kind, groupChannelId, hostedGroup?.session_id ?? null],
      ));
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
  notify(call);
  res.status(201).json({ call });
});

export const changeDirectCall = route(async (req, res) => {
  const action = req.body?.action;
  if (!['accept','decline','cancel','end'].includes(action)) deny(400, 'Invalid call action.');
  await expire({ query }, req.userId);
  const client = await getClient();
  let changed;
  try {
    await client.query('BEGIN');
    const { rows: [call] } = await client.query(
      'SELECT * FROM dm_call_invitations WHERE call_id = $1 AND $2 IN (caller_id,recipient_id) FOR UPDATE',
      [req.params.id, req.userId],
    );
    if (!call) deny(404, 'Call is unavailable.');
    if (action === 'cancel' && call.caller_id !== req.userId ||
        ['accept','decline'].includes(action) && call.recipient_id !== req.userId) deny(403, 'This call action is unavailable.');
    if (action === 'accept') {
      await eligible(client, call.conversation_id, call.caller_id, call.hive_id);
      await groupAccess(call, true);
      await requireUsersOutsideGroupCalls(call.group_channel_id ? [call.recipient_id] : [call.caller_id, call.recipient_id]);
      const { rowCount } = await client.query(
        'SELECT 1 FROM dm_members WHERE conversation_id = $1 AND user_id = $2 AND NOT muted',
        [call.conversation_id, req.userId],
      );
      if (!rowCount) deny(403, 'This conversation is muted.');
    }
    const status = { accept: 'accepted', decline: 'declined', cancel: 'canceled', end: 'ended' }[action];
    ({ rows: [changed] } = await client.query(
      `UPDATE dm_call_invitations SET status = $2, accepted_at = CASE WHEN $2 = 'accepted' THEN NOW() ELSE accepted_at END,
         ended_at = CASE WHEN $2 = 'accepted' THEN NULL ELSE NOW() END
       WHERE call_id = $1 AND (($2 = 'ended' AND status = 'accepted')
         OR ($2 <> 'ended' AND status = 'pending' AND expires_at > clock_timestamp())) RETURNING *`,
      [call.call_id, status],
    ));
    if (!changed) deny(409, 'This invitation is no longer available.');
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
  notify(changed);
  if (action === 'end') disconnectCall(changed);
  res.json({ call: changed });
});

export const directCallToken = route(async (req, res) => {
  await expire({ query }, req.userId);
  const { rows: [call] } = await query(
    `SELECT * FROM dm_call_invitations WHERE call_id = $1 AND status = 'accepted' AND $2 IN (caller_id,recipient_id)`,
    [req.params.id, req.userId],
  );
  if (!call) deny(404, 'Call is unavailable.');
  await eligible({ query }, call.conversation_id, call.caller_id, call.hive_id);
  const channel = await groupAccess(call);
  if (channel && call.recipient_id !== req.userId) deny(403, 'Use the existing group call.');
  const membership = await requireMembership(call.hive_id, req.userId);
  const policy = channel && await liveModerationPolicy({ query }, channel.channel_id, req.userId, channel.channel_type, call.group_session_id);
  if (policy?.removed) deny(403, 'You were removed from this conversation.');
  const canPublish = !channel || (policy.sources.length > 0 && canPostInChannel(channel, membership.role));
  if (channel && canPublish) await requireCanPost(call.hive_id, req.userId);
  const reservationId = await reserveLiveJoin(req.userId, { callId: call.call_id }, async () => {
    const { rowCount } = await query("SELECT 1 FROM dm_call_invitations WHERE call_id = $1 AND status = 'accepted'", [call.call_id]);
    if (!rowCount) deny(404, 'Call is unavailable.');
    await eligible({ query }, call.conversation_id, call.caller_id, call.hive_id);
    await groupAccess(call);
  });
  const { rows: [group] } = call.group_session_id ? await query(
    'SELECT host_id FROM hive_live_group_sessions WHERE session_id = $1 AND ended_at IS NULL', [call.group_session_id],
  ) : { rows: [] };
  if (call.group_session_id && !group) {
    await query('DELETE FROM hive_live_join_reservations WHERE user_id = $1 AND reservation_id = $2',
      [req.userId, reservationId]);
    deny(404, 'This hosted call has ended.');
  }
  const sources = policy?.sources ?? (call.media_kind === 'voice' ? ['microphone'] : undefined);
  const token = jwt.sign({ video: { roomJoin: true, room: roomName(call), canPublish,
    canSubscribe: true, canPublishData: false, ...(sources ? { canPublishSources: sources } : {}) } }, process.env.LIVEKIT_API_SECRET,
  { algorithm: 'HS256', issuer: process.env.LIVEKIT_API_KEY, subject: req.userId, expiresIn: 60 });
  res.json({ url: process.env.LIVEKIT_URL, token, canPublish, reservationId, releasePath: '/api/dm/calls/' + call.call_id + '/release',
    hostedGroup: group ? { id: call.group_session_id, hostId: group.host_id, channelId: call.group_channel_id } : null });
});

export const releaseDirectCallJoin = route(async (req, res) => {
  if (!isUuid(req.params.id) || !isUuid(req.body?.reservationId)) deny(400, 'Invalid reservation.');
  await query('DELETE FROM hive_live_join_reservations WHERE user_id = $1 AND call_id = $2 AND reservation_id = $3',
    [req.userId, req.params.id, req.body.reservationId]);
  res.status(204).end();
});
