import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import * as Sentry from '@sentry/node';
import { parseCookie } from 'cookie';
import { query } from '../db/index.js';
import { requireMembership } from '../lib/hiveMembership.js';
import { requireChannelAccess } from '../lib/hiveChannels.js';
import { readAccountSession } from '../lib/accountSessions.js';
import { touchLastActive, touchActiveDay } from '../lib/activity.js';
import { relayTyping } from '../controllers/dmController.js';
import { runHiveLiveRevocationJob } from '../lib/hiveLiveRevocation.js';

const DM_TYPING_INTERVAL_MS = 2000;

let io = null;

// hiveId → Map<userId, Set<socketId>>
const presence = new Map();

// userId → 'online' | 'away' | 'busy' | 'invisible'
// Hydrated from DB on connect; kept in sync by set_status events.
const userStatus = new Map();

const VALID_STATUSES = new Set(['online', 'away', 'busy', 'invisible']);

export function getIO() {
  if (!io) throw new Error('Socket.IO not initialized');
  return io;
}

export function publishHiveChatBackground(hiveId, background, appearance) {
  io?.to(`hive:${hiveId}`).emit('hive_chat_background_updated', {
    hive_id: hiveId, chat_background: background, chat_appearance: appearance,
  });
}

// For events only that one user's own other devices need (e.g. read-state
// sync) — no access check needed, since a user's own sockets already have
// whatever access they have. NOT for anything other Hive members should see.
export function emitToUser(userId, event, payload) {
  io?.to(`user:${userId}`).emit(event, payload);
}

export async function emitAuthorizedChannelEvent(hiveId, channelId, event, payload, excludedSocketId = null) {
  if (!io) return;
  const room = `hive:${hiveId}:ch:${channelId}`;
  const sockets = await io.in(room).fetchSockets();
  if (!sockets.length) return;
  const candidates = [...new Set(sockets.map(socket => socket.data.userId).filter(Boolean))];
  const { rows } = await query(
    `SELECT viewer_id FROM unnest($2::uuid[]) AS viewer_id WHERE hive_room_can_access($1, viewer_id)`,
    [channelId, candidates],
  );
  const allowed = new Set(rows.map(row => row.viewer_id));
  for (const socket of sockets) {
    if (socket.id !== excludedSocketId && allowed.has(socket.data.userId)) socket.emit(event, payload);
  }
}

// Same batched-access-check shape as emitAuthorizedChannelEvent, but for
// events a Hive-wide unread badge needs even when the viewer does not have
// that specific room open — e.g. a new message bumping a restricted room's
// sidebar count. Audience is hive:${hiveId} (joined by anyone viewing any
// page of the Hive), filtered per-candidate against hive_room_can_access for
// the message's own channel so a restricted room's activity never reaches a
// socket that cannot see that room.
export async function emitAuthorizedHiveEvent(hiveId, channelId, event, payload, excludedUserId = null) {
  if (!io) return;
  const sockets = await io.in(`hive:${hiveId}`).fetchSockets();
  if (!sockets.length) return;
  const candidates = [...new Set(sockets.map(socket => socket.data.userId).filter(Boolean))];
  const { rows } = await query(
    `SELECT viewer_id FROM unnest($2::uuid[]) AS viewer_id WHERE hive_room_can_access($1, viewer_id)`,
    [channelId, candidates],
  );
  const allowed = new Set(rows.map(row => row.viewer_id));
  for (const socket of sockets) {
    if (socket.data.userId !== excludedUserId && allowed.has(socket.data.userId)) socket.emit(event, payload);
  }
}

export async function reconcileRoomAccess(hiveId, channelId = null, userId = null) {
  if (!io) return;
  const prefix = `hive:${hiveId}:ch:`;
  const audience = userId ? [`user:${userId}`] : [`hive:${hiveId}`];
  if (!userId && channelId) audience.push(prefix + channelId);
  const sockets = await io.in(audience).fetchSockets();
  await Promise.all(sockets.map(async socket => {
    const viewer = socket.data.userId;
    const joined = [...socket.rooms].filter(room => room.startsWith(prefix) &&
      (!channelId || room === prefix + channelId));
    for (const room of joined) {
      const roomId = room.slice(prefix.length);
      const { rows: [access] } = await query(
        `SELECT hive_room_can_access(channel_id, $2)
           AND NOT (channel_type IN ('voice', 'video') AND archived_at IS NOT NULL) AS allowed
         FROM hive_channels WHERE channel_id = $1`, [roomId, viewer],
      );
      if (!access?.allowed) {
        await socket.leave(room);
        socket.emit('room_access_revoked', { hive_id: hiveId, channel_id: roomId });
        void runHiveLiveRevocationJob(hiveId, viewer).catch(() => {});
      }
    }
    socket.emit('room_access_changed', { hive_id: hiveId });
  }));
}

