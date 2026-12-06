import sharp from 'sharp';
import { getClient, query } from '../db/index.js';
import { requireMembership, requireCanPost } from '../lib/hiveMembership.js';
import { canPostInChannel, requireChannelAccess } from '../lib/hiveChannels.js';
import { isUuid } from '../lib/isUuid.js';

const formats = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' };

export async function requirePrivateImageUpload(req, res, next) {
  const { id: hiveId, channelId } = req.params;
  try {
    const membership = await requireMembership(hiveId, req.userId);
    const channel = await requireChannelAccess(hiveId, channelId, req.userId);
    if (channel.kind !== 'room' || channel.access_mode === 'all') {
      return res.status(404).json({ error: 'Room not found.' });
    }
    if (channel.attachments_disabled || !canPostInChannel(channel, membership.role)) {
      return res.status(403).json({ error: 'You cannot attach files in this room.' });
    }
    await requireCanPost(hiveId, req.userId);
    return next();
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    return next(error);
  }
}

export async function uploadPrivateImage(req, res, next) {
  const declared = formats[req.get('Content-Type')?.toLowerCase()];
  if (!declared || !Buffer.isBuffer(req.body) || !req.body.length) {
    return res.status(415).json({ error: 'Choose a JPEG, PNG, or WebP image.' });
  }
  let image;
  try {
    const input = sharp(req.body, { failOn: 'warning', limitInputPixels: 16_000_000 });
    const info = await input.metadata();
    if (info.format !== declared || (info.pages ?? 1) > 1) {
      return res.status(415).json({ error: 'Choose a static image matching its file type.' });
    }
    image = await input.rotate().resize(2048, 2048, { fit: 'inside', withoutEnlargement: true }).webp().toBuffer();
    if (image.length > 2 * 1024 * 1024) return res.status(413).json({ error: 'Choose a smaller image.' });
  } catch {
    return res.status(400).json({ error: 'The image could not be decoded.' });
  }

  const client = await getClient();
  const { id: hiveId, channelId } = req.params;
  try {
    await client.query('BEGIN');
    await client.query('SELECT user_id FROM users WHERE user_id = $1 FOR UPDATE', [req.userId]);
    await client.query(
      `DELETE FROM hive_private_images i WHERE uploader_id = $1 AND created_at <= NOW() - INTERVAL '30 minutes'
         AND NOT EXISTS (SELECT 1 FROM message_attachments a WHERE a.private_image_id = i.image_id)`, [req.userId],
    );
    const { rows: [item] } = await client.query(
      `INSERT INTO hive_private_images (channel_id, uploader_id, image)
       SELECT c.channel_id, $3, $4 FROM hive_channels c
       JOIN hive_members hm ON hm.hive_id = c.hive_id AND hm.user_id = $3
       WHERE c.channel_id = $2 AND c.hive_id = $1 AND c.kind = 'room'
         AND c.archived_at IS NULL AND c.access_mode <> 'all' AND NOT c.attachments_disabled
         AND ((c.channel_type NOT IN ('announcement') AND NOT c.staff_posts_only) OR hm.role IN ('owner','admin'))
         AND c.channel_type NOT IN ('voice', 'video') AND hive_room_can_access(c.channel_id, $3)
         AND (SELECT COALESCE(SUM(octet_length(image)), 0) FROM hive_private_images WHERE uploader_id = $3)
           + octet_length($4::bytea) <= 20971520
       RETURNING image_id`, [hiveId, channelId, req.userId, image],
    );
    await client.query('COMMIT');
    if (!item) return res.status(403).json({ error: 'Room access changed or your private image storage is full.' });
    return res.status(201).json({ private_image_id: item.image_id });
  } catch (error) {
    await client.query('ROLLBACK');
    return next(error);
  } finally {
    client.release();
  }
}

export async function getPrivateImage(req, res, next) {
  const { id: hiveId, channelId, imageId } = req.params;
  res.set('Cache-Control', 'private, no-store');
  if (![hiveId, channelId, imageId].every(isUuid)) return res.status(404).end();
  try {
    await requireMembership(hiveId, req.userId);
    const { rows: [item] } = await query(
      `SELECT i.image FROM hive_private_images i
       JOIN hive_channels c ON c.channel_id = i.channel_id AND c.hive_id = $1
       JOIN message_attachments a ON a.private_image_id = i.image_id
       JOIN messages m ON m.message_id = a.message_id AND m.channel_id = c.channel_id
       WHERE i.channel_id = $2 AND i.image_id = $3 AND m.deleted_at IS NULL AND m.hidden_at IS NULL
         AND c.archived_at IS NULL AND c.kind = 'room' AND c.access_mode <> 'all'
         AND hive_room_can_access(c.channel_id, $4)
         AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE
           (b.blocker_id = $4 AND b.blocked_id = m.sender_user_id)
           OR (b.blocked_id = $4 AND b.blocker_id = m.sender_user_id))`, [hiveId, channelId, imageId, req.userId],
    );
    if (!item) return res.status(404).end();
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Cross-Origin-Resource-Policy', 'same-site');
    res.set('Content-Disposition', req.query.download === '1' ? 'attachment; filename="image.webp"' : 'inline');
    return res.type('image/webp').send(item.image);
  } catch (error) {
    if (error.status) return res.status(error.status).end();
    return next(error);
  }
}
