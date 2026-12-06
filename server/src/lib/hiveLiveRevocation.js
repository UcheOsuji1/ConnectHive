import { RoomServiceClient } from 'livekit-server-sdk';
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
          AND ((c.channel_type IN ('voice', 'video') AND c.archived_at IS NOT NULL)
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
                  OR (channel_type IN ('voice', 'video') AND archived_at IS NOT NULL))
                AND channel_id = ANY($3::uuid[])`,
            [job.hive_id, job.user_id, rooms.map(room => room.name.slice(prefix.length))
              .filter(id => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))],
          );
          const deniedRooms = new Set(rows.map(row => prefix + row.channel_id));
          rooms = rooms.filter(room => deniedRooms.has(room.name));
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

export function startHiveLiveRevocationJob() {
  if (!mediaService()) return;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      for (let count = 0; count < 20 && await runHiveLiveRevocationJob(); count++) { /* drain due work */ }
    } catch {
      console.error('[hive-live] Could not process the durable revocation queue.');
    } finally {
      running = false;
    }
  };
  void tick();
  setInterval(tick, 2000).unref();
}
