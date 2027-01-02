import { query } from '../db/index.js';
import { replaceChatTokens, sqlChatText } from '../lib/messageExcerpt.js';
import { requireMembership } from '../lib/hiveMembership.js';
import { PLAN_SELECT, PLAN_END, shapePlan } from './eventsController.js';
import { isToolOn } from '../lib/hiveTools.js';
import { getPinnedDocs } from './docsController.js';
import { getPinnedItineraryModule } from './tripsController.js';
import { requireChannelAccess } from '../lib/hiveChannels.js';

const MEDIA_LIMIT = 6;

// ── GET /api/hives/:id/channels/:channelId/rail ──────────────────────────────
// Everything the Chat context rail needs for one room, in one round trip.
// Members only. nextPlan reuses the Plans projection rather than re-deriving it.
export const getChannelRail = async (req, res) => {
  try {
    const { id: hiveId, channelId } = req.params;
    await requireMembership(hiveId, req.userId);
    await requireChannelAccess(hiveId, channelId, req.userId);

    const [planRes, mediaRes, pinRes, docsOn, itineraryOn] = await Promise.all([
      query(
        `${PLAN_SELECT}
          WHERE p.hive_id = $2 AND p.post_type = 'event'
            AND p.event_at IS NOT NULL
            AND ${PLAN_END} >= NOW()
          ORDER BY p.event_at ASC
          LIMIT 1`,
        [req.userId, hiveId],
      ),
      query(
        `SELECT a.attachment_id, a.url, a.width, a.height, a.created_at,
                m.message_id, m.channel_id
           FROM message_attachments a
           JOIN messages m ON m.message_id = a.message_id
          WHERE m.channel_id = $1 AND m.deleted_at IS NULL AND m.hidden_at IS NULL
            AND a.resource_type = 'image'
          ORDER BY a.created_at DESC
          LIMIT ${MEDIA_LIMIT}`,
        [channelId],
      ),
      query(
        `SELECT m.message_id, m.channel_id,
                CASE WHEN m.hidden_at IS NOT NULL THEN NULL ELSE m.message_text END AS message_text,
                m.hidden_reason AS hidden,
                m.sent_at, m.pinned_at, c.name AS channel_name,
                pr.user_id AS sender_user_id, pr.full_name, pr.profile_photo_url
           FROM messages m
           JOIN hive_channels c ON c.channel_id = m.channel_id
           LEFT JOIN profiles pr ON pr.user_id = m.sender_user_id
          WHERE m.channel_id = $1 AND m.pinned_at IS NOT NULL AND m.deleted_at IS NULL
          ORDER BY m.pinned_at DESC
          LIMIT 1`,
        [channelId],
      ),
      isToolOn(hiveId, 'docs'),
      isToolOn(hiveId, 'itinerary'),
    ]);

    const p0 = pinRes.rows[0];
    const pinnedDocs = docsOn ? await getPinnedDocs(hiveId) : [];
    const itinerary = itineraryOn ? await getPinnedItineraryModule(hiveId) : null;
    res.json({
      nextPlan: planRes.rows.length ? shapePlan(planRes.rows[0]) : null,
      recentMedia: mediaRes.rows,
      pin: p0 ? {
        message_id: p0.message_id, channel_id: p0.channel_id, channel_name: p0.channel_name,
        text: p0.message_text == null ? null : replaceChatTokens(p0.message_text), hidden: p0.hidden, sent_at: p0.sent_at, pinned_at: p0.pinned_at,
        sender: { user_id: p0.sender_user_id, full_name: p0.full_name,
                  profile_photo_url: p0.profile_photo_url },
      } : null,
      pinnedDocs,
      itinerary,
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[chat/getChannelRail]', err);
    res.status(500).json({ error: 'Failed to load the room rail.' });
  }
};
