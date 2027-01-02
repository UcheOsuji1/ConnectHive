// Prompt 125 — group mentions (@everyone, @here, @Admins, role mentions),
// the one-alert-per-person claim, and #room link tokens.
//
// Rules worth knowing before you change anything here:
//  - The server works out every recipient itself. The client only says which
//    mentions it chose; a list or count from the client is never read.
//  - message_mention_alerts is the permanent "already told" record. Claim
//    with ON CONFLICT DO NOTHING RETURNING and alert only who came back.
//  - Limits count rows in message_group_mentions, which are never deleted by
//    an edit (removed_at is set) and survive a restart, so a use cannot be
//    given back. A transaction-scoped advisory lock per room serialises the
//    count-then-insert so two requests can't both take the last use.
//  - @here reads presence only through visibleOnlineUserIds, which already
//    leaves out invisible people. Nothing here returns or logs who was left out.
import { query } from '../db/index.js';
import { isUuid } from './isUuid.js';
import { createNotification, DEFAULTS as NOTIF_DEFAULTS } from '../controllers/notificationsController.js';
import { getIO, visibleOnlineUserIds } from '../realtime/socket.js';
import { messageExcerpt } from './messageExcerpt.js';

export const GROUP_KINDS = ['everyone', 'here', 'admins', 'role'];
export const RESERVED_LABELS = new Set(['everyone', 'here', 'admins']);
const BROAD = new Set(['everyone', 'here']);
const STAFF = new Set(['owner', 'admin']);
// Most specific first: person, then role or admins, then here, then everyone.
const RANK = { person: 0, role: 1, admins: 1, here: 2, everyone: 3 };

export const LIMITS = {
  broadPerSender: { max: 3, windowMs: 60 * 60 * 1000 },
  broadPerRoom: { max: 10, windowMs: 60 * 60 * 1000 },
  targetedPerSender: { max: 5, windowMs: 10 * 60 * 1000 },
};

function httpError(status, message, extra = {}) {
  return Object.assign(new Error(message), { status, ...extra });
}

