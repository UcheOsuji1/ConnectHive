import { publishRoomPostingPolicy, reconcileRoomAccess } from '../realtime/socket.js';
import { replaceChatTokens, sqlChatText } from '../lib/messageExcerpt.js';
import { isUuid } from '../lib/isUuid.js';
import { query, getClient } from '../db/index.js';
import { getMembership, requireMembership } from '../lib/hiveMembership.js';
import { getCategoryConfig, getProjectRooms } from '../lib/categoryConfig.js';
import { enqueueRoomAccessRevocations, hiveLiveRevocationEnabled } from '../lib/hiveLiveRevocation.js';
import { PROJECT_TYPES } from '../lib/collabVocabulary.js';

// First selected project type's starter rooms + its label — label is null
// for the fallback bucket (no type to name), in which case the card keeps
// its plain, category-less title, same as every other category today.
function projectRoomsAndLabel(projectTypes) {
  const key = Array.isArray(projectTypes) && projectTypes.length ? projectTypes[0] : null;
  const label = key ? (PROJECT_TYPES.find(t => t.key === key)?.label ?? null) : null;
  return { rooms: getProjectRooms(projectTypes), label };
}

async function readRoomAccess(client, hiveId, body) {
  const { access_mode: mode, access_member_ids: members = [], access_role_ids: roles = [] } = body;
  if (!['all', 'members', 'roles', 'staff'].includes(mode) ||
      [members, roles].some(ids => !Array.isArray(ids) || ids.length > 200 || !ids.every(isUuid))) {
    throw Object.assign(new Error('Choose a valid room access mode and audience.'), { status: 400 });
  }
  const memberIds = mode === 'members' ? [...new Set(members.map(id => id.toLowerCase()))] : [];
  const roleIds = mode === 'roles' ? [...new Set(roles.map(id => id.toLowerCase()))] : [];
  const { rows: [valid] } = await client.query(
    `SELECT
       (SELECT COUNT(*)::int FROM hive_members WHERE hive_id = $1 AND membership_status = 'active'
          AND user_id = ANY($2::uuid[])) AS members,
       (SELECT COUNT(*)::int FROM hive_roles WHERE hive_id = $1 AND role_id = ANY($3::uuid[])) AS roles`,
    [hiveId, memberIds, roleIds],
  );
  if (valid.members !== memberIds.length || valid.roles !== roleIds.length ||
      (mode === 'members' && !memberIds.length) || (mode === 'roles' && !roleIds.length)) {
    throw Object.assign(new Error('Select active members or roles from this Hive.'), { status: 400 });
  }
  return [mode, memberIds, roleIds];
}

export const listChannels = async (req, res) => {
  try {
    const hiveId = req.params.id;
    const membership = await requireMembership(hiveId, req.userId);

    // The Manage Hive > Rooms table needs archived rooms too, to offer
    // restore — everywhere else (the chat rail) only ever wants live ones.
    const includeArchived = req.query.includeArchived === 'true';

    const { rows } = await query(
      `SELECT channel_id, hive_id, name, description, channel_type, is_default, position, icon, room_section, background_preset, staff_posts_only, attachments_disabled,
              archived_at, access_mode
              ${['owner', 'admin'].includes(membership.role) ? ', access_member_ids, access_role_ids' : ''}
       FROM   hive_channels
       WHERE  hive_id = $1 AND kind = 'room' AND hive_room_can_access(channel_id, $2)
         ${includeArchived ? '' : 'AND archived_at IS NULL'}
       ORDER  BY (archived_at IS NOT NULL) ASC, position ASC, created_at ASC`,
      [hiveId, req.userId],
    );
    res.json({ channels: rows });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[channels/list]', err);
    res.status(500).json({ error: 'Failed to load channels.' });
  }
};

