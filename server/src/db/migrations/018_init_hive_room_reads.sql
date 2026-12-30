-- One-time: seed hive_room_reads for every user who already has access to a
-- room or pair chat, pinned to "caught up as of today" — the latest message
-- in each room at the moment this migration runs — so Update 4A.2's new
-- per-room unread counters do not surface months of pre-existing history as
-- unread the instant it ships. Only messages sent after this point count.
--
-- A channel with zero messages is skipped on purpose: no row plus no prior
-- message means the unread query already reads as zero, so there is nothing
-- to seed and no row to misinterpret later as "never read".
--
-- ON CONFLICT DO NOTHING, not UPDATE ... WHERE ... IS NULL: a second run of
-- this file must never touch a row a real read event has since written. See
-- 002_backfill_welcome_seen.sql for the incident that makes this distinction
-- matter — this migration is a one-time snapshot of "today", not a repair,
-- and schema_migrations already prevents it from running twice, but the
-- ON CONFLICT guard means that even a manual re-run stays harmless.

WITH latest_message AS (
  SELECT DISTINCT ON (channel_id) channel_id, message_id, sent_at
    FROM messages
   WHERE deleted_at IS NULL AND channel_id IS NOT NULL
   ORDER BY channel_id, sent_at DESC, message_id DESC
),
room_access AS (
  -- kind='room': every active Hive member, for every room channel they can
  -- currently access (access_mode-restricted rooms included, via the same
  -- hive_room_can_access() function the runtime uses).
  SELECT hm.user_id, c.channel_id
    FROM hive_members hm
    JOIN hive_channels c ON c.hive_id = hm.hive_id AND c.kind = 'room' AND c.archived_at IS NULL
   WHERE hm.membership_status = 'active'
     AND hive_room_can_access(c.channel_id, hm.user_id)
  UNION ALL
  -- kind='pair': explicit per-user membership rows (coffee chats, mentorship,
  -- rides). hive_channel_members has no cleanup path when a member later
  -- leaves the Hive or loses paid access, so it can hold stale rows for
  -- someone hive_room_can_access would now deny — re-check it here too,
  -- same as the room branch, rather than trusting raw membership rows.
  SELECT hcm.user_id, hcm.channel_id
    FROM hive_channel_members hcm
   WHERE hive_room_can_access(hcm.channel_id, hcm.user_id)
)
INSERT INTO hive_room_reads (user_id, channel_id, last_read_sent_at, last_read_message_id, updated_at)
SELECT ra.user_id, ra.channel_id, lm.sent_at, lm.message_id, clock_timestamp()
  FROM room_access ra
  JOIN latest_message lm ON lm.channel_id = ra.channel_id
ON CONFLICT (user_id, channel_id) DO NOTHING;
