import { groupMediaRoom, runHostedGroupMaintenance } from './hiveLiveGroups.js';
import { canPostInChannel } from './hiveChannels.js';
import { requireCanPost, requireMembership } from './hiveMembership.js';
import { RoomServiceClient, TrackSource } from 'livekit-server-sdk';
import { getClient } from '../db/index.js';

export function hiveLiveRevocationEnabled() {
  const { NODE_ENV, HIVE_LIVE_DEV, LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = process.env;
  return NODE_ENV !== 'production' && HIVE_LIVE_DEV === '1' &&
    LIVEKIT_URL === 'ws://127.0.0.1:7880' && Boolean(LIVEKIT_API_KEY && LIVEKIT_API_SECRET);
}

export function mediaService() {
  if (!hiveLiveRevocationEnabled()) return null;
  const { LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = process.env;
  return new RoomServiceClient('http://127.0.0.1:7880', LIVEKIT_API_KEY, LIVEKIT_API_SECRET, { requestTimeout: 3 });
}

export async function enqueueHiveLiveRevocation(client, hiveId, userId) {
  if (!hiveLiveRevocationEnabled()) return;
  await client.query(
    `INSERT INTO hive_live_revocations (hive_id, user_id)
     VALUES ($1, $2)
     ON CONFLICT (hive_id, user_id) DO UPDATE SET
       next_attempt_at = NOW(), guard_until = NOW() + INTERVAL '11 minutes', attempts = 0, check_rooms = FALSE`,
    [hiveId, userId],
  );
}

export async function enqueueRoomAccessRevocations(client, hiveId, channelId = null, userId = null) {
  if (!hiveLiveRevocationEnabled()) return;
  await client.query(
    `INSERT INTO hive_live_revocations (hive_id, user_id, check_rooms)
     SELECT hm.hive_id, hm.user_id, TRUE FROM hive_members hm
      WHERE hm.hive_id = $1 AND hm.membership_status = 'active'
        AND ($3::uuid IS NULL OR hm.user_id = $3)
        AND EXISTS (SELECT 1 FROM hive_channels c WHERE c.hive_id = hm.hive_id AND c.kind = 'room'
          AND ($2::uuid IS NULL OR c.channel_id = $2)
          AND (c.archived_at IS NOT NULL
            OR (c.access_mode <> 'all' AND NOT hive_room_can_access(c.channel_id, hm.user_id))))
     ON CONFLICT (hive_id, user_id) DO UPDATE SET
       next_attempt_at = NOW(), guard_until = NOW() + INTERVAL '11 minutes', attempts = 0, check_rooms = TRUE`,
    [hiveId, channelId, userId],
  );
}

export async function runHiveLiveRevocationJob(hiveId = null, userId = null) {
  const service = mediaService();
  if (!service) return false;
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const { rows: [job] } = await client.query(
      `SELECT r.*, EXISTS (
         SELECT 1 FROM hive_members m JOIN hives h USING (hive_id)
          WHERE m.hive_id = r.hive_id AND m.user_id = r.user_id
            AND m.membership_status = 'active' AND h.hive_status <> 'deleted'
       ) AS active_member
       FROM hive_live_revocations r
       WHERE next_attempt_at <= NOW()
         AND ($1::uuid IS NULL OR (hive_id = $1 AND user_id = $2))
       ORDER BY next_attempt_at
       FOR UPDATE OF r SKIP LOCKED LIMIT 1`,
      [hiveId, userId],
    );
    if (!job) {
      await client.query('COMMIT');
      return false;
    }

    let complete = job.active_member && !job.check_rooms;
    if (!complete) {
      try {
        const prefix = 'hive-' + job.hive_id + '-';
        let rooms = (await service.listRooms()).filter(room => room.name.startsWith(prefix));
        if (job.active_member) {
          const { rows } = await client.query(
            `SELECT channel_id FROM hive_channels
              WHERE hive_id = $1 AND kind = 'room'
                AND (NOT hive_room_can_access(channel_id, $2)
                  OR archived_at IS NOT NULL)
                AND channel_id = ANY($3::uuid[])`,
            [job.hive_id, job.user_id, rooms.map(room => room.name.slice(prefix.length).split('-group-')[0])
              .filter(id => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))],
          );
          const deniedRooms = new Set(rows.map(row => prefix + row.channel_id));
          rooms = rooms.filter(room => deniedRooms.has(room.name.split('-group-')[0]));
        }
        const removals = await Promise.allSettled(rooms.map(async room => {
          try {
            await service.removeParticipant(room.name, job.user_id);
          } catch (error) {
            if (error.code !== 'not_found') throw error;
          }
        }));
        if (removals.some(result => result.status === 'rejected')) throw new Error('Some media removals failed.');
        complete = new Date(job.guard_until).getTime() <= Date.now();
        if (!complete) {
          await client.query(
            `UPDATE hive_live_revocations SET next_attempt_at = NOW() + INTERVAL '2 seconds', attempts = 0
             WHERE hive_id = $1 AND user_id = $2`, [job.hive_id, job.user_id],
          );
        }
      } catch {
        console.error('[hive-live] Media revocation attempt failed and will be retried.');
        await client.query(
          `UPDATE hive_live_revocations SET attempts = attempts + 1,
             next_attempt_at = NOW() + LEAST(60, 2 * (attempts + 1)) * INTERVAL '1 second'
           WHERE hive_id = $1 AND user_id = $2`, [job.hive_id, job.user_id],
        );
      }
    }
    if (complete) {
      await client.query('DELETE FROM hive_live_revocations WHERE hive_id = $1 AND user_id = $2',
        [job.hive_id, job.user_id]);
    }
    await client.query('COMMIT');
    return true;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function runDirectCallCleanup(callId = null) {
  const service = mediaService();
  if (!service) return false;
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const { rows: [call] } = await client.query(
      `SELECT call_id, hive_id, ended_at, cleanup_attempts FROM dm_call_invitations
        WHERE cleanup_due_at <= NOW() AND status = 'ended' AND group_channel_id IS NULL
          AND ($1::uuid IS NULL OR call_id = $1)
        ORDER BY cleanup_due_at LIMIT 1 FOR UPDATE SKIP LOCKED`, [callId],
    );
    if (call) {
      let failed = false;
      try {
        await service.deleteRoom('hive-' + call.hive_id + '-direct-' + call.call_id);
      } catch (error) {
        failed = error.code !== 'not_found';
      }
      if (failed) {
        console.error('[hive-live] Direct-call cleanup failed', { callId: call.call_id, attempt: call.cleanup_attempts + 1 });
      }
      await client.query(
        `UPDATE dm_call_invitations SET
          cleanup_attempts = CASE WHEN $2 THEN cleanup_attempts + 1 ELSE 0 END,
          cleanup_due_at = CASE
            WHEN $2 THEN NOW() + LEAST(60, 2 * LEAST(cleanup_attempts + 1, 30)) * INTERVAL '1 second'
            WHEN ended_at > NOW() - INTERVAL '11 minutes' THEN NOW() + INTERVAL '5 seconds'
            ELSE NULL END
          WHERE call_id = $1`, [call.call_id, failed],
      );
    }
    await client.query('COMMIT');
    return Boolean(call);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

const moderationSources = {
  'restrict-microphone': ['microphone'],
  'restrict-camera': ['camera'],
  'restrict-screen': ['screen_share', 'screen_share_audio'],
};

const sourceCodes = {
  microphone: TrackSource.MICROPHONE,
  camera: TrackSource.CAMERA,
  screen_share: TrackSource.SCREEN_SHARE,
  screen_share_audio: TrackSource.SCREEN_SHARE_AUDIO,
};

export const livePublishSources = channelType => channelType === 'voice'
  ? ['microphone'] : Object.keys(sourceCodes);

export async function liveModerationPolicy(db, channelId, userId, channelType, groupId = null) {
  const { rows } = await db.query(
    `SELECT DISTINCT ON (regexp_replace(action, '^(restrict|restore)-', '')) action
      FROM hive_live_moderation
      WHERE channel_id = $1 AND target_id = $2 AND action <> 'mute'
        AND (group_session_id IS NULL OR group_session_id = $3)
      ORDER BY regexp_replace(action, '^(restrict|restore)-', ''), created_at DESC, action_id DESC`, [channelId, userId, groupId],
  );
  const blocked = new Set(rows.flatMap(row => moderationSources[row.action] ?? []));
  return {
    removed: rows.some(row => row.action === 'remove'),
    sources: livePublishSources(channelType).filter(source => !blocked.has(source)),
  };
}

async function applyModeration(client, service, job) {
  const room = job.group_session_id ? groupMediaRoom(job.hive_id, job.channel_id, job.group_session_id)
    : 'hive-' + job.hive_id + '-' + job.channel_id;
  if (job.action === 'remove') {
    await service.removeParticipant(room, job.target_id);
    return;
  }
  const person = await service.getParticipant(room, job.target_id);
  if (job.action === 'mute') {
    if (person.sid !== job.target_sid) return;
    const microphone = person.tracks.find(track => track.source === TrackSource.MICROPHONE && !track.muted);
    if (microphone) await service.mutePublishedTrack(room, job.target_id, microphone.sid, true);
    return;
  }
  const policy = await liveModerationPolicy(client, job.channel_id, job.target_id, job.channel_type, job.group_session_id);
  if (policy.removed || person.sid !== job.target_sid || !person.permission) return;
  const { rows: [channel] } = await client.query(
    `SELECT * FROM hive_channels WHERE channel_id = $1 AND archived_at IS NULL
       AND hive_room_can_access(channel_id, $2)`, [job.channel_id, job.target_id],
  );
  if (!channel) return;
  const member = await requireMembership(job.hive_id, job.target_id);
  const mayPublish = ['voice', 'video'].includes(channel.channel_type) || canPostInChannel(channel, member.role);
  if (mayPublish) {
    try { await requireCanPost(job.hive_id, job.target_id); }
    catch (error) {
      if (error.status === 403 || error.status === 404) return;
      throw error;
    }
  }
  const sources = mayPublish ? policy.sources.map(source => sourceCodes[source]) : [];
  await service.updateParticipant(room, job.target_id, {
    permission: { ...person.permission, canPublish: sources.length > 0, canPublishSources: sources },
  });
}

export async function runLiveModerationJob(actionId = null) {
  const service = mediaService();
  if (!service) return false;
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const { rows: [job] } = await client.query(
      `SELECT m.*, c.hive_id, c.channel_type FROM hive_live_moderation m JOIN hive_channels c USING (channel_id)
        WHERE m.completed_at IS NULL AND m.next_attempt_at <= NOW()
          AND ($1::uuid IS NULL OR m.action_id = $1)
        ORDER BY m.next_attempt_at LIMIT 1 FOR UPDATE OF m SKIP LOCKED`, [actionId],
    );
    if (job) {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', [job.channel_id, job.target_id]);
      let failed = false;
      try {
        await applyModeration(client, service, job);
      } catch (error) {
        failed = error.code !== 'not_found';
      }
      if (failed) console.error('[hive-live] Moderation pending', { actionId: job.action_id, attempt: job.attempts + 1 });
      await client.query(
        `UPDATE hive_live_moderation SET attempts = attempts + 1,
          completed_at = CASE WHEN $2 OR ($3 AND created_at > NOW() - INTERVAL '11 minutes') THEN NULL ELSE NOW() END,
          next_attempt_at = NOW() + CASE WHEN $2
            THEN LEAST(60, 2 * LEAST(attempts + 1, 30)) * INTERVAL '1 second' ELSE INTERVAL '5 seconds' END
          WHERE action_id = $1`, [job.action_id, failed, job.action === 'remove'],
      );
    }
    await client.query('COMMIT');
    return Boolean(job);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function startHiveLiveRevocationJob() {
  if (!mediaService()) return;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      for (let count = 0; count < 20; count++) {
        const membership = await runHiveLiveRevocationJob();
        const direct = await runDirectCallCleanup();
        const moderator = await runLiveModerationJob();
        const group = await runHostedGroupMaintenance(mediaService());
        if (!membership && !direct && !moderator && !group) break;
      }
    } catch {
      console.error('[hive-live] Could not process the durable revocation queue.');
    } finally {
      running = false;
    }
  };
  void tick();
  setInterval(tick, 2000).unref();
}
