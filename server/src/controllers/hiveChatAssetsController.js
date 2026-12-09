import { query, getClient } from '../db/index.js';
import { requireMembership } from '../lib/hiveMembership.js';
import { encodeChatImage, imageFormats } from './hiveChatWallpaperController.js';
import { isUuid } from '../lib/isUuid.js';
import { getIO } from '../realtime/socket.js';

const limit = (name, fallback, ceiling) =>
  Math.max(1, Math.min(ceiling, Number.parseInt(process.env[name], 10) || fallback));
const limits = { emoji: limit('HIVE_CHAT_EMOJI_LIMIT', 40, 80), sticker: limit('HIVE_CHAT_STICKER_LIMIT', 20, 40) };
const fields = 'asset_id, name, kind, description, enabled, version';
const references = /:hive-(emoji|sticker)-([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}):/gi;

export async function validateChatAssetReferences(hiveId, text, previous = '', db = { query }) {
  const prior = new Set([...String(previous ?? '').matchAll(references)].map(match => match[0].toLowerCase()));
  const refs = [...new Set([...String(text ?? '').matchAll(references)].map(match => match[0].toLowerCase()))]
    .filter(reference => !prior.has(reference));
  if (!refs.length) return;
  const { rows } = await db.query(
    `SELECT ':hive-' || kind || '-' || asset_id || ':' AS token FROM hive_chat_assets
      WHERE hive_id = $1 AND enabled AND (':hive-' || kind || '-' || asset_id || ':') = ANY($2::text[])`,
    [hiveId, refs],
  );
  if (rows.length !== refs.length) {
    const error = new Error('A Hive emoji or sticker is unavailable in this conversation.');
    error.status = 400;
    throw error;
  }
}

export function chatAssetRoute(handler) {
  return async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const member = await requireMembership(req.params.id, req.userId);
      return await handler(req, res, ['owner', 'admin'].includes(member.role));
    } catch (error) {
      if (error.status) return res.status(error.status).json({ error: error.message });
      if (error.code === '23505') return res.status(409).json({ error: 'That name is already used in this collection.' });
      return next(error);
    }
  };
}

function broadcast(hiveId) {
  try { getIO().to('hive:' + hiveId).emit('hive_chat_assets_updated', { hive_id: hiveId }); }
  catch { /* The database remains authoritative. */ }
}

async function manage(req, res, manager, operation) {
  if (!manager) return res.status(403).json({ error: 'Only owners and admins can manage Hive assets.' });
  const client = await getClient();
  try {
    await client.query('BEGIN');
    await client.query('SELECT hive_id FROM hives WHERE hive_id = $1 FOR NO KEY UPDATE', [req.params.id]);
    const { rowCount } = await client.query(
      `SELECT 1 FROM hive_members WHERE hive_id = $1 AND user_id = $2
        AND role IN ('owner','admin') AND membership_status = 'active' FOR SHARE`,
      [req.params.id, req.userId],
    );
    if (!rowCount) { await client.query('ROLLBACK'); return res.status(403).end(); }
    const result = await operation(client);
    await client.query('COMMIT');
    if (result) { broadcast(req.params.id); return res.status(req.method === 'POST' ? 201 : 200).json(result); }
    return res.status(404).json({ error: 'Asset is unavailable.' });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

export const listChatAssets = chatAssetRoute(async (req, res, manager) => {
  const { rows } = await query(
    `SELECT ${fields}, image IS NOT NULL AS available FROM hive_chat_assets
      WHERE hive_id = $1 AND image IS NOT NULL AND (enabled OR $2) ORDER BY kind, name`,
    [req.params.id, manager && req.query.manage === '1'],
  );
  res.json({ assets: rows, limits });
});

export const getChatAsset = chatAssetRoute(async (req, res, manager) => {
  if (!isUuid(req.params.assetId)) return res.status(404).end();
  const { rows: [item] } = await query(
    'SELECT image FROM hive_chat_assets WHERE hive_id = $1 AND asset_id = $2 AND (enabled OR $3)',
    [req.params.id, req.params.assetId, manager && req.query.manage === '1'],
  );
  if (!item?.image) return res.status(404).end();
  return res.set('X-Content-Type-Options', 'nosniff').type('image/webp').send(Buffer.from(item.image));
});

function metadata(source) {
  const { name, description = '', enabled = true } = source ?? {};
  if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9_-]{1,31}$/.test(name) ||
      typeof description !== 'string' || description.length > 160 || typeof enabled !== 'boolean') return null;
  return { name, description, enabled };
}