// ── Text checks ─────────────────────────────────────────────────────────────
// Fenced blocks and inline code are not mentions: blank them out, keeping
// offsets, before looking for a label.
function withoutCode(text) {
  return String(text ?? '')
    .replace(/```[\s\S]*?(```|$)/g, m => ' '.repeat(m.length))
    .replace(/`[^`\n]*`/g, m => ' '.repeat(m.length));
}
const escapeRe = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// "@label" as a whole word, outside code, case-insensitive.
export function labelAppears(text, label) {
  if (!label) return false;
  const re = new RegExp(`(^|[^\\w@])@${escapeRe(label)}(?![\\w])`, 'iu');
  return re.test(withoutCode(text));
}

// ── #room tokens ─────────────────────────────────────────────────────────────
export const ROOM_TOKEN_SOURCE = ':hive-room-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):';
export const ROOM_TOKEN_SQL = ':hive-room-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}:';
export const MAX_ROOM_TOKENS = 20;
export const MAX_TYPED_LENGTH = 2000;
export const MAX_STORED_LENGTH = 3000;

export function roomTokenIds(text) {
  return [...String(text ?? '').matchAll(new RegExp(ROOM_TOKEN_SOURCE, 'gi'))].map(m => m[1].toLowerCase());
}

// The length a person typed: a room link shows as "#Name", at least two
// characters, so each token counts as two. This never exceeds what the
// composer showed, so the server can't reject text the composer accepted.
export function typedLength(text) {
  return String(text ?? '').replace(new RegExp(ROOM_TOKEN_SOURCE, 'gi'), '#r').length;
}

// 400 with one wording for "hidden" and "doesn't exist", so the answer never
// says a private room is there. References already in the message being
// edited (previousText) don't block the save.
export async function validateRoomReferences(db, hiveId, userId, text, previousText = '') {
  const ids = roomTokenIds(text);
  if (ids.length > MAX_ROOM_TOKENS) throw httpError(400, `A message can link at most ${MAX_ROOM_TOKENS} rooms.`);
  const before = new Set(roomTokenIds(previousText));
  const fresh = [...new Set(ids.filter(id => !before.has(id)))];
  if (!fresh.length) return;
  const { rows } = await db.query(
    `SELECT channel_id FROM hive_channels
      WHERE channel_id = ANY($1::uuid[]) AND hive_id = $2 AND kind = 'room' AND archived_at IS NULL
        AND channel_type NOT IN ('voice','video') AND hive_room_can_access(channel_id, $3)`,
    [fresh, hiveId, userId],
  );
  if (rows.length !== fresh.length) throw httpError(400, 'That room link isn’t available. Remove it and try again.');
}

export function checkMessageLength(text) {
  if (typedLength(text) > MAX_TYPED_LENGTH || String(text ?? '').length > MAX_STORED_LENGTH) {
    throw httpError(400, 'Message text must be 2000 characters or fewer.');
  }
}

// ── Group mention requests ──────────────────────────────────────────────────
// The client's groupMentions: [{ kind, roleId? }]. Returns the ones that are
// allowed AND really appear in the text, with server-side labels. Anything
// the sender may not use is a 403 — never silently dropped — so the client
// can show why the message didn't send.
export function parseGroupRequests(raw) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > 10) throw httpError(400, 'Choose valid mentions.');
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    const kind = item?.kind;
    if (!GROUP_KINDS.includes(kind)) throw httpError(400, 'Choose valid mentions.');
    const roleId = kind === 'role' ? item.roleId : null;
    if (kind === 'role' && !isUuid(roleId)) throw httpError(400, 'Choose valid mentions.');
    const key = kind === 'role' ? `role:${roleId.toLowerCase()}` : kind;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ kind, roleId: roleId ? roleId.toLowerCase() : null, key });
  }
  return out;
}

export async function authorizeGroupMentions(db, { hiveId, channel, role, requests, text }) {
  if (!requests.length) return [];
  if (channel.kind !== 'room') throw httpError(403, 'Group mentions work in rooms, not private chats.');
  if (requests.some(r => BROAD.has(r.kind)) && !STAFF.has(role)) {
    throw httpError(403, 'Only Hive owners and admins can mention everyone or people online.');
  }
  const roleIds = requests.filter(r => r.kind === 'role').map(r => r.roleId);
  const titles = new Map();
  if (roleIds.length) {
    const { rows } = await db.query(
      'SELECT role_id, title FROM hive_roles WHERE hive_id = $1 AND role_id = ANY($2::uuid[])', [hiveId, roleIds],
    );
    for (const row of rows) titles.set(row.role_id, row.title.trim());
  }
  const out = [];
  for (const request of requests) {
    let label;
    if (request.kind === 'everyone') label = 'everyone';
    else if (request.kind === 'here') label = 'here';
    else if (request.kind === 'admins') label = 'Admins';
    else {
      label = titles.get(request.roleId);
      // A role from another Hive, a deleted role or a reserved title is not
      // a mention this sender can use.
      if (!label || RESERVED_LABELS.has(label.toLowerCase())) throw httpError(403, 'That role can’t be mentioned here.');
    }
    if (labelAppears(text, label)) out.push({ ...request, label: label.slice(0, 80) });
  }
  return out;
}

// ── Limits ──────────────────────────────────────────────────────────────────
// Call inside the sending transaction, before inserting the rows. Returns
// null when allowed, or { message, retryAfterSeconds }.
export async function takeGroupMentionUses(client, { channelId, userId, groups }) {
  const broad = groups.some(g => BROAD.has(g.kind));
  const targeted = groups.some(g => !BROAD.has(g.kind));
  if (!broad && !targeted) return null;
  await client.query("SELECT pg_advisory_xact_lock(hashtext('p125-group-mentions'), hashtext($1))", [channelId]);
  const { rows: [counts] } = await client.query(
    `SELECT
       COUNT(DISTINCT message_id) FILTER (WHERE kind IN ('everyone','here') AND created_by = $2 AND created_at > clock_timestamp() - INTERVAL '1 hour') AS broad_sender,
       MIN(created_at) FILTER (WHERE kind IN ('everyone','here') AND created_by = $2 AND created_at > clock_timestamp() - INTERVAL '1 hour') AS broad_sender_oldest,
       COUNT(DISTINCT message_id) FILTER (WHERE kind IN ('everyone','here') AND created_at > clock_timestamp() - INTERVAL '1 hour') AS broad_room,
       MIN(created_at) FILTER (WHERE kind IN ('everyone','here') AND created_at > clock_timestamp() - INTERVAL '1 hour') AS broad_room_oldest,
       COUNT(DISTINCT message_id) FILTER (WHERE kind IN ('admins','role') AND created_by = $2 AND created_at > clock_timestamp() - INTERVAL '10 minutes') AS targeted_sender,
       MIN(created_at) FILTER (WHERE kind IN ('admins','role') AND created_by = $2 AND created_at > clock_timestamp() - INTERVAL '10 minutes') AS targeted_sender_oldest
     FROM message_group_mentions WHERE channel_id = $1 AND created_at > clock_timestamp() - INTERVAL '1 hour'`,
    [channelId, userId],
  );
  const wait = (oldest, windowMs) => Math.max(1, Math.ceil((new Date(oldest).getTime() + windowMs - Date.now()) / 1000));
  const minutes = seconds => Math.max(1, Math.ceil(seconds / 60));
  if (broad && Number(counts.broad_sender) >= LIMITS.broadPerSender.max) {
    const s = wait(counts.broad_sender_oldest, LIMITS.broadPerSender.windowMs);
    return { message: `You can mention everyone or people online 3 times an hour in this room. Try again in ${minutes(s)} min.`, retryAfterSeconds: s };
  }
  if (broad && Number(counts.broad_room) >= LIMITS.broadPerRoom.max) {
    const s = wait(counts.broad_room_oldest, LIMITS.broadPerRoom.windowMs);
    return { message: `This room has had 10 mentions of everyone or people online in the last hour. Try again in ${minutes(s)} min.`, retryAfterSeconds: s };
  }
  if (targeted && Number(counts.targeted_sender) >= LIMITS.targetedPerSender.max) {
    const s = wait(counts.targeted_sender_oldest, LIMITS.targetedPerSender.windowMs);
    return { message: `You can mention Admins or a role 5 times every 10 minutes in this room. Try again in ${minutes(s)} min.`, retryAfterSeconds: s };
  }
  return null;
}

export async function insertGroupMentionRows(db, { messageId, channelId, userId, groups }) {
  if (!groups.length) return;
  await db.query(
    `INSERT INTO message_group_mentions (message_id, channel_id, kind, role_id, mention_key, label, created_by, created_at)
     SELECT $1, $2, g.kind, g.role_id, g.mention_key, g.label, $3, clock_timestamp()
       FROM jsonb_to_recordset($4::jsonb) AS g(kind TEXT, role_id UUID, mention_key TEXT, label TEXT)
     ON CONFLICT (message_id, mention_key) DO UPDATE SET removed_at = NULL`,
    [messageId, channelId, userId, JSON.stringify(groups.map(g => ({ kind: g.kind, role_id: g.roleId, mention_key: g.key, label: g.label })))],
  );
}

// ── Personal mention candidates ─────────────────────────────────────────────
// Only people who can access this room right now. Pair chats keep their own
// rule: the pair's members.
export async function resolveMentionCandidates({ channelKind, channelId, hiveId, wantedIds, db = { query } }) {
  const ids = [...new Set((wantedIds ?? []).filter(isUuid).map(id => id.toLowerCase()))];
  if (!ids.length) return [];
  const { rows } = channelKind === 'pair'
    ? await db.query(
        `SELECT hcm.user_id, pr.full_name FROM hive_channel_members hcm
           LEFT JOIN profiles pr ON pr.user_id = hcm.user_id
          WHERE hcm.channel_id = $1 AND hcm.user_id = ANY($2::uuid[])`,
        [channelId, ids],
      )
    : await db.query(
        `SELECT hm.user_id, pr.full_name FROM hive_members hm
           LEFT JOIN profiles pr ON pr.user_id = hm.user_id
          WHERE hm.hive_id = $1 AND hm.membership_status = 'active' AND hm.user_id = ANY($2::uuid[])
            AND hive_room_can_access($3, hm.user_id)`,
        [hiveId, ids, channelId],
      );
  return rows;
}

// ── Claiming ────────────────────────────────────────────────────────────────
// Works out who each active group mention reaches (access checked now), picks
// the most specific reason per person, drops the sender, and claims. Returns
// only the newly-claimed people: [{ user_id, reason, label }].
// A message from before this release has personal mention rows but no alert
// rows. Count those people as already alerted. This must run before an edit
// changes message_mentions, or a person added (or removed) by the edit is
// counted wrongly. It is a no-op once the message has any alert row.
export async function seedLegacyMentionAlerts(db, messageId) {
  await db.query(
    `INSERT INTO message_mention_alerts (message_id, user_id)
     SELECT mm.message_id, mm.user_id FROM message_mentions mm
      WHERE mm.message_id = $1
        AND NOT EXISTS (SELECT 1 FROM message_mention_alerts a WHERE a.message_id = $1)
     ON CONFLICT DO NOTHING`,
    [messageId],
  );
}

export async function claimMentionAlerts(db, { messageId, hiveId, channelId, senderId, people = [], groups = [], legacySeed = false }) {
  const best = new Map();
  const offer = (userId, reason, label) => {
    if (!userId || userId === senderId) return;
    const current = best.get(userId);
    if (!current || RANK[reason] < RANK[current.reason]) best.set(userId, { user_id: userId, reason, label });
  };
  for (const person of people) offer(person.user_id, 'person', null);
  if (groups.length) {
    const wantsAll = groups.some(g => BROAD.has(g.kind));
    const wantsAdmins = groups.some(g => g.kind === 'admins');
    const roleIds = groups.filter(g => g.kind === 'role' && g.roleId).map(g => g.roleId);
    const { rows } = await db.query(
      `SELECT hm.user_id, hm.role, hm.collab_role_id FROM hive_members hm
         JOIN users u ON u.user_id = hm.user_id AND u.account_status = 'active'
        WHERE hm.hive_id = $1 AND hm.membership_status = 'active' AND hm.user_id <> $2
          AND ($4 OR ($5 AND hm.role IN ('owner','admin')) OR hm.collab_role_id = ANY($6::uuid[]))
          AND hive_room_can_access($3, hm.user_id)`,
      [hiveId, senderId, channelId, wantsAll, wantsAdmins, roleIds],
    );
    const online = groups.some(g => g.kind === 'here') ? visibleOnlineUserIds(hiveId) : new Set();
    for (const group of groups) {
      for (const row of rows) {
        if (group.kind === 'everyone') offer(row.user_id, 'everyone', group.label);
        else if (group.kind === 'here' && online.has(row.user_id)) offer(row.user_id, 'here', group.label);
        else if (group.kind === 'admins' && STAFF.has(row.role)) offer(row.user_id, 'admins', group.label);
        else if (group.kind === 'role' && row.collab_role_id === group.roleId) offer(row.user_id, 'role', group.label);
      }
    }
  }
  // A message from before this release has personal mentions but no claim
  // rows: count those mentions as already told before the first claim, so an
  // edit never repeats them. No one-time backfill runs; this is per message.
  if (legacySeed) await seedLegacyMentionAlerts(db, messageId);
  if (!best.size) return [];
  const { rows: claimed } = await db.query(
    `INSERT INTO message_mention_alerts (message_id, user_id)
     SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING RETURNING user_id`,
    [messageId, [...best.keys()]],
  );
  return claimed.map(row => best.get(row.user_id));
}

// ── Delivery (after the response) ───────────────────────────────────────────
function roomName(row) {
  return row?.is_default && String(row.name).toLowerCase() === 'general' ? 'General' : row?.name ?? 'chat';
}

export function mentionAlertTitle({ reason, label, actorName, room, pair, restricted }) {
  if (pair) return `${actorName} mentioned you in a private chat`;
  if (restricted) return `${actorName} mentioned you in a private room`;
  if (reason === 'everyone') return `${actorName} mentioned everyone in ${room}`;
  if (reason === 'here') return `${actorName} mentioned people online in ${room}`;
  if (reason === 'admins' || reason === 'role') return `${actorName} mentioned ${label} in ${room}`;
  return `${actorName} mentioned you in ${room}`;
}

const BATCH = 25;

export async function deliverMentionAlerts({
  claimed, hiveId, channelId, messageId, senderId, senderName, text, format = 'plain', replyToMessageId = null,
}) {
  if (!claimed?.length) return { sent: 0, failed: 0 };
  let sent = 0;
  let failed = 0;
  try {
    const ids = claimed.map(c => c.user_id);
    const [{ rows: [room] }, { rows: checks }] = await Promise.all([
      query('SELECT name, is_default, kind, access_mode FROM hive_channels WHERE channel_id = $1', [channelId]),
      // Every setting for every recipient in one read: account mute, room mute,
      // thread mute, the Hive's mentions switch, blocks, and live room access.
      query(
        `SELECT u.user_id
           FROM unnest($1::uuid[]) AS r(user_id)
           JOIN users u ON u.user_id = r.user_id AND u.account_status = 'active'
           LEFT JOIN hive_room_message_prefs rp ON rp.channel_id = $2 AND rp.user_id = u.user_id
           LEFT JOIN hive_thread_message_prefs tp ON tp.message_id = $4 AND tp.user_id = u.user_id
           LEFT JOIN hive_notification_prefs np ON np.hive_id = $3 AND np.user_id = u.user_id
          WHERE u.message_notifications <> 'muted'
            AND COALESCE(rp.mode, 'inherit') <> 'muted'
            AND COALESCE(tp.mode, 'default') <> 'muted'
            AND COALESCE(np.mentions, $6) = TRUE
            AND hive_room_can_access($2, u.user_id)
            AND NOT EXISTS (SELECT 1 FROM user_blocks b
              WHERE (b.blocker_id = u.user_id AND b.blocked_id = $5) OR (b.blocked_id = u.user_id AND b.blocker_id = $5))`,
        [ids, channelId, hiveId, replyToMessageId, senderId, NOTIF_DEFAULTS.mentions],
      ),
    ]);
    if (!room) return { sent, failed };
    const allowed = new Set(checks.map(row => row.user_id));
    // Group mentions skip people who have the room open; a personal mention
    // still reaches them, as before.
    const viewing = new Set();
    if (claimed.some(c => c.reason !== 'person')) {
      try {
        const sockets = await getIO().in(`hive:${hiveId}:ch:${channelId}`).fetchSockets();
        for (const s of sockets) if (s.data?.userId) viewing.add(s.data.userId);
      } catch { /* no socket server in scripts */ }
    }
    const pair = room.kind === 'pair';
    const restricted = room.kind === 'room' && room.access_mode !== 'all';
    const body = pair || restricted || !text ? null : messageExcerpt(text, format, 140) || null;
    const link = `/hive/${hiveId}/chat/${channelId}?message=${messageId}`;
    const targets = claimed.filter(c => allowed.has(c.user_id) && (c.reason === 'person' || !viewing.has(c.user_id)));
    for (let i = 0; i < targets.length; i += BATCH) {
      const results = await Promise.allSettled(targets.slice(i, i + BATCH).map(target => createNotification({
        userId: target.user_id, type: 'mention', category: 'mentions',
        title: mentionAlertTitle({ ...target, actorName: senderName, room: roomName(room), pair, restricted }),
        body, hiveId, actorUserId: senderId, link,
        skipPrefsCheck: true, skipBlockCheck: true,
      })));
      for (const result of results) {
        if (result.status === 'fulfilled') sent += 1;
        else { failed += 1; console.error('[mentions/deliver] one alert failed', result.reason?.code ?? result.reason?.message); }
      }
    }
  } catch (error) {
    console.error('[mentions/deliver]', error.code ?? error.message);
  }
  return { sent, failed };
}

// ── Display data ────────────────────────────────────────────────────────────
// The mentions each viewer can see on a message, and whether they include
// that viewer. @here is "me" only for someone actually alerted.
export const GROUP_MENTIONS_SQL = `
  LEFT JOIN LATERAL (
    SELECT json_agg(json_build_object(
      'kind', g.kind, 'role_id', g.role_id, 'label', g.label,
      'includes_me', CASE
        WHEN $VIEWER::uuid IS NULL THEN NULL
        WHEN g.kind = 'everyone' THEN TRUE
        WHEN g.kind = 'here' THEN EXISTS (SELECT 1 FROM message_mention_alerts a WHERE a.message_id = g.message_id AND a.user_id = $VIEWER::uuid)
        WHEN g.kind = 'admins' THEN EXISTS (SELECT 1 FROM hive_members v WHERE v.hive_id = m.hive_id AND v.user_id = $VIEWER::uuid AND v.membership_status = 'active' AND v.role IN ('owner','admin'))
        ELSE EXISTS (SELECT 1 FROM hive_members v WHERE v.hive_id = m.hive_id AND v.user_id = $VIEWER::uuid AND v.membership_status = 'active' AND v.collab_role_id = g.role_id)
      END) ORDER BY g.created_at) AS group_mentions
    FROM message_group_mentions g WHERE g.message_id = m.message_id AND g.removed_at IS NULL
  ) gm ON true`;
