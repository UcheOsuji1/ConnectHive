import { getClient, query } from '../db/index.js';

export const groupMediaRoom = (hiveId, channelId, sessionId) =>
  'hive-' + hiveId + '-' + channelId + '-group-' + sessionId;

export async function findHostedGroup(channelId, db = { query }) {
  const { rows: [group] } = await db.query(
    'SELECT * FROM hive_live_group_sessions WHERE channel_id = $1 AND ended_at IS NULL', [channelId],
  );
  return group;
}

export async function resolveHostedGroup(channelId, userId, canStart) {
  if (canStart) await query(
    `INSERT INTO hive_live_group_sessions (channel_id, host_id) VALUES ($1, $2)
     ON CONFLICT (channel_id) WHERE ended_at IS NULL DO NOTHING`, [channelId, userId],
  );
  return findHostedGroup(channelId);
}

export async function endHostedGroup(client, sessionId, actorId, action) {
  await client.query(
    'UPDATE hive_live_group_sessions SET ended_at = NOW(), cleanup_due_at = NOW() WHERE session_id = $1',
    [sessionId],
  );
  await client.query(
    `UPDATE dm_call_invitations SET status = CASE WHEN status = 'pending' THEN 'canceled' ELSE 'ended' END,
        ended_at = NOW() WHERE group_session_id = $1 AND status IN ('accepted','pending')`, [sessionId],
  );
  await client.query(
    'INSERT INTO hive_live_host_actions (session_id, actor_id, action) VALUES ($1, $2, $3)', [sessionId, actorId, action],
  );
}

export async function runHostedGroupMaintenance(service, sessionId = null) {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const { rows: [group] } = await client.query(
      `SELECT s.*, c.hive_id, c.archived_at FROM hive_live_group_sessions s JOIN hive_channels c USING (channel_id)
       WHERE (s.cleanup_due_at <= NOW() OR (s.ended_at IS NULL AND
         s.next_host_check_at <= NOW()))
         AND ($1::uuid IS NULL OR s.session_id = $1)
       ORDER BY cleanup_due_at NULLS LAST, host_absent_since NULLS FIRST, created_at
       LIMIT 1 FOR UPDATE OF s SKIP LOCKED`, [sessionId],
    );
    if (!group) {
      await client.query('COMMIT');
      return false;
    }
    const room = groupMediaRoom(group.hive_id, group.channel_id, group.session_id);
    if (group.ended_at) {
      let failed = false;
      try { await service.deleteRoom(room); }
      catch (error) { failed = error.code !== 'not_found'; }
      if (failed) console.error('[hive-live] Group cleanup pending', { sessionId: group.session_id, attempt: group.cleanup_attempts + 1 });
      await client.query(
        `UPDATE hive_live_group_sessions SET cleanup_attempts = CASE WHEN $2 THEN cleanup_attempts + 1 ELSE 0 END,
         cleanup_due_at = CASE WHEN $2 THEN NOW() + LEAST(60, 2 * LEAST(cleanup_attempts + 1, 30)) * INTERVAL '1 second'
           WHEN ended_at > NOW() - INTERVAL '11 minutes' THEN NOW() + INTERVAL '5 seconds' ELSE NULL END
         WHERE session_id = $1`, [group.session_id, failed],
      );
    } else {
      let present = false;
      try { present = Boolean(await service.getParticipant(room, group.host_id)); }
      catch (error) { if (error.code !== 'not_found') throw error; }
      if (group.archived_at || (!present && group.host_absent_since &&
          Date.now() - new Date(group.host_absent_since).getTime() >= 30_000)) {
        await endHostedGroup(client, group.session_id, null, 'host-left');
      } else {
        await client.query(
          `UPDATE hive_live_group_sessions SET next_host_check_at = NOW() + INTERVAL '5 seconds',
           host_absent_since = CASE WHEN $2 THEN NULL ELSE COALESCE(host_absent_since, NOW()) END
           WHERE session_id = $1`, [group.session_id, present],
        );
      }
    }
    await client.query('COMMIT');
    return Boolean(group.ended_at);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
