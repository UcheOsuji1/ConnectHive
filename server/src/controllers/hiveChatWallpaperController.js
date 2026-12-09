import sharp from 'sharp';
import { query } from '../db/index.js';
import { requireMembership } from '../lib/hiveMembership.js';
import { publishHiveChatWallpaper } from '../realtime/socket.js';

export const imageFormats = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' };

export async function requireWallpaperEditor(req, res, next) {
  try {
    const member = await requireMembership(req.params.id, req.userId);
    if (!['owner', 'admin'].includes(member.role)) {
      return res.status(403).json({ error: 'Only owners and admins can change the chat wallpaper.' });
    }
    return next();
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    return next(error);
  }
}

export async function getChatWallpaper(req, res, next) {
  try {
    await requireMembership(req.params.id, req.userId);
    const { rows: [wallpaper] } = await query(
      'SELECT image FROM hive_chat_wallpapers WHERE hive_id = $1', [req.params.id],
    );
    res.set('Cache-Control', 'private, no-store');
    if (!wallpaper) return res.status(204).end();
    return res.set('X-Content-Type-Options', 'nosniff').type('image/webp').send(Buffer.from(wallpaper.image));
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    return next(error);
  }
}

export async function encodeChatImage(bytes, format, width, height, quality = 78) {
  const input = sharp(bytes, { failOn: 'warning', limitInputPixels: 16_000_000 });
  const metadata = await input.metadata();
  if (metadata.format !== format || (metadata.pages ?? 1) > 1) {
    const error = new Error('Choose a static image matching its file type.');
    error.status = 415;
    throw error;
  }
  return input.rotate().resize(width, height, { fit: 'inside', withoutEnlargement: true }).webp({ quality }).toBuffer();
}

export async function saveChatWallpaper(req, res, next) {
  const declaredFormat = imageFormats[req.get('Content-Type')?.toLowerCase()];
  if (!declaredFormat || !Buffer.isBuffer(req.body) || !req.body.length) {
    return res.status(415).json({ error: 'Choose a JPEG, PNG, or WebP image.' });
  }

  let image;
  try {
    image = await encodeChatImage(req.body, declaredFormat, 2560, 1440);
    if (image.length > 2 * 1024 * 1024) return res.status(413).json({ error: 'Choose a smaller image.' });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    return res.status(400).json({ error: 'The image could not be decoded or is too large.' });
  }

  try {
    const hiveId = req.params.id;
    const result = await query(
      `INSERT INTO hive_chat_wallpapers (hive_id, image)
       SELECT $1, $2 WHERE EXISTS (
         SELECT 1 FROM hive_members WHERE hive_id = $1 AND user_id = $3
           AND role IN ('owner','admin') AND membership_status = 'active'
       )
       ON CONFLICT (hive_id) DO UPDATE SET image = EXCLUDED.image`,
      [hiveId, image, req.userId],
    );
    if (!result.rowCount) return res.status(403).json({ error: 'Your appearance permissions changed.' });
    publishHiveChatWallpaper(hiveId);
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
}

export async function removeChatWallpaper(req, res, next) {
  try {
    const hiveId = req.params.id;
    await query(
      `DELETE FROM hive_chat_wallpapers WHERE hive_id = $1 AND EXISTS (
         SELECT 1 FROM hive_members WHERE hive_id = $1 AND user_id = $2
           AND role IN ('owner','admin') AND membership_status = 'active'
       )`,
      [hiveId, req.userId],
    );
    publishHiveChatWallpaper(hiveId);
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
}
