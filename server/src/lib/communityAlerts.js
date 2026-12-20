// Prompt 111 §6.5 — "Tell me when a matching Hive opens near me".
//
// notifyCommunityAlerts(hiveId) notifies every un-notified alert for the
// Hive's category in the Hive's metro (or any metro, for an online Hive and an
// alert that accepts online), once. It skips the Hive's owner, anyone blocked
// either way with the owner, anyone already in the Hive, and anyone who got a
// community alert in the last 24 hours. A notified alert stays notified.
//
// fireCommunityAlerts(hiveId) is the only entry point callers use: it never
// awaits and never throws, so a failure here can't break createHive or
// updateHive. A failure is logged at error level with the Hive id.
import { query } from '../db/index.js';
import { createNotification } from '../controllers/notificationsController.js';
import { CATEGORY_KEY_FOR_NAME } from '../controllers/hivesController.js';

const ALERT_COOLDOWN = "INTERVAL '24 hours'";
// "A new Travel Hive just opened near you" reads better than the full
// category names ("A new Travel Buddies Hive …").
export const ALERT_LABELS = {
  social: 'Social', professional: 'Professional', travel: 'Travel',
  project: 'Project', event: 'Event', specialized: 'Specialized',
};

export async function notifyCommunityAlerts(hiveId) {
  const { rows: [hive] } = await query(
    `SELECT h.hive_id, h.hive_name, h.creator_user_id, h.metro_key, h.location_type, c.category_name
       FROM hives h
       LEFT JOIN categories c ON c.category_id = h.category_id
      WHERE h.hive_id = $1 AND h.discoverable = TRUE AND h.hive_status = 'active'
        AND NOT EXISTS (SELECT 1 FROM hive_monetization pm WHERE pm.hive_id = h.hive_id AND pm.state <> 'active')`,
    [hiveId],
  );
  if (!hive) return 0;
  // Prompt 112 §6: stamped only once the Hive is open and discoverable, so a
  // paid Hive still waiting to publish stays visible to the sweep.
  await query('UPDATE hives SET alerts_fired_at = COALESCE(alerts_fired_at, NOW()) WHERE hive_id = $1', [hive.hive_id]);
  const categoryKey = CATEGORY_KEY_FOR_NAME[hive.category_name];
  if (!categoryKey) return 0;

  const { rows: due } = await query(
    `SELECT DISTINCT ON (a.user_id) a.alert_id, a.user_id
       FROM community_alerts a
       JOIN users u ON u.user_id = a.user_id AND u.account_status = 'active'
      WHERE a.category_key = $1
        AND a.notified_at IS NULL
        AND a.user_id <> $2
        AND ( ($3::text IS NOT NULL AND $4 <> 'online' AND a.metro_key = $3)
              OR ($4 = 'online' AND a.online_ok) )
        AND NOT EXISTS (
          SELECT 1 FROM user_blocks b
           WHERE (b.blocker_id = a.user_id AND b.blocked_id = $2)
              OR (b.blocker_id = $2 AND b.blocked_id = a.user_id))
        AND NOT EXISTS (
          SELECT 1 FROM hive_members hm
           WHERE hm.hive_id = $5 AND hm.user_id = a.user_id AND hm.membership_status = 'active')
        AND NOT EXISTS (
          SELECT 1 FROM community_alerts recent
           WHERE recent.user_id = a.user_id AND recent.notified_at > NOW() - ${ALERT_COOLDOWN})
      ORDER BY a.user_id, a.created_at`,
    [categoryKey, hive.creator_user_id, hive.metro_key, hive.location_type, hive.hive_id],
  );

  const label = ALERT_LABELS[categoryKey];
  let sent = 0;
  for (const alert of due) {
    // Claim first, so two near-simultaneous firings can't both notify.
    const { rowCount } = await query(
      'UPDATE community_alerts SET notified_at = NOW() WHERE alert_id = $1 AND notified_at IS NULL',
      [alert.alert_id],
    );
    if (!rowCount) continue;
    await createNotification({
      userId: alert.user_id,
      type: 'community_alert',
      category: 'system',
      title: `A new ${label} Hive just opened near you`,
      body: hive.hive_name,
      link: `/hive/${hive.hive_id}`,
    });
    sent++;
  }
  return sent;
}

export function fireCommunityAlerts(hiveId, notify = notifyCommunityAlerts) {
  try {
    Promise.resolve()
      .then(() => notify(hiveId))
      .catch(err => console.error(`[communityAlerts] notify failed for hive ${hiveId}`, err));
  } catch (err) {
    console.error(`[communityAlerts] notify failed for hive ${hiveId}`, err);
  }
}
