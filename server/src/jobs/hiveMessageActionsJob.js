import { getClient, query } from '../db/index.js';
import { readableReminder, scheduledRoom } from '../controllers/hiveMessageActions.js';
import { announceScheduledMessage } from '../controllers/messagesController.js';
import { pushUnreadCount } from '../controllers/notificationsController.js';
import { reportJobError } from '../lib/jobTick.js';

export async function runHiveMessageAction() {
  const client = await getClient();
  let job;
  let outcome;
  let messageId;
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
      const room = await scheduledRoom(client, job.hive_id, job.channel_id, job.user_id);
      if (room) {
        job.channelKind = room.kind;
        const { rows: [message] } = await client.query(
          `INSERT INTO messages (hive_id, channel_id, sender_user_id, message_text, message_format)
           VALUES ($1,$2,$3,$4,$5) RETURNING message_id`,
          [job.hive_id, job.channel_id, job.user_id, job.message_text, job.message_format],
        );
        messageId = message.message_id;
      } else {
        outcome = 'failed';
        await client.query(
          `INSERT INTO notifications (user_id, type, title)
           SELECT user_id, 'scheduled_message_failed', 'A scheduled message could not be sent'
             FROM users WHERE user_id = $1 AND account_status = 'active' AND access_status = 'active'`,
          [job.user_id],
        );
      }
    } else {
      const available = await readableReminder(client, job.hive_id, job.channel_id, job.user_id, job.source_message_id);
      await client.query(
        `INSERT INTO notifications (user_id, type, title, link)
         SELECT user_id, 'message_reminder', $2, $3 FROM users
          WHERE user_id = $1 AND account_status = 'active' AND access_status = 'active'
           AND COALESCE((SELECT reminders FROM hive_room_message_prefs WHERE user_id = $1 AND channel_id = $4), TRUE)`,
        [job.user_id, available ? 'Message reminder' : 'A message you saved a reminder for is unavailable',
          available ? `/hive/${job.hive_id}/chat/${job.channel_id}?message=${job.source_message_id}` : null, job.channel_id],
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
      `UPDATE hive_message_actions SET attempts = attempts + 1,
        retry_at = NOW() + LEAST(300, 10 * (attempts + 1)) * INTERVAL '1 second',
        state = CASE WHEN attempts >= 7 THEN 'failed' ELSE state END,
        last_error = 'Delivery could not be completed.'
       WHERE action_id = $1 AND state = 'pending' AND attempts = $2`, [job.action_id, job.attempts],
    );
    throw error;
  } finally {
    client.release();
  }
  if (messageId) await announceScheduledMessage(job, messageId);
  if (job.kind === 'reminder' || outcome === 'failed') await pushUnreadCount(job.user_id);
  return true;
}

let started = false;
export function startHiveMessageActionsJob() {
  if (started) return;
  started = true;
  async function tick() {
    try {
      for (let count = 0; count < 20 && await runHiveMessageAction(); count++) { /* drain due items */ }
    } catch (error) {
      reportJobError('hiveMessageActions', 'run', error);
    } finally {
      setTimeout(tick, 5000).unref();
    }
  }
  void tick();
}
