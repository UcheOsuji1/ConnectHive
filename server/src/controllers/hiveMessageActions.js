import { getClient, query } from '../db/index.js';
import { isUuid } from '../lib/isUuid.js';
import { requireChannelAccess } from '../lib/hiveChannels.js';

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

const known = 'action_id, channel_id, kind, due_at, state, source_message_id, message_text, message_format, last_error';

function dateFrom(value) {
  if (typeof value !== 'string' || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return null;
  const date = new Date(value);
  const delay = date.getTime() - Date.now();
  return delay >= 1000 && delay <= 365 * 86400000 ? date : null;
}

function route(action) {
  return async (req, res, next) => {
    const { id: hiveId, channelId } = req.params;
    res.set('Cache-Control', 'private, no-store');
    try { return await action(req, res, hiveId, channelId); }
    catch (error) {
      if (error.status) return res.status(error.status).json({ error: error.message });
      return next(error);
    }
  };
}

export const listMessageActions = route(async (req, res, hiveId, channelId) => {
  const { rows } = await query(
    `SELECT ${known} FROM hive_message_actions WHERE user_id = $1 AND hive_id = $2
        AND channel_id = $3 AND state IN ('pending','failed') ORDER BY due_at LIMIT 100`,
    [req.userId, hiveId, channelId],
  );
  return res.json({ actions: rows });
});

export const createMessageAction = route(async (req, res, hiveId, channelId) => {
  const { kind, due_at: input, source_message_id: source, message_text: value = '', message_format } = req.body ?? {};
  const date = dateFrom(input);
  const body = typeof value === 'string' ? value.trim() : '';
  if (!date || !['schedule','reminder'].includes(kind) || (kind === 'schedule' && (!body || body.length > 2000))) {
    return res.status(400).json({ error: 'Choose a future delivery time and provide valid message details.' });
  }
  await requireChannelAccess(hiveId, channelId, req.userId);
  const client = await getClient();
  try {
    await client.query('BEGIN');
    await client.query('SELECT user_id FROM users WHERE user_id = $1 FOR UPDATE', [req.userId]);
    const allowed = kind === 'schedule'
      ? await scheduledRoom(client, hiveId, channelId, req.userId)
      : await readableReminder(client, hiveId, channelId, req.userId, source);
    if (!allowed) return res.status(403).json({ error: 'This message or room is unavailable.' });
    const { rows: [item] } = await client.query(
      `INSERT INTO hive_message_actions (user_id,hive_id,channel_id,kind,due_at,source_message_id,message_text,message_format)
       SELECT $1,$2,$3,$4,$5,$6,$7,$8 WHERE
         (SELECT COUNT(*) FROM hive_message_actions WHERE user_id = $1 AND state = 'pending') < 100
       RETURNING ${known}`,
      [req.userId, hiveId, channelId, kind, date, kind === 'reminder' ? source : null,
        kind === 'schedule' ? body : null, message_format === 'markdown' ? 'markdown' : 'plain'],
    );
    await client.query('COMMIT');
    return item ? res.status(201).json(item) : res.status(409).json({ error: 'You already have 100 pending actions.' });
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
});

export const changeMessageAction = route(async (req, res, hiveId, channelId) => {
  const { actionId } = req.params;
  if (!isUuid(actionId)) return res.status(404).json({ error: 'Action not found.' });
  const cancel = req.method === 'DELETE';
  const date = cancel ? null : dateFrom(req.body?.due_at);
  const body = req.body?.message_text;
  if (!cancel && (!date || (body !== undefined && (typeof body !== 'string' || !body.trim() || body.trim().length > 2000)))) {
    return res.status(400).json({ error: 'Choose a future time and valid message text.' });
  }
  const { rows: [item] } = await query(
    `UPDATE hive_message_actions SET
       state = CASE WHEN $5 THEN 'canceled' ELSE state END,
       due_at = COALESCE($6, due_at),
       message_text = CASE WHEN kind = 'schedule' THEN COALESCE($7, message_text) ELSE NULL END
       WHERE action_id = $1 AND hive_id = $2 AND channel_id = $3 AND user_id = $4
         AND state = 'pending' RETURNING ${known}`,
    [actionId, hiveId, channelId, req.userId, cancel, date, cancel ? null : body?.trim() ?? null],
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
