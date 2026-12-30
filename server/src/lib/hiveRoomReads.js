// Update 4A.2 — durable per-user, per-room read state.
//
// message_id is a random UUID, not time-ordered, so every comparison here
// uses the same (sent_at, message_id) tuple order the rest of the codebase
// already uses for deterministic pagination (see messagesController.js's
// `ORDER BY sent_at DESC, message_id DESC`). hive_room_read_boundary()
// (schema.sql) supplies the fallback boundary for a (user, channel) pair
// that has never written an explicit row — "when access began", not
// "the dawn of the room".
import { query } from '../db/index.js';
import { requireChannelAccess } from './hiveChannels.js';
import { emitToUser } from '../realtime/socket.js';
import { isUuid } from './isUuid.js';

const ZERO_UUID = '00000000-0000-0000-0000-000000000000';

// Rate limiting (20 read-state writes per 10 s per user, in-memory) — looser
// than messagesController's 8/10s message-send cap since scroll-driven
// advance calls are far more frequent than sends, but still bounded so rapid
// scrolling can't hammer the DB with a write per message.
const _rateMap = new Map();
function _checkRate(userId) {
  const now = Date.now();
  const times = (_rateMap.get(userId) ?? []).filter(t => now - t < 10_000);
  if (times.length >= 20) return false;
  times.push(now);
  _rateMap.set(userId, times);
  return true;
}

class RateLimitError extends Error {
  constructor() { super('Slow down — too many read-state updates.'); this.status = 429; }
}

async function _verifyMessageInChannel(channelId, messageId) {
  const { rows: [row] } = await query(
    `SELECT sent_at::text AS sent_at FROM messages WHERE message_id = $1 AND channel_id = $2 AND deleted_at IS NULL`,
    [messageId, channelId],
  );
  if (!row) { const err = new Error('Message not found in this room.'); err.status = 404; throw err; }
  return row;
}

export async function getReadState(hiveId, channelId, userId) {
  await requireChannelAccess(hiveId, channelId, userId);
  const { rows: [row] } = await query(
    `SELECT last_read_sent_at, last_read_message_id, unread_anchor_sent_at,
            unread_anchor_message_id, manually_marked_unread
       FROM hive_room_reads WHERE channel_id = $1 AND user_id = $2`,
    [channelId, userId],
  );
  if (row) return row;
  const { rows: [boundary] } = await query(
    `SELECT sent_at AS last_read_sent_at, message_id AS last_read_message_id
       FROM hive_room_read_boundary($1, $2)`,
    [channelId, userId],
  );
  return {
    last_read_sent_at: boundary?.last_read_sent_at ?? null,
    last_read_message_id: boundary?.last_read_message_id ?? null,
    unread_anchor_sent_at: null,
    unread_anchor_message_id: null,
    manually_marked_unread: false,
  };
}

// Batched, N+1-safe unread counts for every given channel. Callers must pass
// only channels the viewer already has access to (e.g. from their own
// channel-list query); this re-checks access anyway as a defense-in-depth
// backstop against a caller forgetting to filter.
export async function getUnreadCounts(hiveId, channelIds, userId) {
  if (!channelIds.length) return {};
  const { rows } = await query(
    `SELECT c.channel_id,
            COUNT(m.message_id) AS unread_count
       FROM hive_channels c
       CROSS JOIN LATERAL hive_room_read_boundary(c.channel_id, $3) fallback
       LEFT JOIN hive_room_reads r ON r.channel_id = c.channel_id AND r.user_id = $3
       LEFT JOIN messages m ON m.channel_id = c.channel_id
            AND m.deleted_at IS NULL
            AND m.sender_user_id IS DISTINCT FROM $3
            AND (m.sent_at, m.message_id) > (
              COALESCE(CASE WHEN r.user_id IS NULL THEN fallback.sent_at ELSE r.last_read_sent_at END, '-infinity'::timestamptz),
              COALESCE(CASE WHEN r.user_id IS NULL THEN fallback.message_id ELSE r.last_read_message_id END, $4::uuid)
            )
      WHERE c.hive_id = $1 AND c.channel_id = ANY($2::uuid[]) AND hive_room_can_access(c.channel_id, $3)
      GROUP BY c.channel_id`,
    [hiveId, channelIds, userId, ZERO_UUID],
  );
  const out = {};
  for (const r of rows) out[r.channel_id] = Number(r.unread_count);
  return out;
}