export const createChannel = async (req, res) => {
  try {
    const hiveId = req.params.id;
    const mem = await getMembership(hiveId, req.userId);
    if (!mem || !['owner', 'admin'].includes(mem.role)) {
      return res.status(403).json({ error: 'Only owners and admins can create rooms.' });
    }

    const { name, description, channel_type = 'text' } = req.body ?? {};
    const trimmedName = typeof name === 'string' ? name.trim() : '';
    if (!trimmedName) return res.status(400).json({ error: 'Room name is required.' });
    if (trimmedName.length > 32) {
      return res.status(400).json({ error: 'Room name must be 32 characters or fewer.' });
    }

    const mediaRoom = ['voice', 'video'].includes(channel_type);
    const { icon, room_section: section } = req.body ?? {};
    const VALID_TYPES = new Set(['text', 'announcement', 'resource', 'planning', 'voice', 'video']);
    if (mediaRoom && !hiveLiveRevocationEnabled()) {
      return res.status(503).json({ error: 'Hive Live is unavailable.' });
    }
    if ((description != null && (typeof description !== 'string' || description.length > 500)) ||
        (icon != null && (typeof icon !== 'string' || [...icon].length > 8)) ||
        (section != null && (typeof section !== 'string' || section.trim().length > 36))) {
      return res.status(400).json({ error: 'Choose a description, icon and section within their length limits.' });
    }
    if (!VALID_TYPES.has(channel_type)) {
      return res.status(400).json({ error: 'Invalid room type.' });
    }

    const { rows: [{ maxPos }] } = await query(
      `SELECT COALESCE(MAX(position), -1) AS "maxPos"
       FROM   hive_channels
       WHERE  hive_id = $1 AND archived_at IS NULL AND kind = 'room'`,
      [hiveId],
    );

    const [mode, memberIds, roleIds] = await readRoomAccess({ query }, hiveId, {
      access_mode: 'all', ...req.body,
    });
    const { rows: [ch] } = await query(
      `INSERT INTO hive_channels (hive_id, name, description, channel_type, is_default, position,
                                  access_mode, access_member_ids, access_role_ids, icon, room_section)
       VALUES ($1, $2, $3, $4, FALSE, $5, $6, $7, $8, $9, $10)
       RETURNING channel_id, hive_id, name, description, channel_type, is_default, position, access_mode, icon, room_section`,
      [hiveId, trimmedName, description ?? null, channel_type, Number(maxPos) + 1, mode, memberIds, roleIds, icon || null, section?.trim() || null],
    );
    if (mediaRoom) await reconcileRoomAccess(hiveId, ch.channel_id).catch(error =>
      console.error('[channels/create-reconcile]', error.code ?? error.name));
    res.status(201).json(ch);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A room with that name already exists in this Hive.' });
    }
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[channels/create]', err);
    res.status(500).json({ error: 'Failed to create room.' });
  }
};