export function publishRoomPostingPolicy(hiveId, channel) {
  io?.to(`hive:${hiveId}`).emit('room_posting_policy_updated', {
    hive_id: hiveId, channel_id: channel.channel_id,
    staff_posts_only: channel.staff_posts_only, attachments_disabled: channel.attachments_disabled,
  });
}

export function publishHiveChatWallpaper(hiveId) {
  io?.to(`hive:${hiveId}`).emit('hive_chat_wallpaper_updated', { hive_id: hiveId });
}

// Build the presence payload for a hive, omitting invisible members.
// Other clients must never learn that an invisible user is connected.
function _buildPresence(hiveId) {
  const hivePres = presence.get(hiveId);
  if (!hivePres) return { online_user_ids: [], presence: [] };

  const presenceArr = [];
  const onlineIds   = [];

  for (const [uid] of hivePres) {
    const status = userStatus.get(uid) ?? 'online';
    if (status === 'invisible') continue;
    onlineIds.push(uid);
    presenceArr.push({ user_id: uid, status });
  }

  return { online_user_ids: onlineIds, presence: presenceArr };
}

// The people shown as online in this Hive right now — exactly the set
// _buildPresence broadcasts, so invisible members are never included. Used
// for @here (Prompt 125). Never log or return who was left out.
export function visibleOnlineUserIds(hiveId) {
  return new Set(_buildPresence(hiveId).online_user_ids);
}

function _removePresence(hiveId, userId, socketId) {
  const hivePres = presence.get(hiveId);
  if (!hivePres) return;

  const userSockets = hivePres.get(userId);
  if (userSockets) {
    userSockets.delete(socketId);
    if (userSockets.size === 0) hivePres.delete(userId);
  }

  if (io) {
    const payload = _buildPresence(hiveId);
    io.to(`hive:${hiveId}`).emit('presence_update', { hive_id: hiveId, ...payload });
  }
}

// Force-close all sockets belonging to a user (call after version bump on logout / pw reset).
export function disconnectUserSockets(userId) {
  if (!io) return;
  io.in(`user:${userId}`).disconnectSockets(true);
}

export function disconnectAccountSession(sessionId) {
  io?.in(`session:${sessionId}`).disconnectSockets(true);
}

// Kick a user from a hive room without disconnecting their socket.
// Called by hivesController after setting membership_status = 'removed'.
export async function evictUserFromHive(hiveId, userId) {
  const mediaRemoval = runHiveLiveRevocationJob(hiveId, userId).catch(() => {
    console.error('[hive-live] Immediate revocation failed. Queued work will be retried.');
  });
  if (!io) return mediaRemoval;
  const room = `hive:${hiveId}`;

  // Leave the hive room
  io.in(`user:${userId}`).socketsLeave(room);

  // Leave all channel rooms for this hive
  const chPrefix = `hive:${hiveId}:ch:`;
  try {
    const sockets = await io.in(`user:${userId}`).fetchSockets();
    for (const s of sockets) {
      for (const r of s.rooms) {
        if (r.startsWith(chPrefix)) s.leave(r);
      }
    }
  } catch { /* non-fatal */ }

  // Clean up presence
  const hivePres = presence.get(hiveId);
  if (hivePres) {
    hivePres.delete(userId);
    const payload = _buildPresence(hiveId);
    io.to(room).emit('presence_update', { hive_id: hiveId, ...payload });
  }

  // Tell the evicted user their access is gone
  io.to(`user:${userId}`).emit('hive_access_revoked', { hive_id: hiveId });
  await mediaRemoval;
}

