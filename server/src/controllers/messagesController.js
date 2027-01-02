import { validateChatAssetReferences } from './hiveChatAssetsController.js';
import { firstMessageLink, lookupLinkPreview } from '../lib/chatLinkPreview.js';
import crypto from 'crypto';
import { getClient, query } from '../db/index.js';
import { getMembership, requireMembership, requireCanPost } from '../lib/hiveMembership.js';
import { getDefaultChannelId, requireChannelAccess, canPostInChannel } from '../lib/hiveChannels.js';
import { getHiveUnreadTotal } from '../lib/hiveRoomReads.js';
import { isEndedMentorshipChannel } from './mentorshipController.js';
import { isBlockedEitherWay, isPairChannelBlocked } from '../lib/blocks.js';
import { getIO, emitAuthorizedChannelEvent, emitAuthorizedHiveEvent } from '../realtime/socket.js';
import { createNotification, DEFAULTS as NOTIF_DEFAULTS } from './notificationsController.js';
import { PLAN_SELECT, shapePlan } from './eventsController.js';
import { shapePolls } from './pollsController.js';
import { shapeSuggestions } from './planSuggestionsController.js';
import { shapeTimePolls } from './findTimeController.js';
import { isUuid } from '../lib/isUuid.js';
import { sqlChatText } from '../lib/messageExcerpt.js';
import {
  GROUP_MENTIONS_SQL, authorizeGroupMentions, checkMessageLength, claimMentionAlerts, deliverMentionAlerts,
  insertGroupMentionRows, parseGroupRequests, seedLegacyMentionAlerts, resolveMentionCandidates, takeGroupMentionUses, validateRoomReferences,
  RESERVED_LABELS, typedLength, MAX_STORED_LENGTH, labelAppears,
} from '../lib/chatMentions.js';
import { visibleOnlineUserIds } from '../realtime/socket.js';

// ── Rate limiting (8 messages per 10 s per user, in-memory) ──────────────────
const _rateMap = new Map();

function _checkRate(userId) {
  const now = Date.now();
  const times = (_rateMap.get(userId) ?? []).filter(t => now - t < 10_000);
  if (times.length >= 8) return false;
  times.push(now);
  _rateMap.set(userId, times);
  return true;
}
// Integration checks send many messages quickly; only the isolated test
// database may clear the in-memory limiter.
export function resetMessageRateForChecks() {
  if (process.env.P71B_ISOLATED === '1') _rateMap.clear();
}

// ── Attachment URL validation ─────────────────────────────────────────────────
const ALLOWED_RESOURCE_TYPES = new Set(['image', 'video', 'raw']);
const MAX_ATTACHMENT_BYTES   = 25 * 1024 * 1024; // 25 MB
const MAX_ATTACHMENTS        = 6;

function _validateAttachment(att) {
  if (!ALLOWED_RESOURCE_TYPES.has(att.resource_type)) {
    return `Invalid resource_type "${att.resource_type}".`;
  }
  if (att.bytes != null && Number(att.bytes) > MAX_ATTACHMENT_BYTES) {
    return 'Each attachment must be 25 MB or less.';
  }
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  try {
    const u = new URL(att.url);
    if (u.protocol !== 'https:')                         throw new Error();
    if (u.hostname !== 'res.cloudinary.com')             throw new Error();
    if (!u.pathname.startsWith(`/${cloudName}/`))        throw new Error();
  } catch {
    return 'Invalid attachment URL — must be hosted on your Cloudinary account.';
  }
  return null; // OK
}

// ── Enriched message query ────────────────────────────────────────────────────
// Runs the full enrichment join for any WHERE/ORDER/LIMIT clause you append.
// Attaches the plan and poll a message carries. viewerId decides viewer_rsvp
// and my_votes, so this is computed per reader — never broadcast from one.
async function _attachPlansAndPolls(rows, viewerId) {
  const planIds       = [...new Set(rows.map(r => r.plan_post_id).filter(Boolean))];
  const pollIds       = [...new Set(rows.map(r => r.poll_id).filter(Boolean))];
  const suggestionIds = [...new Set(rows.map(r => r.suggestion_id).filter(Boolean))];
  const timePollIds   = [...new Set(rows.map(r => r.time_poll_id).filter(Boolean))];
  if (!planIds.length && !pollIds.length && !suggestionIds.length && !timePollIds.length) return rows;

  const [plans, polls, suggestions, timePolls] = await Promise.all([
    planIds.length
      ? query(`${PLAN_SELECT} WHERE p.post_id = ANY($2)`, [viewerId, planIds])
          .then(({ rows: pr }) => Object.fromEntries(pr.map(r => [r.post_id, shapePlan(r)])))
      : {},
    pollIds.length ? shapePolls(pollIds, viewerId) : {},
    suggestionIds.length ? shapeSuggestions(suggestionIds, viewerId) : {},
    timePollIds.length ? shapeTimePolls(timePollIds, viewerId) : {},
  ]);

  return rows.map(r => ({
    ...r,
    // A plan deleted after the message was posted leaves plan_post_id NULL via
    // ON DELETE SET NULL; a row that still points at a missing plan is shown as
    // removed rather than silently dropped.
    plan: r.plan_post_id ? (plans[r.plan_post_id] ?? null) : null,
    plan_removed: Boolean(r.plan_post_id && !plans[r.plan_post_id]),
    poll: r.poll_id ? (polls[r.poll_id] ?? null) : null,
    suggestion: r.suggestion_id ? (suggestions[r.suggestion_id] ?? null) : null,
    time_poll: r.time_poll_id ? (timePolls[r.time_poll_id] ?? null) : null,
  }));
}

// One enriched message, for callers that insert a message outside createMessage
// (the poll flow) and still need to broadcast and return the real shape.
export async function getEnrichedMessage(messageId, viewerId) {
  const [msg] = await _runEnriched(`WHERE m.message_id = $1`, [messageId], viewerId);
  return msg ?? null;
}

// Strips everything that belongs to one reader, for socket broadcasts.
export function depersonalise(msg) {
  if (!msg) return msg;
  const out = { ...msg };
  if (out.plan) out.plan = { ...out.plan, viewer_rsvp: null };
  if (out.poll) out.poll = { ...out.poll, my_votes: [] };
  if (out.suggestion) out.suggestion = { ...out.suggestion, my_vote: null };
  if (out.time_poll) {
    out.time_poll = { ...out.time_poll, slots: out.time_poll.slots.map(s => ({ ...s, viewer_answer: null })) };
  }
  // Whether a group mention includes the reader is per reader; a broadcast
  // built for the sender must not carry the sender's answer.
  if (out.group_mentions) out.group_mentions = out.group_mentions.map(g => ({ ...g, includes_me: null }));
  return out;
}

