import { validateChatAssetReferences } from './hiveChatAssetsController.js';
import { getClient, query } from '../db/index.js';
import { eligibleDmConversation } from './dmController.js';
import { isUuid } from '../lib/isUuid.js';
import { requireChannelAccess } from '../lib/hiveChannels.js';
import { parseGroupRequests, typedLength, validateRoomReferences, MAX_STORED_LENGTH } from '../lib/chatMentions.js';

// The mentions chosen for a scheduled message, stored as ids and kinds only
// (Prompt 125). Who they reach, whether the sender may still use them and the
// limits are all decided when the message sends, not now.
export function mentionPicks(body) {
  const people = body?.mentionUserIds;
  const groups = body?.groupMentions;
  if (people === undefined && groups === undefined) return undefined;
  if (people !== undefined && (!Array.isArray(people) || people.length > 50 || !people.every(isUuid))) {
    throw Object.assign(new Error('Choose valid mentions.'), { status: 400 });
  }
  const parsed = parseGroupRequests(groups);
  return {
    people: [...new Set((people ?? []).map(id => id.toLowerCase()))],
    groups: parsed.map(g => (g.kind === 'role' ? { kind: g.kind, roleId: g.roleId } : { kind: g.kind })),
  };
}
const tooLong = text => typedLength(text) > 2000 || text.length > MAX_STORED_LENGTH;

export async function scheduledRoom(db, hiveId, channelId, userId) {
  const { rows: [room] } = await db.query(
    `SELECT c.* FROM hive_channels c JOIN hives h ON h.hive_id = c.hive_id
      JOIN hive_members m ON m.hive_id = c.hive_id AND m.user_id = $3
      JOIN users u ON u.user_id = m.user_id
      LEFT JOIN hive_onboarding_settings o ON o.hive_id = c.hive_id
      WHERE c.hive_id = $1 AND c.channel_id = $2 AND c.archived_at IS NULL
        AND c.channel_type NOT IN ('voice','video') AND u.account_status = 'active' AND u.access_status = 'active'
        AND hive_room_can_access(c.channel_id, $3)
        AND (c.kind <> 'pair' OR (
          NOT EXISTS (SELECT 1 FROM hive_mentor_requests mentor WHERE mentor.channel_id = c.channel_id AND mentor.status = 'ended')
          AND NOT EXISTS (SELECT 1 FROM hive_channel_members a JOIN hive_channel_members b USING (channel_id)
            JOIN user_blocks blocks ON blocks.blocker_id = a.user_id AND blocks.blocked_id = b.user_id
            WHERE a.channel_id = c.channel_id)))
        AND (m.role IN ('owner','admin') OR (
          c.channel_type <> 'announcement' AND NOT c.staff_posts_only
          AND (m.onboarding_status = 'completed' OR COALESCE(o.access_mode, 'full') = 'full')))
      FOR SHARE OF c, h, m, u`, [hiveId, channelId, userId],
  );
  return room;
}

export async function readableReminder(db, hiveId, channelId, userId, messageId) {
  if (!isUuid(messageId)) return false;
  const { rowCount } = await db.query(
    `SELECT 1 FROM messages m JOIN hive_channels c USING (channel_id)
      WHERE m.hive_id = $1 AND c.channel_id = $2 AND m.message_id = $4
        AND m.deleted_at IS NULL AND m.hidden_at IS NULL AND c.archived_at IS NULL
        AND hive_room_can_access(c.channel_id, $3)
        AND NOT EXISTS (SELECT 1 FROM user_blocks b
          WHERE (b.blocker_id = $3 AND b.blocked_id = m.sender_user_id)
             OR (b.blocked_id = $3 AND b.blocker_id = m.sender_user_id))`,
    [hiveId, channelId, userId, messageId],
  );
  return rowCount > 0;
}

export async function readableDmReminder(db, conversationId, userId, messageId) {
  if (!isUuid(messageId) || !await eligibleDmConversation(db, conversationId, userId)) return false;
  const { rowCount } = await db.query(
    'SELECT 1 FROM dm_messages WHERE conversation_id = $1 AND message_id = $2 AND deleted_at IS NULL',
    [conversationId, messageId],
  );
  return rowCount > 0;
}

const known = 'action_id, channel_id, kind, due_at, state, source_message_id, message_text, message_format, attachment_count, last_error, mention_picks';