export function initSocket(httpServer, allowedOrigins) {
  io = new Server(httpServer, {
    cors: {
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
        callback(new Error('Not allowed by CORS'));
      },
      credentials: true,
    },
  });

  // JWT auth via cookie on every connection — also checks token_version so revoked
  // sessions (after logout or password reset) cannot establish a new socket.
  io.use(async (socket, next) => {
    try {
      const cookies = parseCookie(socket.handshake.headers.cookie ?? '');
      const payload = await readAccountSession(cookies.token);
      if (!payload) return next(new Error('Unauthorized'));
      socket.data.sessionId = payload.sid;

      // Waitlist gate (Prompt 89) — a waiting user has nothing to connect a
      // socket for (chat, presence, notifications all live behind a Hive).
      const { rows: [u] } = await query('SELECT access_status FROM users WHERE user_id = $1', [payload.userId]);
      if (u?.access_status === 'waiting') {
        return next(new Error('waitlisted'));
      }

      socket.data.userId = payload.userId;
      next();
    } catch (err) {
      // A bad/expired/missing token is the overwhelmingly common case here
      // and not worth an alert; only report when it's something else.
      if (!(err instanceof jwt.JsonWebTokenError)) {
        Sentry.captureException(err, { tags: { socketEvent: 'auth' } });
      }
      next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.data.userId;

    const token = parseCookie(socket.handshake.headers.cookie ?? '').token;
    const revalidate = async () => Boolean(await readAccountSession(token).catch(() => null));
    socket.use(async (_packet, next) => {
      if (await revalidate()) return next();
      socket.disconnect(true);
    });
    const timer = setInterval(async () => {
      if (!(await revalidate())) socket.disconnect(true);
    }, 15_000);
    socket.once('disconnect', () => clearInterval(timer));

    // Personal room — used for targeted events (access revocation, DMs, etc.)
    socket.join(`user:${userId}`);
    if (socket.data.sessionId) socket.join(`session:${socket.data.sessionId}`);
    touchLastActive(userId);
    touchActiveDay(userId);

    // Lazy-load display name and stored presence status once per connection.
    // LEFT JOIN profiles so presence_status loads even before profile setup.
    //
    // This must NOT be awaited before the handlers below are registered. This
    // callback used to be `async` and awaited this query first, so for the
    // 80-600ms it took, the socket had no 'join_hive_room' listener at all —
    // and socket.io drops packets that arrive with no listener. The client
    // emits its first join the instant the connection opens, which landed
    // squarely in that window, so the very first join was silently lost: the
    // socket never entered the hive room, presence stayed empty, typing was
    // dropped by the room guard, and set_status had no room to rebroadcast to.
    query(
      `SELECT p.full_name, u.presence_status
       FROM users u LEFT JOIN profiles p ON p.user_id = u.user_id
       WHERE u.user_id = $1`,
      [userId],
    ).then(({ rows: [p] }) => {
      socket.data.fullName = p?.full_name ?? null;
      if (p?.presence_status) userStatus.set(userId, p.presence_status);
    }).catch(() => { /* non-fatal */ });

    // ── join_hive_room ───────────────────────────────────────────────────────
    // Idempotent: joining a room the socket is already in is a no-op, and the
    // presence Set keys on socket.id so a repeat add changes nothing.
    socket.on('join_hive_room', async ({ hiveId } = {}, ack) => {
      try {
        if (!hiveId) throw Object.assign(new Error('hiveId is required.'), { status: 400 });
        await requireMembership(hiveId, userId);
        const { rowCount: visibleHive } = await query(
          "SELECT 1 FROM hives WHERE hive_id = $1 AND hive_status <> 'deleted'", [hiveId],
        );
        if (!visibleHive) throw Object.assign(new Error('Hive not found.'), { status: 404 });
        // A socket must stop receiving paid content at its entitlement boundary,
        // even if it stays connected and never makes another HTTP request.
        const armPaidExpiry = async () => {
          const { rows: [paid] } = await query(`SELECT s.access_until FROM billing_subscriptions s
            JOIN hive_members hm ON hm.hive_id=s.hive_id AND hm.user_id=s.user_id
            WHERE s.hive_id=$1 AND s.user_id=$2 AND hm.role<>'owner' AND NOT s.access_revoked
            ORDER BY s.access_until DESC NULLS LAST LIMIT 1`, [hiveId,userId]);
          if (!paid) return;
          const timer = setTimeout(async () => {
            try { await requireMembership(hiveId,userId); await armPaidExpiry(); }
            catch { socket.disconnect(true); }
          }, Math.max(1, Math.min(86400000, new Date(paid.access_until).getTime()-Date.now()+10)));
          timer.unref();
          socket.once('disconnect', () => clearTimeout(timer));
        };
        await armPaidExpiry();

        const room = `hive:${hiveId}`;
        socket.join(room);

        if (!presence.has(hiveId)) presence.set(hiveId, new Map());
        const hivePres = presence.get(hiveId);
        if (!hivePres.has(userId)) hivePres.set(userId, new Set());
        hivePres.get(userId).add(socket.id);

        // Broadcast updated presence (invisible users excluded)
        const payload = _buildPresence(hiveId);
        io.to(room).emit('presence_update', { hive_id: hiveId, ...payload });

        const myStatus = userStatus.get(userId) ?? 'online';
        if (typeof ack === 'function') {
          ack({ ok: true, ...payload, your_status: myStatus });
        }
      } catch (err) {
        // Same rule as the HTTP error handler: a deliberate 4xx's message is
        // safe to echo back; anything else (e.g. a DB error from a malformed
        // hiveId) is never written for a client to read.
        if (typeof ack === 'function') {
          ack(err.status && err.status < 500
            ? { error: err.message }
            : { error: 'Something went wrong. Please try again.' });
        }
        if (err.status !== 400 && err.status !== 403 && err.status !== 404) {
          Sentry.captureException(err, { tags: { socketEvent: 'join_hive_room' } });
        }
      }
    });

    // ── leave_hive_room ──────────────────────────────────────────────────────
    // Harmless when the socket is not in the room: socket.leave is a no-op and
    // _removePresence only touches entries that exist.
    socket.on('leave_hive_room', ({ hiveId } = {}) => {
      try {
        if (!hiveId) return;
        socket.leave(`hive:${hiveId}`);
        _removePresence(hiveId, userId, socket.id);
      } catch (err) {
        Sentry.captureException(err, { tags: { socketEvent: 'leave_hive_room' } });
      }
    });

    // ── join_channel / leave_channel ─────────────────────────────────────────
    // A pair channel's room additionally requires the socket's own user be
    // one of its members — without this, any Hive member could join a pair
    // channel's socket room by id and silently receive every future
    // receive_message / poll_updated broadcast meant for just the two of them.
    socket.on('join_channel', async ({ hiveId, channelId } = {}, ack) => {
      try {
        await requireMembership(hiveId, userId);
        await requireChannelAccess(hiveId, channelId, userId);
        socket.join(`hive:${hiveId}:ch:${channelId}`);
        if (typeof ack === 'function') ack({ ok: true });
      } catch (err) {
        if (typeof ack === 'function') {
          ack(err.status && err.status < 500
            ? { error: err.message }
            : { error: 'Something went wrong. Please try again.' });
        }
        if (err.status !== 400 && err.status !== 403 && err.status !== 404) {
          Sentry.captureException(err, { tags: { socketEvent: 'join_channel' } });
        }
      }
    });

    socket.on('leave_channel', ({ hiveId, channelId } = {}) => {
      try {
        socket.leave(`hive:${hiveId}:ch:${channelId}`);
      } catch (err) {
        Sentry.captureException(err, { tags: { socketEvent: 'leave_channel' } });
      }
    });

    // ── set_status ───────────────────────────────────────────────────────────
    socket.on('set_status', async ({ status } = {}, ack) => {
      try {
        if (!VALID_STATUSES.has(status)) {
          if (typeof ack === 'function') ack({ error: 'Invalid status.' });
          return;
        }

        userStatus.set(userId, status);

        // Persist to DB (non-blocking — we already updated in-memory)
        query(`UPDATE users SET presence_status = $1 WHERE user_id = $2`, [status, userId])
          .catch(e => {
            console.error('[socket/set_status] DB write failed:', e);
            Sentry.captureException(e, { tags: { socketEvent: 'set_status' } });
          });

        // Rebroadcast updated presence to every hive this socket has joined.
        // Channel rooms are named hive:<hiveId>:ch:<channelId> and so also start
        // with "hive:". Treating one as a hive room sliced a bogus id, built an
        // empty presence from it and broadcast that to everyone in the channel —
        // which is why one user changing status emptied everybody's Online Now.
        for (const room of socket.rooms) {
          if (!room.startsWith('hive:')) continue;
          const hiveId = room.slice(5);
          if (hiveId.includes(':')) continue;      // a channel room, not a hive room
          const payload = _buildPresence(hiveId);
          io.to(room).emit('presence_update', { hive_id: hiveId, ...payload });
        }

        if (typeof ack === 'function') ack({ ok: true, status });
      } catch (err) {
        Sentry.captureException(err, { tags: { socketEvent: 'set_status' } });
      }
    });

    // ── typing ───────────────────────────────────────────────────────────────
    function relayRoomTyping({ hiveId, channelId } = {}, typing) {
      if (!hiveId || !channelId) return;
      const room = `hive:${hiveId}:ch:${channelId}`;
      if (!socket.rooms.has(room)) return;
      void requireChannelAccess(hiveId, channelId, userId)
        .then(() => emitAuthorizedChannelEvent(hiveId, channelId, 'typing_update', {
          hive_id: hiveId, channel_id: channelId, user_id: userId, full_name: socket.data.fullName, typing,
        }, socket.id)).catch(() => {});
    }
    socket.on('typing_start', payload => relayRoomTyping(payload ?? {}, true));
    socket.on('typing_stop', payload => relayRoomTyping(payload ?? {}, false));

    socket.on('dm_typing', ({ conversationId } = {}) => {
      const now = Date.now();
      if (now - (socket.data.lastDmTypingAt ?? 0) < DM_TYPING_INTERVAL_MS) return;
      socket.data.lastDmTypingAt = now;
      relayTyping(userId, conversationId).catch((err) => {
        Sentry.captureException(err, { tags: { socketEvent: 'dm_typing' } });
      });
    });

    // ── disconnect ───────────────────────────────────────────────────────────
    socket.on('disconnect', () => {
      try {
        for (const [hiveId] of presence.entries()) {
          _removePresence(hiveId, userId, socket.id);
        }
      } catch (err) {
        Sentry.captureException(err, { tags: { socketEvent: 'disconnect' } });
      }
    });
  });

  return io;
}