async function _runEnriched(extraSQL, params, viewerId = null) {
  const viewerParam = `$${params.length + 1}`;
  const { rows } = await query(
    `SELECT
       m.message_id,
       m.hive_id,
       m.channel_id,
       m.sender_user_id,
       CASE WHEN m.deleted_at IS NOT NULL OR m.hidden_at IS NOT NULL THEN NULL ELSE m.message_text END AS message_text,
       m.message_format,
       m.sent_at,
       m.edited_at,
       m.pinned_at,
       m.plan_post_id,
       m.poll_id,
       m.suggestion_id,
       m.time_poll_id,
       (m.deleted_at IS NOT NULL)        AS is_deleted,
       m.hidden_reason,
       p.full_name                        AS sender_name,
       p.profile_photo_url                AS sender_photo,
       (su.account_status = 'deleted')    AS sender_account_deleted,
       COALESCE(hm.role, 'member')        AS sender_role,
       m.reply_to_message_id,
       -- Second layer against a cross-channel reply (Prompt 65 Part 0 #1):
       -- even if one somehow existed, the list query itself never exposes
       -- the target's text or sender once channels don't match — a pair
       -- chat's content can never surface via someone replying to it from
       -- a room they're actually in.
       CASE WHEN rm.channel_id IS DISTINCT FROM m.channel_id THEN NULL ELSE rp.full_name END AS reply_sender_name,
       CASE
         WHEN m.reply_to_message_id IS NULL THEN NULL
         WHEN rm.channel_id IS DISTINCT FROM m.channel_id THEN NULL
         WHEN rm.deleted_at IS NOT NULL      THEN '[deleted]'
         WHEN rm.hidden_at IS NOT NULL       THEN '[hidden]'
         ELSE LEFT(${sqlChatText('rm.message_text')}, 90)
       END                                AS reply_snippet,
       COALESCE(mn.mentions, '[]'::json)   AS mentions,
       COALESCE(gm.group_mentions, '[]'::json) AS group_mentions,
       COALESCE(rxn.reactions, '[]'::json) AS reactions,
       CASE WHEN m.deleted_at IS NOT NULL OR m.hidden_at IS NOT NULL
            THEN '[]'::json
            ELSE COALESCE(att.attachments, '[]'::json)
       END AS attachments
     FROM messages m
     LEFT JOIN profiles      p  ON p.user_id    = m.sender_user_id
     LEFT JOIN users         su ON su.user_id   = m.sender_user_id
     LEFT JOIN hive_members  hm ON hm.hive_id   = m.hive_id
                                AND hm.user_id   = m.sender_user_id
                                AND hm.membership_status = 'active'
     LEFT JOIN messages      rm ON rm.message_id = m.reply_to_message_id
     LEFT JOIN profiles      rp ON rp.user_id    = rm.sender_user_id
     LEFT JOIN LATERAL (
       SELECT json_agg(
         json_build_object('emoji', r.emoji, 'count', r.cnt, 'user_ids', r.uids)
         ORDER BY r.first_at
       ) AS reactions
       FROM (
         SELECT emoji,
                COUNT(*)::int                          AS cnt,
                json_agg(user_id ORDER BY reacted_at)  AS uids,
                MIN(reacted_at)                         AS first_at
         FROM message_reactions
         WHERE message_id = m.message_id
         GROUP BY emoji
       ) r
     ) rxn ON true
     LEFT JOIN LATERAL (
       SELECT json_agg(
         json_build_object(
           'attachment_id', a.attachment_id,
           'url',           a.url,
           'resource_type', a.resource_type,
           'file_name',     a.file_name,
           'mime_type',     a.mime_type,
           'bytes',         a.bytes,
           'width',         a.width,
           'height',        a.height
         ) ORDER BY a.position
       ) AS attachments
       FROM message_attachments a
       WHERE a.message_id = m.message_id
     ) att ON true
     LEFT JOIN LATERAL (
       SELECT json_agg(
         json_build_object('user_id', mm.user_id, 'full_name', mpr.full_name)
       ) AS mentions
       FROM message_mentions mm
       LEFT JOIN profiles mpr ON mpr.user_id = mm.user_id
       WHERE mm.message_id = m.message_id
     ) mn ON true
     ${GROUP_MENTIONS_SQL.replaceAll('$VIEWER', viewerParam)}
     ${extraSQL}`,
    [...params, viewerId],
  );
  return _attachPlansAndPolls(rows.map(_shape), viewerId);
}

function _shape(row) {
  return {
    message_id:     row.message_id,
    hive_id:        row.hive_id,
    channel_id:     row.channel_id ?? null,
    sender_user_id: row.sender_user_id,
    message_text:   row.message_text ?? null,
    message_format: row.message_format,
    sent_at:        row.sent_at,
    edited_at:      row.edited_at ?? null,
    is_deleted:     Boolean(row.is_deleted),
    hidden:         row.hidden_reason ?? null, // 'auto' | 'removed' | null
    pinned_at:      row.pinned_at ?? null,
    // Kept on the shaped row so _attachPlansAndPolls can resolve them; the
    // attach step replaces them with the enriched `plan` / `poll` objects.
    plan_post_id:   row.plan_post_id ?? null,
    poll_id:        row.poll_id ?? null,
    suggestion_id:  row.suggestion_id ?? null,
    time_poll_id:   row.time_poll_id ?? null,
    sender: {
      user_id:           row.sender_user_id,
      full_name:         row.sender_name ?? null,
      profile_photo_url: row.sender_photo ?? null,
      role:              row.sender_role,
      is_deleted:        Boolean(row.sender_account_deleted),
    },
    reply_to: row.reply_to_message_id
      ? {
          message_id:  row.reply_to_message_id,
          sender_name: row.reply_sender_name ?? 'Unknown',
          snippet:     row.reply_snippet ?? '',
        }
      : null,
    mentions:    Array.isArray(row.mentions)    ? row.mentions    : [],
    group_mentions: Array.isArray(row.group_mentions) ? row.group_mentions : [],
    reactions:   Array.isArray(row.reactions)   ? row.reactions   : [],
    attachments: Array.isArray(row.attachments) ? row.attachments : [],
  };
}

// ── Channel resolver ─────────────────────────────────────────────────────────
// No requestedId falls back to the hive's default (always a room, always
// safe). A requestedId must be real, unarchived, AND accessible to this
// viewer — an invalid, archived or inaccessible id is a hard 404, never a
// silent swap to a different channel's messages. Returns kind too, since
// callers need it to decide whether a broadcast may go hive-wide.
async function _resolveChannel(hiveId, requestedId, userId) {
  if (requestedId) {
    const ch = await requireChannelAccess(hiveId, requestedId, userId);
    if (ch.archived_at) { const err = new Error('Room not found.'); err.status = 404; throw err; }
    return ch;
  }
  const channel_id = await getDefaultChannelId(hiveId);
  return requireChannelAccess(hiveId, channel_id, userId);
}

// ── Chat activity fan-out (Prompt 70 Part B #3) ───────────────────────────────
// Runs after the HTTP response (via setImmediate from the caller) so a busy
// Hive never slows down sending. One fetchSockets call and, for a room, one
// batched prefs read cover the whole recipient set — not one each per
// recipient — per the fan-out's own query-count budget.
const PAIR_LABELS = { coffee_chat: 'coffee', mentorship: 'mentorship', ride: 'ride' };

