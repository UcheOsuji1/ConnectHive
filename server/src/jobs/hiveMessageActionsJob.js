import { validateChatAssetReferences } from '../controllers/hiveChatAssetsController.js';
import { getClient, query } from '../db/index.js';
import { announceDmMessage, eligibleDmConversation, persistDmMessage } from '../controllers/dmController.js';
import { readableDmReminder, readableReminder, scheduledRoom } from '../controllers/hiveMessageActions.js';
import { announceScheduledMessage } from '../controllers/messagesController.js';
import { pushUnreadCount } from '../controllers/notificationsController.js';
import { reportJobError } from '../lib/jobTick.js';
import {
  authorizeGroupMentions, insertGroupMentionRows, labelAppears, parseGroupRequests, resolveMentionCandidates, takeGroupMentionUses,
} from '../lib/chatMentions.js';

// Prompt 125 — the mentions saved with a scheduled message, worked out now,
// inside the same transaction as the message. A person whose name is no
// longer in the text, or who can't access the room, is dropped. If the
// sender lost permission for a group mention, or is over its limit, the
// message still sends, without it. Alerts go out after commit and are
// claimed per message, so a retried job never alerts anyone twice.
async function recordScheduledMentions(client, job, room, messageId) {
  const picks = job.mention_picks;
  if (!picks || typeof picks !== 'object') return null;
  const text = job.message_text ?? '';
  const people = (await resolveMentionCandidates({
    channelKind: room.kind, channelId: job.channel_id, hiveId: job.hive_id,
    wantedIds: Array.isArray(picks.people) ? picks.people : [], db: client,
  })).filter(person => person.full_name && labelAppears(text, person.full_name));
  let groups = [];
  if (room.kind === 'room' && Array.isArray(picks.groups) && picks.groups.length) {
    const { rows: [member] } = await client.query(
      "SELECT role FROM hive_members WHERE hive_id = $1 AND user_id = $2 AND membership_status = 'active'", [job.hive_id, job.user_id],
    );
    try {
      groups = await authorizeGroupMentions(client, {
        hiveId: job.hive_id, channel: room, role: member?.role ?? 'member', requests: parseGroupRequests(picks.groups), text,
      });
    } catch (error) {
      if (!error.status) throw error;
      groups = [];
    }
    if (groups.length && await takeGroupMentionUses(client, { channelId: job.channel_id, userId: job.user_id, groups })) groups = [];
  }
  await insertGroupMentionRows(client, { messageId, channelId: job.channel_id, userId: job.user_id, groups });
  if (people.length) {
    await client.query(
      'INSERT INTO message_mentions (message_id, user_id) SELECT $1, UNNEST($2::uuid[]) ON CONFLICT DO NOTHING',
      [messageId, people.map(p => p.user_id)],
    );
  }
  return { people, groups };
}

