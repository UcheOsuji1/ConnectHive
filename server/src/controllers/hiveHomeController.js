import { query } from '../db/index.js';
import { getMembership } from '../lib/hiveMembership.js';
import { PLAN_SELECT, PLAN_END, shapePlan } from './eventsController.js';
import { FEED_SELECT } from './postsController.js';
import { getMediaCounts } from './mediaController.js';
import { getCategoryConfig } from '../lib/categoryConfig.js';
import { getAttendanceRate } from './checkinsController.js';
import { getFeaturedGoalWithProgress } from './goalsController.js';
import { getFeaturedOpportunities } from './opportunitiesController.js';
import { getSoonestOpenMilestone } from './tasksController.js';
import { getPinnedItineraryModule } from './tripsController.js';
import { getTopIdea } from './ideasController.js';
import { isToolOn } from '../lib/hiveTools.js';
import { excludeSystemClause } from '../lib/systemUser.js';

const ACTIVITY_LIMIT = 8;
const MESSAGE_LIMIT  = 4;
const PHOTO_LIMIT    = 5;
const SNIPPET_LEN    = 140;

const person = (r, prefix = '') => ({
  user_id:           r[`${prefix}user_id`],
  full_name:         r[`${prefix}full_name`],
  profile_photo_url: r[`${prefix}profile_photo_url`],
});