// Hive-wide total for the Chat badge: the sum of the per-room counts, so the
// badge can never disagree with the Rooms sidebar. Archived rooms aren't listed
// there, so they don't count here either; ended private chats still are.
export async function getHiveUnreadTotal(hiveId, userId) {
  const { rows } = await query(
    `SELECT channel_id FROM hive_channels WHERE hive_id = $1 AND (archived_at IS NULL OR kind = 'pair')`,
    [hiveId],
  );
  const counts = await getUnreadCounts(hiveId, rows.map(r => r.channel_id), userId);
  return Object.values(counts).reduce((sum, n) => sum + n, 0);
}

// Advances the read boundary to (messageId, sentAt) — the normal "messages
// actually reached" path. Monotonic: a boundary at or behind the stored one
// is a silent no-op (protects against a stale request landing after a newer
// one). A manual unread marker remains until the client explicitly resumes reading.
export async function advanceRead(hiveId, channelId, userId, { messageId, resume = false } = {}) {
  await requireChannelAccess(hiveId, channelId, userId);
  if (!_checkRate(userId)) throw new RateLimitError();
  if (!isUuid(messageId)) { const err = new Error('Invalid message id.'); err.status = 400; throw err; }
  const msg = await _verifyMessageInChannel(channelId, messageId);

  const { rows: [row] } = await query(
    `INSERT INTO hive_room_reads (user_id, channel_id, last_read_sent_at, last_read_message_id, manually_marked_unread, updated_at)
     VALUES ($2, $1, $3, $4, FALSE, clock_timestamp())
     ON CONFLICT (user_id, channel_id) DO UPDATE SET
       last_read_sent_at = EXCLUDED.last_read_sent_at,
       last_read_message_id = EXCLUDED.last_read_message_id,
       manually_marked_unread = FALSE,
       updated_at = clock_timestamp()
     WHERE
       (NOT hive_room_reads.manually_marked_unread OR $5::boolean)
       AND ($3::timestamptz, $4::uuid) > (COALESCE(hive_room_reads.last_read_sent_at, '-infinity'::timestamptz), COALESCE(hive_room_reads.last_read_message_id, $6::uuid))
     RETURNING last_read_sent_at, last_read_message_id, unread_anchor_sent_at, unread_anchor_message_id, manually_marked_unread`,
    [channelId, userId, msg.sent_at, messageId, resume, ZERO_UUID],
  );

  const state = row ?? await getReadState(hiveId, channelId, userId);
  // This user's own other devices only — read state is per-viewer and never
  // changes anyone else's unread count, so there is no reason for any other
  // Hive member's socket to hear about it.
  if (row) emitToUser(userId, 'room_read_state_changed', { hive_id: hiveId, channel_id: channelId, user_id: userId });
  return state;
}

export async function markRoomRead(hiveId, channelId, userId) {
  await requireChannelAccess(hiveId, channelId, userId);
  const { rows: [latest] } = await query(
    `SELECT message_id, sent_at FROM messages
       WHERE channel_id = $1 AND deleted_at IS NULL
       ORDER BY sent_at DESC, message_id DESC LIMIT 1`,
    [channelId],
  );
  if (!latest) return getReadState(hiveId, channelId, userId);
  return advanceRead(hiveId, channelId, userId, { messageId: latest.message_id, resume: true });
}