async function notifyChatActivity({ hiveId, channelId, channelKind, senderId, senderName, mentionedIds, replyId = null }) {
  try {
    // Who has this room open right now? Skip them entirely.
    const viewing = new Set();
    try {
      const sockets = await getIO().in(`hive:${hiveId}:ch:${channelId}`).fetchSockets();
      for (const s of sockets) if (s.data?.userId) viewing.add(s.data.userId);
    } catch { /* no socket in tests */ }

    if (channelKind === 'pair') {
      const { rows: members } = await query(
        `SELECT cm.user_id, p.mode, u.message_notifications, hp.all_messages FROM hive_channel_members cm
           JOIN users u ON u.user_id = cm.user_id
           LEFT JOIN hive_notification_prefs hp ON hp.hive_id = $2 AND hp.user_id = cm.user_id
           LEFT JOIN hive_room_message_prefs p ON p.channel_id = cm.channel_id AND p.user_id = cm.user_id
           WHERE cm.channel_id = $1 AND hive_room_can_access(cm.channel_id, cm.user_id)
             AND NOT EXISTS (SELECT 1 FROM hive_thread_message_prefs f
               WHERE f.message_id = $3 AND f.user_id = cm.user_id AND f.mode = 'muted')`, [channelId, hiveId, replyId],
      );
      const isOneToOne = members.length === 2; // sender + exactly one other
      const recipients = members.filter(row => row.message_notifications === 'all' && row.all_messages !== false && !['muted', 'mentions'].includes(row.mode))
        .map(r => r.user_id)
        .filter(id => id !== senderId && !viewing.has(id) && !mentionedIds.has(id));
      if (!recipients.length) return;

      const { rows: [hiveRow] } = await query(`SELECT hive_name FROM hives WHERE hive_id = $1`, [hiveId]);
      const hiveName = hiveRow?.hive_name ?? 'your Hive';
      const link = `/hive/${hiveId}/chat/${channelId}`;

      if (isOneToOne) {
        await Promise.all(recipients.map(userId => createNotification({
          userId, type: 'pair_activity', category: 'system',
          title: `${senderName} sent you a message`, body: hiveName,
          hiveId, actorUserId: senderId, link,
          groupKey: `pair:${channelId}`,
        })));
        return;
      }

      const { rows: [chRow] } = await query(`SELECT created_for FROM hive_channels WHERE channel_id = $1`, [channelId]);
      const label = PAIR_LABELS[chRow?.created_for] ?? 'private';
      await Promise.all(recipients.map(userId => createNotification({
        userId, type: 'pair_activity', category: 'system',
        title: `${senderName} sent you a message`, body: hiveName, // overwritten by buildGrouped below
        hiveId, actorUserId: senderId, link,
        groupKey: `pair:${channelId}`,
        buildGrouped: (n) => ({ title: `${n} new messages in your ${label} chat`, body: hiveName }),
      })));
      return;
    }

    // Room — one shared read each for membership and prefs, not per recipient.
    const { rows: members } = await query(
      `SELECT m.user_id, p.mode FROM hive_members m
        JOIN users u ON u.user_id = m.user_id AND u.message_notifications = 'all'
        LEFT JOIN hive_room_message_prefs p ON p.user_id = m.user_id AND p.channel_id = $3
        WHERE m.hive_id = $1 AND m.membership_status = 'active' AND m.user_id != $2
          AND hive_room_can_access($3, m.user_id)
          AND NOT EXISTS (SELECT 1 FROM hive_thread_message_prefs f
            WHERE f.message_id = $4 AND f.user_id = m.user_id AND f.mode = 'muted')`,
      [hiveId, senderId, channelId, replyId],
    );
    const recipients = members.filter(row => !['muted', 'mentions'].includes(row.mode)).map(r => r.user_id).filter(id => !viewing.has(id) && !mentionedIds.has(id));
    if (!recipients.length) return;

    const { rows: prefRows } = await query(
      `SELECT user_id, all_messages FROM hive_notification_prefs WHERE hive_id = $1 AND user_id = ANY($2)`,
      [hiveId, recipients],
    );
    const prefMap = new Map(prefRows.map(r => [r.user_id, r.all_messages]));
    const allowed = recipients.filter(id => {
      const v = prefMap.get(id);
      return v === null || v === undefined ? NOTIF_DEFAULTS.all_messages : v;
    });
    if (!allowed.length) return;

    const [{ rows: [hiveRow] }, { rows: [chRow] }] = await Promise.all([
      query(`SELECT hive_name FROM hives WHERE hive_id = $1`, [hiveId]),
      query(`SELECT CASE WHEN is_default AND lower(name) = 'general' THEN 'General' ELSE name END AS name FROM hive_channels WHERE channel_id = $1`, [channelId]),
    ]);
    const hiveName = hiveRow?.hive_name ?? 'your Hive';
    const roomName = chRow?.name ?? 'chat';
    const link = `/hive/${hiveId}/chat/${channelId}`;

    await Promise.all(allowed.map(userId => createNotification({
      userId, type: 'room_activity', category: 'all_messages',
      title: `1 new message in ${roomName} · ${hiveName}`, body: `Latest from ${senderName}`,
      hiveId, actorUserId: senderId, link,
      groupKey: `chat:${channelId}`,
      skipPrefsCheck: true, // already filtered against DEFAULTS.all_messages above
      buildGrouped: (n) => ({
        title: `${n} new message${n === 1 ? '' : 's'} in ${roomName} · ${hiveName}`,
        body: `Latest from ${senderName}`,
      }),
    })));
  } catch (err) {
    console.error('[messages/notifyChatActivity]', err);
  }
}

// ── Controllers ───────────────────────────────────────────────────────────────

export const listMessages = async (req, res) => {
  try {
    const hiveId = req.params.id;
    await requireMembership(hiveId, req.userId);

    const before    = req.query.before ? new Date(req.query.before).toISOString() : new Date().toISOString();
    const limit     = Math.min(Math.max(parseInt(req.query.limit ?? '50', 10), 1), 100);
    const { channel_id: channelId } = await _resolveChannel(hiveId, req.query.channel_id, req.userId);
    const target = req.query.around;
    const thread = req.query.thread;
    if (thread !== undefined && (!isUuid(thread) || target !== undefined)) {
      return res.status(400).json({ error: 'Invalid thread link.' });
    }
    if (thread && !(await query(
      'SELECT 1 FROM messages WHERE hive_id = $1 AND channel_id = $2 AND message_id = $3',
      [hiveId, channelId, thread],
    )).rowCount) return res.status(404).json({ error: 'Thread not found in this room.' });
    if (target !== undefined && !isUuid(target)) return res.status(400).json({ error: 'Invalid message link.' });
    const anchor = target && (await query(
      'SELECT sent_at::text AS sent_at FROM messages WHERE hive_id = $1 AND channel_id = $2 AND message_id = $3',
      [hiveId, channelId, target],
    )).rows[0];
    if (target && !anchor) return res.status(404).json({ error: 'Message not found in this room.' });

    const msgs = await _runEnriched(
      `WHERE m.hive_id    = $1
         AND m.channel_id = $2
         AND ${anchor ? '(m.sent_at, m.message_id) <= ($3, $5::uuid)' : 'm.sent_at < $3'}
         ${thread ? 'AND m.reply_to_message_id = $5::uuid' : ''}
       ORDER BY m.sent_at DESC, m.message_id DESC LIMIT $4`,
      [hiveId, channelId, anchor?.sent_at ?? before, limit + 1, ...(target || thread ? [target ?? thread] : [])],
      req.userId,
    );

    const has_more = msgs.length > limit;
    res.json({ messages: msgs.slice(0, limit).reverse(), has_more });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[messages/list]', err);
    res.status(500).json({ error: 'Failed to load messages.' });
  }
};

const visibleSearchMessages = `m.hive_id = $1 AND m.deleted_at IS NULL AND m.hidden_at IS NULL
  AND c.archived_at IS NULL
  AND hive_room_can_access(c.channel_id, $2)
  AND NOT EXISTS (
    SELECT 1 FROM user_blocks b WHERE
      (b.blocker_id = $2 AND b.blocked_id = m.sender_user_id)
      OR (b.blocked_id = $2 AND b.blocker_id = m.sender_user_id)
  )`;