export const uploadChatAsset = chatAssetRoute(async (req, res, manager) => {
  if (!manager) return res.status(403).end();
  const { id, assetId } = req.params;
  const { kind } = req.query;
  const details = assetId ? null : metadata(req.query);
  if ((assetId && !isUuid(assetId)) || (!assetId && (!Object.hasOwn(limits, kind) || !details))) {
    return res.status(400).json({ error: 'Choose a collection and a lowercase name of 2?32 characters.' });
  }
  const format = imageFormats[req.get('Content-Type')?.toLowerCase()];
  if (!format || !Buffer.isBuffer(req.body) || !req.body.length) return res.status(415).json({ error: 'Choose a JPEG, PNG, or WebP image.' });
  let assetKind = kind;
  if (assetId) {
    const { rows: [item] } = await query('SELECT kind FROM hive_chat_assets WHERE hive_id = $1 AND asset_id = $2 AND image IS NOT NULL', [id, assetId]);
    if (!item) return res.status(404).end();
    assetKind = item.kind;
  }
  let image;
  try {
    const size = assetKind === 'emoji' ? 96 : 320;
    image = await encodeChatImage(req.body, format, size, size, 76);
  } catch (error) {
    return res.status(error.status ?? 400).json({ error: 'Choose a valid static image matching its file type.' });
  }
  if (image.length > 262144) return res.status(413).json({ error: 'The image is too large after processing.' });
  return manage(req, res, manager, async client => {
    if (assetId) {
      const { rows: [asset] } = await client.query(
        `UPDATE hive_chat_assets SET image = $3, version = gen_random_uuid() WHERE hive_id = $1 AND asset_id = $2 AND image IS NOT NULL RETURNING ${fields}`, [id, assetId, image],
      );
      return asset;
    }
    const { rows: [{ count }] } = await client.query(
      'SELECT count(*)::int FROM hive_chat_assets WHERE hive_id = $1 AND kind = $2', [id, kind],
    );
    if (count >= limits[kind]) {
      const error = new Error('This collection is full.');
      error.status = 409;
      throw error;
    }
    const { rows: [asset] } = await client.query(
      `INSERT INTO hive_chat_assets (hive_id, kind, name, description, image) VALUES ($1,$2,$3,$4,$5) RETURNING ${fields}`,
      [id, kind, details.name, details.description, image],
    );
    return asset;
  });
});

export const changeChatAsset = chatAssetRoute(async (req, res, manager) => {
  const { id, assetId } = req.params;
  if (!isUuid(assetId)) return res.status(404).end();
  const details = req.method === 'DELETE' ? null : metadata(req.body);
  if (req.method !== 'DELETE' && !details) return res.status(400).json({ error: 'Choose valid asset details.' });
  return manage(req, res, manager, async client => {
    const { rows: [asset] } = details
      ? await client.query(
        `UPDATE hive_chat_assets SET name = $3, description = $4, enabled = $5
           WHERE hive_id = $1 AND asset_id = $2 RETURNING ${fields}`,
        [id, assetId, details.name, details.description, details.enabled],
      )
      : await client.query('DELETE FROM hive_chat_assets WHERE hive_id = $1 AND asset_id = $2 RETURNING asset_id', [id, assetId]);
    return asset;
  });
});