export const updateChannel = async (req, res) => {
  try {
    const { id: hiveId, channelId } = req.params;
    const mem = await getMembership(hiveId, req.userId);
    if (!mem || !['owner', 'admin'].includes(mem.role)) {
      return res.status(403).json({ error: 'Only owners and admins can update rooms.' });
    }

    const { rows: [existing] } = await query(
      `SELECT channel_id, is_default, archived_at
       FROM   hive_channels WHERE channel_id = $1 AND hive_id = $2 AND kind = 'room'`,
      [channelId, hiveId],
    );
    if (!existing || existing.archived_at) {
      return res.status(404).json({ error: 'Room not found.' });
    }

    const body = req.body ?? {};
    const { name, description, icon, room_section: section, background_preset: background } = body;
    for (const key of ['staff_posts_only', 'attachments_disabled']) {
      if (Object.hasOwn(body, key) && typeof body[key] !== 'boolean') {
        return res.status(400).json({ error: 'Room permissions must be true or false.' });
      }
    }
    if (name !== undefined && (typeof name !== 'string' || name.trim().length > 32)) {
      return res.status(400).json({ error: 'Room name must be 32 characters or fewer.' });
    }
    if (section != null && (typeof section !== 'string' || section.trim().length > 36)) {
      return res.status(400).json({ error: 'Room sections must be 36 characters or fewer.' });
    }
    if (background != null && !['classic', 'gold-glow', 'noir'].includes(background)) {
      return res.status(400).json({ error: 'Choose an available room background.' });
    }
    if (icon != null && (typeof icon !== 'string' || [...icon].length > 8)) {
      return res.status(400).json({ error: 'Choose a short room icon.' });
    }
    if (description != null && (typeof description !== 'string' || description.length > 500)) {
      return res.status(400).json({ error: 'Room description must be 500 characters or fewer.' });
    }

    const policyChange = Object.hasOwn(body, 'access_mode');
    const client = await getClient();
    let updated;
    try {
      await client.query('BEGIN');
      if (policyChange) await client.query(
        'SELECT channel_id FROM hive_channels WHERE channel_id = $1 AND hive_id = $2 FOR UPDATE',
        [channelId, hiveId],
      );
      const access = policyChange ? await readRoomAccess(client, hiveId, body) : [null, [], []];
      if (existing.is_default && policyChange && access[0] !== 'all') {
        throw Object.assign(new Error('General must remain available to the Hive.'), { status: 400 });
      }
      if (access[0] === 'all') {
        const { rowCount } = await client.query(
          `SELECT 1 FROM messages m JOIN message_attachments a USING (message_id)
            WHERE m.channel_id = $1 AND a.private_image_id IS NOT NULL LIMIT 1`, [channelId],
        );
        if (rowCount) throw Object.assign(new Error('A room with private images cannot be opened to the whole Hive.'), { status: 409 });
      }
      ({ rows: [updated] } = await client.query(
      `UPDATE hive_channels
       SET name = COALESCE(NULLIF($1, ''), name),
           description = CASE WHEN $3 THEN $2 ELSE description END,
           icon = CASE WHEN $5 THEN $4 ELSE icon END,
           room_section = CASE WHEN $7 THEN $6 ELSE room_section END,
           background_preset = CASE WHEN $9 THEN $8 ELSE background_preset END,
           staff_posts_only = COALESCE($12, staff_posts_only),
           attachments_disabled = COALESCE($13, attachments_disabled),
           access_mode = COALESCE($14, access_mode),
           access_member_ids = CASE WHEN $14::text IS NULL THEN access_member_ids ELSE $15::uuid[] END,
           access_role_ids = CASE WHEN $14::text IS NULL THEN access_role_ids ELSE $16::uuid[] END,
           updated_at = NOW()
       WHERE channel_id = $10 AND hive_id = $11 AND kind = 'room' AND archived_at IS NULL
         AND ($14::text IS NULL OR $14 = 'all' OR access_mode <> 'all' OR NOT EXISTS (
           SELECT 1 FROM messages WHERE channel_id = $10
         ))
       RETURNING channel_id, hive_id, name, description, channel_type, is_default, position, icon, room_section, background_preset, staff_posts_only, attachments_disabled, access_mode, access_member_ids, access_role_ids`,
      [
        name?.trim() || null, description ?? null, Object.hasOwn(body, 'description'),
        icon || null, Object.hasOwn(body, 'icon'), section?.trim() || null, Object.hasOwn(body, 'room_section'),
        background ?? null, Object.hasOwn(body, 'background_preset'), channelId, hiveId,
        body.staff_posts_only ?? null, body.attachments_disabled ?? null, ...access,
      ],
      ));
      if (!updated) throw Object.assign(new Error('A room with public message history cannot be made restricted.'), { status: 409 });
      if (policyChange) await enqueueRoomAccessRevocations(client, hiveId, channelId);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    if (policyChange) await reconcileRoomAccess(hiveId, channelId).catch(error =>
      console.error('[channels/access-reconcile]', error.code ?? error.name));
    if (updated.access_mode === 'all' && (Object.hasOwn(body, 'staff_posts_only') || Object.hasOwn(body, 'attachments_disabled'))) {
      publishRoomPostingPolicy(hiveId, updated);
    }
    res.json(updated);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A room with that name already exists in this Hive.' });
    }
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[channels/update]', err);
    res.status(500).json({ error: 'Failed to update room.' });
  }
};