export async function getMessageLinkPreview(req, res, next) {
  const hiveId = req.params.id;
  const messageId = req.params.messageId;
  res.set('Cache-Control', 'private, no-store');
  try {
    await requireMembership(hiveId, req.userId);
    const read = () => query(
      `SELECT m.message_text FROM messages m JOIN hive_channels c USING (channel_id)
        WHERE ${visibleSearchMessages} AND m.message_id = $3`, [hiveId, req.userId, messageId],
    );
    const { rows: [message] } = await read();
    if (!message) return res.status(404).json({ error: 'Message not found.' });
    const link = firstMessageLink(message.message_text);
    const preview = link ? await lookupLinkPreview(link) : null;
    const { rows: [current] } = await read();
    if (!current || current.message_text !== message.message_text) return res.status(404).json({ error: 'Message changed.' });
    return res.json({ preview });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    return next(error);
  }
}

export async function searchMessages(req, res) {
  try {
    const hiveId = req.params.id;
    await requireMembership(hiveId, req.userId);
    const channelId = req.query.room ?? null;
    if (channelId !== null) {
      if (!isUuid(channelId)) return res.status(400).json({ error: 'Invalid room.' });
      await _resolveChannel(hiveId, channelId, req.userId);
    }
    const saved = req.query.saved === 'true';
    const term = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (term.length > 120 || (!saved && term.length < 2)) {
      return res.status(400).json({ error: 'Enter 2 to 120 characters.' });
    }
    const { rows } = await query(
      `SELECT m.message_id, m.channel_id, m.sent_at, p.full_name,
         CASE WHEN c.kind = 'pair' THEN 'Private chat'
           WHEN c.is_default AND lower(c.name) = 'general' THEN 'General' ELSE c.name END AS room_name,
         substring(${sqlChatText('m.message_text')}
           FROM greatest(1, strpos(lower(${sqlChatText('m.message_text')}), lower($4)) - 45) FOR 240) AS snippet
       FROM messages m JOIN hive_channels c ON c.channel_id = m.channel_id AND c.hive_id = m.hive_id
       LEFT JOIN profiles p ON p.user_id = m.sender_user_id
       WHERE ${visibleSearchMessages} AND ($3::uuid IS NULL OR c.channel_id = $3)
         AND ($4 = '' OR strpos(lower(${sqlChatText('m.message_text')}), lower($4)) > 0 OR EXISTS (
           SELECT 1 FROM hive_chat_assets a WHERE a.hive_id = m.hive_id AND a.enabled
             AND strpos(a.name, lower($4)) > 0
             AND strpos(lower(m.message_text), ':hive-' || a.kind || '-' || a.asset_id || ':') > 0
         ))
         AND (NOT $5::boolean OR EXISTS (
           SELECT 1 FROM hive_message_bookmarks b WHERE b.user_id = $2 AND b.message_id = m.message_id
         ))
       ORDER BY m.sent_at DESC, m.message_id DESC LIMIT 31`,
      [hiveId, req.userId, channelId, term, saved],
    );
    res.json({ results: rows.slice(0, 30), truncated: rows.length > 30 });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('[messages/search]', error.code ?? error.name);
    res.status(500).json({ error: 'Could not search messages.' });
  }
}

export async function updateMessageBookmark(req, res) {
  try {
    const hiveId = req.params.id;
    const messageId = req.params.messageId;
    await requireMembership(hiveId, req.userId);
    if (!isUuid(messageId)) return res.status(400).json({ error: 'Invalid message.' });
    if (req.method === 'DELETE') {
      await query(`DELETE FROM hive_message_bookmarks b USING messages m
        WHERE b.message_id = m.message_id AND m.hive_id = $1 AND b.user_id = $2 AND b.message_id = $3`,
      [hiveId, req.userId, messageId]);
      return res.json({ saved: false });
    }
    const { rowCount } = await query(
      `INSERT INTO hive_message_bookmarks (user_id, message_id)
       SELECT $2, m.message_id FROM messages m
       JOIN hive_channels c ON c.channel_id = m.channel_id AND c.hive_id = m.hive_id
       WHERE ${visibleSearchMessages} AND m.message_id = $3
       ON CONFLICT (user_id, message_id) DO UPDATE SET message_id = EXCLUDED.message_id`,
      [hiveId, req.userId, messageId],
    );
    if (!rowCount) return res.status(404).json({ error: 'Message not found.' });
    res.json({ saved: true });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    res.status(500).json({ error: 'Could not update your saved message.' });
  }
}

export async function publishChatMessage({ hiveId, channelId, messageId, userId, channelKind, nonce }) {
  const { rows: [room] } = await query('SELECT access_mode FROM hive_channels WHERE channel_id = $1', [channelId]);
  const hiveWide = channelKind === 'room' && room?.access_mode === 'all';
  const [enriched] = await _runEnriched('WHERE m.message_id = $1', [messageId], userId);
  const msg = nonce ? { ...enriched, client_nonce: nonce } : enriched;
  try {
    await emitAuthorizedChannelEvent(hiveId, channelId, 'receive_message', depersonalise(msg));
    if (hiveWide) getIO().to(`hive:${hiveId}`).emit('channel_activity', { hive_id: hiveId, channel_id: channelId });
  } catch { /* Message history remains authoritative if delivery fails. */ }
  return { msg, hiveWide };
}

export async function announceScheduledMessage(job, messageId) {
  const { msg, hiveWide } = await publishChatMessage({
    hiveId: job.hive_id, channelId: job.channel_id, messageId, userId: job.user_id, channelKind: job.channelKind,
  });
  // The job recorded the mentions inside its own transaction (mentionPlan);
  // the claim makes a repeated announce for the same message alert nobody twice.
  let mentionedIds = new Set();
  if (job.mentionPlan && (job.mentionPlan.people.length || job.mentionPlan.groups.length)) {
    const claimed = await claimMentionAlerts({ query }, {
      messageId, hiveId: job.hive_id, channelId: job.channel_id, senderId: job.user_id,
      people: job.mentionPlan.people, groups: job.mentionPlan.groups,
    });
    mentionedIds = new Set(claimed.map(c => c.user_id));
    await deliverMentionAlerts({
      claimed, hiveId: job.hive_id, channelId: job.channel_id, messageId, senderId: job.user_id,
      senderName: msg.sender?.full_name ?? 'Someone', text: job.message_text, format: job.message_format,
    });
  }
  if (hiveWide || job.channelKind === 'pair') await notifyChatActivity({
    hiveId: job.hive_id, channelId: job.channel_id, channelKind: job.channelKind,
    senderId: job.user_id, senderName: msg.sender?.full_name ?? 'Someone', mentionedIds,
  });
}