// ── GET /api/hives/:id/home ──────────────────────────────────────────────────
// One response, built from parallel queries — never one query per row.
export const getHiveHome = async (req, res) => {
  try {
    const hiveId = req.params.id;
    const me     = await getMembership(hiveId, req.userId);
    if (!me) return res.status(403).json({ error: 'You must be a member of this Hive.' });
    const isOwner = ['owner', 'admin'].includes(me.role);

    const [
      planRes, statsRes, activityRes, messagesRes,
      unreadRes, photosRes, hiveRes, hostRes, pendingRes, pendingSuggestionsRes, mediaCounts,
      attendanceRate, goalsOn, featuredGoal,
    ] = await Promise.all([
      // ── nextPlan — reuses the Plans projection, no duplicated SQL ──────────
      query(
        `${PLAN_SELECT}
          WHERE p.hive_id = $2 AND p.post_type = 'event'
            AND p.event_at IS NOT NULL
            AND p.cancelled_at IS NULL
            AND ${PLAN_END} >= NOW()
          ORDER BY p.event_at ASC
          LIMIT 1`,
        [req.userId, hiveId],
      ),

      // ── stats ──────────────────────────────────────────────────────────────
      query(
        `SELECT
           (SELECT COUNT(*)::int FROM hive_members
             WHERE hive_id = $1 AND membership_status = 'active' AND ${excludeSystemClause()}) AS member_count,
           (SELECT max_members FROM hives WHERE hive_id = $1)                AS max_members,
           (SELECT COUNT(*)::int FROM hive_posts p
             WHERE p.hive_id = $1 AND p.post_type = 'event'
               AND p.event_at IS NOT NULL AND p.cancelled_at IS NULL
               AND ${PLAN_END} >= NOW())                                    AS upcoming_plans`,
        [hiveId],
      ),

      // ── activity — named, active members only ─────────────────────────────
      // An outsider who RSVP'd is deliberately excluded by the hive_members
      // join on every branch, so they can never be named here.
      query(
        `WITH acts AS (
           SELECT 'join'::text AS type, hm.user_id, hm.joined_at AS at,
                  'joined the Hive'::text AS text, NULL::text AS target,
                  NULL::uuid AS post_id, NULL::uuid AS channel_id, 0 AS n
             FROM hive_members hm
            WHERE hm.hive_id = $1 AND hm.membership_status = 'active' AND ${excludeSystemClause('hm')}

           UNION ALL
           SELECT CASE WHEN p.post_type = 'event' THEN 'plan' ELSE 'post' END,
                  p.author_user_id, p.created_at,
                  CASE WHEN p.post_type = 'event' THEN 'created a plan'
                       ELSE 'posted an update' END,
                  CASE WHEN p.hidden_at IS NOT NULL THEN NULL ELSE p.headline END,
                  p.post_id, NULL::uuid, 0
             FROM hive_posts p
             JOIN hive_members hm ON hm.hive_id = p.hive_id
                                 AND hm.user_id = p.author_user_id
                                 AND hm.membership_status = 'active'
            WHERE p.hive_id = $1 AND p.post_type IN ('update','event')

           UNION ALL
           SELECT 'rsvp', r.user_id, r.updated_at, 'is going to', p.headline, p.post_id, NULL::uuid, 0
             FROM event_rsvps r
             JOIN hive_posts p   ON p.post_id = r.post_id
             JOIN hive_members hm ON hm.hive_id = p.hive_id
                                 AND hm.user_id = r.user_id
                                 AND hm.membership_status = 'active'
            WHERE p.hive_id = $1 AND r.rsvp_status = 'going'

           UNION ALL
           SELECT 'upload', m.sender_user_id, MAX(a.created_at), 'shared', c.name,
                  NULL::uuid, m.channel_id, COUNT(*)::int
             FROM message_attachments a
             JOIN messages m       ON m.message_id = a.message_id
             JOIN hive_channels c  ON c.channel_id = m.channel_id
             JOIN hive_members hm  ON hm.hive_id = m.hive_id
                                  AND hm.user_id = m.sender_user_id
                                  AND hm.membership_status = 'active'
            WHERE m.hive_id = $1 AND m.deleted_at IS NULL AND m.hidden_at IS NULL
              AND a.resource_type = 'image' AND c.archived_at IS NULL AND (c.kind = 'room' AND c.access_mode = 'all')
            GROUP BY m.message_id, m.sender_user_id, m.channel_id, c.name

           UNION ALL
           SELECT 'suggestion', s.suggested_by, s.created_at, 'suggested a plan', s.title,
                  NULL::uuid, NULL::uuid, 0
             FROM hive_plan_suggestions s
             JOIN hive_members hm ON hm.hive_id = s.hive_id
                                  AND hm.user_id = s.suggested_by
                                  AND hm.membership_status = 'active'
            WHERE s.hive_id = $1

           UNION ALL
           SELECT 'goal_completed', g.created_by, g.completed_at, 'completed a goal', g.title,
                  NULL::uuid, NULL::uuid, 0
             FROM hive_goals g
             JOIN hive_members hm ON hm.hive_id = g.hive_id
                                  AND hm.user_id = g.created_by
                                  AND hm.membership_status = 'active'
            WHERE g.hive_id = $1 AND g.completed_at IS NOT NULL
         )
         SELECT acts.*, pr.full_name, pr.profile_photo_url
           FROM acts
           JOIN profiles pr ON pr.user_id = acts.user_id
          ORDER BY at DESC
          LIMIT ${ACTIVITY_LIMIT}`,
        [hiveId],
      ),

      // ── recentMessages ────────────────────────────────────────────────────
      query(
        `SELECT m.message_id, m.channel_id, c.name AS channel_name, m.sent_at,
                CASE WHEN m.hidden_at IS NOT NULL THEN NULL ELSE LEFT(m.message_text, ${SNIPPET_LEN}) END AS text,
                CASE WHEN m.hidden_at IS NOT NULL THEN FALSE ELSE LENGTH(m.message_text) > ${SNIPPET_LEN} END AS truncated,
                CASE WHEN m.hidden_at IS NOT NULL THEN FALSE ELSE EXISTS(SELECT 1 FROM message_attachments a
                        WHERE a.message_id = m.message_id) END AS has_attachment,
                m.hidden_reason AS hidden,
                pr.user_id, pr.full_name, pr.profile_photo_url
           FROM messages m
           JOIN hive_channels c ON c.channel_id = m.channel_id
           LEFT JOIN profiles pr ON pr.user_id = m.sender_user_id
          WHERE m.hive_id = $1 AND m.deleted_at IS NULL AND c.archived_at IS NULL AND (c.kind = 'room' AND c.access_mode = 'all')
          ORDER BY m.sent_at DESC
          LIMIT ${MESSAGE_LIMIT}`,
        [hiveId],
      ),

      // Same expression as GET /messages/unread-count, so the two never diverge
      // (pair-chat messages count here only for their own members).
      query(
        `SELECT LEAST(COUNT(*)::int, 99) AS count
           FROM messages m
           LEFT JOIN hive_channels c ON c.channel_id = m.channel_id
          WHERE m.hive_id = $1 AND m.sender_user_id != $2 AND m.deleted_at IS NULL
            AND (m.channel_id IS NULL OR hive_room_can_access(m.channel_id, $2))
            AND m.sent_at > COALESCE(
              (SELECT last_seen_at FROM hive_last_seen WHERE user_id = $2 AND hive_id = $1),
              '1970-01-01'::timestamptz)`,
        [hiveId, req.userId],
      ),

      // ── recentPhotos ──────────────────────────────────────────────────────
      query(
        `SELECT a.attachment_id, a.url, a.width, a.height, a.created_at,
                m.message_id, m.channel_id
           FROM message_attachments a
           JOIN messages m      ON m.message_id = a.message_id
           JOIN hive_channels c ON c.channel_id = m.channel_id
          WHERE m.hive_id = $1 AND m.deleted_at IS NULL AND m.hidden_at IS NULL
            AND c.archived_at IS NULL AND (c.kind = 'room' AND c.access_mode = 'all') AND a.resource_type = 'image'
          ORDER BY a.created_at DESC
          LIMIT ${PHOTO_LIMIT}`,
        [hiveId],
      ),

      // pinned_goal plus the owner's name, which the member empty states use
      // instead of a generic "the Hive owner" — and the category name, which
      // decides the featured module fetched separately below.
      query(
        `SELECT h.pinned_goal, c.category_name, COALESCE(om.full_name, cp.full_name) AS owner_name
           FROM hives h
           LEFT JOIN categories c ON c.category_id = h.category_id
           LEFT JOIN LATERAL (
             SELECT pr.full_name
               FROM hive_members m
               JOIN profiles pr ON pr.user_id = m.user_id
              WHERE m.hive_id = h.hive_id AND m.role = 'owner'
                AND m.membership_status = 'active'
              ORDER BY m.joined_at ASC NULLS LAST
              LIMIT 1
           ) om ON TRUE
           LEFT JOIN profiles cp ON cp.user_id = h.creator_user_id
          WHERE h.hive_id = $1`,
        [hiveId],
      ),

      // ── hostPost — newest update by an owner or admin ─────────────────────
      query(
        `${FEED_SELECT}
           JOIN hive_members hm ON hm.hive_id = p.hive_id
                               AND hm.user_id = p.author_user_id
                               AND hm.membership_status = 'active'
                               AND hm.role IN ('owner','admin')
          WHERE p.hive_id = $2 AND p.post_type = 'update'
          ORDER BY p.created_at DESC
          LIMIT 1`,
        [req.userId, hiveId],
      ),

      // Same source as getHiveOverview's action item.
      isOwner
        ? query(
            `SELECT COUNT(*)::int AS n FROM join_requests
              WHERE hive_id = $1 AND status = 'pending'`, [hiveId])
        : Promise.resolve({ rows: [null] }),

      // Plan suggestions waiting on an owner/admin (Prompt 60's Action Center
      // item). Not lazily resolved here — the Suggested tab's own fetch does
      // that; this is just a count for the nudge, a few-minutes-stale count
      // is fine for a "come look" badge.
      isOwner
        ? query(
            `SELECT COUNT(*)::int AS n FROM hive_plan_suggestions
              WHERE hive_id = $1 AND status = 'pending'`, [hiveId])
        : Promise.resolve({ rows: [null] }),

      // Same definition the Media & Files page counts with — mediaCount can
      // never drift between Home, About and the media summary again.
      getMediaCounts(hiveId),

      // null until 3+ past plans have check-in data (Prompt 61 Part 5).
      getAttendanceRate(hiveId),

      // Whether the goals tool is on — gates whether featuredGoal is ever
      // exposed below. A disabled tool must stay invisible, Home included.
      isToolOn(hiveId, 'goals'),

      // Computed unconditionally (cheap, one row at most) so it's ready the
      // instant goalsOn comes back true; thrown away otherwise.
      getFeaturedGoalWithProgress(hiveId),
    ]);

    const st = statsRes.rows[0];
    const nextPlan = planRes.rows.length ? shapePlan(planRes.rows[0]) : null;

    // ── Category featured module (spec §11) — one targeted query once we
    // know which kind this category wants. recentMedia and nextPlanAttendees
    // reuse data already fetched above; only pinnedItinerary/recentFiles/
    // opportunities need their own. Hidden entirely (null) when there's no
    // real data to show, never an invented placeholder.
    const categoryName = hiveRes.rows[0]?.category_name ?? null;
    const railKind = categoryName ? getCategoryConfig(categoryName)?.railModule ?? null : null;
    let featuredModule = null;

    // "Next Milestone" (Project Collaboration's label for this card, Prompt
    // 59) sources from the soonest open Task-board milestone once that tool
    // is on — the Upcoming Plan card's data, not just its label, switches.
    // The Project module's own "recent files" featuredModule is untouched.
    let nextMilestone = null;
    if (categoryName === 'Project Collaboration' && await isToolOn(hiveId, 'tasks')) {
      nextMilestone = await getSoonestOpenMilestone(hiveId);
    }

    if (railKind === 'recentMedia') {
      featuredModule = photosRes.rows.length
        ? { kind: 'recentMedia', photos: photosRes.rows } : null;
    } else if (railKind === 'socialFeatured') {
      // Social Groups: rotates between Recent media and Top idea once the
      // Ideas tool is on AND has at least one real idea — never a made-up
      // rotation with nothing behind it. Deterministic by day-of-month
      // parity, so both get visibility over time without any stored state.
      const ideasOn = await isToolOn(hiveId, 'ideas');
      const topIdea = ideasOn ? await getTopIdea(hiveId) : null;
      if (!topIdea) {
        featuredModule = photosRes.rows.length ? { kind: 'recentMedia', photos: photosRes.rows } : null;
      } else {
        const preferMedia = new Date().getDate() % 2 === 0 && photosRes.rows.length > 0;
        featuredModule = preferMedia
          ? { kind: 'recentMedia', photos: photosRes.rows }
          : { kind: 'topIdea', idea: topIdea };
      }
    } else if (railKind === 'nextPlanAttendees') {
      featuredModule = (nextPlan && nextPlan.going_count > 0)
        ? { kind: 'nextPlanAttendees', plan: { headline: nextPlan.headline, event_at: nextPlan.event_at },
            attendees: nextPlan.going_preview, goingCount: nextPlan.going_count }
        : null;
    } else if (railKind === 'pinnedItinerary') {
      // Once the Itinerary tool is on, this module sources from today's (or
      // the next trip's first day's) real items instead of a pinned message
      // in #trip-planning. Off, it keeps the original message-based
      // behavior — same on/off split as Opportunities (Prompt 65 Part 1).
      const itineraryOn = await isToolOn(hiveId, 'itinerary');
      if (itineraryOn) {
        const mod = await getPinnedItineraryModule(hiveId);
        featuredModule = mod ? { kind: 'pinnedItinerary', board: true, ...mod } : null;
      } else {
        const { rows } = await query(
          `SELECT m.message_id,
                  CASE WHEN m.hidden_at IS NOT NULL THEN NULL ELSE m.message_text END AS message_text,
                  m.hidden_reason AS hidden, m.pinned_at, m.channel_id,
                  pr.user_id, pr.full_name, pr.profile_photo_url
             FROM messages m
             JOIN hive_channels c ON c.channel_id = m.channel_id
             LEFT JOIN profiles pr ON pr.user_id = m.sender_user_id
            WHERE m.hive_id = $1 AND LOWER(c.name) = 'trip-planning'
              AND c.archived_at IS NULL AND (c.kind = 'room' AND c.access_mode = 'all') AND m.deleted_at IS NULL AND m.pinned_at IS NOT NULL
            ORDER BY m.pinned_at DESC LIMIT 1`,
          [hiveId],
        );
        featuredModule = rows.length
          ? { kind: 'pinnedItinerary', board: false, message: { text: rows[0].message_text, hidden: rows[0].hidden, pinned_at: rows[0].pinned_at,
              channel_id: rows[0].channel_id, sender: person(rows[0]) } }
          : null;
      }
    } else if (railKind === 'recentFiles') {
      const { rows } = await query(
        `SELECT * FROM (
           SELECT a.attachment_id AS id, a.file_name, a.mime_type, a.bytes, a.created_at,
                  m.channel_id AS context_channel_id, NULL::uuid AS context_plan_id
             FROM message_attachments a
             JOIN messages m ON m.message_id = a.message_id
             JOIN hive_channels c ON c.channel_id = m.channel_id
            WHERE m.hive_id = $1 AND m.deleted_at IS NULL AND m.hidden_at IS NULL AND c.archived_at IS NULL AND (c.kind = 'room' AND c.access_mode = 'all')
              AND a.resource_type = 'raw'
           UNION ALL
           SELECT u.upload_id AS id, u.file_name, u.mime_type, u.bytes, u.created_at,
                  NULL::uuid, u.plan_post_id
             FROM hive_uploads u
            WHERE u.hive_id = $1 AND u.deleted_at IS NULL AND u.resource_type = 'raw'
         ) files
         ORDER BY created_at DESC LIMIT 3`,
        [hiveId],
      );
      featuredModule = rows.length
        ? { kind: 'recentFiles', files: rows.map(r => ({
            id: r.id, file_name: r.file_name, mime_type: r.mime_type, bytes: r.bytes,
            created_at: r.created_at,
            context_link: r.context_channel_id ? `/hive/${hiveId}/chat/${r.context_channel_id}`
                        : r.context_plan_id    ? `/hive/${hiveId}/events`
                        : `/hive/${hiveId}/media`,
          })) }
        : null;
    } else if (railKind === 'opportunities') {
      // Once the Opportunities board tool is on, this module (Home's
      // featured module AND the Chat rail's version of it, which reads the
      // same field) sources from the board's 3 newest open posts instead of
      // #opportunities messages. Off, it keeps the original message-based
      // behavior (Prompt 65 Part 1).
      const opportunitiesOn = await isToolOn(hiveId, 'opportunities');
      if (opportunitiesOn) {
        const opps = await getFeaturedOpportunities(hiveId, 3);
        featuredModule = opps.length ? { kind: 'opportunities', board: true, opportunities: opps } : null;
      } else {
        const { rows } = await query(
          `SELECT m.message_id,
                  CASE WHEN m.hidden_at IS NOT NULL THEN NULL ELSE m.message_text END AS message_text,
                  m.hidden_reason AS hidden, m.sent_at, m.channel_id,
                  pr.user_id, pr.full_name, pr.profile_photo_url
             FROM messages m
             JOIN hive_channels c ON c.channel_id = m.channel_id
             LEFT JOIN profiles pr ON pr.user_id = m.sender_user_id
            WHERE m.hive_id = $1 AND LOWER(c.name) = 'opportunities'
              AND c.archived_at IS NULL AND (c.kind = 'room' AND c.access_mode = 'all') AND m.deleted_at IS NULL
            ORDER BY m.sent_at DESC LIMIT 3`,
          [hiveId],
        );
        featuredModule = rows.length
          ? { kind: 'opportunities', board: false, messages: rows.map(r => ({
              message_id: r.message_id, channel_id: r.channel_id, sent_at: r.sent_at, hidden: r.hidden,
              text: r.message_text?.length > SNIPPET_LEN ? `${r.message_text.slice(0, SNIPPET_LEN)}…` : r.message_text,
              sender: person(r),
            })) }
          : null;
      }
    }

    res.json({
      nextPlan,
      nextMilestone,

      stats: {
        memberCount:   st.member_count,
        maxMembers:    st.max_members,
        upcomingPlans: st.upcoming_plans,
        mediaCount:    mediaCounts.photos + mediaCounts.files,
        attendanceRate, // { rate, planCount } | null
      },

      activity: activityRes.rows.map(r => {
        const text = r.target == null && (r.type === 'post' || r.type === 'plan' || r.type === 'rsvp')
          ? (r.type === 'rsvp' ? 'is going to a plan' : r.type === 'plan' ? 'created a plan' : 'posted an update')
          : r.type === 'upload'
          ? `shared ${r.n} photo${r.n === 1 ? '' : 's'} in #${r.target}`
          : r.type === 'rsvp'       ? `is going to ${r.target}`
          : r.type === 'plan'       ? `created a plan: ${r.target}`
          : r.type === 'post'       ? `posted ${r.target}`
          : r.type === 'suggestion' ? `suggested a plan: ${r.target}`
          : r.type === 'goal_completed' ? `completed a goal: ${r.target}`
          : r.text;
        const link = r.channel_id ? `/hive/${hiveId}/chat/${r.channel_id}`
          : r.type === 'plan' || r.type === 'rsvp' ? `/hive/${hiveId}/events`
          : r.type === 'suggestion' ? `/hive/${hiveId}/events?tab=suggested`
          : r.type === 'join' ? `/hive/${hiveId}/members`
          : r.type === 'goal_completed' ? `/hive/${hiveId}/tools/goals`
          : `/hive/${hiveId}`;
        return { type: r.type, actor: person(r), text, target: r.target, link, at: r.at };
      }),

      recentMessages: messagesRes.rows.map(r => ({
        message_id:   r.message_id,
        channel_id:   r.channel_id,
        channel_name: r.channel_name,
        sender:       person(r),
        text:         r.truncated ? `${r.text}…` : r.text,
        has_attachment: r.has_attachment,
        sent_at:      r.sent_at,
      })),

      unreadCount: Number(unreadRes.rows[0]?.count ?? 0),

      recentPhotos: photosRes.rows,

      goal: hiveRes.rows[0]?.pinned_goal ?? null,

      // The featured Goal's live progress bar — null when the tool is off,
      // there's no featured goal, or none exists yet. Home falls back to
      // the plain pinned_goal text above when this is null.
      featuredGoal: goalsOn ? featuredGoal : null,

      owner: hiveRes.rows[0]?.owner_name?.trim()
        ? { full_name: hiveRes.rows[0].owner_name.trim() }
        : null,

      hostPost: hostRes.rows[0] ?? null,

      pendingRequests: isOwner ? Number(pendingRes.rows[0]?.n ?? 0) : null,

      pendingPlanSuggestions: isOwner ? Number(pendingSuggestionsRes.rows[0]?.n ?? 0) : null,

      featuredModule,
    });
  } catch (err) {
    console.error('[hives/getHiveHome]', err);
    res.status(500).json({ error: 'Failed to load Hive Home.' });
  }
};