export const archiveChannel = async (req, res) => {
  try {
    const { id: hiveId, channelId } = req.params;
    const mem = await getMembership(hiveId, req.userId);
    if (!mem || !['owner', 'admin'].includes(mem.role)) {
      return res.status(403).json({ error: 'Only owners and admins can archive rooms.' });
    }

    const { rows: [existing] } = await query(
      `SELECT channel_id, is_default, archived_at
       FROM   hive_channels WHERE channel_id = $1 AND hive_id = $2 AND kind = 'room'`,
      [channelId, hiveId],
    );
    if (!existing || existing.archived_at) {
      return res.status(404).json({ error: 'Room not found.' });
    }
    if (existing.is_default) {
      return res.status(400).json({ error: 'The default room cannot be archived.' });
    }

    const client = await getClient();
    try {
      await client.query('BEGIN');
      await client.query('UPDATE hive_channels SET archived_at = NOW() WHERE channel_id = $1', [channelId]);
      await enqueueRoomAccessRevocations(client, hiveId, channelId);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    await reconcileRoomAccess(hiveId, channelId).catch(error =>
      console.error('[channels/archive-reconcile]', error.code ?? error.name));
    res.json({ ok: true });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[channels/archive]', err);
    res.status(500).json({ error: 'Failed to archive room.' });
  }
};

export const restoreChannel = async (req, res) => {
  try {
    const { id: hiveId, channelId } = req.params;
    const mem = await getMembership(hiveId, req.userId);
    if (!mem || !['owner', 'admin'].includes(mem.role)) {
      return res.status(403).json({ error: 'Only owners and admins can restore rooms.' });
    }

    const { rows: [existing] } = await query(
      `SELECT channel_id, archived_at FROM hive_channels WHERE channel_id = $1 AND hive_id = $2 AND kind = 'room'`,
      [channelId, hiveId],
    );
    if (!existing || !existing.archived_at) {
      return res.status(404).json({ error: 'Archived room not found.' });
    }

    const { rows: [{ maxPos }] } = await query(
      `SELECT COALESCE(MAX(position), -1) AS "maxPos"
       FROM   hive_channels WHERE hive_id = $1 AND archived_at IS NULL`,
      [hiveId],
    );

    const { rows: [restored] } = await query(
      `UPDATE hive_channels
       SET archived_at = NULL, position = $1, updated_at = NOW()
       WHERE channel_id = $2
       RETURNING channel_id, hive_id, name, description, channel_type, is_default, position, icon, room_section, background_preset, staff_posts_only, attachments_disabled, access_mode, access_member_ids, access_role_ids`,
      [Number(maxPos) + 1, channelId],
    );
    if (['voice', 'video'].includes(restored.channel_type)) {
      await reconcileRoomAccess(hiveId, channelId).catch(error =>
        console.error('[channels/restore-reconcile]', error.code ?? error.name));
    }
    res.json(restored);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A room with that name already exists in this Hive.' });
    }
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[channels/restore]', err);
    res.status(500).json({ error: 'Failed to restore room.' });
  }
};

// POST /api/hives/:id/channels/reorder — body: { order: [channelId, ...] }
export const reorderChannels = async (req, res) => {
  try {
    const hiveId = req.params.id;
    const mem = await getMembership(hiveId, req.userId);
    if (!mem || !['owner', 'admin'].includes(mem.role)) {
      return res.status(403).json({ error: 'Only owners and admins can reorder rooms.' });
    }

    const { order } = req.body ?? {};
    if (!Array.isArray(order) || order.length > 500 || !order.every(isUuid) || new Set(order).size !== order.length) return res.status(400).json({ error: 'order must be an array of room IDs.' });

    for (let i = 0; i < order.length; i++) {
      await query(
        `UPDATE hive_channels SET position = $1, updated_at = NOW()
         WHERE channel_id = $2 AND hive_id = $3 AND archived_at IS NULL AND kind = 'room'`,
        [i, order[i], hiveId],
      );
    }

    const { rows } = await query(
      `SELECT channel_id, hive_id, name, description, channel_type, is_default, position, icon, room_section, background_preset, staff_posts_only, attachments_disabled, access_mode, access_member_ids, access_role_ids
       FROM   hive_channels
       WHERE  hive_id = $1 AND archived_at IS NULL AND kind = 'room'
       ORDER  BY position ASC, created_at ASC`,
      [hiveId],
    );
    res.json({ channels: rows });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[channels/reorder]', err);
    res.status(500).json({ error: 'Failed to reorder rooms.' });
  }
};