// ── Mention options for the composer menu ──────────────────────────────────
// Only what this person may use in this room, each with a real count of the
// people it would reach (not counting the sender). @here counts only people
// already shown as online. people: who can access this room, so the menu in a
// restricted room lists nobody who can't see it.
export async function getMentionOptions(req, res) {
  res.set('Cache-Control', 'private, no-store');
  try {
    const { id: hiveId, channelId } = req.params;
    const membership = await requireMembership(hiveId, req.userId);
    if (!isUuid(channelId)) return res.status(404).json({ error: 'Room not found.' });
    const channel = await requireChannelAccess(hiveId, channelId, req.userId);
    if (channel.archived_at) return res.status(404).json({ error: 'Room not found.' });
    if (channel.kind === 'pair') {
      const { rows } = await query('SELECT user_id FROM hive_channel_members WHERE channel_id = $1', [channelId]);
      return res.json({ groups: [], people: rows.map(r => r.user_id) });
    }
    const { rows: members } = await query(
      `SELECT hm.user_id, hm.role, hm.collab_role_id FROM hive_members hm
         JOIN users u ON u.user_id = hm.user_id AND u.account_status = 'active'
        WHERE hm.hive_id = $1 AND hm.membership_status = 'active' AND hive_room_can_access($2, hm.user_id)`,
      [hiveId, channelId],
    );
    const others = members.filter(m => m.user_id !== req.userId);
    const groups = [];
    if (canPostInChannel(channel, membership.role)) {
      if (['owner', 'admin'].includes(membership.role)) {
        const online = visibleOnlineUserIds(hiveId);
        groups.push({ kind: 'everyone', label: 'everyone', description: 'Everyone who can see this room', count: others.length });
        groups.push({ kind: 'here', label: 'here', description: 'People online now who can see this room', count: others.filter(m => online.has(m.user_id)).length });
      }
      groups.push({ kind: 'admins', label: 'Admins', description: 'The Hive’s owner and admins', count: others.filter(m => ['owner', 'admin'].includes(m.role)).length });
      const { rows: roles } = await query(
        'SELECT role_id, title FROM hive_roles WHERE hive_id = $1 ORDER BY position, created_at', [hiveId],
      );
      for (const role of roles) {
        const title = role.title.trim();
        if (!title || RESERVED_LABELS.has(title.toLowerCase())) continue;
        groups.push({ kind: 'role', role_id: role.role_id, label: title.slice(0, 80), description: 'Everyone with this role',
          count: others.filter(m => m.collab_role_id === role.role_id).length });
      }
    }
    return res.json({ groups, people: members.map(m => m.user_id) });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[messages/mention-options]', err.code ?? err.message);
    return res.status(500).json({ error: 'Could not load mention options.' });
  }
}