export async function runHiveMessageAction() {
  const client = await getClient();
  let job;
  let outcome;
  let messageId;
  let conversation;
  let directMessage;
  try {
    await client.query('BEGIN');
    ({ rows: [job] } = await client.query(
      `SELECT * FROM hive_message_actions WHERE state = 'pending' AND due_at <= NOW() AND retry_at <= NOW()
        ORDER BY due_at LIMIT 1 FOR UPDATE SKIP LOCKED`,
    ));
    if (!job) {
      await client.query('COMMIT');
      return false;
    }
    outcome = 'completed';
    if (job.kind === 'schedule') {
      const room = job.conversation_id ? null : await scheduledRoom(client, job.hive_id, job.channel_id, job.user_id);
      let assetsAvailable = true;
      if (room) {
        try { await validateChatAssetReferences(job.hive_id, job.message_text, '', client); }
        catch (error) { if (!error.status) throw error; assetsAvailable = false; }
      }
      const { rows: attachments } = await client.query(
        'SELECT image_id, is_recording, dm_conversation_id, uploader_id, mime_type FROM hive_private_images WHERE scheduled_action_id = $1 ORDER BY created_at, image_id FOR UPDATE',
        [job.action_id],
      );
      if (job.conversation_id && attachments.length === job.attachment_count &&
          attachments.every(file => file.dm_conversation_id === job.conversation_id &&
            file.uploader_id === job.user_id && file.is_recording && file.mime_type === 'audio/wav')) {
        conversation = await eligibleDmConversation(client, job.conversation_id, job.user_id);
        if (conversation) {
          directMessage = await persistDmMessage(client, conversation, job.user_id, {
            body: job.message_text, messageFormat: job.message_format, recordingId: attachments[0]?.image_id,
          });
          if (attachments.length) await client.query(
            'UPDATE hive_private_images SET scheduled_action_id = NULL WHERE scheduled_action_id = $1', [job.action_id],
          );
        }
      }
      if (room && assetsAvailable && !(room.attachments_disabled && /:hive-sticker-/i.test(job.message_text ?? '')) &&
          attachments.length === job.attachment_count && (!attachments.length ||
          (!room.attachments_disabled && attachments.every(file => file.is_recording || (room.kind === 'room' && room.access_mode !== 'all'))))) {
        job.channelKind = room.kind;
        const { rows: [message] } = await client.query(
          `INSERT INTO messages (hive_id, channel_id, sender_user_id, message_text, message_format)
           VALUES ($1,$2,$3,$4,$5) RETURNING message_id`,
          [job.hive_id, job.channel_id, job.user_id, job.message_text ?? '', job.message_format],
        );
        messageId = message.message_id;
        job.mentionPlan = await recordScheduledMentions(client, job, room, messageId);
        if (attachments.length) {
          await client.query('UPDATE hive_message_actions SET published_message_id = $2 WHERE action_id = $1', [job.action_id, messageId]);
          const { rowCount } = await client.query(
            `INSERT INTO message_attachments
                (message_id, url, resource_type, file_name, mime_type, bytes, position, private_image_id)
             SELECT $1, '/api/hives/' || $2 || '/channels/' || f.channel_id || '/private-images/' || f.image_id,
                    CASE WHEN f.mime_type = 'image/webp' THEN 'image' ELSE 'raw' END,
                    CASE f.mime_type WHEN 'text/plain' THEN 'document.txt' WHEN 'text/csv' THEN 'document.csv'
                      WHEN 'audio/wav' THEN CASE WHEN f.is_recording THEN 'Voice message.wav' ELSE 'audio.wav' END
                      ELSE 'image.webp' END,
                    f.mime_type, octet_length(f.image), row_number() OVER (ORDER BY f.created_at, f.image_id) - 1, f.image_id
               FROM hive_private_images f WHERE f.scheduled_action_id = $3 AND f.channel_id = $4 AND f.uploader_id = $5
                 AND f.mime_type IN ('image/webp','audio/wav','text/plain','text/csv')
                 AND (f.is_recording OR $6)
              ON CONFLICT (private_image_id) WHERE private_image_id IS NOT NULL DO NOTHING`,
            [messageId, job.hive_id, job.action_id, job.channel_id, job.user_id,
              room.kind === 'room' && room.access_mode !== 'all'],
          );
          if (rowCount !== attachments.length) throw new Error('Protected scheduled attachments are unavailable.');
          await client.query('UPDATE hive_private_images SET scheduled_action_id = NULL WHERE scheduled_action_id = $1', [job.action_id]);
        }
      } else if (!directMessage) {
        outcome = 'failed';
        await client.query('DELETE FROM hive_private_images WHERE scheduled_action_id = $1', [job.action_id]);
        await client.query(
          `INSERT INTO notifications (user_id, type, title)
           SELECT user_id, 'scheduled_message_failed', 'A scheduled message could not be sent'
             FROM users WHERE user_id = $1 AND account_status = 'active' AND access_status = 'active'`,
          [job.user_id],
        );
      }
    } else {
      const available = job.conversation_id
        ? await readableDmReminder(client, job.conversation_id, job.user_id, job.dm_source_message_id)
        : await readableReminder(client, job.hive_id, job.channel_id, job.user_id, job.source_message_id);
      const link = job.conversation_id ? `/messages/${job.conversation_id}?message=${job.dm_source_message_id}`
        : `/hive/${job.hive_id}/chat/${job.channel_id}?message=${job.source_message_id}`;
      await client.query(
        `INSERT INTO notifications (user_id, type, title, link)
         SELECT user_id, 'message_reminder', $2, $3 FROM users
          WHERE user_id = $1 AND account_status = 'active' AND access_status = 'active'
           AND message_reminders
           AND COALESCE((SELECT reminders FROM hive_room_message_prefs WHERE user_id = $1 AND channel_id = $4), TRUE)`,
        [job.user_id, available ? 'Message reminder' : 'A message you saved a reminder for is unavailable',
          available ? link : null, job.channel_id],
      );
    }
    await client.query(
      `UPDATE hive_message_actions SET state = $2, last_error = CASE WHEN $2 = 'failed'
       THEN 'Posting access changed before delivery.' ELSE NULL END WHERE action_id = $1`,
      [job.action_id, outcome],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    if (job) await query(
      `WITH updated AS (UPDATE hive_message_actions SET attempts = attempts + 1,
        retry_at = NOW() + LEAST(300, 10 * (attempts + 1)) * INTERVAL '1 second',
        state = CASE WHEN attempts >= 7 THEN 'failed' ELSE state END,
        last_error = 'Delivery could not be completed.'
       WHERE action_id = $1 AND state = 'pending' AND attempts = $2 RETURNING action_id, state)
       DELETE FROM hive_private_images f USING updated u
         WHERE f.scheduled_action_id = u.action_id AND u.state = 'failed'`, [job.action_id, job.attempts],
    );
    throw error;
  } finally {
    client.release();
  }
  if (directMessage) announceDmMessage(conversation, job.user_id, conversation.other_id, directMessage);
  if (messageId) await announceScheduledMessage(job, messageId);
  if (job.kind === 'reminder' || outcome === 'failed') await pushUnreadCount(job.user_id);
  return true;
}

let started = false;
export function startHiveMessageActionsJob() {
  if (started) return;
  started = true;
  let nextSweep = 0;
  async function tick() {
    try {
      if (Date.now() >= nextSweep) {
        nextSweep = Date.now() + 60_000;
        await query(
          `DELETE FROM hive_private_images WHERE image_id IN (
           SELECT f.image_id FROM hive_private_images f
            WHERE f.scheduled_action_id IS NULL
              AND f.created_at <= NOW() - INTERVAL '30 minutes'
              AND NOT EXISTS (SELECT 1 FROM message_attachments a WHERE a.private_image_id = f.image_id)
              AND NOT EXISTS (SELECT 1 FROM dm_messages dm WHERE dm.recording_id = f.image_id)
            LIMIT 50 FOR UPDATE OF f SKIP LOCKED)`,
        );
      }
      for (let count = 0; count < 20 && await runHiveMessageAction(); count++) { /* drain due items */ }
    } catch (error) {
      reportJobError('hiveMessageActions', 'run', error);
    } finally {
      setTimeout(tick, 5000).unref();
    }
  }
  void tick();
}
