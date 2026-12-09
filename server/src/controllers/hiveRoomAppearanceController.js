import { getClient, query } from '../db/index.js';
import { chatAssetRoute } from './hiveChatAssetsController.js';
import { encodeChatImage, imageFormats } from './hiveChatWallpaperController.js';
import { isUuid } from '../lib/isUuid.js';
import { getIO } from '../realtime/socket.js';

const positions = ['center', 'top', 'bottom', 'left', 'right', 'center top', 'center bottom', 'left center', 'right center'];
const wallpaperLimit = Math.max(1, Math.min(80, Number.parseInt(process.env.HIVE_ROOM_WALLPAPER_LIMIT, 10) || 24));
const presets = ['classic', 'gold-glow', 'noir'];

export function validRoomAppearance(settings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return false;
  const valid = {
    preset: value => presets.includes(value),
    accent: value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value),
    opacity: value => Number.isInteger(value) && value >= 0 && value <= 100,
    blur: value => Number.isInteger(value) && value >= 0 && value <= 20,
    position: value => positions.includes(value),
    scale: value => Number.isInteger(value) && value >= 100 && value <= 200,
  };
  return Object.entries(settings).every(([key, value]) => Object.hasOwn(valid, key) && valid[key](value));
}

const roomFilter = "c.channel_id = $1 AND c.hive_id = $2 AND c.kind = 'room' AND c.archived_at IS NULL";
const managerFilter = "EXISTS (SELECT 1 FROM hive_members m WHERE m.hive_id = c.hive_id AND m.user_id = $3 AND m.membership_status = 'active' AND m.role IN ('owner','admin'))";

function notify(hiveId, channelId) {
  try {
    const event = { hive_id: hiveId, channel_id: channelId };
    getIO().to('hive:' + hiveId + ':ch:' + channelId).emit('hive_room_appearance_updated', event);
  } catch { /* The committed appearance remains available to later reads. */ }
}

export const getRoomAppearance = chatAssetRoute(async (req, res) => {
  const { id, channelId } = req.params;
  if (!isUuid(channelId)) return res.status(404).end();
  const image = req.query.image === '1';
  const { rows: [room] } = await query(
    `SELECT ${image ? 'a.image' : 'a.settings, a.image IS NOT NULL AS wallpaper, c.background_preset'}
      FROM hive_channels c LEFT JOIN hive_room_appearance a USING (channel_id)
      WHERE ${roomFilter} AND hive_room_can_access(c.channel_id, $3)`,
    [channelId, id, req.userId],
  );
  if (!room) return res.status(404).end();
  if (image) {
    if (!room.image) return res.status(204).end();
    return res.set('X-Content-Type-Options', 'nosniff').type('image/webp').send(Buffer.from(room.image));
  }
  return res.json({ settings: room.settings ?? {}, wallpaper: room.wallpaper, legacy_preset: room.background_preset });
});

export const changeRoomAppearance = chatAssetRoute(async (req, res, manager) => {
  const { id, channelId } = req.params;
  if (!isUuid(channelId)) return res.status(404).end();
  if (!manager) return res.status(403).json({ error: 'Only owners and admins can change room appearance.' });
  const removeWallpaper = req.query.image === '1';
  let result;
  if (req.method === 'PUT') {
    const format = imageFormats[req.get('Content-Type')?.toLowerCase()];
    if (!format || !Buffer.isBuffer(req.body) || !req.body.length) return res.status(415).json({ error: 'Choose a JPEG, PNG, or WebP wallpaper.' });
    let image;
    try { image = await encodeChatImage(req.body, format, 2560, 1440); }
    catch (error) { return res.status(error.status ?? 400).json({ error: 'Choose a valid static wallpaper.' }); }
    if (image.length > 2097152) return res.status(413).json({ error: 'Choose a smaller wallpaper.' });
    let settings = null;
    if (req.query.settings !== undefined) {
      try { settings = JSON.parse(req.query.settings); } catch { /* checked below */ }
      if (!validRoomAppearance(settings)) return res.status(400).json({ error: 'Choose valid room appearance options.' });
    }
    const client = await getClient();
    try {
      await client.query('BEGIN');
      await client.query('SELECT hive_id FROM hives WHERE hive_id = $1 FOR NO KEY UPDATE', [id]);
      const { rows: [{ count }] } = await client.query(
        `SELECT count(*)::int FROM hive_room_appearance a JOIN hive_channels c USING (channel_id)
         WHERE c.hive_id = $1 AND a.image IS NOT NULL AND c.channel_id <> $2`, [id, channelId],
      );
      if (count >= wallpaperLimit) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'This Hive has reached its room wallpaper limit.' });
      }
      result = await client.query(
        `WITH destination AS (
           UPDATE hive_channels c SET background_preset = CASE WHEN $5::jsonb IS NULL THEN background_preset ELSE NULL END
           WHERE ${roomFilter} AND ${managerFilter} RETURNING c.channel_id
         )
         INSERT INTO hive_room_appearance (channel_id, image, settings)
         SELECT channel_id, $4, COALESCE($5::jsonb, '{}'::jsonb) FROM destination
         ON CONFLICT (channel_id) DO UPDATE SET image = EXCLUDED.image,
           settings = COALESCE($5::jsonb, hive_room_appearance.settings)`, [channelId, id, req.userId, image, settings],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally { client.release(); }
  } else if (req.method === 'PATCH') {
    const { settings, remove_wallpaper: remove = false } = req.body ?? {};
    if (!validRoomAppearance(settings) || typeof remove !== 'boolean') {
      return res.status(400).json({ error: 'Choose valid room appearance options.' });
    }
    result = await query(
      `WITH destination AS (
         UPDATE hive_channels c SET background_preset = NULL
         WHERE ${roomFilter} AND ${managerFilter} RETURNING c.channel_id
       )
       INSERT INTO hive_room_appearance (channel_id, settings)
       SELECT channel_id, $4 FROM destination
       ON CONFLICT (channel_id) DO UPDATE SET settings = EXCLUDED.settings,
         image = CASE WHEN $5 THEN NULL ELSE hive_room_appearance.image END`, [channelId, id, req.userId, settings, remove],
    );
  } else {
    // Reset the legacy room preset and the current overrides together.
    result = await query(removeWallpaper
      ? `UPDATE hive_room_appearance a SET image = NULL FROM hive_channels c
         WHERE a.channel_id = c.channel_id AND ${roomFilter} AND ${managerFilter}`
      : `WITH reset AS (UPDATE hive_channels c SET background_preset = NULL
           WHERE ${roomFilter} AND ${managerFilter} RETURNING c.channel_id),
           removed AS (DELETE FROM hive_room_appearance a USING reset r WHERE a.channel_id = r.channel_id)
         SELECT channel_id FROM reset`, [channelId, id, req.userId],
    );
  }
  if (!result.rowCount) return res.status(404).json({ error: 'Room is unavailable.' });
  notify(id, channelId);
  return res.status(204).end();
});