export const createMessage = async (req, res) => {
  try {
    const hiveId = req.params.id;
    const membership = await requireMembership(hiveId, req.userId);

    const { message_text, reply_to_message_id, attachments: rawAtts,
            channel_id: reqChannelId, planPostId, mentionUserIds, client_nonce, message_format } = req.body ?? {};
    const text        = (message_text ?? '').trim();
    const attachments = Array.isArray(rawAtts) ? rawAtts : [];
    // Round-trips to the sender's own socket + POST response only, so the
    // client can tell "this is the message I just sent" apart from someone
    // else's — never persisted (client_nonce is not a column on messages).
    const nonce = typeof client_nonce === 'string' && client_nonce.length > 0 && client_nonce.length <= 64
      ? client_nonce : null;

    // A plan message carries the card instead of text, so it needs neither.
    let planId = null;
    if (planPostId) {
      const member = await getMembership(hiveId, req.userId);
      if (!member || !['owner', 'admin'].includes(member.role)) {
        return res.status(403).json({ error: 'Only Hive owners and admins can share a plan.' });
      }
      const { rows: [plan] } = await query(
        `SELECT post_id FROM hive_posts
          WHERE post_id = $1 AND hive_id = $2 AND post_type = 'event'`,
        [planPostId, hiveId],
      );
      if (!plan) return res.status(400).json({ error: 'That plan does not belong to this Hive.' });
      planId = plan.post_id;
    }

    // Need text, attachments, a plan, or some combination — but not none.
    if (!text && attachments.length === 0 && !planId) {
      return res.status(400).json({ error: 'Message must have text or at least one attachment.' });
    }
    checkMessageLength(text);
    if (attachments.length > MAX_ATTACHMENTS) {
      return res.status(400).json({ error: `At most ${MAX_ATTACHMENTS} attachments per message.` });
    }

    const privateAttachments = attachments.filter(att => att?.private_image_id != null);
    if (privateAttachments.length && (privateAttachments.length !== attachments.length ||
        !privateAttachments.every(att => isUuid(att.private_image_id)) ||
        new Set(privateAttachments.map(att => att.private_image_id.toLowerCase())).size !== privateAttachments.length)) {
      return res.status(400).json({ error: 'Choose valid private attachments.' });
    }
    if (!privateAttachments.length) {
      for (const att of attachments) {
        const err = att ? _validateAttachment(att) : 'Invalid attachment.';
        if (err) return res.status(400).json({ error: err });
      }
    }

    if (!_checkRate(req.userId)) {
      return res.status(429).json({ error: 'Slow down — you are sending messages too quickly.' });
    }

    const channel = await _resolveChannel(hiveId, reqChannelId, req.userId);
    if (!canPostInChannel(channel, membership.role)) {
      return res.status(403).json({ error: 'You cannot post in this room.' });
    }
    await validateChatAssetReferences(hiveId, text);
    if (channel.attachments_disabled && /:hive-sticker-/i.test(text)) {
      return res.status(403).json({ error: 'Stickers are disabled in this room.' });
    }
    const restricted = channel.kind === 'room' && channel.access_mode !== 'all';
    if (attachments.length && (channel.attachments_disabled || (restricted && !privateAttachments.length))) {
      return res.status(403).json({ error: restricted ? 'This room requires private uploads.' : 'Attachments are turned off in this room.' });
    }
    const { channel_id: channelId, kind: channelKind } = channel;
    // An ended mentorship's chat stays readable to both members but takes no
    // new messages — the one place that rule is enforced.
    if (channelKind === 'pair' && await isEndedMentorshipChannel(channelId)) {
      return res.status(400).json({ error: 'This mentorship has ended — the chat is read-only.' });
    }
    if (channelKind === 'pair' && await isPairChannelBlocked(channelId)) {
      return res.status(403).json({ error: "You can't send messages here." });
    }

    // Reply target must be in THIS SAME CHANNEL, not merely the same Hive
    // (Prompt 65 Part 0 #1) — otherwise a member who has a pair-chat
    // message's id could reply to it from #general and pull its text into
    // a public room via reply_snippet.
    if (reply_to_message_id) {
      const { rows: [ref] } = await query(
        `SELECT hive_id, channel_id FROM messages WHERE message_id = $1`, [reply_to_message_id],
      );
      if (!ref || ref.hive_id !== hiveId || ref.channel_id !== channelId) {
        return res.status(400).json({ error: 'Reply target not found in this room.' });
      }
    }

    // #room links, group mentions and personal mentions are all checked
    // before anything is written. A group mention the sender may not use is a
    // 403; one whose label isn't really in the text is ignored.
    await validateRoomReferences({ query }, hiveId, req.userId, text);
    const groups = await authorizeGroupMentions({ query }, {
      hiveId, channel, role: membership.role, requests: parseGroupRequests(req.body?.groupMentions), text,
    });
    const mentioned = await resolveMentionCandidates({
      channelKind, channelId, hiveId, wantedIds: Array.isArray(mentionUserIds) ? mentionUserIds : [],
    });

    const insertMessage = db => db.query(
      `INSERT INTO messages (hive_id, sender_user_id, message_text, reply_to_message_id,
                             channel_id, plan_post_id, message_format)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING message_id`,
      [hiveId, req.userId, text, reply_to_message_id ?? null, channelId, planId, message_format === 'markdown' ? 'markdown' : 'plain'],
    );
    // One transaction for the message, its private attachments and its
    // mentions. The group-mention limit check takes a per-room lock inside it,
    // so two sends can't both take the last use.
    let ins;
    const client = await getClient();
    let open = true;
    try {
      await client.query('BEGIN');
      if (privateAttachments.length) {
        await client.query('SELECT user_id FROM users WHERE user_id = $1 FOR NO KEY UPDATE', [req.userId]);
        const { rows: [current] } = await client.query(
          `SELECT c.* FROM hive_channels c WHERE c.channel_id = $1
             AND hive_room_can_access(c.channel_id, $2) FOR SHARE`,
          [channelId, req.userId],
        );
        if (!current || current.attachments_disabled || !canPostInChannel(current, membership.role)) {
          await client.query('ROLLBACK'); open = false;
          return res.status(403).json({ error: 'You cannot attach files in this room.' });
        }
      }
      if (groups.length) {
        const limited = await takeGroupMentionUses(client, { channelId, userId: req.userId, groups });
        if (limited) {
          await client.query('ROLLBACK'); open = false;
          res.set('Retry-After', String(limited.retryAfterSeconds));
          return res.status(429).json({ error: limited.message, code: 'mention_limit', retry_after_seconds: limited.retryAfterSeconds });
        }
      }
      ({ rows: [ins] } = await insertMessage(client));
      if (privateAttachments.length) {
        const { rowCount } = await client.query(
          `INSERT INTO message_attachments (message_id, url, resource_type, file_name, mime_type, bytes, position, private_image_id)
           SELECT $1, '/api/hives/' || $2 || '/channels/' || i.channel_id || '/private-images/' || i.image_id,
             CASE WHEN i.mime_type = 'image/webp' THEN 'image' ELSE 'raw' END,
             CASE i.mime_type WHEN 'text/plain' THEN 'document.txt' WHEN 'text/csv' THEN 'document.csv'
               WHEN 'audio/wav' THEN CASE WHEN i.is_recording THEN 'Voice message.wav' ELSE 'audio.wav' END ELSE 'image.webp' END,
             i.mime_type, octet_length(i.image), input.position - 1, i.image_id
           FROM unnest($5::uuid[]) WITH ORDINALITY AS input(image_id, position)
           JOIN hive_private_images i USING (image_id)
           WHERE i.channel_id = $3 AND i.uploader_id = $4 AND i.scheduled_action_id IS NULL AND i.created_at > NOW() - INTERVAL '30 minutes'
             AND (i.is_recording OR $6)
           ON CONFLICT (private_image_id) WHERE private_image_id IS NOT NULL DO NOTHING`,
          [ins.message_id, hiveId, channelId, req.userId, privateAttachments.map(image => image.private_image_id), restricted],
        );
        if (rowCount !== privateAttachments.length) {
          await client.query('ROLLBACK'); open = false;
          return res.status(409).json({ error: 'A private attachment is no longer available. Upload it again.' });
        }
      }
      await insertGroupMentionRows(client, { messageId: ins.message_id, channelId, userId: req.userId, groups });
      if (mentioned.length) {
        await client.query(
          `INSERT INTO message_mentions (message_id, user_id)
           SELECT $1, UNNEST($2::uuid[]) ON CONFLICT DO NOTHING`,
          [ins.message_id, mentioned.map(r => r.user_id)],
        );
      }
      await client.query('COMMIT'); open = false;
    } catch (error) {
      if (open) await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }

    // Insert all attachments in a single multi-row INSERT so a partial set can never persist
    if (attachments.length > 0 && !privateAttachments.length) {
      const placeholders = [];
      const values       = [];
      let   p            = 1;
      for (let i = 0; i < attachments.length; i++) {
        const a = attachments[i];
        placeholders.push(`($${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++},$${p++})`);
        values.push(
          ins.message_id,
          a.url,
          a.resource_type,
          a.file_name  ?? null,
          a.mime_type  ?? null,
          a.bytes      != null ? Number(a.bytes)  : null,
          a.width      != null ? Number(a.width)  : null,
          a.height     != null ? Number(a.height) : null,
          i,
        );
      }
      await query(
        `INSERT INTO message_attachments
           (message_id, url, resource_type, file_name, mime_type, bytes, width, height, position)
         VALUES ${placeholders.join(',')}`,
        values,
      );
    }

    const { msg, hiveWide } = await publishChatMessage({
      hiveId, channelId, messageId: ins.message_id, userId: req.userId, channelKind, nonce,
    });

    // Claimed before the response, so an edit racing this send can't mistake
    // it for a message from before this release. Alerts go after the response.
    const claimed = await claimMentionAlerts({ query }, {
      messageId: ins.message_id, hiveId, channelId, senderId: req.userId, people: mentioned, groups,
    });
    const mentionedIds = new Set(claimed.map(c => c.user_id));
    const senderName = msg.sender?.full_name ?? 'Someone';

    res.status(201).json(msg);
    if (claimed.length) setImmediate(() => {
      deliverMentionAlerts({
        claimed, hiveId, channelId, messageId: ins.message_id, senderId: req.userId, senderName,
        text, format: msg.message_format, replyToMessageId: reply_to_message_id ?? null,
      });
    });
    if (reply_to_message_id) setImmediate(async () => {
      try {
        const { rows: watchers } = await query(
          `SELECT watcher.user_id FROM messages m
            CROSS JOIN LATERAL (
              SELECT m.sender_user_id AS user_id
              UNION SELECT f.user_id FROM hive_thread_message_prefs f
                WHERE f.message_id = m.message_id AND f.mode = 'followed'
            ) watcher
            LEFT JOIN hive_room_message_prefs p ON p.channel_id = m.channel_id AND p.user_id = watcher.user_id
            LEFT JOIN hive_thread_message_prefs f ON f.message_id = m.message_id AND f.user_id = watcher.user_id
            JOIN users u ON u.user_id = watcher.user_id AND u.account_status = 'active' AND u.access_status = 'active' AND u.message_notifications <> 'muted'
            WHERE m.message_id = $1 AND m.channel_id = $2 AND m.deleted_at IS NULL AND m.hidden_at IS NULL
              AND watcher.user_id <> $3 AND (p.replies OR f.mode = 'followed')
              AND COALESCE(p.mode, 'inherit') <> 'muted' AND COALESCE(f.mode, 'default') <> 'muted'
              AND hive_room_can_access(m.channel_id, watcher.user_id)
              AND COALESCE((SELECT all_messages FROM hive_notification_prefs WHERE hive_id = m.hive_id AND user_id = watcher.user_id), TRUE)
              AND NOT EXISTS (SELECT 1 FROM user_blocks b
                WHERE (b.blocker_id = watcher.user_id AND b.blocked_id IN ($3, m.sender_user_id))
                   OR (b.blocked_id = watcher.user_id AND b.blocker_id IN ($3, m.sender_user_id)))`,
          [reply_to_message_id, channelId, req.userId],
        );
        await Promise.all(watchers.filter(watcher => !mentionedIds.has(watcher.user_id)).map(watcher =>
          createNotification({
            userId: watcher.user_id, type: 'message_reply', title: 'New thread reply',
            actorUserId: req.userId, hiveId, link: `/hive/${hiveId}/chat/${channelId}?message=${ins.message_id}`,
          })));
      } catch (error) { console.error('[messages/reply-notification]', error.code ?? error.name); }
    });

    // After the response — a busy Hive's send latency never waits on this.
    if (channelKind === 'pair' || hiveWide) setImmediate(() => {
      notifyChatActivity({
        hiveId, channelId, channelKind,
        senderId: req.userId,
        senderName,
        mentionedIds,
        replyId: reply_to_message_id,
      });
    });

    // Bumps every other authorized viewer's Rooms-sidebar unread count —
    // not just those with this room open (emitAuthorizedChannelEvent's
    // audience), since a room you're NOT currently looking at is exactly
    // the case the badge exists for. Excludes the sender (own messages
    // never count as unread for themselves anyway).
    setImmediate(() => {
      emitAuthorizedHiveEvent(hiveId, channelId, 'unread_message', {
        hive_id: hiveId, channel_id: channelId, message_id: msg.message_id, sent_at: msg.sent_at,
      }, req.userId).catch(() => {});
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[messages/create]', err);
    res.status(500).json({ error: 'Failed to send message.' });
  }
};

export const updateMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    const { message_text, mentionUserIds } = req.body ?? {};
    const text = (message_text ?? '').trim();
    if (!text || typedLength(text) > 2000 || text.length > MAX_STORED_LENGTH) {
      return res.status(400).json({ error: 'Message must be 1–2000 characters.' });
    }

    const { rows: [existing] } = await query(
      `SELECT message_id, hive_id, channel_id, sender_user_id, deleted_at, message_text, reply_to_message_id, message_format
         FROM messages WHERE message_id = $1`,
      [messageId],
    );
    if (!existing)           return res.status(404).json({ error: 'Message not found.' });
    if (existing.deleted_at) return res.status(400).json({ error: 'Cannot edit a deleted message.' });
    if (existing.sender_user_id !== req.userId) {
      return res.status(403).json({ error: 'You can only edit your own messages.' });
    }

    const membership = await requireMembership(existing.hive_id, req.userId);
    let channel = null;
    if (existing.channel_id) {
      channel = await requireChannelAccess(existing.hive_id, existing.channel_id, req.userId);
      if (!canPostInChannel(channel, membership.role) || (channel.attachments_disabled && /:hive-sticker-/i.test(text))) {
        return res.status(403).json({ error: 'You cannot edit messages in this room.' });
      }
    }
    await validateChatAssetReferences(existing.hive_id, text, existing.message_text);
    // Links already in the message don't block the save; new ones must be
    // rooms this person can see right now.
    await validateRoomReferences({ query }, existing.hive_id, req.userId, text, existing.message_text);

    const requests = parseGroupRequests(req.body?.groupMentions);
    if (requests.length && !channel) return res.status(403).json({ error: 'Group mentions work in rooms, not private chats.' });
    const { rows: groupRows } = await query(
      'SELECT mention_key, kind, role_id, label, removed_at FROM message_group_mentions WHERE message_id = $1', [messageId],
    );
    const rowByKey = new Map(groupRows.map(r => [r.mention_key, r]));
    // Only a mention new to this message is checked for permission, like
    // room links: losing admin must not stop someone fixing a typo in an
    // old @everyone message. One already on it stays while its label does.
    const known = requests.filter(r => rowByKey.has(r.key));
    const groups = [
      ...known.filter(r => labelAppears(text, rowByKey.get(r.key).label))
        .map(r => ({ ...r, label: rowByKey.get(r.key).label })),
      ...(channel
        ? await authorizeGroupMentions({ query }, {
          hiveId: existing.hive_id, channel, role: membership.role, requests: requests.filter(r => !rowByKey.has(r.key)), text,
        })
        : []),
    ];
    const wantedKeys = new Set(groups.map(g => g.key));
    // A brand-new mention on this message uses the limits. Putting back one
    // that an earlier edit removed does not take a second use — its first use
    // was never given back.
    const fresh = groups.filter(g => !rowByKey.has(g.key));
    const restored = groups.filter(g => rowByKey.get(g.key)?.removed_at);
    const removedKeys = groupRows.filter(r => !r.removed_at && !wantedKeys.has(r.mention_key)).map(r => r.mention_key);

    // Personal mentions: reconcile the visible list. message_mention_alerts,
    // not this table, decides who has already been told.
    let addedMentions = [];
    let resolved = [];
    let currentIds = new Set();
    if (channel) {
      resolved = await resolveMentionCandidates({
        channelKind: channel.kind, channelId: existing.channel_id, hiveId: existing.hive_id,
        wantedIds: Array.isArray(mentionUserIds) ? mentionUserIds : [],
      });
      const { rows: currentRows } = await query('SELECT user_id FROM message_mentions WHERE message_id = $1', [messageId]);
      currentIds = new Set(currentRows.map(r => r.user_id));
      addedMentions = resolved.filter(r => !currentIds.has(r.user_id));
    }
    const toRemove = [...currentIds].filter(id => !resolved.some(r => r.user_id === id));

    const client = await getClient();
    let open = true;
    let claimed = [];
    try {
      await client.query('BEGIN');
      if (fresh.length) {
        const limited = await takeGroupMentionUses(client, { channelId: existing.channel_id, userId: req.userId, groups: fresh });
        if (limited) {
          await client.query('ROLLBACK'); open = false;
          res.set('Retry-After', String(limited.retryAfterSeconds));
          return res.status(429).json({ error: limited.message, code: 'mention_limit', retry_after_seconds: limited.retryAfterSeconds });
        }
      }
      if (channel && (addedMentions.length || toRemove.length || fresh.length || restored.length)) {
        await seedLegacyMentionAlerts(client, messageId);
      }
      await client.query('UPDATE messages SET message_text = $1, edited_at = NOW() WHERE message_id = $2', [text, messageId]);
      await insertGroupMentionRows(client, { messageId, channelId: existing.channel_id, userId: req.userId, groups: [...fresh, ...restored] });
      if (removedKeys.length) {
        await client.query(
          'UPDATE message_group_mentions SET removed_at = clock_timestamp() WHERE message_id = $1 AND mention_key = ANY($2::text[])',
          [messageId, removedKeys],
        );
      }
      if (toRemove.length) {
        await client.query('DELETE FROM message_mentions WHERE message_id = $1 AND user_id = ANY($2::uuid[])', [messageId, toRemove]);
      }
      if (addedMentions.length) {
        await client.query(
          'INSERT INTO message_mentions (message_id, user_id) SELECT $1, UNNEST($2::uuid[]) ON CONFLICT DO NOTHING',
          [messageId, addedMentions.map(r => r.user_id)],
        );
      }
      // Only people added by this edit, and only if never told about this
      // message before. A message from before this release counts its old
      // personal mentions as told first.
      if (channel && (addedMentions.length || fresh.length || restored.length)) {
        claimed = await claimMentionAlerts(client, {
          messageId, hiveId: existing.hive_id, channelId: existing.channel_id, senderId: req.userId,
          people: addedMentions, groups: [...fresh, ...restored],
        });
      }
      await client.query('COMMIT'); open = false;
    } catch (error) {
      if (open) await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }

    const [msg] = await _runEnriched(`WHERE m.message_id = $1`, [messageId], req.userId);

    try {
      const room = existing.channel_id
        ? `hive:${existing.hive_id}:ch:${existing.channel_id}`
        : `hive:${existing.hive_id}`;
      if (existing.channel_id) await emitAuthorizedChannelEvent(existing.hive_id, existing.channel_id, 'message_updated', depersonalise(msg));
      else getIO().to(room).emit('message_updated', depersonalise(msg));
    } catch {}
    res.json(msg);
    if (claimed.length) setImmediate(() => {
      deliverMentionAlerts({
        claimed, hiveId: existing.hive_id, channelId: existing.channel_id, messageId,
        senderId: req.userId, senderName: msg.sender?.full_name ?? 'Someone',
        text, format: existing.message_format, replyToMessageId: existing.reply_to_message_id,
      });
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[messages/update]', err);
    res.status(500).json({ error: 'Failed to update message.' });
  }
};

export const deleteMessage = async (req, res) => {
  try {
    const { messageId } = req.params;

    const { rows: [existing] } = await query(
      `SELECT message_id, hive_id, channel_id, sender_user_id, deleted_at FROM messages WHERE message_id = $1`,
      [messageId],
    );
    if (!existing) return res.status(404).json({ error: 'Message not found.' });
    await requireMembership(existing.hive_id, req.userId);
    if (existing.channel_id) await requireChannelAccess(existing.hive_id, existing.channel_id, req.userId);
    if (existing.deleted_at) return res.json({ ok: true }); // already deleted — idempotent

    const isSender = existing.sender_user_id === req.userId;
    if (!isSender) {
      const membership = await getMembership(existing.hive_id, req.userId);
      if (!membership || !['owner', 'admin'].includes(membership.role)) {
        return res.status(403).json({ error: 'Not authorized to delete this message.' });
      }

    }

    await query(`UPDATE messages SET deleted_at = NOW() WHERE message_id = $1`, [messageId]);

    try {
      const room = existing.channel_id
        ? `hive:${existing.hive_id}:ch:${existing.channel_id}`
        : `hive:${existing.hive_id}`;
      const deletion = {
        message_id: messageId,
        hive_id:    existing.hive_id,
        channel_id: existing.channel_id ?? null,
      };
      if (existing.channel_id) await emitAuthorizedChannelEvent(existing.hive_id, existing.channel_id, 'message_deleted', deletion);
      else getIO().to(room).emit('message_deleted', deletion);
    } catch {}

    res.json({ ok: true });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[messages/delete]', err);
    res.status(500).json({ error: 'Failed to delete message.' });
  }
};

export const toggleReaction = async (req, res) => {
  try {
    const { messageId } = req.params;
    const emoji = typeof req.body?.emoji === 'string' ? req.body.emoji.trim() : '';
    const custom = /^:hive-emoji-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}:$/.test(emoji);
    if (!emoji || (!custom && emoji.length > 16)) {
      return res.status(400).json({ error: 'Invalid emoji.' });
    }

    const { rows: [msg] } = await query(
      `SELECT message_id, hive_id, channel_id, sender_user_id FROM messages WHERE message_id = $1 AND deleted_at IS NULL AND hidden_at IS NULL`, [messageId],
    );
    if (!msg) return res.status(404).json({ error: 'Message not found.' });

    await requireMembership(msg.hive_id, req.userId);
    if (await isBlockedEitherWay(req.userId, msg.sender_user_id)) {
      return res.status(404).json({ error: 'Message not found.' });
    }
    // Legacy pre-channel messages (channel_id NULL) have no pair concept.
    if (msg.channel_id) {
      const channel = await requireChannelAccess(msg.hive_id, msg.channel_id, req.userId);
      if (channel.archived_at || (channel.kind === 'pair' && await isPairChannelBlocked(msg.channel_id))) {
        return res.status(404).json({ error: 'Message not found.' });
      }
    }

    const { rows: [existing] } = await query(
      `SELECT reaction_id FROM message_reactions
       WHERE message_id = $1 AND user_id = $2 AND emoji = $3`,
      [messageId, req.userId, emoji],
    );

    if (existing) {
      await query(`DELETE FROM message_reactions WHERE reaction_id = $1`, [existing.reaction_id]);
    } else {
      if (custom) await validateChatAssetReferences(msg.hive_id, emoji);
      await query(
        `INSERT INTO message_reactions (message_id, user_id, emoji)
         VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [messageId, req.userId, emoji],
      );
    }

    const { rows: reactionRows } = await query(
      `SELECT emoji,
              COUNT(*)::int                          AS count,
              json_agg(user_id ORDER BY reacted_at)  AS user_ids
       FROM message_reactions
       WHERE message_id = $1
       GROUP BY emoji
       ORDER BY MIN(reacted_at)`,
      [messageId],
    );

    const reactions = reactionRows.map(r => ({
      emoji:    r.emoji,
      count:    r.count,
      user_ids: r.user_ids,
    }));

    try {
      const room = msg.channel_id
        ? `hive:${msg.hive_id}:ch:${msg.channel_id}`
        : `hive:${msg.hive_id}`;
      const update = {
        message_id: messageId,
        hive_id:    msg.hive_id,
        channel_id: msg.channel_id ?? null,
        reactions,
      };
      if (msg.channel_id) await emitAuthorizedChannelEvent(msg.hive_id, msg.channel_id, 'reaction_updated', update);
      else getIO().to(room).emit('reaction_updated', update);
    } catch {}

    res.json({ message_id: messageId, reactions });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[messages/reaction]', err);
    res.status(500).json({ error: 'Failed to toggle reaction.' });
  }
};

export const getUnreadCount = async (req, res) => {
  try {
    const hiveId = req.params.id;
    await requireMembership(hiveId, req.userId);

    res.json({ count: await getHiveUnreadTotal(hiveId, req.userId) });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[messages/unread]', err);
    res.status(500).json({ error: 'Failed to get unread count.' });
  }
};

// ── Chat upload signature ─────────────────────────────────────────────────────
// Open to any active member (not owner/admin-only like the banner endpoint).
export const getChatUploadSignature = async (req, res) => {
  try {
    const hiveId = req.params.id;
    const membership = await requireCanPost(hiveId, req.userId);
    const channelId = req.body?.channel_id;
    if (channelId != null && !isUuid(channelId)) return res.status(400).json({ error: 'Invalid room.' });
    const channel = await _resolveChannel(hiveId, channelId, req.userId);
    if (!canPostInChannel(channel, membership.role) || channel.attachments_disabled ||
        (channel.kind === 'room' && channel.access_mode !== 'all') ||
        (channel.kind === 'pair' && (await isEndedMentorshipChannel(channel.channel_id) ||
          await isPairChannelBlocked(channel.channel_id)))) {
      return res.status(403).json({ error: 'You cannot upload attachments in this room.' });
    }

    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey    = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;

    if (!cloudName || !apiKey || !apiSecret) {
      return res.status(503).json({ error: 'File uploads are not configured yet.' });
    }

    const folder    = `hives/${req.params.id}/chat`;
    const timestamp = Math.round(Date.now() / 1000);

    // Cloudinary signature: SHA-1( sorted_params + api_secret )
    const paramsStr = `folder=${folder}&timestamp=${timestamp}`;
    const signature = crypto.createHash('sha1')
      .update(paramsStr + apiSecret)
      .digest('hex');

    res.json({ signature, timestamp, api_key: apiKey, cloud_name: cloudName, folder });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[messages/getChatUploadSignature]', err);
    res.status(500).json({ error: 'Failed to generate upload signature.' });
  }
};