// GET /api/hives/:id/channels/suggested — the category's default rooms the
// Hive doesn't already have (case-insensitive), for the one-time "Add
// suggested rooms" card. Returns [] once every default room exists, which
// is also how the client knows to stop showing the card.
export const getSuggestedRooms = async (req, res) => {
  try {
    const hiveId = req.params.id;
    const mem = await getMembership(hiveId, req.userId);
    if (!mem || !['owner', 'admin'].includes(mem.role)) {
      return res.status(403).json({ error: 'Only owners and admins can view room suggestions.' });
    }

    const { rows: [hive] } = await query(
      `SELECT c.category_name, h.project_types FROM hives h
       LEFT JOIN categories c ON c.category_id = h.category_id
       WHERE h.hive_id = $1`,
      [hiveId],
    );
    const isProject = hive?.category_name === 'Project Collaboration';
    let defaultRooms, label = null;
    if (isProject) {
      ({ rooms: defaultRooms, label } = projectRoomsAndLabel(hive.project_types));
    } else {
      const catConfig = hive?.category_name ? getCategoryConfig(hive.category_name) : null;
      defaultRooms = catConfig?.defaultRooms ?? [];
    }
    if (defaultRooms.length === 0) return res.json({ suggested: [], label: null });

    const { rows: existing } = await query(
      `SELECT LOWER(name) AS name FROM hive_channels WHERE hive_id = $1 AND kind = 'room'`,
      [hiveId],
    );
    const existingNames = new Set(existing.map(r => r.name));
    const suggested = defaultRooms.filter(r => !existingNames.has(r.toLowerCase()));
    res.json({ suggested, label });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[channels/getSuggestedRooms]', err);
    res.status(500).json({ error: 'Failed to load room suggestions.' });
  }
};

// POST /api/hives/:id/channels/suggested — adds only the rooms missing from
// getSuggestedRooms above. Idempotent: calling it twice in a row adds
// nothing the second time, since the first call already closed the gap.
export const addSuggestedRooms = async (req, res) => {
  try {
    const hiveId = req.params.id;
    const mem = await getMembership(hiveId, req.userId);
    if (!mem || !['owner', 'admin'].includes(mem.role)) {
      return res.status(403).json({ error: 'Only owners and admins can add rooms.' });
    }

    const { rows: [hive] } = await query(
      `SELECT c.category_name, h.project_types FROM hives h
       LEFT JOIN categories c ON c.category_id = h.category_id
       WHERE h.hive_id = $1`,
      [hiveId],
    );
    const isProject = hive?.category_name === 'Project Collaboration';
    const defaultRooms = isProject
      ? projectRoomsAndLabel(hive.project_types).rooms
      : (hive?.category_name ? getCategoryConfig(hive.category_name)?.defaultRooms : null) ?? [];

    const { rows: existing } = await query(
      `SELECT LOWER(name) AS name FROM hive_channels WHERE hive_id = $1 AND kind = 'room'`,
      [hiveId],
    );
    const existingNames = new Set(existing.map(r => r.name));
    const toAdd = defaultRooms.filter(r => !existingNames.has(r.toLowerCase()));

    if (toAdd.length > 0) {
      const { rows: [{ maxPos }] } = await query(
        `SELECT COALESCE(MAX(position), -1) AS "maxPos"
         FROM   hive_channels WHERE hive_id = $1 AND archived_at IS NULL`,
        [hiveId],
      );
      let pos = Number(maxPos) + 1;
      for (const name of toAdd) {
        await query(
          `INSERT INTO hive_channels (hive_id, name, channel_type, is_default, position)
           VALUES ($1, $2, 'text', FALSE, $3)`,
          [hiveId, name, pos],
        );
        pos += 1;
      }
    }

    const { rows: channels } = await query(
      `SELECT channel_id, hive_id, name, description, channel_type, is_default, position, icon, room_section, background_preset, staff_posts_only, attachments_disabled, access_mode, access_member_ids, access_role_ids
       FROM   hive_channels
       WHERE  hive_id = $1 AND kind = 'room' AND archived_at IS NULL
       ORDER  BY position ASC, created_at ASC`,
      [hiveId],
    );
    res.json({ added: toAdd, channels });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[channels/addSuggestedRooms]', err);
    res.status(500).json({ error: 'Failed to add suggested rooms.' });
  }
};