function dateFrom(value) {
  if (typeof value !== 'string' || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return null;
  const date = new Date(value);
  const delay = date.getTime() - Date.now();
  return delay >= 1000 && delay <= 365 * 86400000 ? date : null;
}

function route(action) {
  return async (req, res, next) => {
    const { id, channelId } = req.params;
    res.set('Cache-Control', 'private, no-store');
    try { return await action(req, res, channelId ? id : null, channelId ?? null, channelId ? null : id); }
    catch (error) {
      if (error.status) return res.status(error.status).json({ error: error.message });
      return next(error);
    }
  };
}

export const listMessageActions = route(async (req, res, hiveId, channelId, conversationId) => {
  const { rows } = await query(
    `SELECT ${known} FROM hive_message_actions WHERE user_id = $1 AND hive_id IS NOT DISTINCT FROM $2::uuid
        AND channel_id IS NOT DISTINCT FROM $3::uuid AND conversation_id IS NOT DISTINCT FROM $4::uuid AND state IN ('pending','failed') ORDER BY due_at LIMIT 100`,
    [req.userId, hiveId, channelId, conversationId],
  );
  return res.json({ actions: rows });
});

export const createMessageAction = route(async (req, res, hiveId, channelId, conversationId) => {
  const { kind, due_at: input, source_message_id: source, message_text: value = '', message_format, attachment_ids: attachments = [] } = req.body ?? {};
  const date = dateFrom(input);
  const body = typeof value === 'string' ? value.trim() : '';
  if (!Array.isArray(attachments) || attachments.length > 6 || !attachments.every(isUuid) ||
      new Set(attachments.map(id => id.toLowerCase())).size !== attachments.length ||
      (attachments.length && (kind !== 'schedule' || (conversationId && attachments.length > 1)))) {
    return res.status(400).json({ error: 'Choose supported protected attachments from this room.' });
  }
  if (!date || !['schedule','reminder'].includes(kind) ||
      (kind === 'schedule' && ((!body && !attachments.length) || tooLong(body)))) {
    return res.status(400).json({ error: 'Choose a future delivery time and provide valid message details.' });
  }
  if (!conversationId) await requireChannelAccess(hiveId, channelId, req.userId);
  const picks = hiveId && kind === 'schedule' ? mentionPicks(req.body) ?? null : null;
  const client = await getClient();
  let committed = false;
  try {
    await client.query('BEGIN');
    await client.query('SELECT user_id FROM users WHERE user_id = $1 FOR NO KEY UPDATE', [req.userId]);
    const allowed = conversationId
      ? kind === 'schedule'
        ? await eligibleDmConversation(client, conversationId, req.userId)
        : await readableDmReminder(client, conversationId, req.userId, source)
      : kind === 'schedule'
      ? await scheduledRoom(client, hiveId, channelId, req.userId)
      : await readableReminder(client, hiveId, channelId, req.userId, source);
    if (hiveId && kind === 'schedule') {
      await validateChatAssetReferences(hiveId, body, '', client);
      await validateRoomReferences(client, hiveId, req.userId, body);
    }
    if (!allowed || ((attachments.length || /:hive-sticker-/i.test(body)) && allowed.attachments_disabled)) return res.status(403).json({ error: 'This message or room is unavailable.' });
    const { rows: [item] } = await client.query(
      `INSERT INTO hive_message_actions (user_id,hive_id,channel_id,kind,due_at,source_message_id,message_text,message_format,conversation_id,dm_source_message_id,attachment_count,mention_picks)
       SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12 WHERE
         (SELECT COUNT(*) FROM hive_message_actions WHERE user_id = $1 AND state = 'pending') < 100
       RETURNING ${known}`,
      [req.userId, hiveId, channelId, kind, date, kind === 'reminder' && !conversationId ? source : null,
        kind === 'schedule' ? body || null : null, message_format === 'markdown' ? 'markdown' : 'plain',
        conversationId, kind === 'reminder' && conversationId ? source : null, attachments.length,
        picks ? JSON.stringify(picks) : null],
    );
    if (item && attachments.length) {
      const { rowCount } = await client.query(
        `UPDATE hive_private_images f SET scheduled_action_id = $1
         WHERE f.image_id = ANY($2::uuid[]) AND f.uploader_id = $4
           AND (f.channel_id = $3 OR (f.dm_conversation_id = $5 AND f.is_recording AND f.mime_type = 'audio/wav'))
           AND f.scheduled_action_id IS NULL AND f.created_at > NOW() - INTERVAL '30 minutes'
           AND NOT EXISTS (SELECT 1 FROM message_attachments a WHERE a.private_image_id = f.image_id)
           AND NOT EXISTS (SELECT 1 FROM dm_messages dm WHERE dm.recording_id = f.image_id)`,
        [item.action_id, attachments, channelId, req.userId, conversationId],
      );
      if (rowCount !== attachments.length) return res.status(409).json({ error: 'A protected attachment is unavailable. Upload it again.' });
    }
    await client.query('COMMIT');
    committed = true;
    return item ? res.status(201).json(item) : res.status(409).json({ error: 'You already have 100 pending actions.' });
  } finally {
    try { if (!committed) await client.query('ROLLBACK'); }
    finally { client.release(); }
  }
});

export const changeMessageAction = route(async (req, res, hiveId, channelId, conversationId) => {
  const { actionId } = req.params;
  if (!isUuid(actionId)) return res.status(404).json({ error: 'Action not found.' });
  const cancel = req.method === 'DELETE';
  const date = cancel ? null : dateFrom(req.body?.due_at);
  const body = req.body?.message_text;
  if (!cancel && (!date || (body !== undefined && (typeof body !== 'string' || tooLong(body.trim()))))) {
    return res.status(400).json({ error: 'Choose a future time and valid message text.' });
  }
  const picks = hiveId && !cancel ? mentionPicks(req.body) : undefined;
  if (hiveId && typeof body === 'string' && !cancel) {
    await validateChatAssetReferences(hiveId, body);
    const { rows: [previous] } = await query(
      'SELECT message_text FROM hive_message_actions WHERE action_id = $1 AND user_id = $2', [actionId, req.userId],
    );
    await validateRoomReferences({ query }, hiveId, req.userId, body.trim(), previous?.message_text ?? '');
  }
  const { rows: [item] } = await query(
    `WITH changed AS (UPDATE hive_message_actions SET
       state = CASE WHEN $5 THEN 'canceled' ELSE state END,
       due_at = COALESCE($6, due_at),
       message_text = CASE WHEN kind = 'schedule' THEN COALESCE($7, message_text) ELSE NULL END,
       mention_picks = CASE WHEN kind = 'schedule' AND $9::jsonb IS NOT NULL THEN $9::jsonb ELSE mention_picks END
       WHERE action_id = $1 AND hive_id IS NOT DISTINCT FROM $2::uuid
         AND channel_id IS NOT DISTINCT FROM $3::uuid AND user_id = $4
         AND conversation_id IS NOT DISTINCT FROM $8::uuid
         AND state = 'pending' AND ($5 OR $7::text IS DISTINCT FROM '' OR EXISTS (
           SELECT 1 FROM hive_private_images f WHERE f.scheduled_action_id = action_id))
       RETURNING ${known}), removed AS (
         DELETE FROM hive_private_images f USING changed c WHERE $5 AND f.scheduled_action_id = c.action_id
       ) SELECT * FROM changed`,
    [actionId, hiveId, channelId, req.userId, cancel, date, cancel ? null : body?.trim() ?? null, conversationId,
      picks ? JSON.stringify(picks) : null],
  );
  return item ? res.json(item) : res.status(404).json({ error: 'This pending action is no longer available.' });
});

export const getRoomMessagePrefs = route(async (req, res, hiveId, channelId) => {
  const channel = await requireChannelAccess(hiveId, channelId, req.userId);
  if (channel.archived_at) return res.status(404).json({ error: 'Room not found.' });
  const { rows: [item] } = await query(
    'SELECT mode, replies, reminders FROM hive_room_message_prefs WHERE channel_id = $1 AND user_id = $2',
    [channelId, req.userId],
  );
  return res.json(item ?? { mode: 'inherit', replies: false, reminders: true });
});

export const saveRoomMessagePrefs = route(async (req, res, hiveId, channelId) => {
  const { mode, replies, reminders } = req.body ?? {};
  if (!['inherit','all','mentions','muted'].includes(mode) || typeof replies !== 'boolean' || typeof reminders !== 'boolean') {
    return res.status(400).json({ error: 'Choose valid notification preferences.' });
  }
  const { rows: [item] } = await query(
    `INSERT INTO hive_room_message_prefs (channel_id, user_id, mode, replies, reminders)
       SELECT channel_id, $3, $4, $5, $6 FROM hive_channels
        WHERE hive_id = $1 AND channel_id = $2 AND archived_at IS NULL
          AND hive_room_can_access(channel_id, $3)
       ON CONFLICT (channel_id, user_id) DO UPDATE SET mode = $4, replies = $5, reminders = $6
       RETURNING mode, replies, reminders`, [hiveId, channelId, req.userId, mode, replies, reminders],
  );
  return item ? res.json(item) : res.status(404).json({ error: 'Room not found.' });
});


export const threadMessagePrefs = route(async (req, res, hiveId, channelId) => {
  const { messageId } = req.params;
  const mode = req.body?.mode;
  if (req.method === 'PUT' && !['followed', 'muted', 'default'].includes(mode)) {
    return res.status(400).json({ error: 'Choose a thread notification preference.' });
  }
  if (!await readableReminder({ query }, hiveId, channelId, req.userId, messageId)) {
    return res.status(404).json({ error: 'Thread not found.' });
  }
  res.set('Cache-Control', 'private, no-store');
  if (req.method === 'GET') {
    const { rows: [item] } = await query(
      'SELECT mode FROM hive_thread_message_prefs WHERE message_id = $1 AND user_id = $2',
      [messageId, req.userId],
    );
    return res.json(item ?? { mode: 'default' });
  }
  if (mode === 'default') {
    await query('DELETE FROM hive_thread_message_prefs WHERE message_id = $1 AND user_id = $2', [messageId, req.userId]);
  } else {
    await query(
      `INSERT INTO hive_thread_message_prefs (message_id, user_id, mode) VALUES ($1,$2,$3)
       ON CONFLICT (message_id, user_id) DO UPDATE SET mode = EXCLUDED.mode`,
      [messageId, req.userId, mode],
    );
  }
  return res.json({ mode });
});
