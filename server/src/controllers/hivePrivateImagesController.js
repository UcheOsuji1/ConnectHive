import { isEndedMentorshipChannel } from './mentorshipController.js';
import { isPairChannelBlocked } from '../lib/blocks.js';
import sharp from 'sharp';
import { getClient, query } from '../db/index.js';
import { requireMembership, requireCanPost } from '../lib/hiveMembership.js';
import { canPostInChannel, requireChannelAccess } from '../lib/hiveChannels.js';
import { privateFileNames, validatePrivateFile } from '../lib/hivePrivateFiles.js';
import { isUuid } from '../lib/isUuid.js';

const formats = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' };

export async function requirePrivateImageUpload(req, res, next) {
  const { id: hiveId, channelId } = req.params;
  try {
    const membership = await requireMembership(hiveId, req.userId);
    const channel = await requireChannelAccess(hiveId, channelId, req.userId);
    const recording = req.query.recording === '1';
    if (!recording && (channel.kind !== 'room' || channel.access_mode === 'all')) {
      return res.status(404).json({ error: 'Room not found.' });
    }
    if (channel.kind === 'pair' && (await isPairChannelBlocked(channelId) || await isEndedMentorshipChannel(channelId))) {
      return res.status(403).json({ error: 'This private chat is read-only.' });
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
  const recording = req.query.recording === '1';
  const inputType = req.get('Content-Type')?.split(';')[0].trim().toLowerCase();
  const declared = formats[inputType];
  const mimeType = declared ? 'image/webp' : inputType;
  if ((recording && mimeType !== 'audio/wav') || !Object.hasOwn(privateFileNames, mimeType) || (!declared && mimeType === 'image/webp') || !Buffer.isBuffer(req.body) || !req.body.length) {
    return res.status(415).json({ error: 'Choose a JPEG, PNG, WebP, TXT, CSV, or 16-bit PCM WAV file.' });
  }
  let image;
  try {
    if (!declared) {
      image = validatePrivateFile(req.body, mimeType);
      if (recording && (image.readUInt16LE(22) !== 1 || image.readUInt32LE(24) !== 16000 ||
          image.length > 44 + 45 * 16000 * 2)) {
        return res.status(400).json({ error: 'Choose a mono 16 kHz recording of 45 seconds or less.' });
      }
    } else {
      const input = sharp(req.body, { failOn: 'warning', limitInputPixels: 16_000_000 });
      const info = await input.metadata();
      if (info.format !== declared || (info.pages ?? 1) > 1) {
        return res.status(415).json({ error: 'Choose a static image matching its file type.' });
      }
      image = await input.rotate().resize(2048, 2048, { fit: 'inside', withoutEnlargement: true }).webp().toBuffer();
    }
    if (image.length > 2 * 1024 * 1024) return res.status(413).json({ error: 'Choose a smaller image.' });
  } catch {
    return res.status(400).json({ error: 'The file does not match a supported encoding.' });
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
      `INSERT INTO hive_private_images (channel_id, uploader_id, image, mime_type, is_recording)
       SELECT c.channel_id, $3, $4, $5, $6 FROM hive_channels c
       JOIN hive_members hm ON hm.hive_id = c.hive_id AND hm.user_id = $3
       WHERE c.channel_id = $2 AND c.hive_id = $1 AND ($6 OR (c.kind = 'room' AND c.access_mode <> 'all'))
         AND c.archived_at IS NULL AND NOT c.attachments_disabled
         AND ((c.channel_type NOT IN ('announcement') AND NOT c.staff_posts_only) OR hm.role IN ('owner','admin'))
         AND c.channel_type NOT IN ('voice', 'video') AND hive_room_can_access(c.channel_id, $3)
         AND (SELECT COALESCE(SUM(octet_length(image)), 0) FROM hive_private_images WHERE uploader_id = $3)
           + octet_length($4::bytea) <= 20971520
       RETURNING image_id`, [hiveId, channelId, req.userId, image, mimeType, recording],
    );
    await client.query('COMMIT');
    if (!item) return res.status(403).json({ error: 'Room access changed or your private image storage is full.' });
    return res.status(201).json({ private_image_id: item.image_id, mime_type: mimeType, file_name: recording ? 'Voice message.wav' : privateFileNames[mimeType] });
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
      `SELECT i.image, i.mime_type FROM hive_private_images i
       JOIN hive_channels c ON c.channel_id = i.channel_id AND c.hive_id = $1
       JOIN message_attachments a ON a.private_image_id = i.image_id
       JOIN messages m ON m.message_id = a.message_id AND m.channel_id = c.channel_id
       WHERE i.channel_id = $2 AND i.image_id = $3 AND m.deleted_at IS NULL AND m.hidden_at IS NULL
         AND c.archived_at IS NULL AND (i.is_recording OR (c.kind = 'room' AND c.access_mode <> 'all'))
         AND hive_room_can_access(c.channel_id, $4)
         AND (c.kind <> 'pair' OR NOT EXISTS (
           SELECT 1 FROM hive_channel_members cm JOIN user_blocks b
              ON (b.blocker_id = $4 AND b.blocked_id = cm.user_id)
              OR (b.blocked_id = $4 AND b.blocker_id = cm.user_id)
            WHERE cm.channel_id = c.channel_id))
         AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE
           (b.blocker_id = $4 AND b.blocked_id = m.sender_user_id)
           OR (b.blocked_id = $4 AND b.blocker_id = m.sender_user_id))`, [hiveId, channelId, imageId, req.userId],
    );
    if (!item) return res.status(404).end();
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Cross-Origin-Resource-Policy', 'same-site');
    const download = req.query.download === '1' || item.mime_type.startsWith('text/');
    res.set('Content-Disposition', (download ? 'attachment' : 'inline') + '; filename="' + privateFileNames[item.mime_type] + '"');
    res.set('Content-Security-Policy', "default-src 'none'; sandbox");
    res.type(item.mime_type);
    const total = item.image.length;
    if (item.mime_type === 'audio/wav') {
      res.set('Accept-Ranges', 'bytes');
      if (req.get('Range')) {
        const ranges = req.range(total);
        if (!Array.isArray(ranges) || ranges.type !== 'bytes' || ranges.length !== 1) {
          return res.set('Content-Range', 'bytes */' + total).status(416).end();
        }
        const { start, end } = ranges[0];
        res.status(206).set('Content-Range', 'bytes ' + start + '-' + end + '/' + total);
        return res.set('Content-Length', String(end - start + 1)).end(item.image.subarray(start, end + 1));
      }
    }
    return res.set('Content-Length', String(total)).end(item.image);
  } catch (error) {
    if (error.status) return res.status(error.status).end();
    return next(error);
  }
}
