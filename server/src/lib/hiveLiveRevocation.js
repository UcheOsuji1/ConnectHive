import { RoomServiceClient } from 'livekit-server-sdk';
import { setTimeout as delay } from 'node:timers/promises';

export async function disconnectHiveLiveParticipant(hiveId, userId) {
  const { NODE_ENV, HIVE_LIVE_DEV, LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = process.env;
  if (NODE_ENV === 'production' || HIVE_LIVE_DEV !== '1' ||
      LIVEKIT_URL !== 'ws://127.0.0.1:7880' || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) return;
  const service = new RoomServiceClient('http://127.0.0.1:7880', LIVEKIT_API_KEY, LIVEKIT_API_SECRET, { requestTimeout: 3 });
  const prefix = 'hive-' + hiveId + '-';
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const rooms = (await service.listRooms()).filter(room => room.name.startsWith(prefix));
      await Promise.all(rooms.map(async room => {
        try {
          await service.removeParticipant(room.name, userId);
        } catch (error) {
          if (error.code !== 'not_found') throw error;
        }
      }));
      return;
    } catch {
      if (attempt === 2) {
        console.error('[hive-live] Could not disconnect an evicted Hive participant.');
        return;
      }
      await delay(250 * (attempt + 1));
    }
  }
}