async function _markUnreadAt(hiveId, channelId, userId, boundaryMsg, anchorMsg) {
  await requireChannelAccess(hiveId, channelId, userId);
  if (!_checkRate(userId)) throw new RateLimitError();
  const { rows: [row] } = await query(
    `INSERT INTO hive_room_reads (user_id, channel_id, last_read_sent_at, last_read_message_id,
                                   unread_anchor_sent_at, unread_anchor_message_id, manually_marked_unread, updated_at)
     VALUES ($2, $1, $3, $4, $5, $6, TRUE, clock_timestamp())
     ON CONFLICT (user_id, channel_id) DO UPDATE SET
       last_read_sent_at = EXCLUDED.last_read_sent_at,
       last_read_message_id = EXCLUDED.last_read_message_id,
       unread_anchor_sent_at = EXCLUDED.unread_anchor_sent_at,
       unread_anchor_message_id = EXCLUDED.unread_anchor_message_id,
       manually_marked_unread = TRUE,
       updated_at = clock_timestamp()
     RETURNING last_read_sent_at, last_read_message_id, unread_anchor_sent_at, unread_anchor_message_id, manually_marked_unread`,
    [channelId, userId, boundaryMsg?.sent_at ?? null, boundaryMsg?.message_id ?? null, anchorMsg.sent_at, anchorMsg.message_id],
  );
  emitToUser(userId, 'room_read_state_changed', { hive_id: hiveId, channel_id: channelId, user_id: userId });
  return row;
}

// "Mark unread from here" — the selected message and everything after it
// becomes unread; the message immediately before it becomes the new
// last-read boundary.
export async function markUnreadFromMessage(hiveId, channelId, userId, messageId) {
  await requireChannelAccess(hiveId, channelId, userId);
  if (!isUuid(messageId)) { const err = new Error('Invalid message id.'); err.status = 400; throw err; }
  const target = await _verifyMessageInChannel(channelId, messageId);
  const { rows: [prior] } = await query(
    `SELECT message_id, sent_at::text AS sent_at FROM messages
       WHERE channel_id = $1 AND deleted_at IS NULL
         AND (sent_at, message_id) < ($2, $3)
       ORDER BY sent_at DESC, message_id DESC LIMIT 1`,
    [channelId, target.sent_at, messageId],
  );
  return _markUnreadAt(hiveId, channelId, userId, prior ?? null, { sent_at: target.sent_at, message_id: messageId });
}

// Room-level "Mark as unread" — a clearly-defined, predictable boundary: only
// the room's latest message from someone else is marked unread. Your own
// messages never count as unread, so anchoring on one would leave no badge.
export async function markRoomUnread(hiveId, channelId, userId) {
  await requireChannelAccess(hiveId, channelId, userId);
  const { rows: [latest] } = await query(
    `SELECT message_id, sent_at FROM messages
       WHERE channel_id = $1 AND deleted_at IS NULL AND sender_user_id IS DISTINCT FROM $2
       ORDER BY sent_at DESC, message_id DESC LIMIT 1`,
    [channelId, userId],
  );
  if (!latest) return getReadState(hiveId, channelId, userId);
  return markUnreadFromMessage(hiveId, channelId, userId, latest.message_id);
}

// First unread message after the stored boundary, for "jump to first
// unread" navigation. Excludes the viewer's own messages and deleted
// messages, same as the count query.
export async function getFirstUnread(hiveId, channelId, userId) {
  await requireChannelAccess(hiveId, channelId, userId);
  const { rows: [row] } = await query(
    `SELECT m.message_id, m.sent_at
       FROM messages m
       CROSS JOIN LATERAL hive_room_read_boundary($1, $2) fallback
       LEFT JOIN hive_room_reads r ON r.channel_id = $1 AND r.user_id = $2
      WHERE m.channel_id = $1 AND m.deleted_at IS NULL AND m.sender_user_id IS DISTINCT FROM $2
        AND (m.sent_at, m.message_id) > (
          COALESCE(CASE WHEN r.user_id IS NULL THEN fallback.sent_at ELSE r.last_read_sent_at END, '-infinity'::timestamptz),
          COALESCE(CASE WHEN r.user_id IS NULL THEN fallback.message_id ELSE r.last_read_message_id END, $3::uuid)
        )
      ORDER BY m.sent_at ASC, m.message_id ASC
      LIMIT 1`,
    [channelId, userId, ZERO_UUID],
  );
  return row ?? null;
}