// ── GET /api/hives/:id/chats ──────────────────────────────────────────────────
// The viewer's own pair channels (Meet someone new + Mentorship), newest
// first. Never includes a chat the viewer isn't a member of — this is the
// ONLY place pair channels are ever listed.
export const listMyChats = async (req, res) => {
  try {
    const hiveId = req.params.id;
    await requireMembership(hiveId, req.userId);

    const { rows } = await query(
      `SELECT c.channel_id, c.created_for, c.archived_at,
              ARRAY_AGG(hcm2.user_id) FILTER (WHERE hcm2.user_id != $2) AS other_user_ids,
              (SELECT CASE WHEN m.hidden_at IS NOT NULL THEN NULL ELSE ${sqlChatText('m.message_text')} END FROM messages m
                WHERE m.channel_id = c.channel_id AND m.deleted_at IS NULL
                ORDER BY m.sent_at DESC LIMIT 1) AS last_text,
              (SELECT m.hidden_reason FROM messages m
                WHERE m.channel_id = c.channel_id AND m.deleted_at IS NULL
                ORDER BY m.sent_at DESC LIMIT 1) AS last_hidden,
              (SELECT m.sent_at FROM messages m
                WHERE m.channel_id = c.channel_id AND m.deleted_at IS NULL
                ORDER BY m.sent_at DESC LIMIT 1) AS last_at,
              (SELECT COUNT(*)::int FROM messages m
                WHERE m.channel_id = c.channel_id AND m.deleted_at IS NULL
                  AND m.sender_user_id != $2
                  AND (m.sent_at, m.message_id) > (
                    COALESCE(rb.sent_at, '-infinity'::timestamptz),
                    COALESCE(rb.message_id, '00000000-0000-0000-0000-000000000000'::uuid))
              ) AS unread_count,
              cp.pair_id, cp.met, cp.created_at AS paired_at
         FROM hive_channels c
         JOIN hive_channel_members hcm  ON hcm.channel_id = c.channel_id AND hcm.user_id = $2
         LEFT JOIN hive_channel_members hcm2 ON hcm2.channel_id = c.channel_id
         LEFT JOIN hive_coffee_pairs cp ON cp.channel_id = c.channel_id
         CROSS JOIN LATERAL hive_room_read_boundary(c.channel_id, $2) AS rb
        WHERE c.hive_id = $1 AND c.kind = 'pair'
        GROUP BY c.channel_id, c.created_for, c.archived_at, cp.pair_id, cp.met, cp.created_at, rb.sent_at, rb.message_id
        ORDER BY last_at DESC NULLS LAST`,
      [hiveId, req.userId],
    );

    const otherIds = [...new Set(rows.flatMap(r => r.other_user_ids ?? []))];
    const { rows: others } = otherIds.length
      ? await query(`SELECT user_id, full_name, profile_photo_url FROM profiles WHERE user_id = ANY($1)`, [otherIds])
      : { rows: [] };
    const byId = Object.fromEntries(others.map(o => [o.user_id, o]));

    const METPROMPT_AFTER_DAYS = 7;
    res.json({
      chats: rows.map(r => ({
        channel_id: r.channel_id,
        created_for: r.created_for,
        archived: !!r.archived_at,
        other_members: (r.other_user_ids ?? []).map(id => byId[id] ?? { user_id: id, full_name: 'Member', profile_photo_url: null }),
        last_text: r.last_text,
        last_hidden: r.last_hidden ?? null,
        last_at: r.last_at,
        unread_count: r.unread_count,
        pair_id: r.pair_id ?? null,
        met: r.pair_id ? r.met : null,
        pending_met_prompt: !!r.pair_id && r.met === null
          && (Date.now() - new Date(r.paired_at).getTime()) >= METPROMPT_AFTER_DAYS * 86400000,
      })),
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[channels/listMyChats]', err);
    res.status(500).json({ error: 'Failed to load chats.' });
  }
};
