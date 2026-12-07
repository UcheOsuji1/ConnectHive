import { query } from '../db/index.js';
import { mediaService } from './hiveLiveRevocation.js';

const denied = (status, message) => Object.assign(new Error(message), { status });

export async function reserveLiveJoin(userId, { channelId = null, callId = null }, recheck) {
  const { rows: [reservation] } = await query(
    `INSERT INTO hive_live_join_reservations (user_id, channel_id, call_id, reservation_id, expires_at)
     VALUES ($1, $2, $3, gen_random_uuid(), NOW() + INTERVAL '65 seconds')
     ON CONFLICT (user_id) DO UPDATE SET channel_id = EXCLUDED.channel_id, call_id = EXCLUDED.call_id,
       reservation_id = EXCLUDED.reservation_id, expires_at = EXCLUDED.expires_at
     WHERE hive_live_join_reservations.expires_at <= NOW()
     RETURNING reservation_id`, [userId, channelId, callId],
  );
  if (!reservation) throw denied(409, 'You already have a call joining in another tab. Try again shortly.');
  const id = reservation.reservation_id;
  try {
    const service = mediaService();
    let occupied;
    try {
      const rooms = (await service.listRooms()).filter(room => room.name.startsWith('hive-'));
      occupied = (await Promise.all(rooms.map(async room => {
        try { return Boolean(await service.getParticipant(room.name, userId)); }
        catch (error) {
          if (error.code !== 'not_found') throw error;
          return false;
        }
      }))).some(Boolean);
    } catch {
      throw denied(503, 'Could not check call availability.');
    }
    if (occupied) throw denied(409, 'Leave your existing call, including in other tabs, before joining.');
    await recheck();
    const { rowCount } = await query(
      `UPDATE hive_live_join_reservations SET expires_at = NOW() + INTERVAL '65 seconds'
        WHERE user_id = $1 AND reservation_id = $2 AND expires_at > NOW()`, [userId, id],
    );
    if (!rowCount) throw denied(409, 'The join reservation expired. Try again.');
    return id;
  } catch (error) {
    await query('DELETE FROM hive_live_join_reservations WHERE user_id = $1 AND reservation_id = $2', [userId, id]);
    throw error;
  }
}
